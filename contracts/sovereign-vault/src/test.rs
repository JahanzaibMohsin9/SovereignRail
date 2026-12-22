#![cfg(test)]

extern crate std;

use super::*;
use ark_bn254::Fr;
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
    prove_eligibility, setup, EligibilityCircuit, MlDsaKeypairJson,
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

fn sign_ml_dsa_approval(env: &Env, signer_index: u32, sk_hex: &str, msg: &Bytes) -> MlDsaApproval {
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

const PROGRAM: u64 = 1001;
const VOUCHER: i128 = 500_000_000;
const START: u64 = 1_766_000_000;
const END: u64 = START + 86_400;

/// One funded program for four households, with real keys and real proofs.
struct World {
    env: Env,
    client: SovereignVaultClient<'static>,
    token: token::Client<'static>,
    donor: Address,
    grocer: Address,
    airline: Address,
    pk: ark_groth16::ProvingKey<ark_bn254::Bn254>,
    guardians: [MlDsaKeypairJson; 3],
}

fn household(i: usize) -> (Fr, Fr) {
    (
        fr_from_hex_or_str(&std::format!("beneficiary-secret-{i}")),
        fr_from_hex_or_str(&std::format!("salt-{i}")),
    )
}

/// Merkle root and layers of a list of household numbers.
fn tree(list: &[usize]) -> (Fr, std::vec::Vec<std::vec::Vec<Fr>>) {
    let leaves: std::vec::Vec<_> = list
        .iter()
        .map(|i| household(*i))
        .map(|(secret, salt)| compute_leaf(secret, salt))
        .collect();
    build_merkle_tree(&leaves)
}

impl World {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(START);
        let (pk, vk) = setup();
        let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let vault = env.register(SovereignVault, ());
        let client = SovereignVaultClient::new(&env, &vault);
        let [admin, donor, grocer, airline] = std::array::from_fn(|_| Address::generate(&env));
        StellarAssetClient::new(&env, &sac.address()).mint(&donor, &5_000_000_000);
        client.initialize(&admin, &build_vk(&env, &vk));
        let guardians = [1u8, 2, 3].map(|n| ml_dsa_87_keygen_from_seed([n; 32]));
        let mut signers = Vec::new(&env);
        for g in &guardians {
            signers.push_back(pk_to_bytesn(&env, &g.public_key_hex));
        }
        let world = Self {
            token: token::Client::new(&env, &sac.address()),
            client,
            donor,
            grocer,
            airline,
            pk,
            guardians,
            env,
        };
        world.client.create_program(
            &world.donor,
            &PROGRAM,
            &String::from_str(&world.env, "Relief Cohort Alpha"),
            &ProgramMode::HumanitarianAid,
            &sac.address(),
            &VOUCHER,
            &(CAT_FOOD | CAT_MEDICINE),
            &world.bytes(&tree(&[0, 1, 2, 3]).0),
            &1,
            &END,
            &signers,
            &2,
        );
        world.fund(4 * VOUCHER);
        for (shop, name, category) in [
            (&world.grocer, "Fresh Grocer", CAT_FOOD),
            (&world.airline, "SkyJet Airlines", CAT_TRAVEL),
        ] {
            let name = String::from_str(&world.env, name);
            world.client.register_merchant(shop, &name, &category);
        }
        world
    }
    fn bytes(&self, value: &Fr) -> BytesN<32> {
        BytesN::from_array(&self.env, &fr_to_be_bytes(value))
    }
    fn fund(&self, amount: i128) -> i128 {
        let target = MuxedAddress::new(self.client.address.clone(), PROGRAM);
        self.client
            .fund_program_muxed(&self.donor, &target, &amount)
    }
    fn marker(&self, i: usize, epoch: u64) -> BytesN<32> {
        let round = compute_program_epoch_hash(PROGRAM, epoch, VOUCHER);
        self.bytes(&compute_nullifier(household(i).0, round))
    }
    /// A real Groth16 proof that the household is on the list in this round.
    fn prove(&self, list: &[usize], i: usize, epoch: u64, to: &Address) -> Groth16Proof {
        let (root, layers) = tree(list);
        let at = list.iter().position(|n| *n == i).unwrap();
        let (siblings, is_right) = merkle_proof(&layers, at);
        let (secret, salt) = household(i);
        let round = compute_program_epoch_hash(PROGRAM, epoch, VOUCHER);
        let circuit = EligibilityCircuit {
            merkle_root: Some(root),
            nullifier_hash: Some(compute_nullifier(secret, round)),
            program_epoch_hash: Some(round),
            recipient_hash: Some(compute_recipient_hash(&to.to_string().to_string())),
            secret: Some(secret),
            salt: Some(salt),
            path_siblings: siblings.map(Some),
            path_is_right: is_right.map(Some),
        };
        let proof = prove_eligibility(&self.pk, circuit, [99; 32]);
        let g1 =
            |p| Bn254G1Affine::from_bytes(BytesN::from_array(&self.env, &g1_to_soroban_bytes(p)));
        Groth16Proof {
            a: g1(&proof.a),
            b: Bn254G2Affine::from_bytes(BytesN::from_array(
                &self.env,
                &g2_to_soroban_bytes(&proof.b),
            )),
            c: g1(&proof.c),
        }
    }
    fn sign(&self, message: &Bytes, signers: &[u32]) -> Vec<MlDsaApproval> {
        let mut approvals = Vec::new(&self.env);
        for i in signers {
            let secret = &self.guardians[*i as usize].secret_key_hex;
            approvals.push_back(sign_ml_dsa_approval(&self.env, *i, secret, message));
        }
        approvals
    }
    fn pause(&self, paused: bool) {
        let message = self.client.preview_pqc_pause_msg(&PROGRAM, &paused);
        let approvals = self.sign(&message, &[0, 1]);
        self.client.pqc_set_paused(&PROGRAM, &paused, &approvals);
        assert_eq!(self.client.get_program(&PROGRAM).paused, paused);
    }
    fn next_round(&self, root: &Fr, epoch: u64) {
        let root = self.bytes(root);
        let message = self
            .client
            .preview_pqc_update_root_msg(&PROGRAM, &root, &epoch);
        let approvals = self.sign(&message, &[0, 2]);
        self.client
            .pqc_update_root(&PROGRAM, &root, &epoch, &approvals);
    }
    fn list(&self, markers: &[BytesN<32>]) -> Vec<BytesN<32>> {
        Vec::from_slice(&self.env, markers)
    }
}

