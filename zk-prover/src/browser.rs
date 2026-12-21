//! One Worker instance per proof. No imports, networking or filesystem.
//! The JS caller supplies fresh entropy and the public proving parameters.
use super::*;
use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[derive(Deserialize)]
struct Request {
    secret: String,
    salt: String,
    entropy: [u8; 32],
    program: u64,
    denomination: i128,
    recipient: String,
}

#[no_mangle]
pub extern "C" fn reserve(size: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|data| {
        data.resize(size, 0);
        data.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn result_len() -> usize {
    OUTPUT.with_borrow(|o| o.len())
}

#[no_mangle]
pub extern "C" fn prove(params_len: usize) -> *const u8 {
    INPUT.with_borrow(|input| {
        let (params, json) = input.split_at(params_len);
        let req: Request = serde_json::from_slice(json).expect("session");
        let pk = ProvingKey::<Bn254>::deserialize_uncompressed(params).expect("proving parameters");
        let secret = fr_from_hex_or_str(&req.secret);
        let salt = fr_from_hex_or_str(&req.salt);
        // Each sandbox program has its own synthetic household. No other
        // household's witness is needed to build its inclusion path.
        let (root, layers) = build_merkle_tree(&[compute_leaf(secret, salt)]);
        let (siblings, directions) = merkle_proof(&layers, 0);
        let epoch = compute_program_epoch_hash(req.program, 1, req.denomination);
        let recipient = compute_recipient_hash(&req.recipient);
        let nullifier = compute_nullifier(secret, epoch);
        let proof = prove_eligibility(
            &pk,
            EligibilityCircuit {
                merkle_root: Some(root),
                nullifier_hash: Some(nullifier),
                program_epoch_hash: Some(epoch),
                recipient_hash: Some(recipient),
                secret: Some(secret),
                salt: Some(salt),
                path_siblings: siblings.map(Some),
                path_is_right: directions.map(Some),
            },
            req.entropy,
        );
        let out = SorobanProofJson {
            a_g1: hex::encode(g1_to_soroban_bytes(&proof.a)),
            b_g2: hex::encode(g2_to_soroban_bytes(&proof.b)),
            c_g1: hex::encode(g1_to_soroban_bytes(&proof.c)),
            merkle_root: hex::encode(fr_to_be_bytes(&root)),
            nullifier_hash: hex::encode(fr_to_be_bytes(&nullifier)),
            program_epoch_hash: hex::encode(fr_to_be_bytes(&epoch)),
            recipient_hash: hex::encode(fr_to_be_bytes(&recipient)),
        };
        OUTPUT.with_borrow_mut(|o| {
            *o = serde_json::to_vec(&out).expect("output");
            o.as_ptr()
        })
    })
}
