// Checks the recorded evidence without trusting this app. It reads the ledger
// from Stellar's public servers and repeats the cryptography with independent
// libraries. `npm run judge` and the Evidence page both run it.
import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  buildAuthorizationEntryPreimage,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { Buffer } from "buffer";
import { bn254 } from "@noble/curves/bn254.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";

const HORIZON = "https://horizon-testnet.stellar.org";
const RPC = "https://soroban-testnet.stellar.org";
const EXPLORER = "https://stellar.expert/explorer/testnet";
const network = Networks.TESTNET;
const server = new rpc.Server(RPC);

const hex = (b) => Buffer.from(b).toString("hex");
const sha256 = (...parts) =>
  hash(Buffer.concat(parts.map((p) => Buffer.from(p))));
const u64be = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};
const u64 = (n) => nativeToScVal(BigInt(n), { type: "u64" });
const address = (a) => new Address(a).toScVal();
const same = (a, b) => Buffer.from(a).equals(Buffer.from(b));
const units = (n) =>
  (Number(n) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 7 });
const txLink = (id) => ({ label: "Transaction", url: `${EXPLORER}/tx/${id}` });
const contractLink = (id, label = "Contract") => ({
  label,
  url: `${EXPLORER}/contract/${id}`,
});
function assert(ok, message) {
  if (!ok) throw Error(message);
}