const ALL: [usize; 4] = [0, 1, 2, 3];

#[test]
fn a_household_claims_once_and_pays_covered_shops() {
    let w = World::new();
    let [me, attacker] = std::array::from_fn(|_| Address::generate(&w.env));
    let marker = w.marker(1, 1);
    let proof = w.prove(&ALL, 1, 1, &me);
    let claim = |to: &Address, marker: &BytesN<32>| {
        w.client.try_claim_voucher_zk(&PROGRAM, to, marker, &proof)
    };

    // A relayer cannot redirect the proof to another address.
    assert_eq!(
        claim(&attacker, &marker),
        Err(Ok(VaultError::InvalidZkProof))
    );
    assert_eq!(claim(&me, &marker), Ok(Ok(VOUCHER)));
    assert!(w.client.is_nullifier_spent(&PROGRAM, &marker));
    assert_eq!(
        claim(&me, &marker),
        Err(Ok(VaultError::NullifierAlreadySpent))
    );

    // The same nullifier plus multiples of r is the same field element, so the
    // proof still verifies. Only the reduced encoding is accepted.
    let r = U256::from_be_bytes(&w.env, &Bytes::from_array(&w.env, &scalar_modulus()));
    let mut alias = U256::from_be_bytes(&w.env, &marker.clone().into());
    for _ in 0..4 {
        alias = alias.add(&r);
        let bytes: BytesN<32> = alias.to_be_bytes().try_into().unwrap();
        assert_eq!(
            claim(&me, &bytes),
            Err(Ok(VaultError::NonCanonicalNullifier))
        );
    }
    assert_eq!(w.client.get_voucher_balance(&PROGRAM, &me), VOUCHER);
    assert_eq!(w.client.get_program(&PROGRAM).claims_count, 1);

    let pay =
        |shop: &Address, amount: i128| w.client.try_redeem_voucher(&PROGRAM, &me, shop, &amount);
    assert_eq!(pay(&w.airline, 1), Err(Ok(VaultError::CategoryNotAllowed)));
    assert_eq!(pay(&w.grocer, 300_000_000), Ok(Ok(200_000_000)));
    assert_eq!(
        pay(&w.grocer, 200_000_001),
        Err(Ok(VaultError::InsufficientVoucherBalance))
    );
    assert_eq!(w.token.balance(&w.grocer), 300_000_000);
    // 500M of 2000M claimed and 300M of 2000M spent, in basis points.
    assert_eq!(w.client.get_utilization_bps(&PROGRAM), (2500, 1500));

    // Renaming a shop keeps its payment history.
    let name = String::from_str(&w.env, "Corner Grocer");
    w.client.register_merchant(&w.grocer, &name, &CAT_FOOD);
    let shop = w.client.get_merchant(&w.grocer);
    assert_eq!(
        (shop.name, shop.total_settled, shop.tx_count),
        (name, 300_000_000, 1)
    );
    let stats = w.client.get_global_stats();
    assert_eq!((stats.programs_count, stats.merchants_count), (1, 2));
    assert_eq!(stats.total_zk_claims, 1);
}

