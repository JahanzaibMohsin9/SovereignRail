#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    token, Address, Bytes, BytesN, Env, IntoVal, MuxedAddress, String, Val, Vec, U256,
};

/// Domain separation context for CAP-87 FIPS 204 ML-DSA-87 treasury governance signatures.
const PQC_CONTEXT: &[u8] = b"SovereignRail-v1";
const BPS_DENOMINATOR: u32 = 10_000;
/// Most cards one guardian approval can cancel, so the call stays within ledger limits.
const MAX_CANCELLED_PER_CALL: u32 = 20;
/// Most donors one call can refund or list.
const MAX_DONORS_PER_CALL: u32 = 20;
/// Separate gifts kept for one donor. Gifts in a row count as one.
const MAX_GIFTS: u32 = 100;
/// Shops guardians can add to one program, so its list stays readable in one call.
const MAX_LOCAL_SHOPS: u32 = 50;
/// 16 keys and signatures take 116 KB of the 129 KB one transaction may hold.
const MAX_GUARDIANS: u32 = 16;
const MAX_SHOP_NAME: u32 = 64;
/// Till codes have six digits.
const TILL_CODES: u32 = 1_000_000;
const BILL_SECONDS: u64 = 600;
/// Long enough even if a ledger closed every second. The clock ends a bill, not this.
const BILL_LEDGERS: u32 = 600;

/// Ledgers in a day at five seconds each. Entries would otherwise be archived a
/// week after they are created, so each use keeps them for up to 45 days. That
/// covers a month of claims and two weeks of refunds. An archived entry is not
/// lost: the next transaction that needs it pays to bring it back.
const DAY: u32 = 17_280;
const KEEP_BELOW: u32 = 30 * DAY;
const KEEP_FOR: u32 = 45 * DAY;

/// Bitmask constants for programmable merchant spending categories.
pub const CAT_FOOD: u32 = 1 << 0;
pub const CAT_MEDICINE: u32 = 1 << 1;
pub const CAT_SHELTER: u32 = 1 << 2;
pub const CAT_EDUCATION: u32 = 1 << 3;
pub const CAT_CLOUD_SAAS: u32 = 1 << 4;
pub const CAT_TRAVEL: u32 = 1 << 5;
pub const CAT_WELLNESS: u32 = 1 << 6;
pub const CAT_GENERAL: u32 = 1 << 7;
const ALL_CATEGORIES: u32 = 0xff;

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
    NothingToRefund = 23,
    NonCanonicalNullifier = 24,
    CardCancelled = 25,
    InvalidCardList = 26,
    InvalidMerchant = 27,
    BillAlreadyPaid = 28,
    BillCodeTaken = 29,
    TooManyDonors = 30,
    TooManyGifts = 31,
    WrongGuardianKey = 32,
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
    /// The vault stores only a fingerprint of this key, and compares the two.
    pub public_key: BytesN<2592>,
    pub signature: BytesN<4627>,
}

/// Fingerprints of the guardians' keys are stored apart from these totals, which
/// every claim and payment rewrites. See `get_guardians`.
#[contracttype]
#[derive(Clone)]
pub struct Program {
    pub id: u64,
    pub name: String,
    pub mode: ProgramMode,
    pub token: Address,
    /// The account that created the program. Anyone can fund it.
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
    pub total_refunded: i128,
    pub donors_count: u32,
    /// Newest entry of the donor list. See `get_donors`.
    pub last_donor: Address,
    pub claims_count: u64,
    pub redemptions_count: u64,
    /// Cancellations across all rounds. A card cancelled in two rounds counts twice.
    pub cancelled_count: u64,
    pub paused: bool,
    pub pqc_threshold: u32,
    pub guardians_count: u32,
    pub gov_nonce: u64,
}

/// Money given to a program. `before` is what the pool had received until then,
/// so all gifts divide the pool into intervals that never overlap.
#[contracttype]
#[derive(Clone)]
struct Gift {
    amount: i128,
    before: i128,
}

#[contracttype]
#[derive(Clone)]
struct Donor {
    gifts: Vec<Gift>,
    refunded: i128,
    since: u64,
    previous: Address,
}

/// What one donor gave a program and gets back.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DonorShare {
    pub donor: Address,
    pub given: i128,
    /// The part that would be returned if claims closed now.
    pub share: i128,
    pub refunded: i128,
    pub since: u64,
}

#[contracttype]
#[derive(Clone)]
pub struct Merchant {
    pub address: Address,
    pub name: String,
    pub category: u32,
    pub verified: bool,
}

#[contracttype]
#[derive(Clone)]
struct ShopTotal {
    settled: i128,
    payments: u64,
}

