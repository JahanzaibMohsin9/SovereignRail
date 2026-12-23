#![cfg(test)]

extern crate std;

use super::*;
use ark_bn254::Fr;
use soroban_sdk::{
    testutils::{
        storage::Persistent as _, Address as _, Deployer as _, IssuerFlags, Ledger,
        MuxedAddress as _, StellarAssetContract,
    },
    token::StellarAssetClient,
    Env, MuxedAddress,
};
use std::{string::ToString as _, sync::OnceLock};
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

fn sign_ml_dsa_approval(
    env: &Env,
    signer_index: u32,
    key: &MlDsaKeypairJson,
    msg: &Bytes,
) -> MlDsaApproval {
    let mut msg_vec = std::vec![0u8; msg.len() as usize];
    msg.copy_into_slice(&mut msg_vec);
    let sig_hex = ml_dsa_87_sign(&key.secret_key_hex, &msg_vec, b"SovereignRail-v1");
    let sig_bytes: [u8; 4627] = hex::decode(sig_hex).unwrap().try_into().unwrap();
    MlDsaApproval {
        signer_index,
        public_key: pk_to_bytesn(env, &key.public_key_hex),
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
const ALL: [usize; 4] = [0, 1, 2, 3];

type Keys = (
    ark_groth16::ProvingKey<ark_bn254::Bn254>,
    ark_groth16::VerifyingKey<ark_bn254::Bn254>,
);

/// One trusted setup serves every test.
fn keys() -> &'static Keys {
    static KEYS: OnceLock<Keys> = OnceLock::new();
    KEYS.get_or_init(setup)
}

type Outcome<T, E = soroban_sdk::Error> =
    Result<Result<T, E>, Result<VaultError, soroban_sdk::InvokeError>>;

/// One funded program for four households, with real keys and real proofs.
struct World {
    env: Env,
    client: SovereignVaultClient<'static>,
    token: token::Client<'static>,
    donor: Address,
    grocer: Address,
    airline: Address,
    sac: StellarAssetContract,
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
        let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let vault = env.register(SovereignVault, ());
        let client = SovereignVaultClient::new(&env, &vault);
        let [admin, donor, grocer, airline] = std::array::from_fn(|_| Address::generate(&env));
        client.initialize(&admin, &build_vk(&env, &keys().1));
        let guardians = [1u8, 2, 3].map(|n| ml_dsa_87_keygen_from_seed([n; 32]));
        let world = Self {
            token: token::Client::new(&env, &sac.address()),
            client,
            donor,
            grocer,
            airline,
            sac,
            guardians,
            env,
        };
        world.mint(&world.donor, 5_000_000_000);
        assert_eq!(world.create(PROGRAM, &[0, 1, 2], 2), Ok(Ok(())));
        world.fund(4 * VOUCHER);
        for (shop, name, category) in [
            (&world.grocer, "Fresh Grocer", CAT_FOOD),
            (&world.airline, "SkyJet Airlines", CAT_TRAVEL),
        ] {
            world
                .client
                .register_merchant(shop, &world.text(name), &category);
        }
        world
    }
    fn create(
        &self,
        id: u64,
        guardians: &[usize],
        threshold: u32,
    ) -> Outcome<(), soroban_sdk::ConversionError> {
        let mut signers = Vec::new(&self.env);
        for i in guardians {
            signers.push_back(pk_to_bytesn(&self.env, &self.guardians[*i].public_key_hex));
        }
        self.client.try_create_program(
            &self.donor,
            &id,
            &self.text("Relief Cohort Alpha"),
            &ProgramMode::HumanitarianAid,
            &self.sac.address(),
            &VOUCHER,
            &(CAT_FOOD | CAT_MEDICINE),
            &self.bytes(&tree(&ALL).0),
            &1,
            &END,
            &signers,
            &threshold,
        )
    }
    fn text(&self, value: &str) -> String {
        String::from_str(&self.env, value)
    }
    fn addresses(&self, list: &[&Address]) -> Vec<Address> {
        Vec::from_iter(&self.env, list.iter().map(|a| (*a).clone()))
    }
    fn mint(&self, to: &Address, amount: i128) {
        StellarAssetClient::new(&self.env, &self.sac.address()).mint(to, &amount);
    }
    fn bytes(&self, value: &Fr) -> BytesN<32> {
        BytesN::from_array(&self.env, &fr_to_be_bytes(value))
    }
    fn fund(&self, amount: i128) -> i128 {
        self.donate(&self.donor, amount).unwrap().unwrap()
    }
    fn donate(&self, donor: &Address, amount: i128) -> Outcome<i128> {
        let target = MuxedAddress::new(self.client.address.clone(), PROGRAM);
        self.client.try_fund_program_muxed(donor, &target, &amount)
    }
    /// Household `i` claims into a new address.
    fn claimed(&self, i: usize) -> Address {
        let me = Address::generate(&self.env);
        let proof = self.prove(&ALL, i, 1, &me);
        self.client
            .claim_voucher_zk(&PROGRAM, &me, &self.marker(i, 1), &proof);
        me
    }
    fn set_shop(&self, shop: &Address, name: &str, category: u32, active: bool) -> Outcome<u64> {
        let name = self.text(name);
        let message = self
            .client
            .preview_pqc_merchant_msg(&PROGRAM, shop, &name, &category, &active);
        let approvals = self.sign(&message, &[0, 1]);
        self.client
            .try_pqc_set_merchant(&PROGRAM, shop, &name, &category, &active, &approvals)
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
        let proof = prove_eligibility(&keys().0, circuit, [99; 32]);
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
            let key = &self.guardians[*i as usize];
            approvals.push_back(sign_ml_dsa_approval(&self.env, *i, key, message));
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

    let pay = |shop: &Address, amount: i128| {
        w.client
            .try_redeem_voucher(&PROGRAM, &me, shop, &amount, &0)
    };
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
    w.client
        .register_merchant(&w.grocer, &w.text("Corner Grocer"), &CAT_FOOD);
    let shops = w.client.get_shops(&PROGRAM);
    assert_eq!(shops.len(), 1);
    let shop = shops.get_unchecked(0);
    assert_eq!(
        (shop.name, shop.settled, shop.payments, shop.local),
        (w.text("Corner Grocer"), 300_000_000, 1, false)
    );
    let stats = w.client.get_global_stats();
    assert_eq!((stats.programs_count, stats.merchants_count), (1, 2));
    assert_eq!(stats.total_zk_claims, 1);
}

#[test]
fn guardians_pause_claims_and_payments_but_not_refunds() {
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
        w.client
            .try_redeem_voucher(&PROGRAM, &me, &w.grocer, &1, &0),
        Err(Ok(VaultError::ProgramPaused))
    );

    let refund = || {
        w.client
            .try_refund_expired(&PROGRAM, &w.addresses(&[&w.donor]))
    };
    assert_eq!(refund(), Err(Ok(VaultError::ProgramNotExpired)));
    w.env.ledger().set_timestamp(END);
    let before = w.token.balance(&w.donor);
    assert_eq!(refund(), Ok(Ok(3 * VOUCHER)));
    assert_eq!(w.token.balance(&w.donor), before + 3 * VOUCHER);
    assert_eq!(refund(), Err(Ok(VaultError::NothingToRefund)));
    // The claimed voucher is untouched and still spendable.
    w.pause(false);
    let left = w
        .client
        .redeem_voucher(&PROGRAM, &me, &w.grocer, &VOUCHER, &0);
    assert_eq!(left, 0);
    assert_eq!(w.token.balance(&w.client.address), 0);
    assert_eq!(w.client.get_global_stats().total_pqc_actions, 4);
}

