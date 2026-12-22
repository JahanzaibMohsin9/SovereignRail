// Spending passes. A household lets someone else pay for it with a separate
// Ed25519 key. The household's own account contract limits that key to one shop,
// a total amount, a number of purchases and a deadline.
import { Buffer } from "buffer";
import { Contract, Keypair, xdr } from "@stellar/stellar-sdk";
import { get } from "idb-keyval";
import {
  address,
  balance,
  bhex,
  bytes,
  call,
  finish,
  finishEarlier,
  getProgram,
  getShops,
  i128,
  purchase,
  read,
  readySponsor,
  save,
  send,
  sponsorAccount,
  stroops,
  u32,
  u64,
  vault,
} from "./ledger";
import { hex, signWith, token } from "./identity";
import { packGrant, proofOf } from "./offline";
import { phrase } from "./i18n";

const keyOf = (seed) => Keypair.fromRawEd25519Seed(Buffer.from(seed, "hex"));
const publicHex = (seed) => hex(keyOf(seed).rawPublicKey());
// Errors of the household's account contract, not of the vault.
export const passMeanings = {
  4: phrase("This pass has expired"),
  5: phrase("This pass has no purchases left"),
  6: phrase("The household cancelled this pass"),
  7: phrase("This pass is for a different shop"),
  8: phrase("That is more than this pass allows"),
};

export async function passPolicy(owner, key) {
  const { result } = await read(
    new Contract(owner).call("get_session", bhex(key)),
  );
  if (!result) throw Error(phrase("This pass was never activated."));
  const spent = Number(result.spent) / 1e7,
    limit = Number(result.max_amount) / 1e7,
    expires = Number(result.expires_at),
    uses = result.max_uses - result.used_count;
  return {
    shop: result.merchant,
    spent,
    limit,
    expires,
    uses,
    total: result.max_uses,
    state: !result.active
      ? "cancelled"
      : expires * 1000 <= Date.now()
        ? "expired"
        : !uses || spent >= limit
          ? "used up"
          : "active",
  };
}

export async function sharePass(s, { shop, limit, uses, hours }) {
  if (s.pending) await finish(s);
  const seed = token();
  const expires = Math.floor(Date.now() / 1000) + hours * 3600;
  // Kept before sending, so the pass can still be cancelled after a lost tab.
  const pass = { seed, key: publicHex(seed) };
  s.passes = [...(s.passes || []), pass];
  await save(s);
  try {
    await send(
      s,
      phrase("Pass shared"),
      [
        new Contract(s.owner).call(
          "grant_session_key",
          bhex(publicHex(seed)),
          u64(s.program),
          address(shop),
          i128(stroops(limit)),
          u32(uses),
          u64(expires),
        ),
      ],
      {
        approve: signWith(s.identity, s.owner),
        // The same signature later proves the pass to a shop with no connection.
        onSigned: (entry) =>
          (pass.grant = packGrant({
            limit: String(stroops(limit)),
            uses,
            expires,
            ...proofOf(entry),
          })),
      },
    );
  } catch (e) {
    // Nothing was sent, so there is no pass to manage.
    if (!s.pending) {
      s.passes = s.passes.filter((p) => p.seed !== seed);
      await save(s);
    }
    throw e;
  }
  return s;
}

export async function cancelPass(s, key) {
  if (s.pending) await finish(s);
  await send(
    s,
    phrase("Pass cancelled"),
    [new Contract(s.owner).call("revoke_session_key", bhex(key))],
    { approve: signWith(s.identity, s.owner) },
  );
}

const passStore = (key) => "pass-" + vault + "-" + key;
export const restorePass = (key) => get(passStore(key));

/** The helper's side. The pass key pays, and a sponsor of its own covers fees. */
export async function openPass({ program, owner, seed, grant }) {
  const key = publicHex(seed);
  return (
    (await restorePass(key)) ||
    save({
      ...sponsorAccount(),
      store: passStore(key),
      program,
      owner,
      seed,
      key,
      grant,
      log: [],
    })
  );
}
export async function passState(s) {
  const [{ p, asset }, policy, left, shops] = await Promise.all([
    getProgram(s.program),
    passPolicy(s.owner, s.key),
    balance(s),
    getShops(s.program),
  ]);
  const shopName = shops.find((m) => m.address === policy.shop)?.name;
  return { name: p.name, asset, left, shops, shopName, ...policy };
}

/** Signs with the pass, in the form the household's account expects. */
export const passSigner = (s) => async (_, payload) => {
  const pair = keyOf(s.seed);
  return {
    address: s.owner,
    signatureScVal: xdr.ScVal.scvVec([
      xdr.ScVal.scvSymbol("DelegatedSession"),
      bytes(pair.rawPublicKey()),
      bytes(pair.sign(Buffer.from(payload))),
    ]),
  };
};
export async function payWithPass(s, shop, amount, update, reference = 0) {
  const what = purchase(shop, amount, reference);
  if (await finishEarlier(s, what)) return;
  await readySponsor(s, update);
  update(phrase("Paying the shop"));
  await send(
    s,
    phrase("Payment"),
    [
      call(
        "redeem_voucher",
        u64(s.program),
        address(s.owner),
        address(shop),
        i128(stroops(amount)),
        u64(reference),
      ),
    ],
    {
      meanings: passMeanings,
      approve: passSigner(s),
      what,
    },
  );
}