/// A shop as one program sees it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Shop {
    pub address: Address,
    pub name: String,
    pub category: u32,
    pub active: bool,
    /// Added or changed by this program's guardians.
    pub local: bool,
    /// Paid by this program only, so amounts share one asset.
    pub settled: i128,
    pub payments: u64,
}

/// A payment request that a customer can look up with a six-digit till code.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Bill {
    pub till: Address,
    pub merchant: Address,
    pub amount: i128,
    pub reference: u64,
    pub expires_at: u64,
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
    Guardians(u64),
    Donor(u64, Address),
    /// Default shops, open to every program that covers their category.
    Merchant(Address),
    Merchants,
    /// Shops added, changed or stopped by one program's guardians.
    LocalMerchant(u64, Address),
    LocalMerchants(u64),
    ShopTotal(u64, Address),
    Voucher(u64, Address),
    Nullifier(u64, BytesN<32>),
    Cancelled(u64, BytesN<32>),
    // Temporary entries.
    Bill(u64, u32),
    PaidBill(u64, Address, u64),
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
pub struct DonorRefundedEvent {
    #[topic]
    pub program_id: u64,
    pub donor: Address,
    pub amount: i128,
    pub timestamp: u64,
}

/// `program_id` is 0 for a default shop.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MerchantRegisteredEvent {
    #[topic]
    pub program_id: u64,
    #[topic]
    pub merchant: Address,
    pub name: String,
    pub category: u32,
    pub active: bool,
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
    /// The shop's random bill number, or 0.
    pub reference: u64,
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
    pub fn initialize(env: Env, admin: Address, vk: Groth16VerifyingKey) -> Result<(), VaultError> {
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
        Self::keep_vault(&env);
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
        let guardians_count = pqc_signers.len();
        if guardians_count > MAX_GUARDIANS
            || pqc_threshold == 0
            || pqc_threshold > guardians_count
            // One key listed twice would let one guardian approve alone.
            || pqc_signers
                .iter()
                .enumerate()
                .any(|(i, key)| pqc_signers.first_index_of(key) != Some(i as u32))
        {
            return Err(VaultError::InvalidPqcConfig);
        }
        // Three keys take 7.9 KB, which was most of what a program paid to store.
        let mut fingerprints = Vec::new(&env);
        for key in pqc_signers.iter() {
            fingerprints.push_back(Self::fingerprint(&env, &key));
        }
        let now = env.ledger().timestamp();
        if expires_at <= now {
            return Err(VaultError::ProgramExpired);
        }
        // Events use program 0 for default shops.
        if program_id == 0
            || env
                .storage()
                .persistent()
                .has(&DataKey::Program(program_id))
        {
            return Err(VaultError::ProgramAlreadyExists);
        }

        let program = Program {
            id: program_id,
            name,
            mode,
            token,
            last_donor: donor.clone(),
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
            total_refunded: 0,
            donors_count: 0,
            claims_count: 0,
            redemptions_count: 0,
            cancelled_count: 0,
            paused: false,
            pqc_threshold,
            guardians_count,
            gov_nonce: 0,
        };
        Self::keep(&env, &DataKey::Guardians(program_id), &fingerprints);
        Self::keep(&env, &DataKey::Program(program_id), &program);
        Self::update_stats(&env, |stats| stats.programs_count += 1);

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

    /// CAP-84 Muxed Contract Address (W...) funding entrypoint, open to any donor.
    /// Explicitly extracts the 64-bit program sub-ID from `target: MuxedAddress`, verifies
    /// `target.address() == current_contract_address()`, pulls SAC tokens, and credits the program vault.
    /// Each payment is recorded, so its donor can get an exact share back after expiry.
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

        let mut program = Self::get_program(env.clone(), program_id)?;
        let now = env.ledger().timestamp();
        // Refund shares are fixed at expiry, and nobody could claim late money.
        if now >= program.expires_at {
            return Err(VaultError::ProgramExpired);
        }

        token::Client::new(&env, &program.token).transfer(&donor, &self_addr, &amount);

        // Keys that name the donor, and not a position in a list, let many donors
        // fund one program in the same ledger.
        let key = DataKey::Donor(program_id, donor.clone());
        let known: Option<Donor> = env.storage().persistent().get(&key);
        let mut entry = known.unwrap_or_else(|| {
            let first = program.donors_count == 0;
            program.donors_count += 1;
            Donor {
                gifts: Vec::new(&env),
                refunded: 0,
                since: now,
                // The oldest donor points to itself, which ends the list.
                previous: if first {
                    donor.clone()
                } else {
                    core::mem::replace(&mut program.last_donor, donor.clone())
                },
            }
        });
        if program.donors_count == 1 {
            program.last_donor = donor.clone();
        }
        let before = program.total_funded;
        program.total_funded = before
            .checked_add(amount)
            .ok_or(VaultError::InvalidAmount)?;
        match entry.gifts.last() {
            Some(mut last) if last.before + last.amount == before => {
                last.amount += amount;
                entry.gifts.set(entry.gifts.len() - 1, last);
            }
            _ if entry.gifts.len() >= MAX_GIFTS => return Err(VaultError::TooManyGifts),
            _ => entry.gifts.push_back(Gift { amount, before }),
        }
        Self::keep(&env, &key, &entry);
        Self::keep(&env, &DataKey::Program(program_id), &program);
        Self::update_stats(&env, |stats| stats.total_funded += amount);

        ProgramFundedMuxedEvent {
            program_id,
            donor,
            amount,
            total_funded: program.total_funded,
            timestamp: now,
        }
        .publish(&env);

        Ok(program.total_funded)
    }

    /// Return unclaimed money after expiry, each donor an exact share.
    ///
    /// Anyone may call this, because money can only go back to the donors who sent it.
    /// Donors already refunded are skipped. So is a donor whose account cannot receive
    /// the asset, who can be tried again later.
    pub fn refund_expired(
        env: Env,
        program_id: u64,
        donors: Vec<Address>,
    ) -> Result<i128, VaultError> {
        let mut program = Self::get_program(env.clone(), program_id)?;
        let now = env.ledger().timestamp();
        if now < program.expires_at {
            return Err(VaultError::ProgramNotExpired);
        }
        if donors.len() > MAX_DONORS_PER_CALL {
            return Err(VaultError::TooManyDonors);
        }
        let token = token::Client::new(&env, &program.token);
        let vault = env.current_contract_address();
        let mut returned = 0i128;
        for donor in donors {
            let key = DataKey::Donor(program_id, donor.clone());
            let Some(mut entry) = env.storage().persistent().get::<_, Donor>(&key) else {
                continue;
            };
            let amount = Self::refund_share(&env, &program, &entry);
            if amount == 0
                || entry.refunded > 0
                || token.try_transfer(&vault, &donor, &amount) != Ok(Ok(()))
            {
                continue;
            }
            entry.refunded = amount;
            Self::keep(&env, &key, &entry);
            returned += amount;
            DonorRefundedEvent {
                program_id,
                donor,
                amount,
                timestamp: now,
            }
            .publish(&env);
        }
        if returned == 0 {
            return Err(VaultError::NothingToRefund);
        }
        program.total_refunded += returned;
        Self::keep(&env, &DataKey::Program(program_id), &program);
        Ok(returned)
    }

    /// Register a default shop with a spending category bitmask.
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
        Self::check_merchant(&env, &merchant_addr, &name, category)?;
        let merchant = Merchant {
            address: merchant_addr,
            name,
            category,
            verified: true,
        };
        let key = DataKey::Merchant(merchant.address.clone());
        Self::save_merchant(&env, 0, &key, &DataKey::Merchants, merchant);
        Ok(())
    }

    /// CAP-87 Post-Quantum M-of-N ML-DSA-87 Governance: add a local shop to one program,
    /// rename it, or stop paying it with `active: false`. This also works on a default shop
    /// and changes it for this program only.
    pub fn pqc_set_merchant(
        env: Env,
        program_id: u64,
        merchant_addr: Address,
        name: String,
        category: u32,
        active: bool,
        approvals: Vec<MlDsaApproval>,
    ) -> Result<u64, VaultError> {
        let mut program = Self::get_program(env.clone(), program_id)?;
        Self::check_merchant(&env, &merchant_addr, &name, category)?;
        if category & program.allowed_categories == 0 {
            return Err(VaultError::CategoryNotAllowed);
        }
        let list = DataKey::LocalMerchants(program_id);
        let key = DataKey::LocalMerchant(program_id, merchant_addr.clone());
        if !env.storage().persistent().has(&key)
            && Self::addresses(&env, &list).len() >= MAX_LOCAL_SHOPS
        {
            return Err(VaultError::InvalidMerchant);
        }
        let payload = Self::merchant_payload(&env, &merchant_addr, &name, category, active);
        let action = if active {
            "SET_MERCHANT"
        } else {
            "STOP_MERCHANT"
        };
        Self::govern(
            &env,
            &mut program,
            b"SET_MERCHANT",
            &payload,
            action,
            &approvals,
        )?;
        let merchant = Merchant {
            address: merchant_addr,
            name,
            category,
            verified: active,
        };
        Self::save_merchant(&env, program_id, &key, &list, merchant);
        Ok(program.gov_nonce)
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
        let mut program = Self::get_program(env.clone(), program_id)?;

        if program.paused {
            return Err(VaultError::ProgramPaused);
        }
        let now = env.ledger().timestamp();
        if now >= program.expires_at {
            return Err(VaultError::ProgramExpired);
        }
        if program.total_funded - program.total_claimed < program.denomination {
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
        Self::keep(&env, &null_key, &true);

        let v_key = DataKey::Voucher(program_id, recipient.clone());
        let new_bal = Self::get_voucher_balance(env.clone(), program_id, recipient.clone())
            .checked_add(program.denomination)
            .ok_or(VaultError::InvalidAmount)?;
        Self::keep(&env, &v_key, &new_bal);

        program.total_claimed += program.denomination;
        program.claims_count += 1;
        Self::keep(&env, &DataKey::Program(program_id), &program);
        Self::update_stats(&env, |stats| {
            stats.total_claimed += program.denomination;
            stats.total_zk_claims += 1;
        });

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
    ///
    /// `reference` names the shop's bill, so its till can recognize the payment. A bill
    /// is accepted once a day at most, which stops a customer paying it twice. Use 0 for none.
    pub fn redeem_voucher(
        env: Env,
        program_id: u64,
        owner: Address,
        merchant_addr: Address,
        amount: i128,
        reference: u64,
    ) -> Result<i128, VaultError> {
        Self::ensure_initialized(&env)?;
        if amount <= 0 {
            return Err(VaultError::InvalidAmount);
        }
        owner.require_auth();

        let mut program = Self::get_program(env.clone(), program_id)?;
        if program.paused {
            return Err(VaultError::ProgramPaused);
        }
        let merchant = Self::payable_merchant(&env, &program, &merchant_addr)?;

        if reference != 0 {
            let bill = DataKey::PaidBill(program_id, merchant_addr.clone(), reference);
            if env.storage().temporary().has(&bill) {
                return Err(VaultError::BillAlreadyPaid);
            }
            env.storage().temporary().set(&bill, &amount);
            env.storage().temporary().extend_ttl(&bill, DAY, DAY);
        }

        let v_key = DataKey::Voucher(program_id, owner.clone());
        let cur_bal = Self::get_voucher_balance(env.clone(), program_id, owner);
        if cur_bal < amount {
            return Err(VaultError::InsufficientVoucherBalance);
        }
        let rem_bal = cur_bal - amount;
        Self::keep(&env, &v_key, &rem_bal);

        // Settle real SAC tokens directly to merchant
        token::Client::new(&env, &program.token).transfer(
            &env.current_contract_address(),
            &merchant_addr,
            &amount,
        );

        let t_key = DataKey::ShopTotal(program_id, merchant_addr.clone());
        let mut total = Self::shop_total(&env, &t_key);
        total.settled += amount;
        total.payments += 1;
        Self::keep(&env, &t_key, &total);

        program.total_redeemed += amount;
        program.redemptions_count += 1;
        Self::keep(&env, &DataKey::Program(program_id), &program);
        Self::update_stats(&env, |stats| stats.total_redeemed += amount);

        VoucherRedeemedEvent {
            program_id,
            merchant: merchant_addr,
            category: merchant.category,
            amount,
            reference,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);

        Ok(rem_bal)
    }

    /// Post a payment request for ten minutes, so a customer can type a six-digit code
    /// instead of scanning. `till` pays the fee and is the only one who can replace it.
    /// Nothing secret is stored, and a payment can only reach a shop the program covers.
    pub fn open_bill(
        env: Env,
        till: Address,
        program_id: u64,
        merchant_addr: Address,
        amount: i128,
        code: u32,
        reference: u64,
    ) -> Result<Bill, VaultError> {
        till.require_auth();
        if amount <= 0 || code >= TILL_CODES || reference == 0 {
            return Err(VaultError::InvalidAmount);
        }
        let program = Self::get_program(env.clone(), program_id)?;
        if program.paused {
            return Err(VaultError::ProgramPaused);
        }
        Self::payable_merchant(&env, &program, &merchant_addr)?;
        if Self::get_bill(env.clone(), program_id, code).is_some_and(|b| b.till != till) {
            return Err(VaultError::BillCodeTaken);
        }
        let bill = Bill {
            till,
            merchant: merchant_addr,
            amount,
            reference,
            expires_at: env.ledger().timestamp() + BILL_SECONDS,
        };
        let key = DataKey::Bill(program_id, code);
        env.storage().temporary().set(&key, &bill);
        env.storage()
            .temporary()
            .extend_ttl(&key, BILL_LEDGERS, BILL_LEDGERS);
        Ok(bill)
    }

    /// CAP-87 Post-Quantum M-of-N ML-DSA-87 Governance: Update eligibility Merkle root & advance epoch.
    pub fn pqc_update_root(
        env: Env,
        program_id: u64,
        new_root: BytesN<32>,
        new_epoch: u64,
        approvals: Vec<MlDsaApproval>,
    ) -> Result<u64, VaultError> {
        let mut program = Self::get_program(env.clone(), program_id)?;
        if new_epoch <= program.epoch {
            return Err(VaultError::InvalidEpochProgression);
        }
        let payload = Self::root_payload(&env, &new_root, new_epoch);
        program.merkle_root = new_root;
        program.epoch = new_epoch;
        Self::govern(
            &env,
            &mut program,
            b"UPDATE_ROOT",
            &payload,
            "UPDATE_ROOT",
            &approvals,
        )
    }

    /// CAP-87 Post-Quantum M-of-N ML-DSA-87 Governance: Emergency Pause / Unpause.
    /// Refunds after expiry stay open, so a pause cannot hold donors' money.
    pub fn pqc_set_paused(
        env: Env,
        program_id: u64,
        paused: bool,
        approvals: Vec<MlDsaApproval>,
    ) -> Result<u64, VaultError> {
        let mut program = Self::get_program(env.clone(), program_id)?;
        program.paused = paused;
        let payload = Bytes::from_array(&env, &[u8::from(paused)]);
        let action = if paused { "PAUSE" } else { "UNPAUSE" };
        Self::govern(
            &env,
            &mut program,
            b"SET_PAUSED",
            &payload,
            action,
            &approvals,
        )
    }

    /// CAP-87 Post-Quantum M-of-N ML-DSA-87 Governance: end claims now instead of at expiry.
    /// Unclaimed money can then be returned with `refund_expired`, only ever to its donors.
    /// Claimed vouchers stay spendable.
    pub fn pqc_close_program(
        env: Env,
        program_id: u64,
        approvals: Vec<MlDsaApproval>,
    ) -> Result<u64, VaultError> {
        let mut program = Self::get_program(env.clone(), program_id)?;
        let now = env.ledger().timestamp();
        if now >= program.expires_at {
            return Err(VaultError::ProgramExpired);
        }
        program.expires_at = now;
        let payload = Bytes::new(&env);
        Self::govern(
            &env,
            &mut program,
            b"CLOSE_PROGRAM",
            &payload,
            "CLOSE_PROGRAM",
            &approvals,
        )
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
        let mut program = Self::get_program(env.clone(), program_id)?;
        if nullifiers.is_empty() || nullifiers.len() > MAX_CANCELLED_PER_CALL {
            return Err(VaultError::InvalidCardList);
        }
        let payload = Self::cards_payload(&env, &nullifiers);
        program.cancelled_count += u64::from(nullifiers.len());
        Self::govern(
            &env,
            &mut program,
            b"REVOKE_CARDS",
            &payload,
            "REVOKE_CARDS",
            &approvals,
        )?;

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
            Self::keep(&env, &cancelled, &true);
        }
        Ok(program.gov_nonce)
    }

    // --- Read-Only Views & CAP-82 Checked 256-Bit Analytics ---

    pub fn get_program(env: Env, program_id: u64) -> Result<Program, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Program(program_id))
            .ok_or(VaultError::ProgramNotFound)
    }

    /// SHA-256 fingerprints of the ML-DSA-87 public keys that can approve this
    /// program's actions.
    pub fn get_guardians(env: Env, program_id: u64) -> Result<Vec<BytesN<32>>, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Guardians(program_id))
            .ok_or(VaultError::ProgramNotFound)
    }

    /// Donors, newest first. Pass the last one received as `after` to get the next page.
    pub fn get_donors(
        env: Env,
        program_id: u64,
        after: Option<Address>,
        count: u32,
    ) -> Result<Vec<DonorShare>, VaultError> {
        let program = Self::get_program(env.clone(), program_id)?;
        let mut found = Vec::new(&env);
        let mut next = match after {
            Some(donor) => Self::donor_before(&env, program_id, &donor),
            None if program.donors_count == 0 => None,
            None => Some(program.last_donor.clone()),
        };
        while let Some(donor) = next.filter(|_| found.len() < count.min(MAX_DONORS_PER_CALL)) {
            next = Self::donor_before(&env, program_id, &donor);
            found.push_back(Self::donor_share(&env, &program, donor)?);
        }
        Ok(found)
    }

    pub fn get_donor(env: Env, program_id: u64, donor: Address) -> Result<DonorShare, VaultError> {
        let program = Self::get_program(env.clone(), program_id)?;
        Self::donor_share(&env, &program, donor)
    }

    /// Every shop this program can pay or has stopped, with what it paid each one.
    pub fn get_shops(env: Env, program_id: u64) -> Result<Vec<Shop>, VaultError> {
        let program = Self::get_program(env.clone(), program_id)?;
        let mut addresses = Self::addresses(&env, &DataKey::Merchants);
        for address in Self::addresses(&env, &DataKey::LocalMerchants(program_id)) {
            if !addresses.contains(&address) {
                addresses.push_back(address);
            }
        }
        let mut shops = Vec::new(&env);
        for address in addresses {
            let (merchant, local) = Self::merchant_for(&env, program_id, &address)?;
            if merchant.category & program.allowed_categories == 0 {
                continue;
            }
            let total = Self::shop_total(&env, &DataKey::ShopTotal(program_id, address.clone()));
            shops.push_back(Shop {
                address,
                name: merchant.name,
                category: merchant.category,
                active: merchant.verified,
                local,
                settled: total.settled,
                payments: total.payments,
            });
        }
        Ok(shops)
    }

    pub fn get_merchant(env: Env, merchant_addr: Address) -> Result<Merchant, VaultError> {
        env.storage()
            .persistent()
            .get(&DataKey::Merchant(merchant_addr))
            .ok_or(VaultError::MerchantNotRegistered)
    }

    /// The open payment request behind a till code.
    pub fn get_bill(env: Env, program_id: u64, code: u32) -> Option<Bill> {
        env.storage()
            .temporary()
            .get(&DataKey::Bill(program_id, code))
            .filter(|bill: &Bill| env.ledger().timestamp() < bill.expires_at)
    }

    /// What was paid for a bill in the last day, or 0.
    pub fn get_bill_payment(env: Env, program_id: u64, merchant: Address, reference: u64) -> i128 {
        env.storage()
            .temporary()
            .get(&DataKey::PaidBill(program_id, merchant, reference))
            .unwrap_or(0)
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
        let scale = i128::from(BPS_DENOMINATOR);
        let bps = |part| Self::mul_div(&env, part, scale, p.total_funded) as u32;
        Ok((bps(p.total_claimed), bps(p.total_redeemed)))
    }

    // Views of the exact ML-DSA-87 message bytes, for off-chain guardian signing.

    pub fn preview_pqc_update_root_msg(
        env: Env,
        program_id: u64,
        new_root: BytesN<32>,
        new_epoch: u64,
    ) -> Result<Bytes, VaultError> {
        let payload = Self::root_payload(&env, &new_root, new_epoch);
        Self::preview(&env, program_id, b"UPDATE_ROOT", &payload)
    }

    pub fn preview_pqc_pause_msg(
        env: Env,
        program_id: u64,
        paused: bool,
    ) -> Result<Bytes, VaultError> {
        let payload = Bytes::from_array(&env, &[u8::from(paused)]);
        Self::preview(&env, program_id, b"SET_PAUSED", &payload)
    }

    pub fn preview_pqc_close_msg(env: Env, program_id: u64) -> Result<Bytes, VaultError> {
        Self::preview(&env, program_id, b"CLOSE_PROGRAM", &Bytes::new(&env))
    }

    pub fn preview_pqc_revoke_msg(
        env: Env,
        program_id: u64,
        nullifiers: Vec<BytesN<32>>,
    ) -> Result<Bytes, VaultError> {
        let payload = Self::cards_payload(&env, &nullifiers);
        Self::preview(&env, program_id, b"REVOKE_CARDS", &payload)
    }

    pub fn preview_pqc_merchant_msg(
        env: Env,
        program_id: u64,
        merchant_addr: Address,
        name: String,
        category: u32,
        active: bool,
    ) -> Result<Bytes, VaultError> {
        let payload = Self::merchant_payload(&env, &merchant_addr, &name, category, active);
        Self::preview(&env, program_id, b"SET_MERCHANT", &payload)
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
        let signers = Self::get_guardians(env.clone(), program.id)?;
        let ctx = Bytes::from_slice(env, PQC_CONTEXT);
        let mut seen_mask: u64 = 0;
        let mut verified: u32 = 0;

        for approval in approvals.iter() {
            let idx = approval.signer_index;
            if idx >= signers.len() || idx >= 64 {
                return Err(VaultError::InvalidSignerIndex);
            }
            let bit = 1u64 << idx;
            if (seen_mask & bit) != 0 {
                return Err(VaultError::DuplicatePqcSigner);
            }
            seen_mask |= bit;

            let key = &approval.public_key;
            if Self::fingerprint(env, key) != signers.get_unchecked(idx) {
                return Err(VaultError::WrongGuardianKey);
            }
            // Panics cleanly in Stellar Core host if ML-DSA-87 signature is invalid
            env.crypto()
                .ml_dsa_87_verify(key, message, &approval.signature, &ctx);
            verified += 1;
        }
        if verified < program.pqc_threshold {
            return Err(VaultError::InsufficientPqcApprovals);
        }
        Ok(verified)
    }

    fn fingerprint(env: &Env, key: &BytesN<2592>) -> BytesN<32> {
        env.crypto().sha256(key.as_ref()).into()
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

    // --- Guardian Messages: network, vault, action, program, nonce, then the payload ---

    fn build_pqc_message(env: &Env, program: &Program, tag: &[u8], payload: &Bytes) -> Bytes {
        let mut msg = Bytes::new(env);
        msg.extend_from_array(&env.ledger().network_id().to_array());
        msg.append(&env.current_contract_address().to_string().to_bytes());
        msg.extend_from_slice(tag);
        msg.extend_from_slice(&program.id.to_be_bytes());
        msg.extend_from_slice(&program.gov_nonce.to_be_bytes());
        msg.append(payload);
        msg
    }

    fn root_payload(env: &Env, new_root: &BytesN<32>, new_epoch: u64) -> Bytes {
        let mut payload = Bytes::from_array(env, &new_root.to_array());
        payload.extend_from_slice(&new_epoch.to_be_bytes());
        payload
    }

    fn cards_payload(env: &Env, nullifiers: &Vec<BytesN<32>>) -> Bytes {
        let mut payload = Bytes::new(env);
        for nullifier in nullifiers.iter() {
            payload.extend_from_array(&nullifier.to_array());
        }
        payload
    }

    /// The name comes last, because only it varies in length.
    fn merchant_payload(
        env: &Env,
        address: &Address,
        name: &String,
        category: u32,
        active: bool,
    ) -> Bytes {
        let mut payload = Bytes::new(env);
        payload.append(&address.to_string().to_bytes());
        payload.extend_from_slice(&category.to_be_bytes());
        payload.push_back(u8::from(active));
        payload.append(&name.to_bytes());
        payload
    }

    fn preview(
        env: &Env,
        program_id: u64,
        tag: &[u8],
        payload: &Bytes,
    ) -> Result<Bytes, VaultError> {
        let program = Self::get_program(env.clone(), program_id)?;
        Ok(Self::build_pqc_message(env, &program, tag, payload))
    }

    /// Check the guardians' signatures over this action, use up the nonce, and save
    /// the changed program.
    fn govern(
        env: &Env,
        program: &mut Program,
        tag: &[u8],
        payload: &Bytes,
        action: &str,
        approvals: &Vec<MlDsaApproval>,
    ) -> Result<u64, VaultError> {
        let msg = Self::build_pqc_message(env, program, tag, payload);
        let verified = Self::verify_pqc_multisig(env, program, &msg, approvals)?;
        program.gov_nonce += 1;
        Self::keep(env, &DataKey::Program(program.id), program);
        Self::update_stats(env, |stats| stats.total_pqc_actions += 1);
        PqcGovernanceEvent {
            program_id: program.id,
            action: String::from_str(env, action),
            gov_nonce: program.gov_nonce,
            approvals_verified: verified,
            timestamp: env.ledger().timestamp(),
        }
        .publish(env);
        Ok(program.gov_nonce)
    }

    // --- Shops ---

    fn check_merchant(
        env: &Env,
        address: &Address,
        name: &String,
        category: u32,
    ) -> Result<(), VaultError> {
        // The vault holds every pool, so it must never pay itself.
        if *address == env.current_contract_address()
            || name.is_empty()
            || name.len() > MAX_SHOP_NAME
            || category == 0
            || category & !ALL_CATEGORIES != 0
        {
            return Err(VaultError::InvalidMerchant);
        }
        Ok(())
    }

    fn save_merchant(
        env: &Env,
        program_id: u64,
        key: &DataKey,
        list_key: &DataKey,
        merchant: Merchant,
    ) {
        if !env.storage().persistent().has(key) {
            let mut list = Self::addresses(env, list_key);
            list.push_back(merchant.address.clone());
            Self::keep(env, list_key, &list);
            Self::update_stats(env, |stats| stats.merchants_count += 1);
        }
        Self::keep(env, key, &merchant);
        MerchantRegisteredEvent {
            program_id,
            merchant: merchant.address,
            name: merchant.name,
            category: merchant.category,
            active: merchant.verified,
            timestamp: env.ledger().timestamp(),
        }
        .publish(env);
    }

    fn addresses(env: &Env, key: &DataKey) -> Vec<Address> {
        env.storage()
            .persistent()
            .get(key)
            .unwrap_or_else(|| Vec::new(env))
    }

    /// The guardians' own entry for a shop wins over the default one.
    fn merchant_for(
        env: &Env,
        program_id: u64,
        address: &Address,
    ) -> Result<(Merchant, bool), VaultError> {
        let local = DataKey::LocalMerchant(program_id, address.clone());
        if let Some(merchant) = env.storage().persistent().get(&local) {
            return Ok((merchant, true));
        }
        Self::get_merchant(env.clone(), address.clone()).map(|merchant| (merchant, false))
    }

    fn payable_merchant(
        env: &Env,
        program: &Program,
        address: &Address,
    ) -> Result<Merchant, VaultError> {
        let (merchant, _) = Self::merchant_for(env, program.id, address)?;
        if !merchant.verified {
            return Err(VaultError::MerchantNotRegistered);
        }
        if merchant.category & program.allowed_categories == 0 {
            return Err(VaultError::CategoryNotAllowed);
        }
        Ok(merchant)
    }

    fn shop_total(env: &Env, key: &DataKey) -> ShopTotal {
        env.storage().persistent().get(key).unwrap_or(ShopTotal {
            settled: 0,
            payments: 0,
        })
    }

    // --- Refunds ---

    fn donor_before(env: &Env, program_id: u64, donor: &Address) -> Option<Address> {
        let key = DataKey::Donor(program_id, donor.clone());
        let entry: Donor = env.storage().persistent().get(&key)?;
        Some(entry.previous).filter(|previous| previous != donor)
    }

    fn donor_share(env: &Env, program: &Program, donor: Address) -> Result<DonorShare, VaultError> {
        let entry: Donor = env
            .storage()
            .persistent()
            .get(&DataKey::Donor(program.id, donor.clone()))
            .ok_or(VaultError::NothingToRefund)?;
        Ok(DonorShare {
            donor,
            given: entry.gifts.iter().map(|gift| gift.amount).sum(),
            share: Self::refund_share(env, program, &entry),
            refunded: entry.refunded,
            since: entry.since,
        })
    }

    /// A donor's part of the unclaimed money.
    ///
    /// Rounding each share down would strand a few units. Instead both ends of each
    /// gift's interval are scaled and rounded. Neighbours share an end, so all shares
    /// add up to exactly the unclaimed total, each gift within one unit of its ratio.
    fn refund_share(env: &Env, program: &Program, donor: &Donor) -> i128 {
        let unclaimed = program.total_funded - program.total_claimed;
        let scaled = |point| Self::mul_div(env, unclaimed, point, program.total_funded);
        let share = |gift: Gift| scaled(gift.before + gift.amount) - scaled(gift.before);
        donor.gifts.iter().map(share).sum()
    }

    /// `a * b / c` in CAP-82 checked 256-bit arithmetic, rounded down.
    fn mul_div(env: &Env, a: i128, b: i128, c: i128) -> i128 {
        let wide = |n: i128| U256::from_u128(env, n as u128);
        wide(a)
            .checked_mul(&wide(b))
            .and_then(|product| product.checked_div(&wide(c)))
            .and_then(|quotient| quotient.to_u128())
            .and_then(|value| i128::try_from(value).ok())
            .expect("256-bit arithmetic")
    }

    // --- Storage ---

    /// Save an entry and keep it from being archived.
    fn keep<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, value: &V) {
        let store = env.storage().persistent();
        store.set(key, value);
        store.extend_ttl(key, KEEP_BELOW, KEEP_FOR);
    }

    /// Keep the vault's own entry. Its 43 KB of code is left out, so that no
    /// household or shop ever pays to store it. Anyone can extend that separately.
    fn keep_vault(env: &Env) {
        env.deployer().extend_ttl_for_contract_instance(
            env.current_contract_address(),
            KEEP_BELOW,
            KEEP_FOR,
        );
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

    fn update_stats(env: &Env, change: impl FnOnce(&mut GlobalStats)) {
        let mut stats = Self::load_stats(env);
        change(&mut stats);
        env.storage().instance().set(&DataKey::Stats, &stats);
        Self::keep_vault(env);
    }
}

#[cfg(test)]
mod test;