#[test]
fn guardians_pause_and_reclaim_only_unclaimed_money() {
    let w = World::new();
    let me = Address::generate(&w.env);
    let (marker, proof) = (w.marker(0, 1), w.prove(&ALL, 0, 1, &me));
    let claim = || {
        w.client
            .try_claim_voucher_zk(&PROGRAM, &me, &marker, &proof)
    };

    let message = w.client.preview_pqc_pause_msg(&PROGRAM, &true);
    let pause = |signers: &[u32]| {
        let approvals = w.sign(&message, signers);
        w.client.try_pqc_set_paused(&PROGRAM, &true, &approvals)
    };
    assert_eq!(pause(&[1]), Err(Ok(VaultError::InsufficientPqcApprovals)));
    assert_eq!(pause(&[1, 1]), Err(Ok(VaultError::DuplicatePqcSigner)));

    w.pause(true);
    // The nonce moved on, so approvals cannot be replayed.
    assert!(pause(&[0, 1]).is_err());
    assert_eq!(claim(), Err(Ok(VaultError::ProgramPaused)));
    w.pause(false);
    assert_eq!(claim(), Ok(Ok(VOUCHER)));
    w.pause(true);
    assert_eq!(
        w.client.try_redeem_voucher(&PROGRAM, &me, &w.grocer, &1),
        Err(Ok(VaultError::ProgramPaused))
    );
    w.pause(false);

    let message = w.client.preview_pqc_clawback_msg(&PROGRAM, &w.donor);
    let approvals = w.sign(&message, &[1, 2]);
    let reclaim = || {
        w.client
            .try_pqc_clawback_expired(&PROGRAM, &w.donor, &approvals)
    };
    assert_eq!(reclaim(), Err(Ok(VaultError::ProgramNotExpired)));
    w.env.ledger().set_timestamp(END);
    let before = w.token.balance(&w.donor);
    assert_eq!(reclaim(), Ok(Ok(3 * VOUCHER)));
    assert_eq!(w.token.balance(&w.donor), before + 3 * VOUCHER);
    assert_eq!(reclaim(), Err(Ok(VaultError::ZeroBalanceToClawback)));
    // The claimed voucher is untouched and still spendable.
    assert_eq!(
        w.client.redeem_voucher(&PROGRAM, &me, &w.grocer, &VOUCHER),
        0
    );
    assert_eq!(w.client.get_global_stats().total_pqc_actions, 5);
}

