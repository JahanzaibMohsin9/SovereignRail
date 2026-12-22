// A transaction names its fee in 32 bits, which stops at about 429 XLM. When the
// whole of Testnet stores more than its target, new storage can cost more. A
// fee-bump transaction names its fee in 64 bits and pays for the one inside it.
// The SDK is passed in, so that the app and the command-line tools share this.
const LIMIT = 0xffffffffn;

export const needsFeeBump = (tx, { minResourceFee }) =>
  BigInt(minResourceFee) + BigInt(tx.fee) > LIMIT;

/** Wrap a simulated contract call in a fee bump. `signers` start with the payer. */
export function feeBump(
  { Transaction, TransactionBuilder, rpc },
  tx,
  sim,
  signers,
) {
  const { networkPassphrase } = tx;
  // The SDK adds the storage fee to the 32-bit field, so it is put back after.
  const { resourceFee } = sim.transactionData.build();
  sim.transactionData.setResourceFee("0");
  const envelope = rpc.assembleTransaction(tx, sim).build().toEnvelope();
  envelope.value.tx.ext.value.resourceFee = resourceFee;
  const inner = new Transaction(envelope, networkPassphrase);
  inner.sign(...signers);
  const bump = TransactionBuilder.buildFeeBumpTransaction(
    signers[0],
    tx.fee,
    inner,
    networkPassphrase,
  );
  bump.sign(signers[0]);
  return bump;
}
