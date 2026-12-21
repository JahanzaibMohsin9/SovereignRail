#![cfg(test)]

extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MuxedAddress as _},
    token::StellarAssetClient,
    Env, MuxedAddress,
};
use std::string::ToString as _;
use zk_prover::{
    build_merkle_tree, compute_leaf, compute_nullifier, compute_program_epoch_hash,
    compute_recipient_hash, fr_from_hex_or_str, fr_to_be_bytes, g1_to_soroban_bytes,
    g2_to_soroban_bytes, merkle_proof, ml_dsa_87_keygen_from_seed, ml_dsa_87_sign,
    prove_eligibility, setup, EligibilityCircuit,
};

fn build_vk(env: &Env, vk: &ark_groth16::VerifyingKey<ark_bn254::Bn254>) -> Groth16VerifyingKey {
    let mut ic = Vec::new(env);
    for p in &vk.gamma_abc_g1 {
        ic.push_back(Bn254G1Affine::from_bytes(BytesN::from_array(
            env,
            &g1_to_soroban_bytes(p),
        )));
    }
    Groth16VerifyingKey {
        alpha_g1: Bn254G1Affine::from_bytes(BytesN::from_array(
            env,
            &g1_to_soroban_bytes(&vk.alpha_g1),
        )),
        beta_g2: Bn254G2Affine::from_bytes(BytesN::from_array(
            env,
            &g2_to_soroban_bytes(&vk.beta_g2),
        )),
        gamma_g2: Bn254G2Affine::from_bytes(BytesN::from_array(
            env,
            &g2_to_soroban_bytes(&vk.gamma_g2),
        )),
        delta_g2: Bn254G2Affine::from_bytes(BytesN::from_array(
            env,
            &g2_to_soroban_bytes(&vk.delta_g2),
        )),
        ic,
    }
}

fn sign_ml_dsa_approval(
    env: &Env,
    signer_index: u32,
    sk_hex: &str,
    msg: &Bytes,
) -> MlDsaApproval {
    let mut msg_vec = std::vec![0u8; msg.len() as usize];
    msg.copy_into_slice(&mut msg_vec);
    let sig_hex = ml_dsa_87_sign(sk_hex, &msg_vec, b"SovereignRail-v1");
    let sig_bytes: [u8; 4627] = hex::decode(sig_hex).unwrap().try_into().unwrap();
    MlDsaApproval {
        signer_index,
        signature: BytesN::from_array(env, &sig_bytes),
    }
}

/// BN254 scalar field modulus r, big-endian.
fn scalar_modulus() -> [u8; 32] {
    hex::decode("30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001")
        .unwrap()
        .try_into()
        .unwrap()
}

fn pk_to_bytesn(env: &Env, pk_hex: &str) -> BytesN<2592> {
    let arr: [u8; 2592] = hex::decode(pk_hex).unwrap().try_into().unwrap();
    BytesN::from_array(env, &arr)
}

