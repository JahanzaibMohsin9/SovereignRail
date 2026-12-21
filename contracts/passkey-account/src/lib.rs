#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Address, Bytes, BytesN, Env, Symbol, Vec,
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
}

#[contracttype]
#[derive(Clone)]
pub struct SessionKeyPolicy {
    pub pubkey: BytesN<32>,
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

    /// Delegate a bounded ephemeral session key (e.g., for frictionless kiosk/merchant checkout).
    /// Requires authorization from this smart account (i.e., verified by the master Passkey).
    pub fn grant_session_key(
        env: Env,
        session_pubkey: BytesN<32>,
        max_uses: u32,
        expires_at: u64,
    ) -> Result<(), AccountError> {
        if !env.storage().instance().has(&AccountKey::PasskeyPubkey) {
            return Err(AccountError::NotInitialized);
        }
        env.current_contract_address().require_auth();

        let policy = SessionKeyPolicy {
            pubkey: session_pubkey.clone(),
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
                match contexts.first() {
                    Some(Context::Contract(c))
                        if contexts.len() == 1
                            && c.contract == vault
                            && c.fn_name == Symbol::new(&env, "redeem_voucher") =>
                    {
                        ()
                    }
                    _ => return Err(AccountError::InvalidSignature),
                }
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

                let payload_bytes = Bytes::from_array(&env, &signature_payload.to_array());
                env.crypto()
                    .ed25519_verify(&session_pk, &payload_bytes, &sig);

                policy.used_count += 1;
                env.storage().persistent().set(&key, &policy);
                Ok(())
            }
            _ => Err(AccountError::InvalidSignature),
        }
    }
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
    use soroban_sdk::Env;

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

    #[test]
    fn test_initialize_and_session_policy_lifecycle() {
        let env = Env::default();
        env.mock_all_auths();

        use soroban_sdk::testutils::Address as _;
        let mut pk_bytes = [0u8; 65];
        pk_bytes[0] = 0x04;
        let pk = BytesN::from_array(&env, &pk_bytes);

        let id = env.register(
            PasskeyAccount,
            (
                pk.clone(),
                Address::generate(&env),
                Bytes::new(&env),
                BytesN::from_array(&env, &[0; 32]),
            ),
        );
        let client = PasskeyAccountClient::new(&env, &id);
        assert_eq!(client.get_passkey(), pk);

        let sess_pk = BytesN::from_array(&env, &[7u8; 32]);
        client.grant_session_key(&sess_pk, &3, &10_000);

        let pol = client.get_session(&sess_pk).unwrap();
        assert_eq!(pol.max_uses, 3);
        assert_eq!(pol.used_count, 0);
        assert!(pol.active);

        client.revoke_session_key(&sess_pk);
        let pol2 = client.get_session(&sess_pk).unwrap();
        assert!(!pol2.active);
    }
}