#[test]
fn a_signature_only_counts_with_the_key_the_program_committed_to() {
    let w = World::new();
    let message = w.client.preview_pqc_pause_msg(&PROGRAM, &true);
    let send =
        |approvals: Vec<MlDsaApproval>| w.client.try_pqc_set_paused(&PROGRAM, &true, &approvals);
    let wrong = Err(Ok(VaultError::WrongGuardianKey));
    let good = w.sign(&message, &[0, 1]);

    // A stranger's signature is valid for the stranger's own key.
    let stranger = ml_dsa_87_keygen_from_seed([9u8; 32]);
    let mut approvals = good.clone();
    approvals.set(1, sign_ml_dsa_approval(&w.env, 1, &stranger, &message));
    assert_eq!(send(approvals), wrong);
    // One guardian cannot sign in another's place.
    let mut approvals = good.clone();
    approvals.set(
        1,
        sign_ml_dsa_approval(&w.env, 1, &w.guardians[0], &message),
    );
    assert_eq!(send(approvals), wrong);
    // The right key does not help a signature made with another one.
    let mut approvals = good.clone();
    let mut forged = sign_ml_dsa_approval(&w.env, 1, &stranger, &message);
    forged.public_key = good.get_unchecked(1).public_key;
    approvals.set(1, forged);
    assert!(send(approvals).is_err());

    assert!(!w.client.get_program(&PROGRAM).paused);
    send(good).unwrap().unwrap();
    let key = pk_to_bytesn(&w.env, &w.guardians[0].public_key_hex);
    let print: BytesN<32> = w.env.crypto().sha256(key.as_ref()).into();
    assert_eq!(w.client.get_guardians(&PROGRAM).get(0), Some(print));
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
        revoke(core::slice::from_ref(&lost), &[2]),
        Err(Ok(VaultError::InsufficientPqcApprovals))
    );
    // Approvals name the exact cards.
    let message = w
        .client
        .preview_pqc_revoke_msg(&PROGRAM, &w.list(&[w.marker(2, 1)]));
    let approvals = w.sign(&message, &[0, 1]);
    assert!(w
        .client
        .try_pqc_revoke_nullifiers(&PROGRAM, &w.list(core::slice::from_ref(&lost)), &approvals)
        .is_err());
    // An alias of the marker would never match a claim, so it is refused.
    let r = U256::from_be_bytes(&w.env, &Bytes::from_array(&w.env, &scalar_modulus()));
    let alias = U256::from_be_bytes(&w.env, &lost.clone().into()).add(&r);
    let alias: BytesN<32> = alias.to_be_bytes().try_into().unwrap();
    assert_eq!(
        revoke(&[alias], &[0, 1]),
        Err(Ok(VaultError::NonCanonicalNullifier))
    );

    assert_eq!(revoke(core::slice::from_ref(&lost), &[0, 2]), Ok(Ok(1)));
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