#[test]
fn test_full_sovereign_rail_e2e_zk_muxed_and_ml_dsa_87() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|li| {
        li.timestamp = 1_766_000_000;
    });

    // 1. Real BN254 Groth16 setup from fresh randomness
    let (pk, vk_ark) = setup();
    let vk = build_vk(&env, &vk_ark);

    // 2. Deploy token (USDC mock SAC) and SovereignVault
    let token_admin = Address::generate(&env);
    let token_contract = env.register_stellar_asset_contract_v2(token_admin.clone());
    let token_addr = token_contract.address();
    let sac_admin = StellarAssetClient::new(&env, &token_addr);
    let token_client = token::Client::new(&env, &token_addr);

    let vault_id = env.register(SovereignVault, ());
    let client = SovereignVaultClient::new(&env, &vault_id);

    let admin = Address::generate(&env);
    let donor = Address::generate(&env);
    let beneficiary = Address::generate(&env);
    let attacker = Address::generate(&env);
    let food_merchant = Address::generate(&env);
    let travel_merchant = Address::generate(&env);

    sac_admin.mint(&donor, &5_000_000_000); // 500 USDC (7 decimals)
    client.initialize(&admin, &vk);

    // 3. Generate 3 real FIPS 204 ML-DSA-87 post-quantum guardian keys (2-of-3 threshold)
    let g0 = ml_dsa_87_keygen_from_seed([1u8; 32]);
    let g1 = ml_dsa_87_keygen_from_seed([2u8; 32]);
    let g2 = ml_dsa_87_keygen_from_seed([3u8; 32]);
    let mut pqc_signers = Vec::new(&env);
    pqc_signers.push_back(pk_to_bytesn(&env, &g0.public_key_hex));
    pqc_signers.push_back(pk_to_bytesn(&env, &g1.public_key_hex));
    pqc_signers.push_back(pk_to_bytesn(&env, &g2.public_key_hex));

    // 4. Build eligibility Merkle tree (4 beneficiaries, zero PII on-chain)
    let secrets = [
        fr_from_hex_or_str("beneficiary-secret-0"),
        fr_from_hex_or_str("beneficiary-secret-1"),
        fr_from_hex_or_str("beneficiary-secret-2"),
        fr_from_hex_or_str("beneficiary-secret-3"),
    ];
    let salts = [
        fr_from_hex_or_str("salt-0"),
        fr_from_hex_or_str("salt-1"),
        fr_from_hex_or_str("salt-2"),
        fr_from_hex_or_str("salt-3"),
    ];
    let leaves: std::vec::Vec<_> = secrets
        .iter()
        .zip(salts.iter())
        .map(|(s, sa)| compute_leaf(*s, *sa))
        .collect();
    let (root_fr, layers) = build_merkle_tree(&leaves);
    let root_bytes = BytesN::from_array(&env, &fr_to_be_bytes(&root_fr));

    let program_id: u64 = 1001;
    let epoch: u64 = 1;
    let denom: i128 = 500_000_000; // 50.0000000 USDC fixed denomination
    let expires_at: u64 = 1_766_000_000 + 86_400;

    client.create_program(
        &donor,
        &program_id,
        &String::from_str(&env, "Relief Cohort Alpha"),
        &ProgramMode::HumanitarianAid,
        &token_addr,
        &denom,
        &(CAT_FOOD | CAT_MEDICINE),
        &root_bytes,
        &epoch,
        &expires_at,
        &pqc_signers,
        &2,
    );

    // 5. Fund program via CAP-84 MuxedAddress (W... contract address with program_id = 1001)
    let muxed_target = MuxedAddress::new(vault_id.clone(), program_id);
    let funded = client.fund_program_muxed(&donor, &muxed_target, &2_000_000_000);
    assert_eq!(funded, 2_000_000_000);

    // 6. Register merchants (Food = allowed, Travel = blocked for this aid program)
    client.register_merchant(
        &food_merchant,
        &String::from_str(&env, "Amman Fresh Grocer"),
        &CAT_FOOD,
    );
    client.register_merchant(
        &travel_merchant,
        &String::from_str(&env, "SkyJet Airlines"),
        &CAT_TRAVEL,
    );

    // 7. Generate REAL BN254 Groth16 eligibility proof for beneficiary #1
    let idx = 1usize;
    let (siblings, is_right) = merkle_proof(&layers, idx);
    let recipient_str = beneficiary.to_string().to_string();
    let prog_epoch_fr = compute_program_epoch_hash(program_id, epoch, denom);
    let recipient_fr = compute_recipient_hash(&recipient_str);
    let nullifier_fr = compute_nullifier(secrets[idx], prog_epoch_fr);

    let circuit = EligibilityCircuit {
        merkle_root: Some(root_fr),
        nullifier_hash: Some(nullifier_fr),
        program_epoch_hash: Some(prog_epoch_fr),
        recipient_hash: Some(recipient_fr),
        secret: Some(secrets[idx]),
        salt: Some(salts[idx]),
        path_siblings: siblings.map(Some),
        path_is_right: is_right.map(Some),
    };
    let proof_ark = prove_eligibility(&pk, circuit, [99u8; 32]);
    let proof = Groth16Proof {
        a: Bn254G1Affine::from_bytes(BytesN::from_array(&env, &g1_to_soroban_bytes(&proof_ark.a))),
        b: Bn254G2Affine::from_bytes(BytesN::from_array(&env, &g2_to_soroban_bytes(&proof_ark.b))),
        c: Bn254G1Affine::from_bytes(BytesN::from_array(&env, &g1_to_soroban_bytes(&proof_ark.c))),
    };
    let nullifier_bytes = BytesN::from_array(&env, &fr_to_be_bytes(&nullifier_fr));

    // Security test A: Attacker/relayer tries to redirect proof to `attacker` address => REJECTED!
    let steal_res = client.try_claim_voucher_zk(&program_id, &attacker, &nullifier_bytes, &proof);
    assert_eq!(steal_res, Err(Ok(VaultError::InvalidZkProof)));

    // Real ZK claim succeeds with zero XLM needed by beneficiary!
    let new_bal = client.claim_voucher_zk(&program_id, &beneficiary, &nullifier_bytes, &proof);
    assert_eq!(new_bal, denom);
    assert!(client.is_nullifier_spent(&program_id, &nullifier_bytes));

    // Security test B: Double-claim with same nullifier => REJECTED!
    let dup_res = client.try_claim_voucher_zk(&program_id, &beneficiary, &nullifier_bytes, &proof);
    assert_eq!(dup_res, Err(Ok(VaultError::NullifierAlreadySpent)));

    // Security test B2: The same nullifier plus multiples of r is the same field
    // element, so the proof still verifies. Only the reduced encoding is accepted.
    let r = U256::from_be_bytes(
        &env,
        &Bytes::from_array(&env, &scalar_modulus()),
    );
    let mut alias = U256::from_be_bytes(&env, &nullifier_bytes.clone().into());
    for _ in 0..4 {
        alias = alias.add(&r);
        let bytes: BytesN<32> = alias.to_be_bytes().try_into().unwrap();
        assert_eq!(
            client.try_claim_voucher_zk(&program_id, &beneficiary, &bytes, &proof),
            Err(Ok(VaultError::NonCanonicalNullifier))
        );
    }
    assert_eq!(client.get_voucher_balance(&program_id, &beneficiary), denom);
    assert_eq!(client.get_program(&program_id).claims_count, 1);

    // Security test C: Beneficiary tries to spend aid voucher at Travel merchant => REJECTED!
    let bad_cat = client.try_redeem_voucher(&program_id, &beneficiary, &travel_merchant, &100_000_000);
    assert_eq!(bad_cat, Err(Ok(VaultError::CategoryNotAllowed)));

    // Valid merchant redemption at Food grocer => instant USDC settlement!
    let rem = client.redeem_voucher(&program_id, &beneficiary, &food_merchant, &300_000_000);
    assert_eq!(rem, 200_000_000);
    assert_eq!(token_client.balance(&food_merchant), 300_000_000);

    // Verify CAP-82 U256 utilization BPS: 500M/2000M = 2500 bps claimed; 300M/2000M = 1500 bps redeemed
    let (claimed_bps, redeemed_bps) = client.get_utilization_bps(&program_id);
    assert_eq!(claimed_bps, 2500);
    assert_eq!(redeemed_bps, 1500);

    // 8. CAP-87 Post-Quantum 2-of-3 ML-DSA-87 Governance: Update Epoch & Pause/Unpause
    let new_root = BytesN::from_array(&env, &[0x11u8; 32]);
    let msg_root = client.preview_pqc_update_root_msg(&program_id, &new_root, &2);

    // Security test D: Duplicate signer fails threshold check
    let mut dup_approvals = Vec::new(&env);
    dup_approvals.push_back(sign_ml_dsa_approval(&env, 0, &g0.secret_key_hex, &msg_root));
    dup_approvals.push_back(sign_ml_dsa_approval(&env, 0, &g0.secret_key_hex, &msg_root));
    assert_eq!(
        client.try_pqc_update_root(&program_id, &new_root, &2, &dup_approvals),
        Err(Ok(VaultError::DuplicatePqcSigner))
    );

    // Valid 2-of-3 ML-DSA-87 approvals (guardians 0 and 2)
    let mut approvals = Vec::new(&env);
    approvals.push_back(sign_ml_dsa_approval(&env, 0, &g0.secret_key_hex, &msg_root));
    approvals.push_back(sign_ml_dsa_approval(&env, 2, &g2.secret_key_hex, &msg_root));
    let nonce1 = client.pqc_update_root(&program_id, &new_root, &2, &approvals);
    assert_eq!(nonce1, 1);

    let prog = client.get_program(&program_id);
    assert_eq!(prog.epoch, 2);
    assert_eq!(prog.merkle_root, new_root);

    // Pause and resume with two real approvals. Neither rejection changes balances.
    for paused in [true, false] {
        let payload = client.preview_pqc_pause_msg(&program_id, &paused);
        let mut signatures = Vec::new(&env);
        signatures.push_back(sign_ml_dsa_approval(&env, 0, &g0.secret_key_hex, &payload));
        signatures.push_back(sign_ml_dsa_approval(&env, 1, &g1.secret_key_hex, &payload));
        client.pqc_set_paused(&program_id, &paused, &signatures);
        assert_eq!(client.get_program(&program_id).paused, paused);
        if paused {
            assert_eq!(client.try_redeem_voucher(&program_id, &beneficiary, &food_merchant, &1),
                Err(Ok(VaultError::ProgramPaused)));
            assert_eq!(client.try_claim_voucher_zk(&program_id, &beneficiary, &nullifier_bytes, &proof),
                Err(Ok(VaultError::ProgramPaused)));
        }
    }
    assert_eq!(client.try_redeem_voucher(&program_id, &beneficiary, &food_merchant, &(rem+1)),
        Err(Ok(VaultError::InsufficientVoucherBalance)));
    assert_eq!(client.get_voucher_balance(&program_id,&beneficiary), rem);

    // 9. Advance ledger past expiry & execute ML-DSA-87 post-quantum clawback of unclaimed 1,500M
    env.ledger().with_mut(|li| {
        li.timestamp = expires_at + 10;
    });
    let msg_cb = client.preview_pqc_clawback_msg(&program_id, &donor);
    let mut cb_approvals = Vec::new(&env);
    cb_approvals.push_back(sign_ml_dsa_approval(&env, 1, &g1.secret_key_hex, &msg_cb));
    cb_approvals.push_back(sign_ml_dsa_approval(&env, 2, &g2.secret_key_hex, &msg_cb));

    let donor_before = token_client.balance(&donor);
    let clawed = client.pqc_clawback_expired(&program_id, &donor, &cb_approvals);
    assert_eq!(clawed, 1_500_000_000);
    assert_eq!(token_client.balance(&donor), donor_before + 1_500_000_000);

    let stats = client.get_global_stats();
    assert_eq!(stats.programs_count, 1);
    assert_eq!(stats.merchants_count, 2);
    assert_eq!(stats.total_zk_claims, 1);
    assert_eq!(stats.total_pqc_actions, 4);
}
