use ark_bn254::{Bn254, Fq, Fq2, Fr, G1Affine, G2Affine};
use ark_ec::AffineRepr;
use ark_ff::{BigInt, BigInteger, Field, PrimeField};
use ark_groth16::{prepare_verifying_key, Groth16, Proof, ProvingKey, VerifyingKey};
use ark_r1cs_std::{
    alloc::AllocVar,
    boolean::Boolean,
    eq::EqGadget,
    fields::{fp::FpVar, FieldVar},
};
use ark_relations::r1cs::{
    ConstraintSynthesizer, ConstraintSystem, ConstraintSystemRef, SynthesisError,
};
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use fips204::ml_dsa_87;
use fips204::traits::{KeyGen, SerDes, Signer, Verifier};
use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::OnceLock;

mod poseidon_constants;
use poseidon_constants::{MDS, ROUND_CONSTANTS};

#[cfg(target_arch = "wasm32")]
mod browser;
mod request;
pub use request::{handle, Request};

/// Depth of the eligibility Merkle tree (2^12 = 4,096 leaves). The on-chain cost
/// of checking a proof does not depend on it.
pub const MERKLE_DEPTH: usize = 12;

/// Circomlib Poseidon rounds for two inputs (state width 3, x^5 S-box).
const FULL_ROUNDS: usize = 8;
const PARTIAL_ROUNDS: usize = 57;

/// Rows for the three elements of the Poseidon state.
type Rows = Vec<[Fr; 3]>;

/// Round constants and MDS matrix as field elements.
fn poseidon_params() -> &'static (Rows, Rows) {
    static PARAMS: OnceLock<(Rows, Rows)> = OnceLock::new();
    PARAMS.get_or_init(|| {
        let rows = |limbs: &[[u64; 4]]| {
            limbs
                .chunks(3)
                .map(|row| [0, 1, 2].map(|i| Fr::from(BigInt::new(row[i]))))
                .collect()
        };
        (rows(&ROUND_CONSTANTS), rows(&MDS))
    })
}

/// Number of state elements that go through the S-box in this round.
fn sbox_count(round: usize) -> usize {
    let half = FULL_ROUNDS / 2;
    if round < half || round >= half + PARTIAL_ROUNDS {
        3
    } else {
        1
    }
}

/// Native 2-to-1 Poseidon hash over BN254 Fr, identical to circomlib `Poseidon(2)`.
///
/// The hash must be one-way: a caller who can find preimages can build a
/// Merkle path to any public root and claim without being enrolled.
pub fn hash2(left: Fr, right: Fr) -> Fr {
    let (constants, mds) = poseidon_params();
    let mut state = [Fr::from(0u64), left, right];
    for (round, constants) in constants.iter().enumerate() {
        for (x, c) in state.iter_mut().zip(constants) {
            *x += c;
        }
        for x in state.iter_mut().take(sbox_count(round)) {
            *x *= x.square().square();
        }
        state = [0, 1, 2].map(|i| (0..3).map(|j| mds[i][j] * state[j]).sum());
    }
    state[0]
}

/// R1CS gadget for the same Poseidon hash.
fn hash2_var(left: &FpVar<Fr>, right: &FpVar<Fr>) -> Result<FpVar<Fr>, SynthesisError> {
    let (constants, mds) = poseidon_params();
    let mut state = [FpVar::zero(), left.clone(), right.clone()];
    for (round, constants) in constants.iter().enumerate() {
        for (x, c) in state.iter_mut().zip(constants) {
            *x += *c;
        }
        for x in state.iter_mut().take(sbox_count(round)) {
            let x4 = x.square()?.square()?;
            *x = &x4 * &*x;
        }
        state = [0, 1, 2].map(|i| (0..3).fold(FpVar::zero(), |acc, j| acc + &state[j] * mds[i][j]));
    }
    let [out, _, _] = state;
    Ok(out)
}

/// Compute a Merkle leaf commitment from (secret, salt).
pub fn compute_leaf(secret: Fr, salt: Fr) -> Fr {
    hash2(secret, salt)
}

/// Compute a deterministic epoch nullifier = H(secret, program_epoch_hash).
pub fn compute_nullifier(secret: Fr, program_epoch_hash: Fr) -> Fr {
    hash2(secret, program_epoch_hash)
}

