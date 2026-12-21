use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::env;
use zk_prover::*;

#[derive(Deserialize)]
struct ProveRequest {
    pk_path: String,
    secrets: Vec<String>,
    salts: Vec<String>,
    claim_index: usize,
    program_id: u64,
    epoch: u64,
    denomination: i128,
    recipient: String,
}

#[derive(Deserialize)]
struct TreeRequest {
    secrets: Vec<String>,
    salts: Vec<String>,
}

#[derive(Serialize)]
struct TreeResponse {
    merkle_root: String,
    leaves: Vec<String>,
    depth: usize,
}

#[derive(Deserialize)]
struct MlDsaSignRequest {
    secret_key_hex: String,
    message_hex: String,
    context: Option<String>,
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage: zk-prover <setup|check|tree|prove|pqc-keygen|pqc-sign> ...");
        std::process::exit(1);
    }

    match args[1].as_str() {
        "setup" => {
            let pk_out = args.get(2).map(|s| s.as_str()).unwrap_or("pk.bin");
            let vk_out = args.get(3).map(|s| s.as_str()).unwrap_or("vk.json");
            let (pk, vk) = setup();
            save_pk(&pk, pk_out);
            let vk_json = SorobanVkJson::from_vk(&vk);
            let serialized = serde_json::to_string_pretty(&vk_json).unwrap();
            std::fs::write(vk_out, &serialized).expect("write vk.json");
            println!("{serialized}");
        }
        "check" => {
            let vk = std::fs::read_to_string(&args[3]).expect("read vk.json");
            let vk = serde_json::from_str(&vk).expect("parse vk.json");
            if let Err(e) = check_parameters(&load_pk(&args[2]), &vk) {
                eprintln!("{e}");
                std::process::exit(1);
            }
        }
        "tree" => {
            let input = std::fs::read_to_string(&args[2]).expect("read tree json");
            let req: TreeRequest = serde_json::from_str(&input).expect("parse tree json");
            let leaves: Vec<_> = req
                .secrets
                .iter()
                .zip(req.salts.iter())
                .map(|(s, salt)| compute_leaf(fr_from_hex_or_str(s), fr_from_hex_or_str(salt)))
                .collect();
            let (root, _) = build_merkle_tree(&leaves);
            let resp = TreeResponse {
                merkle_root: hex::encode(fr_to_be_bytes(&root)),
                leaves: leaves
                    .iter()
                    .map(|l| hex::encode(fr_to_be_bytes(l)))
                    .collect(),
                depth: MERKLE_DEPTH,
            };
            println!("{}", serde_json::to_string_pretty(&resp).unwrap());
        }
        "prove" => {
            let input = std::fs::read_to_string(&args[2]).expect("read prove json");
            let req: ProveRequest = serde_json::from_str(&input).expect("parse prove json");
            let pk = load_pk(&req.pk_path);

            let secrets: Vec<_> = req.secrets.iter().map(|s| fr_from_hex_or_str(s)).collect();
            let salts: Vec<_> = req.salts.iter().map(|s| fr_from_hex_or_str(s)).collect();
            let leaves: Vec<_> = secrets
                .iter()
                .zip(salts.iter())
                .map(|(s, sa)| compute_leaf(*s, *sa))
                .collect();

            let (root, layers) = build_merkle_tree(&leaves);
            let (siblings, is_right) = merkle_proof(&layers, req.claim_index);

            let secret = secrets[req.claim_index];
            let salt = salts[req.claim_index];
            let program_epoch_hash =
                compute_program_epoch_hash(req.program_id, req.epoch, req.denomination);
            let recipient_hash = compute_recipient_hash(&req.recipient);
            let nullifier_hash = compute_nullifier(secret, program_epoch_hash);

            let circuit = EligibilityCircuit {
                merkle_root: Some(root),
                nullifier_hash: Some(nullifier_hash),
                program_epoch_hash: Some(program_epoch_hash),
                recipient_hash: Some(recipient_hash),
                secret: Some(secret),
                salt: Some(salt),
                path_siblings: siblings.map(Some),
                path_is_right: is_right.map(Some),
            };

            let mut seed = [0; 32];
            getrandom::getrandom(&mut seed).expect("operating system randomness");

            let proof = prove_eligibility(&pk, circuit, seed);
            let out = SorobanProofJson {
                a_g1: hex::encode(g1_to_soroban_bytes(&proof.a)),
                b_g2: hex::encode(g2_to_soroban_bytes(&proof.b)),
                c_g1: hex::encode(g1_to_soroban_bytes(&proof.c)),
                merkle_root: hex::encode(fr_to_be_bytes(&root)),
                nullifier_hash: hex::encode(fr_to_be_bytes(&nullifier_hash)),
                program_epoch_hash: hex::encode(fr_to_be_bytes(&program_epoch_hash)),
                recipient_hash: hex::encode(fr_to_be_bytes(&recipient_hash)),
            };
            println!("{}", serde_json::to_string_pretty(&out).unwrap());
        }
        "pqc-keygen" => {
            let label = args.get(2).map(|s| s.as_str()).unwrap_or("guardian-1");
            let mut h = Sha256::new();
            h.update(b"SovereignRail::MLDSA87::");
            h.update(label.as_bytes());
            let seed: [u8; 32] = h.finalize().into();
            let kp = ml_dsa_87_keygen_from_seed(seed);
            println!("{}", serde_json::to_string_pretty(&kp).unwrap());
        }
        "pqc-sign" => {
            let input = std::fs::read_to_string(&args[2]).expect("read sign json");
            let req: MlDsaSignRequest = serde_json::from_str(&input).expect("parse sign json");
            let msg = hex::decode(&req.message_hex).expect("valid message hex");
            let ctx = req
                .context
                .unwrap_or_else(|| "SovereignRail-v1".to_string());
            let sig_hex = ml_dsa_87_sign(&req.secret_key_hex, &msg, ctx.as_bytes());
            let out = serde_json::json!({
                "signature_hex": sig_hex,
                "sig_bytes": sig_hex.len() / 2,
                "context": ctx,
            });
            println!("{}", serde_json::to_string_pretty(&out).unwrap());
        }
        other => {
            eprintln!("Unknown command: {other}");
            std::process::exit(1);
        }
    }
}
