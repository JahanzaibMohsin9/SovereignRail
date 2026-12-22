#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Address, Bytes, BytesN, Env, Symbol, TryFromVal, Val, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum AccountError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    InvalidSignature = 3,
    SessionExpired = 4,
    SessionLimitExceeded = 5,
    SessionRevoked = 6,
    SessionMerchantNotAllowed = 7,
    SessionAmountExceeded = 8,
    InvalidPolicy = 9,
}

#[contracttype]
#[derive(Clone)]
pub struct SessionKeyPolicy {
    pub pubkey: BytesN<32>,
    /// The only program and shop this key can pay.
    pub program_id: u64,
    pub merchant: Address,
    /// Total this key may spend, in the token's smallest unit.
    pub max_amount: i128,
    pub spent: i128,
    pub max_uses: u32,
    pub used_count: u32,
    pub expires_at: u64,
    pub active: bool,
}

/// Auth payload passed to `__check_auth` for either:
/// - Passkey (secp256r1 / WebAuthn biometric signature), OR
/// - Delegated bounded Ed25519 session key (CAP-71-01/02 scoped voucher spending).
#[contracttype]
#[derive(Clone)]
pub enum AccountSignature {
    WebAuthn(Bytes, Bytes, BytesN<64>),
    Device(BytesN<64>),
    DelegatedSession(BytesN<32>, BytesN<64>),
}

#[contracttype]
#[derive(Clone)]
enum AccountKey {
    PasskeyPubkey,
    Vault,
    Origin,
    RpHash,
    Session(BytesN<32>),
}

/// CAP-71-01 / WebAuthn secp256r1 Smart Account for zero-seed-phrase SovereignRail beneficiaries & employees.
#[contract]
pub struct PasskeyAccount;

#[contractimpl]
impl PasskeyAccount {
    /// An empty origin selects a browser-generated device key. WebAuthn
    /// accounts have no raw-signature fallback.
    pub fn __constructor(
        env: Env,
        passkey_pubkey: BytesN<65>,
        vault: Address,
        origin: Bytes,
        rp_hash: BytesN<32>,
    ) {
        assert!(passkey_pubkey.get(0) == Some(4) && origin.len() <= 255);
        let store = env.storage().instance();
        store.set(&AccountKey::PasskeyPubkey, &passkey_pubkey);
        store.set(&AccountKey::Vault, &vault);
        store.set(&AccountKey::Origin, &origin);
        store.set(&AccountKey::RpHash, &rp_hash);
    }

    /// Delegate a bounded session key, for example to a relative who shops for the household.
    /// It can only redeem one program's voucher at one shop, within a purchase count, a total
    /// amount and a deadline. Requires authorization from this account's own key or passkey.
    pub fn grant_session_key(
        env: Env,
        session_pubkey: BytesN<32>,
        program_id: u64,
        merchant: Address,
        max_amount: i128,
        max_uses: u32,
        expires_at: u64,
    ) -> Result<(), AccountError> {
        if !env.storage().instance().has(&AccountKey::PasskeyPubkey) {
            return Err(AccountError::NotInitialized);
        }
        env.current_contract_address().require_auth();
        if max_amount <= 0 || max_uses == 0 || expires_at <= env.ledger().timestamp() {
            return Err(AccountError::InvalidPolicy);
        }

        let policy = SessionKeyPolicy {
            pubkey: session_pubkey.clone(),
            program_id,
            merchant,
            max_amount,
            spent: 0,
            max_uses,
            used_count: 0,
            expires_at,
            active: true,
        };
        env.storage()
            .persistent()
            .set(&AccountKey::Session(session_pubkey), &policy);
        Ok(())
    }

    /// Immediately revoke a delegated session key.
    pub fn revoke_session_key(env: Env, session_pubkey: BytesN<32>) -> Result<(), AccountError> {
        env.current_contract_address().require_auth();
        let key = AccountKey::Session(session_pubkey);
        if let Some(mut policy) = env.storage().persistent().get::<_, SessionKeyPolicy>(&key) {
            policy.active = false;
            env.storage().persistent().set(&key, &policy);
        }
        Ok(())
    }

    pub fn get_passkey(env: Env) -> Result<BytesN<65>, AccountError> {
        env.storage()
            .instance()
            .get(&AccountKey::PasskeyPubkey)
            .ok_or(AccountError::NotInitialized)
    }

    pub fn get_session(env: Env, session_pubkey: BytesN<32>) -> Option<SessionKeyPolicy> {
        env.storage()
            .persistent()
            .get(&AccountKey::Session(session_pubkey))
    }
}

