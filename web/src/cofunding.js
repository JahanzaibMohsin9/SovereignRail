// Co-funding. Any donor can add money to a program. The vault records each gift
// under the giver's own account and returns the unclaimed part of it at the end.
import { get } from "idb-keyval";
import {
  buyUsdc,
  finish,
  fund,
  holding,
  readySponsor,
  save,
  sponsorAccount,
  stroops,
  units,
  vault,
  walletAccount,
} from "./ledger";
import { returnMoney } from "./ceremony";

const store = (program, wallet) =>
  ["donor", vault, program, wallet].filter(Boolean).join("-");
export const restoreDonor = (program, wallet) => get(store(program, wallet));
/** The donor's own wallet, or a test account that stands in for one. */
const asDonor = async (program, wallet) =>
  (await restoreDonor(program, wallet)) ||
  save({
    ...(wallet ? walletAccount(wallet) : sponsorAccount()),
    store: store(program, wallet),
    program,
    log: [],
  });

export async function give({ program, asset, wallet }, amount, update) {
  const total = stroops(amount);
  const s = await asDonor(program, wallet);
  s.asset = asset;
  if (s.pending) {
    const { label } = s.pending;
    await finish(s);
    // The gift had already been sent when this page was closed.
    if (label === "Funding") return s;
  }
  await readySponsor(s, update);
  // Dollars already in the wallet, or left from an interrupted gift, come first.
  if (wallet && asset === "USDC")
    s.held = String((await holding(wallet, asset)) || 0);
  const held = BigInt(s.held || 0);
  if (asset === "USDC" && held < total) {
    await buyUsdc(s, units(total - held), update);
    s.held = String(total);
    await save(s);
  }
  await fund(s, total, update);
  s.held = String(asset === "USDC" ? BigInt(s.held) - total : 0);
  return save(s);
}
/** Anyone may start this. The vault pays each donor its own exact share. */
export const giveBack = async (program, update) =>
  returnMoney(await asDonor(program), program, update);