#[test]
fn unclaimed_money_returns_to_every_donor_in_exact_shares() {
    let w = World::new();
    // Uneven amounts, and one so large that its product needs 256 bits.
    let amounts = [1, 3, 7, 333_333_333, 999_999_999, (1i128 << 100) + 1];
    let donors = amounts.map(|amount| {
        let donor = Address::generate(&w.env);
        w.mint(&donor, amount);
        w.donate(&donor, amount).unwrap().unwrap();
        donor
    });
    // A donor may give again, right away or after others.
    w.donate(&donors[5], 0).unwrap_err().unwrap();
    w.fund(5);
    w.fund(6);
    let me = w.claimed(0);
    let program = w.client.get_program(&PROGRAM);
    assert_eq!(program.donors_count, 7);
    let list = w.client.get_donors(&PROGRAM, &None, &20);
    let order: std::vec::Vec<_> = list.iter().map(|d| d.donor).collect();
    let newest: std::vec::Vec<_> = donors.iter().rev().chain([&w.donor]).cloned().collect();
    assert_eq!(order, newest);
    // The list can be read in pages.
    let page = w.client.get_donors(&PROGRAM, &Some(order[3].clone()), &2);
    assert_eq!(page, list.slice(4..6));
    let end = w.client.get_donors(&PROGRAM, &Some(order[6].clone()), &2);
    assert!(end.is_empty());

    let (funded, unclaimed) = (program.total_funded, program.total_funded - VOUCHER);
    assert_eq!(list.iter().map(|d| d.given).sum::<i128>(), funded);
    assert_eq!(list.iter().map(|d| d.share).sum::<i128>(), unclaimed);
    assert_eq!(
        w.client.get_donor(&PROGRAM, &w.donor),
        list.get_unchecked(6)
    );
    for d in list.iter() {
        // |share - unclaimed * given / funded| < 1 per gift, cross-multiplied.
        let wide = |n: i128| U256::from_u128(&w.env, n as u128);
        let (got, exact) = (
            wide(d.share).mul(&wide(funded)),
            wide(unclaimed).mul(&wide(d.given)),
        );
        let gap = if got > exact {
            got.sub(&exact)
        } else {
            exact.sub(&got)
        };
        assert!(gap < wide(2 * funded) && d.share <= d.given);
    }

    w.env.ledger().set_timestamp(END);
    let refund = |list: &[&Address]| w.client.try_refund_expired(&PROGRAM, &w.addresses(list));
    let share = |donor: &Address| w.client.get_donor(&PROGRAM, donor).share;
    let nothing = Err(Ok(VaultError::NothingToRefund));
    // Late money would change the shares.
    assert_eq!(w.donate(&w.donor, 1), Err(Ok(VaultError::ProgramExpired)));
    // One donor who cannot receive the asset does not hold up the others.
    w.sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let asset = StellarAssetClient::new(&w.env, &w.sac.address());
    asset.set_authorized(&donors[4], &false);
    let held = share(&donors[4]);
    let before = w.token.balance(&w.donor);
    // A donor named twice is paid once, and a stranger is paid nothing.
    let head = share(&donors[3]);
    assert_eq!(refund(&[&donors[3], &me, &donors[3]]), Ok(Ok(head)));
    let all: std::vec::Vec<_> = newest.iter().collect();
    assert_eq!(refund(&all), Ok(Ok(unclaimed - head - held)));
    assert_eq!(refund(&all), nothing);
    assert_eq!(refund(&[]), nothing);
    assert_eq!(refund(&[&me; 21]), Err(Ok(VaultError::TooManyDonors)));
    asset.set_authorized(&donors[4], &true);
    assert_eq!(refund(&[&donors[4]]), Ok(Ok(held)));
    for donor in &donors {
        assert_eq!(w.token.balance(donor), share(donor));
    }
    assert_eq!(w.token.balance(&w.donor), before + share(&w.donor));
    assert_eq!(w.client.get_program(&PROGRAM).total_refunded, unclaimed);
    // Exactly the claimed voucher is left, and it can be spent.
    assert_eq!(w.token.balance(&w.client.address), VOUCHER);
    w.client
        .redeem_voucher(&PROGRAM, &me, &w.grocer, &VOUCHER, &0);
}