#[contractimpl]
impl CustomAccountInterface for PasskeyAccount {
    type Signature = AccountSignature;
    type Error = AccountError;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signatures: AccountSignature,
        contexts: Vec<Context>,
    ) -> Result<(), AccountError> {
        let store = env.storage().instance();
        let origin: Bytes = store
            .get(&AccountKey::Origin)
            .ok_or(AccountError::NotInitialized)?;
        let pk = Self::get_passkey(env.clone())?;
        match signatures {
            AccountSignature::Device(sig) if origin.is_empty() => {
                env.crypto().secp256r1_verify(&pk, &signature_payload, &sig);
                Ok(())
            }
            AccountSignature::WebAuthn(mut auth, client, sig) if !origin.is_empty() => {
                let rp: BytesN<32> = store.get(&AccountKey::RpHash).unwrap();
                if auth.len() < 37
                    || auth.len() > 1024
                    || auth.slice(..32) != rp.to_bytes()
                    || auth.get(32).unwrap() & 5 != 5
                    || !valid_client(&env, &client, &origin, signature_payload.to_array())
                {
                    return Err(AccountError::InvalidSignature);
                }
                auth.extend_from_array(&env.crypto().sha256(&client).to_array());
                env.crypto()
                    .secp256r1_verify(&pk, &env.crypto().sha256(&auth), &sig);
                Ok(())
            }
            AccountSignature::DelegatedSession(session_pk, sig) => {
                let vault: Address = store.get(&AccountKey::Vault).unwrap();
                // redeem_voucher(program_id, owner, merchant, amount)
                let args = match contexts.first() {
                    Some(Context::Contract(c))
                        if contexts.len() == 1
                            && c.contract == vault
                            && c.fn_name == Symbol::new(&env, "redeem_voucher") =>
                    {
                        c.args
                    }
                    _ => return Err(AccountError::InvalidSignature),
                };
                let program_id: u64 = argument(&env, &args, 0)?;
                let merchant: Address = argument(&env, &args, 2)?;
                let amount: i128 = argument(&env, &args, 3)?;
                let key = AccountKey::Session(session_pk.clone());
                let mut policy: SessionKeyPolicy = env
                    .storage()
                    .persistent()
                    .get(&key)
                    .ok_or(AccountError::SessionRevoked)?;

                if !policy.active {
                    return Err(AccountError::SessionRevoked);
                }
                if env.ledger().timestamp() >= policy.expires_at {
                    return Err(AccountError::SessionExpired);
                }
                if policy.used_count >= policy.max_uses {
                    return Err(AccountError::SessionLimitExceeded);
                }
                if program_id != policy.program_id || merchant != policy.merchant {
                    return Err(AccountError::SessionMerchantNotAllowed);
                }
                let spent = policy
                    .spent
                    .checked_add(amount)
                    .filter(|total| amount > 0 && *total <= policy.max_amount)
                    .ok_or(AccountError::SessionAmountExceeded)?;

                let payload_bytes = Bytes::from_array(&env, &signature_payload.to_array());
                env.crypto()
                    .ed25519_verify(&session_pk, &payload_bytes, &sig);

                policy.used_count += 1;
                policy.spent = spent;
                env.storage().persistent().set(&key, &policy);
                Ok(())
            }
            _ => Err(AccountError::InvalidSignature),
        }
    }
}

fn argument<T: TryFromVal<Env, Val>>(
    env: &Env,
    args: &Vec<Val>,
    index: u32,
) -> Result<T, AccountError> {
    args.get(index)
        .and_then(|value| T::try_from_val(env, &value).ok())
        .ok_or(AccountError::InvalidSignature)
}

