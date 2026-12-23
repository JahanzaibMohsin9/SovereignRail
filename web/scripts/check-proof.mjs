// Runs before the app starts or builds. The compiled prover is in the repository,
// so this needs no Rust. `npm run proof` builds it again from source.
import { problem } from "./proof-files.mjs";

const found = problem();
if (found) {
  console.error(`\n${found}\n`);
  process.exit(1);
}