#[test]
fn guardians_can_close_a_program_early_and_only_donors_gain() {
    let w = World::new();
    let me = w.claimed(0);
    let message = w.client.preview_pqc_close_msg(&PROGRAM);
    let close = |signers: &[u32]| {
        w.client
            .try_pqc_close_program(&PROGRAM, &w.sign(&message, signers))
    };
    assert_eq!(close(&[2]), Err(Ok(VaultError::InsufficientPqcApprovals)));
    assert_eq!(close(&[0, 2]), Ok(Ok(1)));
    assert_eq!(close(&[0, 2]), Err(Ok(VaultError::ProgramExpired)));
    let proof = w.prove(&ALL, 1, 1, &me);
    assert_eq!(
        w.client
            .try_claim_voucher_zk(&PROGRAM, &me, &w.marker(1, 1), &proof),
        Err(Ok(VaultError::ProgramExpired))
    );
    let donors = w.addresses(&[&w.donor]);
    assert_eq!(w.client.refund_expired(&PROGRAM, &donors), 3 * VOUCHER);
    assert_eq!(w.token.balance(&w.donor), 5_000_000_000 - VOUCHER);
    let left = w.client.redeem_voucher(&PROGRAM, &me, &w.grocer, &1, &0);
    assert_eq!(left, VOUCHER - 1);
}

#[test]
fn guardians_add_change_and_stop_shops_for_one_program() {
    let w = World::new();
    let me = w.claimed(0);
    let [pharmacy, stranger] = std::array::from_fn(|_| Address::generate(&w.env));
    let pay = |shop: &Address| w.client.try_redeem_voucher(&PROGRAM, &me, shop, &10, &0);
    let invalid = Err(Ok(VaultError::InvalidMerchant));
    let unknown = Err(Ok(VaultError::MerchantNotRegistered));

    assert_eq!(pay(&pharmacy), unknown);
    let vault = w.client.address.clone();
    assert_eq!(w.set_shop(&vault, "Vault", CAT_FOOD, true), invalid);
    assert_eq!(w.set_shop(&pharmacy, "", CAT_FOOD, true), invalid);
    let long = "x".repeat(65);
    assert_eq!(w.set_shop(&pharmacy, &long, CAT_FOOD, true), invalid);
    assert_eq!(w.set_shop(&pharmacy, "Shop", 1 << 8, true), invalid);
    assert_eq!(
        w.set_shop(&pharmacy, "Shop", CAT_TRAVEL, true),
        Err(Ok(VaultError::CategoryNotAllowed))
    );

    // Approvals name the exact shop.
    let name = w.text("Village Pharmacy");
    let message =
        w.client
            .preview_pqc_merchant_msg(&PROGRAM, &pharmacy, &name, &CAT_MEDICINE, &true);
    let approvals = w.sign(&message, &[0, 1]);
    let set = |shop: &Address| {
        w.client
            .try_pqc_set_merchant(&PROGRAM, shop, &name, &CAT_MEDICINE, &true, &approvals)
    };
    assert!(set(&stranger).is_err());
    assert_eq!(set(&pharmacy), Ok(Ok(1)));
    assert!(set(&pharmacy).is_err());
    assert_eq!(pay(&pharmacy), Ok(Ok(VOUCHER - 10)));

    // The other program does not know the shop.
    assert_eq!(w.create(PROGRAM + 1, &[0, 1, 2], 2), Ok(Ok(())));
    let other = PROGRAM + 1;
    assert_eq!(w.client.get_shops(&other).len(), 1);
    assert_eq!(
        w.client.try_redeem_voucher(&other, &me, &pharmacy, &10, &0),
        unknown
    );

    // Stopping a default shop affects this program only, and can be undone.
    assert!(w
        .set_shop(&w.grocer, "Fresh Grocer", CAT_FOOD, false)
        .is_ok());
    assert_eq!(pay(&w.grocer), unknown);
    let shops = w.client.get_shops(&PROGRAM);
    assert_eq!(shops.len(), 2);
    let (grocer, added) = (shops.get_unchecked(0), shops.get_unchecked(1));
    assert_eq!((grocer.active, grocer.local), (false, true));
    assert_eq!((added.active, added.local), (true, true));
    assert_eq!((added.name, added.settled, added.payments), (name, 10, 1));
    assert!(w.client.get_shops(&other).get_unchecked(0).active);
    assert!(w
        .set_shop(&w.grocer, "Fresh Grocer", CAT_FOOD, true)
        .is_ok());
    assert_eq!(pay(&w.grocer), Ok(Ok(VOUCHER - 20)));
}