// WebAuthn limited client data verification. Match the serialized prefix
// exactly, including the complete origin and the cross-origin flag.
fn valid_client(env: &Env, client: &Bytes, origin: &Bytes, payload: [u8; 32]) -> bool {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut prefix = Bytes::from_slice(env, br#"{"type":"webauthn.get","challenge":""#);
    let mut bits = 0;
    let mut buffer = 0u32;
    for byte in payload {
        buffer = (buffer << 8) | byte as u32;
        bits += 8;
        while bits >= 6 {
            bits -= 6;
            prefix.push_back(ALPHABET[((buffer >> bits) & 63) as usize]);
        }
    }
    prefix.push_back(ALPHABET[((buffer << (6 - bits)) & 63) as usize]);
    prefix.extend_from_slice(br#"","origin":""#);
    prefix.append(origin);
    prefix.extend_from_slice(br#"","crossOrigin":false"#);
    client.len() <= 2048
        && client.len() > prefix.len()
        && client.slice(..prefix.len()) == prefix
        && matches!(client.get(prefix.len()), Some(b'}' | b','))
}

#[cfg(test)]
mod test {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use soroban_sdk::{
        auth::ContractContext,
        testutils::{Address as _, Ledger},
        vec, Env, IntoVal,
    };

    #[test]
    fn client_data_binds_rp_and_challenge() {
        let env = Env::default();
        let origin = Bytes::from_slice(&env, b"https://demo.example");
        let data=Bytes::from_slice(&env,br#"{"type":"webauthn.get","challenge":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","origin":"https://demo.example","crossOrigin":false}"#);
        assert!(valid_client(&env, &data, &origin, [0; 32]));
        assert!(!valid_client(&env, &data, &origin, [1; 32]));
        assert!(!valid_client(
            &env,
            &data,
            &Bytes::from_slice(&env, b"https://demo"),
            [0; 32]
        ));
        assert!(!valid_client(&env, &data.slice(..22), &origin, [0; 32]));
    }

    fn register(env: &Env, vault: &Address) -> Address {
        let mut key = [0u8; 65];
        key[0] = 0x04;
        env.register(
            PasskeyAccount,
            (
                BytesN::from_array(env, &key),
                vault.clone(),
                Bytes::new(env),
                BytesN::from_array(env, &[0; 32]),
            ),
        )
    }

    #[test]
    fn session_policy_lifecycle() {
        let env = Env::default();
        env.mock_all_auths();
        let shop = Address::generate(&env);
        let id = register(&env, &Address::generate(&env));
        let client = PasskeyAccountClient::new(&env, &id);
        assert_eq!(client.get_passkey().get(0), Some(4));

        let key = BytesN::from_array(&env, &[7u8; 32]);
        for (amount, uses, expires) in [(0, 1, 9), (5, 0, 9), (5, 1, 0)] {
            assert_eq!(
                client.try_grant_session_key(&key, &1, &shop, &amount, &uses, &expires),
                Err(Ok(AccountError::InvalidPolicy))
            );
        }
        client.grant_session_key(&key, &1, &shop, &500, &3, &10_000);
        let policy = client.get_session(&key).unwrap();
        assert_eq!((policy.max_uses, policy.used_count), (3, 0));
        assert_eq!((policy.max_amount, policy.spent), (500, 0));
        assert!(policy.active);
        client.revoke_session_key(&key);
        assert!(!client.get_session(&key).unwrap().active);
    }

    /// Runs `__check_auth` with real Ed25519 signatures, as the host would.
    #[test]
    fn a_spending_pass_stays_inside_its_limits() {
        let env = Env::default();
        env.mock_all_auths();
        let (vault, shop, other) = (
            Address::generate(&env),
            Address::generate(&env),
            Address::generate(&env),
        );
        let id = register(&env, &vault);
        let client = PasskeyAccountClient::new(&env, &id);
        let signer = SigningKey::from_bytes(&[7; 32]);
        let key = BytesN::from_array(&env, signer.verifying_key().as_bytes());
        client.grant_session_key(&key, &1, &shop, &100, &2, &1_000);

        let payload = BytesN::from_array(&env, &[9; 32]);
        let signature = BytesN::from_array(&env, &signer.sign(&[9; 32]).to_bytes());
        let call =
            |contract: &Address, method: &str, program: u64, shop: &Address, amount: i128| {
                Context::Contract(ContractContext {
                    contract: contract.clone(),
                    fn_name: Symbol::new(&env, method),
                    args: (program, id.clone(), shop.clone(), amount).into_val(&env),
                })
            };
        let spend = |contexts: Vec<Context>| {
            env.try_invoke_contract_check_auth::<AccountError>(
                &id,
                &payload,
                AccountSignature::DelegatedSession(key.clone(), signature.clone()).into_val(&env),
                &contexts,
            )
            .map_err(|e| e.unwrap())
        };
        let pay = |program, shop: &Address, amount| {
            spend(vec![
                &env,
                call(&vault, "redeem_voucher", program, shop, amount),
            ])
        };

        // Only one purchase from the vault, never another call.
        let good = call(&vault, "redeem_voucher", 1, &shop, 10);
        for contexts in [
            vec![&env],
            vec![&env, good.clone(), good.clone()],
            vec![&env, call(&other, "redeem_voucher", 1, &shop, 10)],
            vec![&env, call(&id, "grant_session_key", 1, &shop, 10)],
        ] {
            assert_eq!(spend(contexts), Err(AccountError::InvalidSignature));
        }
        assert_eq!(
            pay(1, &other, 10),
            Err(AccountError::SessionMerchantNotAllowed)
        );
        assert_eq!(
            pay(2, &shop, 10),
            Err(AccountError::SessionMerchantNotAllowed)
        );
        assert_eq!(pay(1, &shop, 101), Err(AccountError::SessionAmountExceeded));
        assert_eq!(pay(1, &shop, 60), Ok(()));
        // The limit is a running total, and a negative amount cannot refill it.
        assert_eq!(pay(1, &shop, 41), Err(AccountError::SessionAmountExceeded));
        assert_eq!(pay(1, &shop, -50), Err(AccountError::SessionAmountExceeded));
        assert_eq!(pay(1, &shop, 40), Ok(()));
        assert_eq!(client.get_session(&key).unwrap().used_count, 2);
        assert_eq!(pay(1, &shop, 1), Err(AccountError::SessionLimitExceeded));

        client.grant_session_key(&key, &1, &shop, &100, &2, &1_000);
        client.revoke_session_key(&key);
        assert_eq!(pay(1, &shop, 1), Err(AccountError::SessionRevoked));
        client.grant_session_key(&key, &1, &shop, &100, &2, &1_000);
        env.ledger().set_timestamp(1_000);
        assert_eq!(pay(1, &shop, 1), Err(AccountError::SessionExpired));
    }
}