/// Compute program_epoch_hash matching on-chain Soroban SHA-256 -> Bn254Fr reduction:
/// SHA256("SR_EPOCH_V1" || program_id_be_u64 || epoch_be_u64 || denomination_be_i128) mod r.
pub fn compute_program_epoch_hash(program_id: u64, epoch: u64, denomination: i128) -> Fr {
    let mut h = Sha256::new();
    h.update(b"SR_EPOCH_V1");
    h.update(program_id.to_be_bytes());
    h.update(epoch.to_be_bytes());
    h.update(denomination.to_be_bytes());
    Fr::from_be_bytes_mod_order(&h.finalize())
}

/// Compute recipient_hash matching on-chain Soroban SHA-256 -> Bn254Fr reduction:
/// SHA256("SR_RECIP_V1" || recipient_strkey_ascii) mod r.
pub fn compute_recipient_hash(recipient_strkey: &str) -> Fr {
    let mut h = Sha256::new();
    h.update(b"SR_RECIP_V1");
    h.update(recipient_strkey.as_bytes());
    Fr::from_be_bytes_mod_order(&h.finalize())
}

/// Roots of empty subtrees, from a single empty leaf upwards.
fn empty_subtrees() -> &'static [Fr; MERKLE_DEPTH] {
    static EMPTY: OnceLock<[Fr; MERKLE_DEPTH]> = OnceLock::new();
    EMPTY.get_or_init(|| {
        let mut node = Fr::from(0u64);
        std::array::from_fn(|_| {
            let empty = node;
            node = hash2(empty, empty);
            empty
        })
    })
}

/// Merkle tree of fixed depth MERKLE_DEPTH as (root, layers). Layers hold only
/// the occupied nodes, so the cost follows the list and not the tree's capacity.
pub fn build_merkle_tree(leaves: &[Fr]) -> (Fr, Vec<Vec<Fr>>) {
    assert!(
        !leaves.is_empty() && leaves.len() <= 1 << MERKLE_DEPTH,
        "between 1 and {} households",
        1 << MERKLE_DEPTH
    );
    let mut layers = vec![leaves.to_vec()];
    for empty in empty_subtrees() {
        let next = layers[layers.len() - 1]
            .chunks(2)
            .map(|pair| hash2(pair[0], *pair.get(1).unwrap_or(empty)))
            .collect();
        layers.push(next);
    }
    (layers[MERKLE_DEPTH][0], layers)
}

/// Extract Merkle sibling path & direction bits for leaf `index`.
pub fn merkle_proof(
    layers: &[Vec<Fr>],
    index: usize,
) -> ([Fr; MERKLE_DEPTH], [bool; MERKLE_DEPTH]) {
    let siblings = std::array::from_fn(|level| {
        let sibling = layers[level].get((index >> level) ^ 1);
        *sibling.unwrap_or(&empty_subtrees()[level])
    });
    let is_right = std::array::from_fn(|level| index >> level & 1 == 1);
    (siblings, is_right)
}

/// Real BN254 Groth16 Eligibility Circuit for SovereignRail.
/// Public inputs (in exact order matching Soroban `SovereignVault`):
///   0: merkle_root
///   1: nullifier_hash
///   2: program_epoch_hash
///   3: recipient_hash
#[derive(Clone)]
pub struct EligibilityCircuit {
    // Public inputs
    pub merkle_root: Option<Fr>,
    pub nullifier_hash: Option<Fr>,
    pub program_epoch_hash: Option<Fr>,
    pub recipient_hash: Option<Fr>,

    // Private witnesses
    pub secret: Option<Fr>,
    pub salt: Option<Fr>,
    pub path_siblings: [Option<Fr>; MERKLE_DEPTH],
    pub path_is_right: [Option<bool>; MERKLE_DEPTH],
}

impl EligibilityCircuit {
    pub fn empty() -> Self {
        Self {
            merkle_root: None,
            nullifier_hash: None,
            program_epoch_hash: None,
            recipient_hash: None,
            secret: None,
            salt: None,
            path_siblings: [None; MERKLE_DEPTH],
            path_is_right: [None; MERKLE_DEPTH],
        }
    }
}

