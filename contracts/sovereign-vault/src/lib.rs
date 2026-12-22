#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    token, Address, Bytes, BytesN, Env, MuxedAddress, String, Vec, U256,
};

/// Domain separation context for CAP-87 FIPS 204 ML-DSA-87 treasury governance signatures.
const PQC_CONTEXT: &[u8] = b"SovereignRail-v1";
const BPS_DENOMINATOR: u32 = 10_000;
/// Most cards one guardian approval can cancel, so the call stays within ledger limits.
const MAX_CANCELLED_PER_CALL: u32 = 20;

/// Bitmask constants for programmable merchant spending categories.
pub const CAT_FOOD: u32 = 1 << 0;
pub const CAT_MEDICINE: u32 = 1 << 1;
pub const CAT_SHELTER: u32 = 1 << 2;
pub const CAT_EDUCATION: u32 = 1 << 3;
pub const CAT_CLOUD_SAAS: u32 = 1 << 4;
pub const CAT_TRAVEL: u32 = 1 << 5;
pub const CAT_WELLNESS: u32 = 1 << 6;
pub const CAT_GENERAL: u32 = 1 << 7;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidVerifyingKey = 3,
    ProgramAlreadyExists = 4,
    ProgramNotFound = 5,
    InvalidAmount = 6,
    InvalidMuxedTarget = 7,
    MissingMuxedProgramId = 8,
    ProgramPaused = 9,
    ProgramExpired = 10,
    ProgramNotExpired = 11,
    InsufficientProgramFunds = 12,
    NullifierAlreadySpent = 13,
    InvalidZkProof = 14,
    MerchantNotRegistered = 15,
    CategoryNotAllowed = 16,
    InsufficientVoucherBalance = 17,
    InvalidPqcConfig = 18,
    InsufficientPqcApprovals = 19,
    DuplicatePqcSigner = 20,
    InvalidSignerIndex = 21,
    InvalidEpochProgression = 22,
    ZeroBalanceToClawback = 23,
    NonCanonicalNullifier = 24,
    CardCancelled = 25,
    InvalidCardList = 26,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ProgramMode {
    HumanitarianAid = 0,
    GlobalPayroll = 1,
}

/// BN254 Groth16 Verifying Key (4 public inputs => ic.len() == 5).
#[contracttype]
#[derive(Clone)]
pub struct Groth16VerifyingKey {
    pub alpha_g1: Bn254G1Affine,
    pub beta_g2: Bn254G2Affine,
    pub gamma_g2: Bn254G2Affine,
    pub delta_g2: Bn254G2Affine,
    pub ic: Vec<Bn254G1Affine>,
}

/// BN254 Groth16 Proof (Ethereum / Soroban CAP-80 uncompressed big-endian encoding).
#[contracttype]
#[derive(Clone)]
pub struct Groth16Proof {
    pub a: Bn254G1Affine,
    pub b: Bn254G2Affine,
    pub c: Bn254G1Affine,
}

/// Single guardian approval using CAP-87 FIPS 204 ML-DSA-87 (4,627-byte signature).
#[contracttype]
#[derive(Clone)]
pub struct MlDsaApproval {
    pub signer_index: u32,
    pub signature: BytesN<4627>,
}