#[test]
fn a_bill_is_found_by_its_code_and_paid_once() {
    let w = World::new();
    let me = w.claimed(0);
    let [till, rival] = std::array::from_fn(|_| Address::generate(&w.env));
    let open = |till: &Address, shop: &Address, amount: i128, code: u32, reference: u64| {
        w.client
            .try_open_bill(till, &PROGRAM, shop, &amount, &code, &reference)
    };
    let invalid = Err(Ok(VaultError::InvalidAmount));
    assert_eq!(open(&till, &w.grocer, 0, 42, 7), invalid);
    assert_eq!(open(&till, &w.grocer, 90, 1_000_000, 7), invalid);
    assert_eq!(open(&till, &w.grocer, 90, 42, 0), invalid);
    assert_eq!(
        open(&till, &w.airline, 90, 42, 7),
        Err(Ok(VaultError::CategoryNotAllowed))
    );
    let bill = open(&till, &w.grocer, 90, 42, 7).unwrap().unwrap();
    assert_eq!(w.client.get_bill(&PROGRAM, &42), Some(bill.clone()));
    assert_eq!(w.client.get_bill(&PROGRAM, &43), None);
    assert_eq!(
        open(&rival, &w.grocer, 1, 42, 8),
        Err(Ok(VaultError::BillCodeTaken))
    );

    let pay = || {
        w.client
            .try_redeem_voucher(&PROGRAM, &me, &bill.merchant, &bill.amount, &bill.reference)
    };
    let paid = || w.client.get_bill_payment(&PROGRAM, &w.grocer, &7);
    assert_eq!(paid(), 0);
    assert_eq!(pay(), Ok(Ok(VOUCHER - 90)));
    assert_eq!(paid(), 90);
    assert_eq!(pay(), Err(Ok(VaultError::BillAlreadyPaid)));
    assert_eq!(w.token.balance(&w.grocer), 90);

    // The till can reuse its code. Others can once it runs out.
    assert!(open(&till, &w.grocer, 50, 42, 9).is_ok());
    w.env.ledger().set_timestamp(START + BILL_SECONDS);
    assert_eq!(w.client.get_bill(&PROGRAM, &42), None);
    assert!(open(&rival, &w.grocer, 1, 42, 8).is_ok());
}

#[test]
fn a_paused_program_takes_no_bills() {
    let w = World::new();
    let till = Address::generate(&w.env);
    let open = || {
        w.client
            .try_open_bill(&till, &PROGRAM, &w.grocer, &90, &42, &7)
    };
    w.pause(true);
    assert_eq!(open(), Err(Ok(VaultError::ProgramPaused)));
    assert_eq!(w.client.get_bill(&PROGRAM, &42), None);
    w.pause(false);
    assert!(open().is_ok());
}