impl ConstraintSynthesizer<Fr> for EligibilityCircuit {
    fn generate_constraints(self, cs: ConstraintSystemRef<Fr>) -> Result<(), SynthesisError> {
        // Allocate the 4 public inputs in exact order
        let root_pub = FpVar::new_input(cs.clone(), || {
            self.merkle_root.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let nullifier_pub = FpVar::new_input(cs.clone(), || {
            self.nullifier_hash.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let prog_epoch_pub = FpVar::new_input(cs.clone(), || {
            self.program_epoch_hash
                .ok_or(SynthesisError::AssignmentMissing)
        })?;
        let recipient_pub = FpVar::new_input(cs.clone(), || {
            self.recipient_hash.ok_or(SynthesisError::AssignmentMissing)
        })?;

        // Allocate private witnesses
        let secret_var = FpVar::new_witness(cs.clone(), || {
            self.secret.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let salt_var = FpVar::new_witness(cs.clone(), || {
            self.salt.ok_or(SynthesisError::AssignmentMissing)
        })?;

        // 1. Leaf = H(secret, salt)
        let mut current = hash2_var(&secret_var, &salt_var)?;

        // 2. Verify Merkle path up to merkle_root
        for i in 0..MERKLE_DEPTH {
            let sibling = FpVar::new_witness(cs.clone(), || {
                self.path_siblings[i].ok_or(SynthesisError::AssignmentMissing)
            })?;
            let is_right = Boolean::new_witness(cs.clone(), || {
                self.path_is_right[i].ok_or(SynthesisError::AssignmentMissing)
            })?;
            // If is_right == true, hash(sibling, current), else hash(current, sibling)
            let left = is_right.select(&sibling, &current)?;
            let right = is_right.select(&current, &sibling)?;
            current = hash2_var(&left, &right)?;
        }
        current.enforce_equal(&root_pub)?;

        // 3. Enforce deterministic nullifier = H(secret, program_epoch_hash)
        let computed_nullifier = hash2_var(&secret_var, &prog_epoch_pub)?;
        computed_nullifier.enforce_equal(&nullifier_pub)?;

        // 4. Bind recipient_hash into a non-trivial constraint so Groth16 malleability cannot strip it
        let recip_sq = recipient_pub.square()?;
        let recip_check = &recipient_pub * &recipient_pub;
        recip_sq.enforce_equal(&recip_check)?;

        Ok(())
    }
}

// --- Soroban CAP-80 BN254 Serialization Helpers (Ethereum / Soroban Big-Endian Format) ---

pub fn fq_to_be_bytes(v: &Fq) -> [u8; 32] {
    let bytes = v.into_bigint().to_bytes_be();
    let mut out = [0u8; 32];
    let offset = 32 - bytes.len();
    out[offset..].copy_from_slice(&bytes);
    out
}

pub fn fr_to_be_bytes(v: &Fr) -> [u8; 32] {
    let bytes = v.into_bigint().to_bytes_be();
    let mut out = [0u8; 32];
    let offset = 32 - bytes.len();
    out[offset..].copy_from_slice(&bytes);
    out
}

/// Soroban Bn254G1Affine: `be_bytes(X) || be_bytes(Y)` (64 bytes).
pub fn g1_to_soroban_bytes(p: &G1Affine) -> [u8; 64] {
    if p.is_zero() {
        return [0u8; 64];
    }
    let mut out = [0u8; 64];
    out[0..32].copy_from_slice(&fq_to_be_bytes(&p.x));
    out[32..64].copy_from_slice(&fq_to_be_bytes(&p.y));
    out
}

/// Soroban Bn254G2Affine: `be_bytes(X.c1) || be_bytes(X.c0) || be_bytes(Y.c1) || be_bytes(Y.c0)` (128 bytes).
pub fn g2_to_soroban_bytes(p: &G2Affine) -> [u8; 128] {
    if p.is_zero() {
        return [0u8; 128];
    }
    let x: &Fq2 = &p.x;
    let y: &Fq2 = &p.y;
    let mut out = [0u8; 128];
    out[0..32].copy_from_slice(&fq_to_be_bytes(&x.c1));
    out[32..64].copy_from_slice(&fq_to_be_bytes(&x.c0));
    out[64..96].copy_from_slice(&fq_to_be_bytes(&y.c1));
    out[96..128].copy_from_slice(&fq_to_be_bytes(&y.c0));
    out
}

/// Groth16 setup from operating system randomness that is never printed or saved.
/// Anyone who knows the randomness can forge proofs, so there is deliberately no
/// way to supply a seed. The operator who runs this is still a trusted party.
#[cfg(not(target_arch = "wasm32"))]
pub fn setup() -> (ProvingKey<Bn254>, VerifyingKey<Bn254>) {
    let mut seed = [0u8; 32];
    getrandom::getrandom(&mut seed).expect("operating system randomness");
    let mut rng = ChaCha20Rng::from_seed(seed);
    let circuit = EligibilityCircuit::empty();
    let pk = Groth16::<Bn254>::generate_random_parameters_with_reduction(circuit, &mut rng)
        .expect("Groth16 setup failed");
    let vk = pk.vk.clone();
    (pk, vk)
}

/// Check that saved parameters belong to this circuit and to the deployed key.
pub fn check_parameters(pk: &ProvingKey<Bn254>, deployed: &SorobanVkJson) -> Result<(), String> {
    if SorobanVkJson::from_vk(&pk.vk) != *deployed {
        return Err("parameters do not match the deployed verifying key".into());
    }
    let (secret, salt) = (Fr::from(1u64), Fr::from(2u64));
    let (root, layers) = build_merkle_tree(&[compute_leaf(secret, salt)]);
    let (siblings, is_right) = merkle_proof(&layers, 0);
    let (epoch, recipient) = (Fr::from(3u64), Fr::from(4u64));
    let nullifier = compute_nullifier(secret, epoch);
    let circuit = EligibilityCircuit {
        merkle_root: Some(root),
        nullifier_hash: Some(nullifier),
        program_epoch_hash: Some(epoch),
        recipient_hash: Some(recipient),
        secret: Some(secret),
        salt: Some(salt),
        path_siblings: siblings.map(Some),
        path_is_right: is_right.map(Some),
    };
    let cs = ConstraintSystem::<Fr>::new_ref();
    circuit
        .clone()
        .generate_constraints(cs.clone())
        .map_err(|e| e.to_string())?;
    // A mismatched key can panic inside the prover, so compare sizes first.
    if pk.a_query.len() != cs.num_instance_variables() + cs.num_witness_variables() {
        return Err("parameters were generated for a different circuit".into());
    }
    let proof = prove_eligibility(pk, circuit, [0; 32]);
    match Groth16::<Bn254>::verify_proof(
        &prepare_verifying_key(&pk.vk),
        &proof,
        &[root, nullifier, epoch, recipient],
    ) {
        Ok(true) => Ok(()),
        _ => Err("parameters were generated for a different circuit".into()),
    }
}

pub fn prove_eligibility(
    pk: &ProvingKey<Bn254>,
    circuit: EligibilityCircuit,
    seed: [u8; 32],
) -> Proof<Bn254> {
    let mut rng = ChaCha20Rng::from_seed(seed);
    Groth16::<Bn254>::create_random_proof_with_reduction(circuit, pk, &mut rng)
        .expect("Groth16 proof generation failed")
}

// --- JSON export types for CLI & Relayer integration ---

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct SorobanVkJson {
    pub alpha_g1: String,
    pub beta_g2: String,
    pub gamma_g2: String,
    pub delta_g2: String,
    pub ic: Vec<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct SorobanProofJson {
    pub a_g1: String,
    pub b_g2: String,
    pub c_g1: String,
    pub merkle_root: String,
    pub nullifier_hash: String,
    pub program_epoch_hash: String,
    pub recipient_hash: String,
}

impl SorobanVkJson {
    pub fn from_vk(vk: &VerifyingKey<Bn254>) -> Self {
        Self {
            alpha_g1: hex::encode(g1_to_soroban_bytes(&vk.alpha_g1)),
            beta_g2: hex::encode(g2_to_soroban_bytes(&vk.beta_g2)),
            gamma_g2: hex::encode(g2_to_soroban_bytes(&vk.gamma_g2)),
            delta_g2: hex::encode(g2_to_soroban_bytes(&vk.delta_g2)),
            ic: vk
                .gamma_abc_g1
                .iter()
                .map(|p| hex::encode(g1_to_soroban_bytes(p)))
                .collect(),
        }
    }
}

pub fn save_pk(pk: &ProvingKey<Bn254>, path: &str) {
    let mut bytes = Vec::new();
    pk.serialize_uncompressed(&mut bytes).expect("serialize pk");
    std::fs::write(path, bytes).expect("write pk");
}

pub fn load_pk(path: &str) -> ProvingKey<Bn254> {
    let bytes = std::fs::read(path).expect("read pk");
    ProvingKey::<Bn254>::deserialize_uncompressed(&bytes[..]).expect("deserialize pk")
}

// --- FIPS 204 ML-DSA-87 Post-Quantum Governance Helpers ---

/// Domain separation context. The vault checks signatures under the same one.
pub const PQC_CONTEXT: &[u8] = b"SovereignRail-v1";

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct MlDsaKeypairJson {
    pub public_key_hex: String,
    pub secret_key_hex: String,
    pub pk_bytes: usize,
    pub sk_bytes: usize,
}

pub fn ml_dsa_87_keygen_from_seed(seed: [u8; 32]) -> MlDsaKeypairJson {
    let (pk, sk) = ml_dsa_87::KG::keygen_from_seed(&seed);
    let pk_bytes = pk.into_bytes();
    let sk_bytes = sk.into_bytes();
    MlDsaKeypairJson {
        public_key_hex: hex::encode(pk_bytes),
        secret_key_hex: hex::encode(sk_bytes),
        pk_bytes: pk_bytes.len(),
        sk_bytes: sk_bytes.len(),
    }
}

pub fn ml_dsa_87_sign(sk_hex: &str, message: &[u8], context: &[u8]) -> String {
    let sk_vec = hex::decode(sk_hex).expect("valid sk hex");
    let sk_arr: [u8; ml_dsa_87::SK_LEN] = sk_vec.try_into().expect("exact ML-DSA-87 SK_LEN");
    let sk = ml_dsa_87::PrivateKey::try_from_bytes(sk_arr).expect("deserialize sk");
    let sig = sk.try_sign(message, context).expect("ML-DSA-87 sign");
    hex::encode(sig)
}

pub fn ml_dsa_87_verify_local(pk_hex: &str, message: &[u8], sig_hex: &str, context: &[u8]) -> bool {
    let pk_vec = hex::decode(pk_hex).expect("valid pk hex");
    let pk_arr: [u8; ml_dsa_87::PK_LEN] = pk_vec.try_into().expect("exact ML-DSA-87 PK_LEN");
    let pk = ml_dsa_87::PublicKey::try_from_bytes(pk_arr).expect("deserialize pk");
    let sig_vec = hex::decode(sig_hex).expect("valid sig hex");
    let sig_arr: [u8; ml_dsa_87::SIG_LEN] = sig_vec.try_into().expect("exact ML-DSA-87 SIG_LEN");
    pk.verify(message, &sig_arr, context)
}

pub fn fr_from_hex_or_str(s: &str) -> Fr {
    if let Some(stripped) = s.strip_prefix("0x") {
        let bytes = hex::decode(stripped).expect("valid hex");
        Fr::from_be_bytes_mod_order(&bytes)
    } else {
        let mut h = Sha256::new();
        h.update(s.as_bytes());
        Fr::from_be_bytes_mod_order(&h.finalize())
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use ark_r1cs_std::R1CSVar;

    #[test]
    fn hash_matches_circom_poseidon() {
        // circomlib Poseidon([1, 2])
        let expected =
            "7853200120776062878684798364095072458815029376092732009249414926327459813530";
        assert_eq!(hash2(Fr::from(1u64), Fr::from(2u64)).to_string(), expected);

        let cs = ConstraintSystem::<Fr>::new_ref();
        let l = FpVar::new_witness(cs.clone(), || Ok(Fr::from(1u64))).unwrap();
        let r = FpVar::new_witness(cs.clone(), || Ok(Fr::from(2u64))).unwrap();
        assert_eq!(
            hash2_var(&l, &r).unwrap().value().unwrap().to_string(),
            expected
        );
        assert!(cs.is_satisfied().unwrap());
    }

    #[test]
    fn each_setup_is_unique_and_checked() {
        let (pk, vk) = setup();
        let (_, other) = setup();
        assert_ne!(vk, other);
        assert_eq!(check_parameters(&pk, &SorobanVkJson::from_vk(&vk)), Ok(()));
        assert!(check_parameters(&pk, &SorobanVkJson::from_vk(&other)).is_err());
    }
}
