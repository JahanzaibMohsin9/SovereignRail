// Co-funding. Any donor can add money to a program. The vault records each gift
// under the giver's own account and returns the unclaimed part of it at the end.
import { get } from "idb-keyval";
import {
  buyUsdc,
  finish,
  fund,
  readySponsor,
  save,
  sponsorAccount,
  stroops,
  units,
  vault,
} from "./ledger";
import { returnMoney } from "./ceremony";

const store = (program) => ["donor", vault, program].join("-");
export const restoreDonor = (program) => get(store(program));
/** A test account that stands in for a donor's own wallet. */
const asDonor = async (program) =>
  (await restoreDonor(program)) ||
  save({ ...sponsorAccount(), store: store(program), program, log: [] });

export async function give({ program, asset }, amount, update) {
  const total = stroops(amount);
  const s = await asDonor(program);
  s.asset = asset;
  if (s.pending) {
    const { label } = s.pending;
    await finish(s);
    // The gift had already been sent when this page was closed.
    if (label === "Funding") return s;
  }
  await readySponsor(s, update);
  // Dollars left over from an interrupted gift are used first.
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