#[contracttype]
#[derive(Clone)]
pub struct Program {
    pub id: u64,
    pub name: String,
    pub mode: ProgramMode,
    pub token: Address,
    pub donor: Address,
    pub denomination: i128,
    pub allowed_categories: u32,
    pub merkle_root: BytesN<32>,
    pub epoch: u64,
    pub created_at: u64,
    pub expires_at: u64,
    pub total_funded: i128,
    pub total_claimed: i128,
    pub total_redeemed: i128,
    pub total_clawed_back: i128,
    pub claims_count: u64,
    pub redemptions_count: u64,
    /// Cancellations across all rounds. A card cancelled in two rounds counts twice.
    pub cancelled_count: u64,
    pub paused: bool,
    pub pqc_threshold: u32,
    pub pqc_signers: Vec<BytesN<2592>>,
    pub gov_nonce: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct Merchant {
    pub address: Address,
    pub name: String,
    pub category: u32,
    pub verified: bool,
    pub total_settled: i128,
    pub tx_count: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct GlobalStats {
    pub programs_count: u64,
    pub merchants_count: u64,
    pub total_funded: i128,
    pub total_claimed: i128,
    pub total_redeemed: i128,
    pub total_zk_claims: u64,
    pub total_pqc_actions: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    VerifyingKey,
    Stats,
    Program(u64),
    Merchant(Address),
    Voucher(u64, Address),
    Nullifier(u64, BytesN<32>),
    Cancelled(u64, BytesN<32>),
}

// --- Structured Protocol Events (Zero-PII Audit Trail) ---

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProgramCreatedEvent {
    #[topic]
    pub program_id: u64,
    pub mode: ProgramMode,
    pub denomination: i128,
    pub allowed_categories: u32,
    pub pqc_threshold: u32,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ProgramFundedMuxedEvent {
    #[topic]
    pub program_id: u64,
    pub donor: Address,
    pub amount: i128,
    pub total_funded: i128,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ZkVoucherClaimedEvent {
    #[topic]
    pub program_id: u64,
    pub epoch: u64,
    pub nullifier: BytesN<32>,
    pub recipient: Address,
    pub denomination: i128,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VoucherRedeemedEvent {
    #[topic]
    pub program_id: u64,
    #[topic]
    pub merchant: Address,
    pub category: u32,
    pub amount: i128,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PqcGovernanceEvent {
    #[topic]
    pub program_id: u64,
    pub action: String,
    pub gov_nonce: u64,
    pub approvals_verified: u32,
    pub timestamp: u64,
}

#[contract]
pub struct SovereignVault;

#[contractimpl]
impl SovereignVault {
    /// Initialize SovereignVault once with the admin and BN254 Groth16 Verifying Key.
    pub fn initialize(
        env: Env,
        admin: Address,
        vk: Groth16VerifyingKey,
    ) -> Result<(), VaultError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(VaultError::AlreadyInitialized);
        }
        // 4 public inputs (merkle_root, nullifier, program_epoch_hash, recipient_hash) => 5 IC points
        if vk.ic.len() != 5 {
            return Err(VaultError::InvalidVerifyingKey);
        }
        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::VerifyingKey, &vk);
        env.storage().instance().set(
            &DataKey::Stats,
            &GlobalStats {
                programs_count: 0,
                merchants_count: 0,
                total_funded: 0,
                total_claimed: 0,
                total_redeemed: 0,
                total_zk_claims: 0,
                total_pqc_actions: 0,
            },
        );
        Ok(())
    }

    /// Create a Humanitarian Aid or Global Payroll program bound to a CAP-84 W... sub-ID
    /// and protected by M-of-N FIPS 204 ML-DSA-87 post-quantum guardians.
    #[allow(clippy::too_many_arguments)]
    pub fn create_program(
        env: Env,
        donor: Address,
        program_id: u64,
        name: String,
        mode: ProgramMode,
        token: Address,
        denomination: i128,
        allowed_categories: u32,
        merkle_root: BytesN<32>,
        epoch: u64,
        expires_at: u64,
        pqc_signers: Vec<BytesN<2592>>,
        pqc_threshold: u32,
    ) -> Result<(), VaultError> {
        Self::ensure_initialized(&env)?;
        donor.require_auth();

        if denomination <= 0 || allowed_categories == 0 {
            return Err(VaultError::InvalidAmount);
        }
        if pqc_signers.is_empty() || pqc_threshold == 0 || pqc_threshold > pqc_signers.len() {
            return Err(VaultError::InvalidPqcConfig);
        }
        let now = env.ledger().timestamp();
        if expires_at <= now {
            return Err(VaultError::ProgramExpired);
        }
        let key = DataKey::Program(program_id);
        if env.storage().persistent().has(&key) {
            return Err(VaultError::ProgramAlreadyExists);
        }

        let program = Program {
            id: program_id,
            name,
            mode,
            token,
            donor,
            denomination,
            allowed_categories,
            merkle_root,
            epoch,
            created_at: now,
            expires_at,
            total_funded: 0,
            total_claimed: 0,
            total_redeemed: 0,
            total_clawed_back: 0,
            claims_count: 0,
            redemptions_count: 0,
            cancelled_count: 0,
            paused: false,
            pqc_threshold,
            pqc_signers,
            gov_nonce: 0,
        };
        env.storage().persistent().set(&key, &program);

        let mut stats = Self::load_stats(&env);
        stats.programs_count += 1;
        env.storage().instance().set(&DataKey::Stats, &stats);

        ProgramCreatedEvent {
            program_id,
            mode,
            denomination,
            allowed_categories,
            pqc_threshold,
            timestamp: now,
        }
        .publish(&env);

        Ok(())
    }

    /// CAP-84 Muxed Contract Address (W...) funding entrypoint.
    /// Explicitly extracts the 64-bit program sub-ID from `target: MuxedAddress`, verifies
    /// `target.address() == current_contract_address()`, pulls SAC tokens, and credits the program vault.
    pub fn fund_program_muxed(
        env: Env,
        donor: Address,
        target: MuxedAddress,
        amount: i128,
    ) -> Result<i128, VaultError> {
        Self::ensure_initialized(&env)?;
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        let self_addr = env.current_contract_address();
        if target.address() != self_addr {
            return Err(VaultError::InvalidMuxedTarget);
        }
        let program_id = target.id().ok_or(VaultError::MissingMuxedProgramId)?;

        donor.require_auth();

        let key = DataKey::Program(program_id);
        let mut program: Program = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::ProgramNotFound)?;

        let token_client = token::Client::new(&env, &program.token);
        token_client.transfer(&donor, &self_addr, &amount);

        program.total_funded = program
            .total_funded
            .checked_add(amount)
            .ok_or(VaultError::InvalidAmount)?;
        env.storage().persistent().set(&key, &program);

        let mut stats = Self::load_stats(&env);
        stats.total_funded = stats
            .total_funded
            .checked_add(amount)
            .ok_or(VaultError::InvalidAmount)?;
        env.storage().instance().set(&DataKey::Stats, &stats);

        ProgramFundedMuxedEvent {
            program_id,
            donor,
            amount,
            total_funded: program.total_funded,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(program.total_funded)
    }

    /// Register a verified merchant with a spending category bitmask.
    pub fn register_merchant(
        env: Env,
        merchant_addr: Address,
        name: String,
        category: u32,
    ) -> Result<(), VaultError> {
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(VaultError::NotInitialized)?;
        admin.require_auth();

        if category == 0 {
            return Err(VaultError::CategoryNotAllowed);
        }

        let key = DataKey::Merchant(merchant_addr.clone());
        let known: Option<Merchant> = env.storage().persistent().get(&key);
        let is_new = known.is_none();
        // Renaming a shop must not erase what it has been paid.
        let merchant = Merchant {
            address: merchant_addr,
            name,
            category,
            verified: true,
            total_settled: known.as_ref().map_or(0, |m| m.total_settled),
            tx_count: known.as_ref().map_or(0, |m| m.tx_count),
        };
        env.storage().persistent().set(&key, &merchant);

        if is_new {
            let mut stats = Self::load_stats(&env);
            stats.merchants_count += 1;
            env.storage().instance().set(&DataKey::Stats, &stats);
        }
        Ok(())
    }

    /// Zero-XLM / Sponsored-Relayer Permissionless ZK Voucher Claim.
    /// Verifies a genuine BN254 Groth16 proof natively via Protocol 26 CAP-80 `pairing_check`.
    /// Because `recipient` is bound cryptographically inside the ZK public inputs, even an
    /// untrusted relayer paying gas cannot front-run or redirect the voucher to another address.
    pub fn claim_voucher_zk(
        env: Env,
        program_id: u64,
        recipient: Address,
        nullifier: BytesN<32>,
        proof: Groth16Proof,
    ) -> Result<i128, VaultError> {
        Self::ensure_initialized(&env)?;

        let prog_key = DataKey::Program(program_id);
        let mut program: Program = env
            .storage()
            .persistent()
            .get(&prog_key)
            .ok_or(VaultError::ProgramNotFound)?;

        if program.paused {
            return Err(VaultError::ProgramPaused);
        }
        let now = env.ledger().timestamp();
        if now >= program.expires_at {
            return Err(VaultError::ProgramExpired);
        }
        let available = program.total_funded - program.total_claimed - program.total_clawed_back;
        if available < program.denomination {
            return Err(VaultError::InsufficientProgramFunds);
        }

        // `Bn254Fr` reduces modulo r, so n and n + r verify against the same proof.
        // Accept only the reduced encoding, or each alias would be a fresh nullifier.
        let nullifier_fr = Bn254Fr::from_bytes(nullifier.clone());
        if nullifier_fr.to_bytes() != nullifier {
            return Err(VaultError::NonCanonicalNullifier);
        }

        let null_key = DataKey::Nullifier(program_id, nullifier.clone());
        if env.storage().persistent().has(&null_key) {
            return Err(VaultError::NullifierAlreadySpent);
        }
        if Self::is_card_cancelled(env.clone(), program_id, nullifier.clone()) {
            return Err(VaultError::CardCancelled);
        }

        // Recompute public inputs deterministically on-chain so caller/relayer cannot tamper
        let root_fr = Bn254Fr::from_bytes(program.merkle_root.clone());
        let prog_epoch_fr =
            Self::compute_program_epoch_fr(&env, program.id, program.epoch, program.denomination);
        let recipient_fr = Self::compute_recipient_fr(&env, &recipient);

        let vk: Groth16VerifyingKey = env
            .storage()
            .instance()
            .get(&DataKey::VerifyingKey)
            .ok_or(VaultError::NotInitialized)?;

        let mut pub_inputs = Vec::new(&env);
        pub_inputs.push_back(root_fr);
        pub_inputs.push_back(nullifier_fr);
        pub_inputs.push_back(prog_epoch_fr);
        pub_inputs.push_back(recipient_fr);

        if !Self::verify_groth16(&env, &vk, &proof, &pub_inputs) {
            return Err(VaultError::InvalidZkProof);
        }

        // Mark nullifier spent & credit fixed-denomination voucher balance to recipient
        env.storage().persistent().set(&null_key, &true);

        let v_key = DataKey::Voucher(program_id, recipient.clone());
        let prev_bal: i128 = env.storage().persistent().get(&v_key).unwrap_or(0);
        let new_bal = prev_bal
            .checked_add(program.denomination)
            .ok_or(VaultError::InvalidAmount)?;
        env.storage().persistent().set(&v_key, &new_bal);

        program.total_claimed += program.denomination;
        program.claims_count += 1;
        env.storage().persistent().set(&prog_key, &program);

        let mut stats = Self::load_stats(&env);
        stats.total_claimed += program.denomination;
        stats.total_zk_claims += 1;
        env.storage().instance().set(&DataKey::Stats, &stats);

        ZkVoucherClaimedEvent {
            program_id,
            epoch: program.epoch,
            nullifier,
            recipient,
            denomination: program.denomination,
            timestamp: now,
        }
        .publish(&env);

        Ok(new_bal)
    }

    /// Redeem voucher balance at a category-whitelisted merchant.
    /// `owner.require_auth()` supports both classic Stellar accounts and CAP-71-01 PasskeyAccounts.
    pub fn redeem_voucher(
        env: Env,
        program_id: u64,
        owner: Address,
        merchant_addr: Address,
        amount: i128,
    ) -> Result<i128, VaultError> {
        Self::ensure_initialized(&env)?;
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        owner.require_auth();

        let prog_key = DataKey::Program(program_id);
        let mut program: Program = env
            .storage()
            .persistent()
            .get(&prog_key)
            .ok_or(VaultError::ProgramNotFound)?;

        if program.paused {
            return Err(VaultError::ProgramPaused);
        }

        let m_key = DataKey::Merchant(merchant_addr.clone());
        let mut merchant: Merchant = env
            .storage()
            .persistent()
            .get(&m_key)
            .ok_or(VaultError::MerchantNotRegistered)?;

        if !merchant.verified || (merchant.category & program.allowed_categories) == 0 {
            return Err(VaultError::CategoryNotAllowed);
        }

        let v_key = DataKey::Voucher(program_id, owner.clone());
        let cur_bal: i128 = env.storage().persistent().get(&v_key).unwrap_or(0);
        if cur_bal < amount {
            return Err(VaultError::InsufficientVoucherBalance);
        }
        let rem_bal = cur_bal - amount;
        env.storage().persistent().set(&v_key, &rem_bal);

        // Settle real SAC tokens directly to merchant
        let token_client = token::Client::new(&env, &program.token);
        token_client.transfer(&env.current_contract_address(), &merchant_addr, &amount);

        merchant.total_settled += amount;
        merchant.tx_count += 1;
        env.storage().persistent().set(&m_key, &merchant);

        program.total_redeemed += amount;
        program.redemptions_count += 1;
        env.storage().persistent().set(&prog_key, &program);

        let mut stats = Self::load_stats(&env);
        stats.total_redeemed += amount;
        env.storage().instance().set(&DataKey::Stats, &stats);

        VoucherRedeemedEvent {
            program_id,
            merchant: merchant_addr,
            category: merchant.category,
            amount,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(rem_bal)
    }

    /// CAP-87 Post-Quantum M-of-N ML-DSA-87 Governance: Update eligibility Merkle root & advance epoch.
    pub fn pqc_update_root(
        env: Env,
        program_id: u64,
        new_root: BytesN<32>,
        new_epoch: u64,
        approvals: Vec<MlDsaApproval>,
    ) -> Result<u64, VaultError> {
        Self::ensure_initialized(&env)?;
        let key = DataKey::Program(program_id);
        let mut program: Program = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::ProgramNotFound)?;

        if new_epoch <= program.epoch {
            return Err(VaultError::InvalidEpochProgression);
        }

        let msg = Self::build_pqc_update_root_message(
            &env,
            program_id,
            program.gov_nonce,
            &new_root,
            new_epoch,
        );
        let verified = Self::verify_pqc_multisig(&env, &program, &msg, &approvals)?;

        program.merkle_root = new_root;
        program.epoch = new_epoch;
        program.gov_nonce += 1;
        env.storage().persistent().set(&key, &program);

        Self::bump_pqc_stats(&env);
        PqcGovernanceEvent {
            program_id,
            action: String::from_str(&env, "UPDATE_ROOT"),
            gov_nonce: program.gov_nonce,
            approvals_verified: verified,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(program.gov_nonce)
    }

    /// CAP-87 Post-Quantum M-of-N ML-DSA-87 Governance: Emergency Pause / Unpause.
    pub fn pqc_set_paused(
        env: Env,
        program_id: u64,
        paused: bool,
        approvals: Vec<MlDsaApproval>,
    ) -> Result<u64, VaultError> {
        Self::ensure_initialized(&env)?;
        let key = DataKey::Program(program_id);
        let mut program: Program = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::ProgramNotFound)?;

        let msg = Self::build_pqc_pause_message(&env, program_id, program.gov_nonce, paused);
        let verified = Self::verify_pqc_multisig(&env, &program, &msg, &approvals)?;

        program.paused = paused;
        program.gov_nonce += 1;
        env.storage().persistent().set(&key, &program);

        Self::bump_pqc_stats(&env);
        PqcGovernanceEvent {
            program_id,
            action: String::from_str(&env, if paused { "PAUSE" } else { "UNPAUSE" }),
            gov_nonce: program.gov_nonce,
            approvals_verified: verified,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(program.gov_nonce)
    }

    /// CAP-87 Post-Quantum M-of-N ML-DSA-87 Governance: cancel lost or stolen cards.
    ///
    /// A card is named by the nullifier it would reveal when claiming, so this says
    /// nothing about its household. The money stays in the pool for a replacement.
    /// Nullifiers are per epoch: a card must be cancelled again for each new round,
    /// which may be done before that round opens. Claimed cards cannot be cancelled.
    pub fn pqc_revoke_nullifiers(
        env: Env,
        program_id: u64,
        nullifiers: Vec<BytesN<32>>,
        approvals: Vec<MlDsaApproval>,
    ) -> Result<u64, VaultError> {
        Self::ensure_initialized(&env)?;
        let key = DataKey::Program(program_id);
        let mut program: Program = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::ProgramNotFound)?;

        if nullifiers.is_empty() || nullifiers.len() > MAX_CANCELLED_PER_CALL {
            return Err(VaultError::InvalidCardList);
        }
        let msg =
            Self::build_pqc_revoke_message(&env, program_id, program.gov_nonce, &nullifiers);
        let verified = Self::verify_pqc_multisig(&env, &program, &msg, &approvals)?;

        for nullifier in nullifiers.iter() {
            // An alias would be stored but never matched by a claim.
            if Bn254Fr::from_bytes(nullifier.clone()).to_bytes() != nullifier {
                return Err(VaultError::NonCanonicalNullifier);
            }
            if Self::is_nullifier_spent(env.clone(), program_id, nullifier.clone()) {
                return Err(VaultError::NullifierAlreadySpent);
            }
            let cancelled = DataKey::Cancelled(program_id, nullifier);
            if env.storage().persistent().has(&cancelled) {
                return Err(VaultError::CardCancelled);
            }
            env.storage().persistent().set(&cancelled, &true);
        }
        program.cancelled_count += u64::from(nullifiers.len());
        program.gov_nonce += 1;
        env.storage().persistent().set(&key, &program);

        Self::bump_pqc_stats(&env);
        PqcGovernanceEvent {
            program_id,
            action: String::from_str(&env, "REVOKE_CARDS"),
            gov_nonce: program.gov_nonce,
            approvals_verified: verified,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(program.gov_nonce)
    }

    /// CAP-87 Post-Quantum M-of-N ML-DSA-87 Governance: Clawback unclaimed funds after expiry.
    pub fn pqc_clawback_expired(
        env: Env,
        program_id: u64,
        to: Address,
        approvals: Vec<MlDsaApproval>,
    ) -> Result<i128, VaultError> {
        Self::ensure_initialized(&env)?;
        let key = DataKey::Program(program_id);
        let mut program: Program = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(VaultError::ProgramNotFound)?;

        let now = env.ledger().timestamp();
        if now < program.expires_at {
            return Err(VaultError::ProgramNotExpired);
        }

        let unclaimed = program.total_funded - program.total_claimed - program.total_clawed_back;
        if unclaimed <= 0 {
            return Err(VaultError::ZeroBalanceToClawback);
        }

        let msg = Self::build_pqc_clawback_message(&env, program_id, program.gov_nonce, &to);
        let verified = Self::verify_pqc_multisig(&env, &program, &msg, &approvals)?;

        let token_client = token::Client::new(&env, &program.token);
        token_client.transfer(&env.current_contract_address(), &to, &unclaimed);

        program.total_clawed_back += unclaimed;
        program.gov_nonce += 1;
        env.storage().persistent().set(&key, &program);

        Self::bump_pqc_stats(&env);
        PqcGovernanceEvent {
            program_id,
            action: String::from_str(&env, "CLAWBACK_EXPIRED"),
            gov_nonce: program.gov_nonce,
            approvals_verified: verified,
            timestamp: now,
        }
        .publish(&env);

        Ok(unclaimed)
    }

    // --- Read-Only Views & CAP-82 Checked 256-Bit Analytics ---

    pub fn get_program(env: Env, program_id: u64) -> Result<Program, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Program(program_id))
            .ok_or(VaultError::ProgramNotFound)
    }

    pub fn get_merchant(env: Env, merchant_addr: Address) -> Result<Merchant, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Merchant(merchant_addr))
            .ok_or(VaultError::MerchantNotRegistered)
    }

