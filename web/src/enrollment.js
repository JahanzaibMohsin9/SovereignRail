// A household that makes its own secret. The secret stays on this device. The
// agency gets a commitment to it, and gives back a public path in the tree.
import { get, set } from "idb-keyval";
import { getProgram, vault } from "./ledger";
import { ask } from "./prover";
import { hex } from "./identity";
import { credential, newSeed } from "./roster";
import { phrase } from "./i18n";

const store = "enroll-" + vault;
export const enrollments = async () => (await get(store)) || [];

async function add(seed, label) {
  const { result: commitment } = await ask({
    op: "commit",
    ...credential(seed),
  });
  const all = await enrollments();
  const known = all.find((e) => e.commitment === commitment);
  if (known) return known;
  const mine = { seed, commitment, label };
  await set(store, [...all, mine]);
  return mine;
}
export const enrollSelf = (label) => add(newSeed(), label);

/** The secret as text to write down, in case the phone is lost. */
export const recoveryCode = ({ seed }) => seed.match(/.{4}/g).join(" ");
export function recover(text, label) {
  const seed = text.toLowerCase().replace(/[^0-9a-f]/g, "");
  if (seed.length !== 32)
    throw Error(
      phrase("A recovery code has 32 letters and digits. Check it again."),
    );
  return add(seed, label);
}

/** Which secret on this device does a path from the agency belong to? */
export async function ownSeed({ program, index, siblings }) {
  const all = await enrollments();
  if (all.length) {
    const { p } = await getProgram(program);
    for (const { seed } of all) {
      const { result } = await ask({
        op: "inspect",
        ...credential(seed),
        index,
        siblings,
        program,
        epoch: 1,
        denomination: 1,
      });
      if (result.root === hex(p.merkle_root)) return seed;
    }
  }
  throw Error(
    phrase(
      "This voucher belongs to the phone that enrolled for it. Open this link there, or enter your recovery code first.",
    ),
  );
}
