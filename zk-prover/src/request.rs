//! Requests the browser makes of the prover, kept separate from the WebAssembly
//! boundary so they can be tested natively.
use super::*;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Request {
    /// Agency: commit a household list to one root and hand out inclusion paths.
    Tree { credentials: Vec<Credential> },
    /// Household: which root and claim marker does this credential belong to?
    Inspect(Claim),
    /// Household: prove eligibility for one recipient address.
    Prove {
        #[serde(flatten)]
        claim: Claim,
        recipient: String,
        entropy: [u8; 32],
    },
}

#[derive(Deserialize)]
pub struct Credential {
    secret: String,
    salt: String,
}

impl Credential {
    fn parts(&self) -> (Fr, Fr) {
        (
            fr_from_hex_or_str(&self.secret),
            fr_from_hex_or_str(&self.salt),
        )
    }
}

#[derive(Deserialize)]
pub struct Claim {
    #[serde(flatten)]
    credential: Credential,
    index: usize,
    /// Path from the leaf upwards. Levels left out are empty subtrees.
    siblings: Vec<String>,
    program: u64,
    epoch: u64,
    denomination: u64,
}

#[derive(Serialize, Deserialize)]
pub struct Tree {
    pub root: String,
    pub paths: Vec<Vec<String>>,
}

#[derive(Serialize, Deserialize)]
pub struct Inspection {
    pub root: String,
    pub nullifier: String,
}

fn to_hex(v: &Fr) -> String {
    hex::encode(fr_to_be_bytes(v))
}

/// Levels a list of this size occupies. The levels above it are empty.
fn used_levels(households: usize) -> usize {
    households.next_power_of_two().trailing_zeros() as usize
}

impl Claim {
    fn circuit(&self, recipient: &str) -> EligibilityCircuit {
        assert!(self.index < 1 << MERKLE_DEPTH, "index outside the tree");
        assert!(self.siblings.len() <= MERKLE_DEPTH, "path too long");
        let (secret, salt) = self.credential.parts();
        let mut siblings = [Fr::from(0u64); MERKLE_DEPTH];
        let mut empty = Fr::from(0u64);
        let mut node = compute_leaf(secret, salt);
        for (level, slot) in siblings.iter_mut().enumerate() {
            *slot = match self.siblings.get(level) {
                Some(s) => Fr::from_be_bytes_mod_order(&hex::decode(s).expect("path hex")),
                None => empty,
            };
            node = if self.index >> level & 1 == 1 {
                hash2(*slot, node)
            } else {
                hash2(node, *slot)
            };
            empty = hash2(empty, empty);
        }
        let epoch = compute_program_epoch_hash(self.program, self.epoch, self.denomination.into());
        EligibilityCircuit {
            merkle_root: Some(node),
            nullifier_hash: Some(compute_nullifier(secret, epoch)),
            program_epoch_hash: Some(epoch),
            recipient_hash: Some(compute_recipient_hash(recipient)),
            secret: Some(secret),
            salt: Some(salt),
            path_siblings: siblings.map(Some),
            path_is_right: std::array::from_fn(|level| Some(self.index >> level & 1 == 1)),
        }
    }
}

pub fn handle(req: Request, params: &[u8]) -> Vec<u8> {
    match req {
        Request::Tree { credentials } => {
            assert!(
                !credentials.is_empty() && credentials.len() <= 1 << MERKLE_DEPTH,
                "between 1 and 256 households"
            );
            let leaves: Vec<_> = credentials
                .iter()
                .map(|c| {
                    let (secret, salt) = c.parts();
                    compute_leaf(secret, salt)
                })
                .collect();
            let (root, layers) = build_merkle_tree(&leaves);
            let levels = used_levels(leaves.len());
            let paths = (0..leaves.len())
                .map(|i| {
                    let (siblings, _) = merkle_proof(&layers, i);
                    siblings[..levels].iter().map(to_hex).collect()
                })
                .collect();
            serde_json::to_vec(&Tree {
                root: to_hex(&root),
                paths,
            })
        }
        Request::Inspect(claim) => {
            let c = claim.circuit("");
            serde_json::to_vec(&Inspection {
                root: to_hex(&c.merkle_root.unwrap()),
                nullifier: to_hex(&c.nullifier_hash.unwrap()),
            })
        }
        Request::Prove {
            claim,
            recipient,
            entropy,
        } => {
            let pk =
                ProvingKey::<Bn254>::deserialize_uncompressed(params).expect("proving parameters");
            let c = claim.circuit(&recipient);
            let proof = prove_eligibility(&pk, c.clone(), entropy);
            serde_json::to_vec(&SorobanProofJson {
                a_g1: hex::encode(g1_to_soroban_bytes(&proof.a)),
                b_g2: hex::encode(g2_to_soroban_bytes(&proof.b)),
                c_g1: hex::encode(g1_to_soroban_bytes(&proof.c)),
                merkle_root: to_hex(&c.merkle_root.unwrap()),
                nullifier_hash: to_hex(&c.nullifier_hash.unwrap()),
                program_epoch_hash: to_hex(&c.program_epoch_hash.unwrap()),
                recipient_hash: to_hex(&c.recipient_hash.unwrap()),
            })
        }
    }
    .expect("output")
}

#[cfg(test)]
mod test {
    use super::*;

    fn tree(n: usize) -> Tree {
        let credentials: Vec<_> = (0..n)
            .map(|i| serde_json::json!({ "secret": format!("s{i}"), "salt": format!("t{i}") }))
            .collect();
        let req = serde_json::json!({ "op": "tree", "credentials": credentials });
        serde_json::from_slice(&handle(serde_json::from_value(req).unwrap(), &[])).unwrap()
    }

    fn inspect(i: usize, siblings: &[String]) -> Inspection {
        let req = serde_json::json!({
            "op": "inspect", "secret": format!("s{i}"), "salt": format!("t{i}"), "index": i,
            "siblings": siblings, "program": 7, "epoch": 1, "denomination": 500,
        });
        serde_json::from_slice(&handle(serde_json::from_value(req).unwrap(), &[])).unwrap()
    }

    #[test]
    fn every_household_reaches_the_published_root() {
        for (n, levels) in [(1, 0), (2, 1), (5, 3), (12, 4), (256, 8)] {
            let t = tree(n);
            assert_eq!(t.paths.len(), n);
            let mut markers = std::collections::BTreeSet::new();
            for i in [0, n / 2, n - 1] {
                assert_eq!(t.paths[i].len(), levels);
                let found = inspect(i, &t.paths[i]);
                assert_eq!(found.root, t.root);
                markers.insert(found.nullifier);
            }
            assert_eq!(markers.len(), n.min(3));
        }
    }

    #[test]
    fn a_household_outside_the_list_misses_the_root() {
        let t = tree(12);
        assert_ne!(inspect(12, &t.paths[0]).root, t.root);
        assert_ne!(inspect(3, &t.paths[4]).root, t.root);
    }
}