#[test]
fn a_bill_outlives_a_short_default_lifetime() {
    let w = World::new();
    let till = Address::generate(&w.env);
    // A network may drop temporary entries after a single ledger by default.
    w.env.ledger().set_min_temp_entry_ttl(1);
    w.client.open_bill(&till, &PROGRAM, &w.grocer, &90, &42, &7);
    // Ledgers can also close faster than the usual five seconds.
    for (seconds, ledgers) in [(300, 60), (299, 119), (0, 120)] {
        w.env.ledger().with_mut(|l| {
            l.timestamp += seconds;
            l.sequence_number += ledgers;
        });
        assert!(w.client.get_bill(&PROGRAM, &42).is_some());
    }
    // The clock ends the bill, never the storage.
    w.env.ledger().set_timestamp(START + BILL_SECONDS);
    assert_eq!(w.client.get_bill(&PROGRAM, &42), None);
}

#[test]
fn a_program_needs_distinct_guardians() {
    let w = World::new();
    let invalid = Err(Ok(VaultError::InvalidPqcConfig));
    assert_eq!(w.create(5, &[0, 0, 1], 2), invalid);
    assert_eq!(w.create(5, &[], 0), invalid);
    assert_eq!(w.create(5, &[0], 0), invalid);
    assert_eq!(w.create(5, &[0], 2), invalid);
    let taken = Err(Ok(VaultError::ProgramAlreadyExists));
    assert_eq!(w.create(PROGRAM, &[0], 1), taken);
    assert_eq!(w.create(0, &[0], 1), taken);
    assert_eq!(w.create(5, &[0], 1), Ok(Ok(())));
    assert_eq!(w.client.get_guardians(&5).len(), 1);
}

#[test]
fn entries_outlive_a_month_of_claims() {
    let w = World::new();
    let me = w.claimed(0);
    let keys = [
        DataKey::Program(PROGRAM),
        DataKey::Guardians(PROGRAM),
        DataKey::Donor(PROGRAM, w.donor.clone()),
        DataKey::Merchant(w.grocer.clone()),
        DataKey::Voucher(PROGRAM, me),
        DataKey::Nullifier(PROGRAM, w.marker(0, 1)),
    ];
    w.env.as_contract(&w.client.address, || {
        for key in &keys {
            assert_eq!(w.env.storage().persistent().get_ttl(key), KEEP_FOR);
        }
    });
    let vault = &w.client.address;
    let deployer = w.env.deployer();
    assert_eq!(deployer.get_contract_instance_ttl(vault), KEEP_FOR);
    // Nobody who claims or pays is charged for storing the contract's code.
    assert!(deployer.get_contract_code_ttl(vault) < KEEP_BELOW);
}

/// Testnet allows 400M instructions, 200 written entries and 16,384 event bytes.
#[test]
fn a_full_page_of_refunds_fits_one_transaction() {
    let w = World::new();
    for _ in 1..MAX_DONORS_PER_CALL {
        let donor = Address::generate(&w.env);
        w.mint(&donor, VOUCHER);
        w.donate(&donor, VOUCHER).unwrap().unwrap();
    }
    w.env.ledger().set_timestamp(END);
    let list = w.client.get_donors(&PROGRAM, &None, &u32::MAX);
    let donors = Vec::from_iter(&w.env, list.iter().map(|d| d.donor));
    assert_eq!(w.client.refund_expired(&PROGRAM, &donors), 23 * VOUCHER);
    let used = w.env.cost_estimate().resources();
    assert!(used.instructions < 200_000_000);
    assert!(used.write_entries < 100);
    assert!(used.contract_events_size_bytes < 14_000);
}

#[test]
fn a_donor_can_give_a_hundred_separate_times() {
    let w = World::new();
    let other = Address::generate(&w.env);
    w.mint(&other, 1_000);
    // The first gift was made when the world was set up. Gifts in a row join it.
    for _ in 0..MAX_GIFTS + 5 {
        w.fund(1);
    }
    for _ in 1..MAX_GIFTS {
        w.donate(&other, 1).unwrap().unwrap();
        w.fund(1);
    }
    w.donate(&other, 1).unwrap().unwrap();
    assert_eq!(w.donate(&w.donor, 1), Err(Ok(VaultError::TooManyGifts)));
    w.env.ledger().set_timestamp(END);
    let donors = w.addresses(&[&w.donor, &other]);
    let total = w.client.get_program(&PROGRAM).total_funded;
    assert_eq!(w.client.refund_expired(&PROGRAM, &donors), total);
    assert_eq!(w.token.balance(&other), 1_000);
    assert_eq!(w.token.balance(&w.client.address), 0);
}