#[test]
fn a_cancelled_card_never_claims_and_its_money_stays() {
    let w = World::new();
    let [thief, me] = std::array::from_fn(|_| Address::generate(&w.env));
    let revoke = |markers: &[BytesN<32>], signers: &[u32]| {
        let markers = w.list(markers);
        let message = w.client.preview_pqc_revoke_msg(&PROGRAM, &markers);
        let approvals = w.sign(&message, signers);
        w.client
            .try_pqc_revoke_nullifiers(&PROGRAM, &markers, &approvals)
    };
    let claim = |i: usize, epoch: u64, to: &Address| {
        let proof = w.prove(&ALL, i, epoch, to);
        w.client
            .try_claim_voucher_zk(&PROGRAM, to, &w.marker(i, epoch), &proof)
    };
    let lost = w.marker(1, 1);
    assert_eq!(revoke(&[], &[0, 1]), Err(Ok(VaultError::InvalidCardList)));
    let many = std::vec![lost.clone(); 21];
    assert_eq!(revoke(&many, &[0, 1]), Err(Ok(VaultError::InvalidCardList)));
    assert_eq!(
        revoke(&[lost.clone()], &[2]),
        Err(Ok(VaultError::InsufficientPqcApprovals))
    );
    // Approvals name the exact cards.
    let message = w
        .client
        .preview_pqc_revoke_msg(&PROGRAM, &w.list(&[w.marker(2, 1)]));
    let approvals = w.sign(&message, &[0, 1]);
    assert!(w
        .client
        .try_pqc_revoke_nullifiers(&PROGRAM, &w.list(&[lost.clone()]), &approvals)
        .is_err());
    // An alias of the marker would never match a claim, so it is refused.
    let r = U256::from_be_bytes(&w.env, &Bytes::from_array(&w.env, &scalar_modulus()));
    let alias = U256::from_be_bytes(&w.env, &lost.clone().into()).add(&r);
    let alias: BytesN<32> = alias.to_be_bytes().try_into().unwrap();
    assert_eq!(
        revoke(&[alias], &[0, 1]),
        Err(Ok(VaultError::NonCanonicalNullifier))
    );

    assert_eq!(revoke(&[lost.clone()], &[0, 2]), Ok(Ok(1)));
    assert!(w.client.is_card_cancelled(&PROGRAM, &lost));
    assert!(!w.client.is_nullifier_spent(&PROGRAM, &lost));
    assert_eq!(claim(1, 1, &thief), Err(Ok(VaultError::CardCancelled)));
    assert_eq!(revoke(&[lost], &[0, 1]), Err(Ok(VaultError::CardCancelled)));
    // Another card on the list still works, and a used one cannot be cancelled.
    assert_eq!(claim(3, 1, &me), Ok(Ok(VOUCHER)));
    assert_eq!(
        revoke(&[w.marker(2, 1), w.marker(3, 1)], &[0, 1]),
        Err(Ok(VaultError::NullifierAlreadySpent))
    );
    assert!(!w.client.is_card_cancelled(&PROGRAM, &w.marker(2, 1)));
    let program = w.client.get_program(&PROGRAM);
    assert_eq!((program.cancelled_count, program.claims_count), (1, 1));
    assert_eq!(program.total_funded - program.total_claimed, 3 * VOUCHER);

    // Cancelling covers one round, and the next one can be covered in advance.
    assert_eq!(revoke(&[w.marker(1, 2)], &[1, 2]), Ok(Ok(2)));
    w.next_round(&tree(&ALL).0, 2);
    assert_eq!(claim(1, 2, &thief), Err(Ok(VaultError::CardCancelled)));
}

#[test]
fn the_same_card_claims_again_in_a_second_round() {
    let w = World::new();
    let [me, newcomer] = std::array::from_fn(|_| Address::generate(&w.env));
    let claim = |list: &[usize], i: usize, epoch: u64, to: &Address| {
        let proof = w.prove(list, i, epoch, to);
        w.client
            .try_claim_voucher_zk(&PROGRAM, to, &w.marker(i, epoch), &proof)
    };
    assert_eq!(claim(&ALL, 0, 1, &me), Ok(Ok(VOUCHER)));
    // A proof made for a later round is worth nothing before it opens.
    assert_eq!(claim(&ALL, 0, 2, &me), Err(Ok(VaultError::InvalidZkProof)));
    w.next_round(&tree(&ALL).0, 2);
    assert_eq!(
        claim(&ALL, 0, 1, &me),
        Err(Ok(VaultError::NullifierAlreadySpent))
    );
    assert_eq!(
        claim(&ALL, 1, 1, &newcomer),
        Err(Ok(VaultError::InvalidZkProof))
    );
    assert_eq!(claim(&ALL, 0, 2, &me), Ok(Ok(2 * VOUCHER)));

    // A round can also bring a new list: household 4 joins and household 0 leaves.
    let list = [1, 2, 3, 4];
    w.next_round(&tree(&list).0, 3);
    assert_eq!(claim(&list, 4, 3, &newcomer), Ok(Ok(VOUCHER)));
    assert_eq!(claim(&ALL, 0, 3, &me), Err(Ok(VaultError::InvalidZkProof)));
    assert_eq!(claim(&list, 1, 3, &me), Ok(Ok(3 * VOUCHER)));
    assert_eq!(
        claim(&list, 2, 3, &me),
        Err(Ok(VaultError::InsufficientProgramFunds))
    );
    assert_eq!(w.fund(VOUCHER), 5 * VOUCHER);
    assert_eq!(claim(&list, 2, 3, &me), Ok(Ok(4 * VOUCHER)));
    let root = w.bytes(&tree(&list).0);
    assert_eq!(
        w.client
            .try_pqc_update_root(&PROGRAM, &root, &3, &Vec::new(&w.env)),
        Err(Ok(VaultError::InvalidEpochProgression))
    );
}
