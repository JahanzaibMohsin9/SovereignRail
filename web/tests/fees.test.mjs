// Testnet can ask for more than a 32-bit fee allows. A fee bump still pays it.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as sdk from "@stellar/stellar-sdk";
import { feeBump, needsFeeBump } from "../src/fees.js";

const { Account, Contract, Keypair, SorobanDataBuilder, xdr } = sdk;
const payer = Keypair.random();
const contract = "CA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJUWDA";
const build = () =>
  new sdk.TransactionBuilder(new Account(payer.publicKey(), "1"), {
    fee: "100000",
    networkPassphrase: sdk.Networks.TESTNET,
  })
    .addOperation(new Contract(contract).call("pause", xdr.ScVal.scvU32(7)))
    .setTimeout(60)
    .build();
const quote = (fee) => ({
  _parsed: true,
  latestLedger: 1,
  minResourceFee: fee,
  transactionData: new SorobanDataBuilder().setResourceFee(fee),
  result: { auth: [], retval: xdr.ScVal.scvVoid() },
});

test("only a fee above the 32-bit limit needs a fee bump", () => {
  assert.equal(needsFeeBump(build(), quote("4294867295")), false);
  assert.equal(needsFeeBump(build(), quote("4294867296")), true);
});

test("a fee bump pays the whole storage fee and changes nothing else", () => {
  const fee = "15770674869";
  const plain = build();
  const bump = feeBump(sdk, plain, quote(fee), [payer]);
  assert.equal(BigInt(bump.fee), BigInt(fee) + 200000n);
  assert.equal(bump.feeSource, payer.publicKey());
  // It has to survive the trip to the network and back.
  const sent = sdk.TransactionBuilder.fromXDR(
    bump.toXDR(),
    sdk.Networks.TESTNET,
  );
  const inner = sent.innerTransaction;
  const { ext } = inner.toEnvelope().value.tx;
  assert.equal(String(ext.value.resourceFee), fee);
  assert.equal(inner.fee, "100000");
  assert.equal(inner.sequence, plain.sequence);
  assert.deepEqual(inner.operations[0].func, plain.operations[0].func);
  for (const tx of [sent, inner])
    assert(payer.verify(tx.hash(), tx.signatures[0].signature));
});