    pub fn get_voucher_balance(env: Env, program_id: u64, owner: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Voucher(program_id, owner))
            .unwrap_or(0)
    }

    pub fn is_nullifier_spent(env: Env, program_id: u64, nullifier: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::Nullifier(program_id, nullifier))
            .unwrap_or(false)
    }

    pub fn is_card_cancelled(env: Env, program_id: u64, nullifier: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::Cancelled(program_id, nullifier))
            .unwrap_or(false)
    }

    pub fn get_global_stats(env: Env) -> Result<GlobalStats, VaultError> {
        Self::ensure_initialized(&env)?;
        Ok(Self::load_stats(&env))
    }

    /// CAP-82 checked 256-bit arithmetic: returns (claimed_bps, redeemed_bps) out of 10,000.
    pub fn get_utilization_bps(env: Env, program_id: u64) -> Result<(u32, u32), VaultError> {
        let p = Self::get_program(env.clone(), program_id)?;
        if p.total_funded <= 0 {
            return Ok((0, 0));
        }
        let funded = U256::from_u128(&env, p.total_funded as u128);
        let scale = U256::from_u32(&env, BPS_DENOMINATOR);

        let claimed = U256::from_u128(&env, p.total_claimed as u128);
        let claimed_bps = claimed.mul(&scale).div(&funded).to_u128().unwrap_or(0) as u32;

        let redeemed = U256::from_u128(&env, p.total_redeemed as u128);
        let redeemed_bps = redeemed.mul(&scale).div(&funded).to_u128().unwrap_or(0) as u32;

        Ok((claimed_bps, redeemed_bps))
    }

    /// Helper view to expose exact ML-DSA-87 message payload bytes for off-chain guardian signing.
    pub fn preview_pqc_update_root_msg(
        env: Env,
        program_id: u64,
        new_root: BytesN<32>,
        new_epoch: u64,
    ) -> Result<Bytes, VaultError> {
        let p = Self::get_program(env.clone(), program_id)?;
        Ok(Self::build_pqc_update_root_message(
            &env,
            program_id,
            p.gov_nonce,
            &new_root,
            new_epoch,
        ))
    }

    pub fn preview_pqc_pause_msg(
        env: Env,
        program_id: u64,
        paused: bool,
    ) -> Result<Bytes, VaultError> {
        let p = Self::get_program(env.clone(), program_id)?;
        Ok(Self::build_pqc_pause_message(
            &env,
            program_id,
            p.gov_nonce,
            paused,
        ))
    }

    pub fn preview_pqc_clawback_msg(
        env: Env,
        program_id: u64,
        to: Address,
    ) -> Result<Bytes, VaultError> {
        let p = Self::get_program(env.clone(), program_id)?;
        Ok(Self::build_pqc_clawback_message(
            &env,
            program_id,
            p.gov_nonce,
            &to,
        ))
    }

    pub fn preview_pqc_revoke_msg(
        env: Env,
        program_id: u64,
        nullifiers: Vec<BytesN<32>>,
    ) -> Result<Bytes, VaultError> {
        let p = Self::get_program(env.clone(), program_id)?;
        Ok(Self::build_pqc_revoke_message(
            &env,
            program_id,
            p.gov_nonce,
            &nullifiers,
        ))
    }

    // --- Internal Cryptographic Engines ---

    /// Native CAP-80 BN254 Groth16 verification:
    ///   vk_x = IC[0] + sum_i (pub_inputs[i] * IC[i+1])
    ///   e(-A, B) * e(alpha, beta) * e(vk_x, gamma) * e(C, delta) == 1
    fn verify_groth16(
        env: &Env,
        vk: &Groth16VerifyingKey,
        proof: &Groth16Proof,
        pub_inputs: &Vec<Bn254Fr>,
    ) -> bool {
        if vk.ic.len() != pub_inputs.len() + 1 {
            return false;
        }
        let bn254 = env.crypto().bn254();
        if !bn254.g1_is_on_curve(&proof.a) || !bn254.g1_is_on_curve(&proof.c) {
            return false;
        }

        // Compute vk_x using native g1_msm for efficiency
        let mut ic_points = Vec::new(env);
        for i in 0..pub_inputs.len() {
            ic_points.push_back(vk.ic.get_unchecked(i + 1));
        }
        let msm_acc = bn254.g1_msm(ic_points, pub_inputs.clone());
        let vk_x = bn254.g1_add(&vk.ic.get_unchecked(0), &msm_acc);

        let mut vp1 = Vec::new(env);
        vp1.push_back(-proof.a.clone());
        vp1.push_back(vk.alpha_g1.clone());
        vp1.push_back(vk_x);
        vp1.push_back(proof.c.clone());

        let mut vp2 = Vec::new(env);
        vp2.push_back(proof.b.clone());
        vp2.push_back(vk.beta_g2.clone());
        vp2.push_back(vk.gamma_g2.clone());
        vp2.push_back(vk.delta_g2.clone());

        bn254.pairing_check(vp1, vp2)
    }

    /// Native CAP-87 FIPS 204 ML-DSA-87 M-of-N guardian threshold verification.
    fn verify_pqc_multisig(
        env: &Env,
        program: &Program,
        message: &Bytes,
        approvals: &Vec<MlDsaApproval>,
    ) -> Result<u32, VaultError> {
        if approvals.len() < program.pqc_threshold {
            return Err(VaultError::InsufficientPqcApprovals);
        }
        let ctx = Bytes::from_slice(env, PQC_CONTEXT);
        let mut seen_mask: u64 = 0;
        let mut verified: u32 = 0;

        for approval in approvals.iter() {
            let idx = approval.signer_index;
            if idx >= program.pqc_signers.len() || idx >= 64 {
                return Err(VaultError::InvalidSignerIndex);
            }
            let bit = 1u64 << idx;
            if (seen_mask & bit) != 0 {
                return Err(VaultError::DuplicatePqcSigner);
            }
            seen_mask |= bit;

            let pk = program.pqc_signers.get_unchecked(idx);
            // Panics cleanly in Stellar Core host if ML-DSA-87 signature is invalid
            env.crypto()
                .ml_dsa_87_verify(&pk, message, &approval.signature, &ctx);
            verified += 1;
        }
        if verified < program.pqc_threshold {
            return Err(VaultError::InsufficientPqcApprovals);
        }
        Ok(verified)
    }

    fn compute_program_epoch_fr(
        env: &Env,
        program_id: u64,
        epoch: u64,
        denomination: i128,
    ) -> Bn254Fr {
        let mut buf = Bytes::from_slice(env, b"SR_EPOCH_V1");
        buf.extend_from_slice(&program_id.to_be_bytes());
        buf.extend_from_slice(&epoch.to_be_bytes());
        buf.extend_from_slice(&denomination.to_be_bytes());
        let hash = env.crypto().sha256(&buf);
        Bn254Fr::from_bytes(hash.into())
    }

    fn compute_recipient_fr(env: &Env, recipient: &Address) -> Bn254Fr {
        let mut buf = Bytes::from_slice(env, b"SR_RECIP_V1");
        buf.append(&recipient.to_string().to_bytes());
        let hash = env.crypto().sha256(&buf);
        Bn254Fr::from_bytes(hash.into())
    }

    fn build_pqc_prefix(env: &Env, tag: &[u8], program_id: u64, gov_nonce: u64) -> Bytes {
        let mut msg = Bytes::new(env);
        msg.extend_from_array(&env.ledger().network_id().to_array());
        msg.append(&env.current_contract_address().to_string().to_bytes());
        msg.extend_from_slice(tag);
        msg.extend_from_slice(&program_id.to_be_bytes());
        msg.extend_from_slice(&gov_nonce.to_be_bytes());
        msg
    }

    fn build_pqc_update_root_message(
        env: &Env,
        program_id: u64,
        gov_nonce: u64,
        new_root: &BytesN<32>,
        new_epoch: u64,
    ) -> Bytes {
        let mut msg = Self::build_pqc_prefix(env, b"UPDATE_ROOT", program_id, gov_nonce);
        msg.extend_from_array(&new_root.to_array());
        msg.extend_from_slice(&new_epoch.to_be_bytes());
        msg
    }

    fn build_pqc_pause_message(
        env: &Env,
        program_id: u64,
        gov_nonce: u64,
        paused: bool,
    ) -> Bytes {
        let mut msg = Self::build_pqc_prefix(env, b"SET_PAUSED", program_id, gov_nonce);
        msg.push_back(if paused { 1 } else { 0 });
        msg
    }

    fn build_pqc_revoke_message(
        env: &Env,
        program_id: u64,
        gov_nonce: u64,
        nullifiers: &Vec<BytesN<32>>,
    ) -> Bytes {
        let mut msg = Self::build_pqc_prefix(env, b"REVOKE_CARDS", program_id, gov_nonce);
        for nullifier in nullifiers.iter() {
            msg.extend_from_array(&nullifier.to_array());
        }
        msg
    }

    fn build_pqc_clawback_message(
        env: &Env,
        program_id: u64,
        gov_nonce: u64,
        to: &Address,
    ) -> Bytes {
        let mut msg = Self::build_pqc_prefix(env, b"CLAWBACK", program_id, gov_nonce);
        msg.append(&to.to_string().to_bytes());
        msg
    }

    fn ensure_initialized(env: &Env) -> Result<(), VaultError> {
        if !env.storage().instance().has(&DataKey::Admin) {
            return Err(VaultError::NotInitialized);
        }
        Ok(())
    }

    fn load_stats(env: &Env) -> GlobalStats {
        env.storage()
            .instance()
            .get(&DataKey::Stats)
            .expect("stats missing")
    }

    fn bump_pqc_stats(env: &Env) {
        let mut stats = Self::load_stats(env);
        stats.total_pqc_actions += 1;
        env.storage().instance().set(&DataKey::Stats, &stats);
    }
}

#[cfg(test)]
mod test;