/** True when no answer came back, which says nothing about the evidence. */
export function unreachable(e) {
  const status = e.status ?? e.response?.status;
  if (status) return status === 429 || status >= 500;
  // The SDK's client marks its own errors, and fetch throws a TypeError.
  return (
    Boolean(e.isAxiosError) ||
    (e instanceof TypeError &&
      /^(fetch failed|Failed to fetch|Load failed|NetworkError)/.test(
        e.message,
      ))
  );
}
/** A public server can drop one request, so every read gets three tries. */
async function retry(operation) {
  for (let n = 0; ; n++) {
    try {
      return await operation();
    } catch (e) {
      if (n >= 2) throw e;
      await new Promise((r) => setTimeout(r, 900 * (n + 1)));
    }
  }
}
/** The signed transaction as the network recorded it. Horizon keeps them all. */
async function transaction(id) {
  const found = await retry(async () => {
    const res = await fetch(`${HORIZON}/transactions/${id}`);
    if (!res.ok)
      throw Object.assign(Error(`Horizon answered ${res.status} for ${id}`), {
        status: res.status,
      });
    return res.json();
  });
  assert(found.successful, "The transaction failed on the ledger");
  let tx = TransactionBuilder.fromXDR(found.envelope_xdr, network);
  const ids = [tx, tx.innerTransaction].filter(Boolean).map((t) => t.hash());
  assert(ids.map(hex).includes(id), "The transaction does not match its hash");
  if (tx.innerTransaction) tx = tx.innerTransaction;
  const [op] = tx.operations;
  const { contractAddress, functionName, args } = op.func.invokeContract;
  return {
    contract: Address.fromScAddress(contractAddress).toString(),
    method: String(functionName),
    scArgs: args,
    args: args.map(scValToNative),
    auth: op.auth || [],
  };
}
/** Run a contract call against the current ledger, without sending it. */
async function simulate(contract, method, args, auth) {
  // Any funded account works. Nothing is signed or paid.
  const source = new Account(Keypair.random().publicKey(), "0");
  const tx = new TransactionBuilder(source, {
    fee: "100",
    networkPassphrase: network,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract,
        function: method,
        args,
        ...(auth && { auth }),
      }),
    )
    .setTimeout(60)
    .build();
  return retry(() =>
    server.simulateTransaction(tx, undefined, auth && "enforce"),
  );
}
const firstDonors = (program) => [
  u64(program),
  xdr.ScVal.scvVoid(),
  nativeToScVal(50, { type: "u32" }),
];
async function read(contract, method, ...args) {
  const sim = await simulate(contract, method, args);
  if (rpc.Api.isSimulationError(sim)) throw Error(sim.error.slice(0, 160));
  return scValToNative(sim.result.retval);
}
/** The number a contract refuses with, from the answer or its diagnostics. */
function refusal(sim) {
  if (!rpc.Api.isSimulationError(sim)) return 0;
  const direct = sim.error.match(/Error\(Contract, #(\d+)\)/)?.[1];
  if (direct && !/^HostError: Error\(Auth/.test(sim.error))
    return Number(direct);
  const events = JSON.stringify(sim.events, (_, v) =>
    typeof v === "bigint" ? String(v) : v,
  );
  return Number(events?.match(/"error":\{"contract":(\d+)\}/)?.[1] || direct);
}
async function instance(contract) {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const { entries } = await retry(() => server.getLedgerEntries(key));
  assert(entries.length, "The contract is not on the ledger");
  const { executable, storage } = entries[0].val.contractData.val.instance;
  return {
    code: hex(executable.wasmHash.toXdr()),
    storage: Object.fromEntries(
      (storage || []).map((e) => [
        String(scValToNative(e.key)[0]),
        scValToNative(e.val),
      ]),
    ),
  };
}

// --- BN254 Groth16, with @noble/curves in place of Stellar's host functions ---

const { G1, G2, fields, pairingBatch } = {
  G1: bn254.G1.Point,
  G2: bn254.G2.Point,
  fields: bn254.fields,
  pairingBatch: bn254.pairingBatch,
};
const R = fields.Fr.ORDER;
const number = (b) => BigInt("0x" + hex(b));
const word = (b, i) => number(b.subarray(i * 32, i * 32 + 32));
const g1 = (b) => G1.fromAffine({ x: word(b, 0), y: word(b, 1) });
// Soroban puts the imaginary part of each G2 coordinate first.
const g2 = (b) =>
  G2.fromAffine({
    x: { c0: word(b, 1), c1: word(b, 0) },
    y: { c0: word(b, 3), c1: word(b, 2) },
  });
export function verifyGroth16(vk, proof, inputs) {
  const points = [proof.a, proof.c].map(g1);
  const b = g2(proof.b);
  [...points, b].forEach((p) => p.assertValidity());
  const sum = inputs.reduce(
    (total, input, i) =>
      input === 0n ? total : total.add(g1(vk.ic[i + 1]).multiply(input)),
    g1(vk.ic[0]),
  );
  const result = pairingBatch([
    { g1: points[0].negate(), g2: b },
    { g1: g1(vk.alpha_g1), g2: g2(vk.beta_g2) },
    { g1: sum, g2: g2(vk.gamma_g2) },
    { g1: points[1], g2: g2(vk.delta_g2) },
  ]);
  return fields.Fp12.eql(result, fields.Fp12.ONE);
}
/** The four public inputs, worked out the same way the vault does. */
export function claimInputs(program, recipient, nullifier, epoch) {
  const amount = Buffer.alloc(16);
  amount.writeBigUInt64BE(BigInt(program.denomination), 8);
  const rules = sha256("SR_EPOCH_V1", u64be(program.id), u64be(epoch), amount);
  return [
    number(program.merkle_root) % R,
    number(nullifier),
    number(rules) % R,
    number(sha256("SR_RECIP_V1", recipient)) % R,
  ];
}

// --- ML-DSA-87 guardian messages ---

const actions = {
  pqc_set_paused: ["SET_PAUSED", ([on]) => [Buffer.from([on ? 1 : 0])]],
  pqc_close_program: ["CLOSE_PROGRAM", () => []],
  pqc_revoke_nullifiers: ["REVOKE_CARDS", ([cards]) => cards],
  pqc_update_root: ["UPDATE_ROOT", ([root, epoch]) => [root, u64be(epoch)]],
};
const guardianMessage = (vault, method, program, nonce, args) => {
  const [tag, payload] = actions[method];
  return Buffer.concat(
    [
      hash(Buffer.from(network)),
      vault,
      tag,
      u64be(program),
      u64be(nonce),
      ...payload(args),
    ].map((p) => Buffer.from(p)),
  );
};

// --- The checks ---

/** Every program with recorded evidence, without repeats. */
const programs = (e) => [
  ...new Set(
    [e.xlm, e.usdc, e.agency, e.guardian, e.cofund].map(
      (run) => run.receipt.program,
    ),
  ),
];

export const checks = [
  {
    name: "Contract code and storage",
    async run({ config, wasm }) {
      const { code, storage } = await instance(config.vault);
      const blob = Buffer.from(
        await retry(() => server.getContractWasmByContractId(config.vault)),
      );
      assert(hex(hash(blob)) === code, "The stored code has a different hash");
      const matches = wasm && hex(hash(wasm)) === code;
      const key = storage.VerifyingKey;
      assert(key?.ic.length === 5, "The verifying key is missing");
      return {
        detail:
          `${blob.length.toLocaleString("en-US")} bytes of WASM, SHA-256 ${code.slice(0, 12)}…, with the verifying key for 4 public inputs.` +
          (matches
            ? " Your local build is identical, byte for byte."
            : wasm
              ? " Your local build differs. Another compiler version or an older build can cause that."
              : ""),
        links: [contractLink(config.vault, "Vault")],
      };
    },
  },
  {
    name: "Every balance adds up",
    async run({ config, evidence }) {
      const ids = programs(evidence);
      const sum = (list, field) =>
        list.reduce((total, item) => total + item[field], 0n);
      const held = {};
      await Promise.all(
        ids.map(async (id) => {
          const [p, donors, shops] = await Promise.all([
            read(config.vault, "get_program", u64(id)),
            read(config.vault, "get_donors", ...firstDonors(id)),
            read(config.vault, "get_shops", u64(id)),
          ]);
          // Each part comes from its own records, not from the program's totals.
          const funded = sum(donors, "given");
          const returned = sum(donors, "refunded");
          const unclaimed = sum(donors, "share") - returned;
          const settled = sum(shops, "settled");
          const outstanding = p.claims_count * p.denomination - settled;
          assert(
            unclaimed >= 0n && outstanding >= 0n,
            `Program ${id} has a negative balance`,
          );
          assert(
            funded === unclaimed + outstanding + settled + returned &&
              funded === p.total_funded &&
              settled === p.total_redeemed &&
              returned === p.total_refunded,
            `Program ${id} does not add up`,
          );
          held[p.token] = (held[p.token] || 0n) + unclaimed + outstanding;
        }),
      );
      // What the totals promise has to be in the vault as real tokens.
      for (const [token, owed] of Object.entries(held)) {
        const has = await read(token, "balance", address(config.vault));
        assert(has >= owed, "The vault holds less than it owes");
      }
      return {
        detail: `funded = unclaimed + outstanding + settled + returned in ${ids.length} programs, added up from their donors, claims and shops. The vault holds the tokens behind them.`,
        links: [contractLink(config.vault, "Vault")],
      };
    },
  },
  {
    name: "Zero-knowledge claim",
    async run({ config, evidence }) {
      const recorded = evidence.xlm.log.find((t) => t.label === "Claim");
      const tx = await transaction(recorded.hash);
      assert(
        tx.contract === config.vault && tx.method === "claim_voucher_zk",
        "Not a claim on this vault",
      );
      const [id, recipient, nullifier, proof] = tx.args;
      const [program, { storage }] = await Promise.all([
        read(config.vault, "get_program", u64(id)),
        instance(config.vault),
      ]);
      const inputs = claimInputs(program, recipient, nullifier, program.epoch);
      const vk = storage.VerifyingKey;
      assert(number(nullifier) < R, "The nullifier is not canonical");
      assert(verifyGroth16(vk, proof, inputs), "The proof does not verify");
      const other = [...inputs];
      other[3] = (other[3] + 1n) % R;
      assert(
        !verifyGroth16(vk, proof, other),
        "It works for another recipient",
      );

      // The live vault has to refuse the same claim, and the same number + r.
      const alias = Buffer.from(
        (number(nullifier) + R).toString(16).padStart(64, "0"),
        "hex",
      );
      const attempt = (card) =>
        simulate(config.vault, "claim_voucher_zk", [
          tx.scArgs[0],
          tx.scArgs[1],
          xdr.ScVal.scvBytes(card),
          tx.scArgs[3],
        ]).then(refusal);
      const [replay, aliased] = await Promise.all([
        attempt(nullifier),
        attempt(alias),
      ]);
      // Once a program has ended, the vault refuses every claim for that reason.
      const ended = replay === 10 && aliased === 10;
      assert(ended || replay === 13, "The vault accepts a second claim");
      assert(
        ended || aliased === 24,
        "The vault accepts a non-canonical nullifier",
      );
      return {
        detail:
          "The recorded Groth16 proof verifies with an independent BN254 library and fails for any other recipient. " +
          (ended
            ? "This program has ended, so the vault refuses any new claim (10)."
            : "The vault refuses a repeat (13) and a non-canonical nullifier (24)."),
        links: [txLink(recorded.hash)],
      };
    },
  },
  {
    name: "Post-quantum guardians",
    async run({ config, evidence }) {
      const recorded = evidence.guardian.events
        .filter((e) => e.kind === "guardian")
        .at(-1);
      const tx = await transaction(recorded.hash);
      assert(tx.contract === config.vault, "Not an action on this vault");
      const [id, ...args] = tx.args;
      const approvals = args.pop();
      const [program, prints] = await Promise.all([
        read(config.vault, "get_program", u64(id)),
        read(config.vault, "get_guardians", u64(id)),
      ]);
      assert(
        approvals.every(
          (a) => hex(hash(a.public_key)) === hex(prints[a.signer_index]),
        ),
        "A key is not one that the program committed to",
      );
      const context = Buffer.from("SovereignRail-v1");
      const valid = (nonce) => {
        const message = guardianMessage(
          config.vault,
          tx.method,
          id,
          nonce,
          args,
        );
        return approvals.filter((a) =>
          ml_dsa87.verify(a.signature, message, a.public_key, {
            context,
          }),
        ).length;
      };
      // The nonce counts the program's guardian actions. This was one of them.
      let nonce = 0n;
      while (nonce < program.gov_nonce && !valid(nonce)) nonce++;
      const signers = new Set(approvals.map((a) => a.signer_index)).size;
      assert(
        valid(nonce) === approvals.length &&
          signers >= Number(program.pqc_threshold),
        "The guardian signatures do not verify",
      );
      assert(!valid(nonce + 1n), "A signature works for another action");
      const again = await simulate(config.vault, tx.method, tx.scArgs);
      assert(rpc.Api.isSimulationError(again), "The vault accepts a repeat");
      const event = await governanceEvent(recorded.hash);
      if (event)
        assert(
          event.program === id &&
            event.action === recorded.action &&
            event.gov_nonce === nonce + 1n &&
            event.approvals_verified === approvals.length,
          "The PqcGovernanceEvent does not match the signatures",
        );
      return {
        detail: `${signers} of ${prints.length} ML-DSA-87 signatures (${approvals[0].signature.length.toLocaleString("en-US")} bytes each) verify with an independent library for "${recorded.action}" and for no other action number. ${event ? "The PqcGovernanceEvent agrees." : "The public RPC server no longer has its event, which it keeps for seven days."} The vault refuses them a second time.`,
        links: [txLink(recorded.hash)],
      };
    },
  },
  {
    name: "Spending pass limits and cancellation",
    async run({ config, evidence }) {
      const [shared, paid, cancelled] = [
        "Pass shared",
        "Payment",
        "Pass cancelled",
      ].map(
        (label) => evidence.guardian.pass.find((t) => t.label === label).hash,
      );
      const [grant, payment, end] = await Promise.all(
        [shared, paid, cancelled].map(transaction),
      );
      const account = grant.contract;
      const { code } = await instance(account);
      assert(code === config.accountWasm, "Not the household account contract");
      const [entry] = payment.auth;
      const credentials = entry.credentials.addressV2;
      const [kind, key, signature] = scValToNative(credentials.signature);
      const payload = hash(
        buildAuthorizationEntryPreimage(
          entry,
          credentials.signatureExpirationLedger,
          network,
        ).toXdr(),
      );
      assert(kind === "DelegatedSession", "The payment did not use a pass");
      assert(
        Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(key)).verify(
          payload,
          Buffer.from(signature),
        ),
        "The pass signature does not verify",
      );
      const policy = await read(
        account,
        "get_session",
        xdr.ScVal.scvBytes(key),
      );
      const [id, owner, shop, amount] = payment.args;
      assert(
        policy.program_id === id &&
          policy.merchant === shop &&
          owner === account,
        "The payment went outside the pass",
      );
      assert(
        policy.spent === amount && policy.spent <= policy.max_amount,
        "The pass spent more than it may",
      );
      assert(
        same(end.args[0], key) && !policy.active,
        "The pass was not cancelled",
      );
      // The live account has to refuse this key now.
      const retryEntry = xdr.SorobanAuthorizationEntry.fromXdr(entry.toXdr());
      const { sequence } = await retry(() => server.getLatestLedger());
      retryEntry.credentials.addressV2.signatureExpirationLedger =
        sequence + 100;
      const code6 = refusal(
        await simulate(config.vault, "redeem_voucher", payment.scArgs, [
          retryEntry,
        ]),
      );
      assert(code6 === 6, `The cancelled pass was not refused (${code6})`);
      return {
        detail: `A pass paid ${units(amount)} XLM of its ${units(policy.max_amount)} XLM limit at its one shop, signed with its own Ed25519 key. The account now refuses it (6).`,
        links: [
          txLink(paid),
          txLink(cancelled),
          contractLink(account, "Account"),
        ],
      };
    },
  },
  {
    name: "Many donors, exact shares",
    async run({ config, evidence }) {
      const id = evidence.cofund.receipt.program;
      const [program, donors, fundings] = await Promise.all([
        read(config.vault, "get_program", u64(id)),
        read(config.vault, "get_donors", ...firstDonors(id)),
        Promise.all(evidence.cofund.gifts.map(transaction)),
      ]);
      // Every gift named the pool by its CAP-84 address.
      for (const { args } of fundings) {
        const target = Buffer.from(StrKey.decodeMuxedContract(args[1]));
        assert(
          StrKey.encodeContract(target.subarray(0, 32)) === config.vault &&
            String(target.readBigUInt64BE(32)) === id,
          "A gift names a different pool",
        );
      }
      const gifts = fundings.map(({ args }) => ({
        donor: args[0],
        amount: args[2],
      }));
      const total = gifts.reduce((sum, g) => sum + g.amount, 0n);
      assert(total === program.total_funded, "The gifts do not add up");
      const rest = program.total_funded - program.total_claimed;
      const point = (n) => (rest * n) / total;
      const shares = {};
      let before = 0n;
      for (const { donor, amount } of gifts) {
        const share = point(before + amount) - point(before);
        shares[donor] = (shares[donor] || 0n) + share;
        before += amount;
      }
      for (const d of donors)
        assert(d.refunded === shares[d.donor], "A donor got the wrong share");
      const returned = donors.reduce((sum, d) => sum + d.refunded, 0n);
      assert(returned === rest, "Some of the money was not returned");
      return {
        detail: `${donors.length} donors gave ${units(total)} XLM to one W… address. ${units(returned)} XLM was unclaimed and went back in proportion, to the last unit.`,
        links: [
          ...evidence.cofund.gifts.map(txLink),
          { label: "Donor report", url: "/?report=" + id },
        ],
      };
    },
  },
  {
    name: "No personal data in events",
    async run({ config }) {
      const { oldestLedger } = await retry(() => server.getHealth());
      const filters = [{ type: "contract", contractIds: [config.vault] }];
      const events = [];
      let page = { startLedger: oldestLedger + 10 };
      for (let i = 0; i < 40; i++) {
        const res = await retry(() =>
          server.getEvents({ ...page, filters, limit: 1000 }),
        );
        events.push(...res.events);
        const at = Number(BigInt(res.cursor.split("-")[0]) >> 32n);
        if (at >= res.latestLedger - 1) break;
        page = { cursor: res.cursor };
      }
      // The only words the vault publishes are these two public labels.
      const labels = { action: true, name: true };
      const words = new Set();
      for (const e of events) {
        const kind = scValToNative(e.topic[0]);
        for (const [field, value] of Object.entries(scValToNative(e.value))) {
          if (
            typeof value !== "string" ||
            StrKey.isValidEd25519PublicKey(value) ||
            StrKey.isValidContract(value)
          )
            continue;
          assert(
            labels[field] &&
              (field !== "name" || kind === "merchant_registered_event"),
            `${kind} publishes text in "${field}"`,
          );
          words.add(value);
        }
      }
      if (!events.length)
        return {
          skipped: true,
          detail:
            "The public RPC server keeps events for seven days, and there were none in that time.",
          links: [contractLink(config.vault, "Vault")],
        };
      return {
        detail: `${events.length.toLocaleString("en-US")} events from the last seven days hold only numbers, codes, addresses and ${words.size} public labels: shop names and guardian actions.`,
        links: [contractLink(config.vault, "Vault")],
      };
    },
  },
];

/** What the vault announced, or nothing once the RPC server has dropped it. */
async function governanceEvent(id) {
  const tx = await retry(() => server.getTransaction(id));
  if (tx.status !== "SUCCESS") return null;
  for (const e of tx.events.contractEventsXdr.flat()) {
    const { topics, data } = e.body.v0;
    const [kind, program] = topics.map(scValToNative);
    if (kind === "pqc_governance_event")
      return { program, ...scValToNative(data) };
  }
  throw Error("The vault did not announce this action");
}

/** Runs every check at once and reports each as it finishes. */
export function audit(context, report) {
  return Promise.all(
    checks.map(async ({ name, run }, i) => {
      let result;
      try {
        result = { state: "pass", ...(await run(context)) };
        if (result.skipped) result.state = "skip";
      } catch (e) {
        result = unreachable(e)
          ? {
              state: "skip",
              offline: true,
              detail:
                "Stellar’s public server did not answer, so this was not checked. Try again in a moment.",
              links: [],
            }
          : { state: "fail", detail: e.message, links: [] };
      }
      report?.(i, { name, ...result });
      return { name, ...result };
    }),
  );
}
