// A printed card can hold its own voucher. Its seed derives a fee sponsor, a
// signing key and an account address, so any phone that scans the card finds the
// same voucher. Anyone who can read the card can therefore spend it.
import {
  Address,
  Keypair,
  Networks,
  StrKey,
  hash,
  xdr,
} from "@stellar/stellar-sdk";
import { p256 } from "@noble/curves/nist.js";
import { Buffer } from "buffer";

const encode = (text) => new TextEncoder().encode(text);
const digest = async (name, text) =>
  Buffer.from(await crypto.subtle.digest(name, encode(text)));
const url64 = (b) =>
  Buffer.from(b)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export function contractAddress(deployer, salt) {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(Networks.TESTNET)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: new Address(deployer).toScAddress(),
          salt,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

export async function cardKeys(seed) {
  const sponsor = Keypair.fromRawEd25519Seed(
    await digest("SHA-256", "sovereignrail:v1:sponsor:" + seed),
  );
  const salt = await digest("SHA-256", "sovereignrail:v1:account:" + seed);
  // 512 bits reduced to a P-256 scalar leaves no measurable bias.
  const wide = await digest("SHA-512", "sovereignrail:v1:signer:" + seed);
  const scalar =
    (BigInt("0x" + wide.toString("hex")) % (p256.Point.Fn.ORDER - 1n)) + 1n;
  const secret = Buffer.from(scalar.toString(16).padStart(64, "0"), "hex");
  const publicKey = p256.getPublicKey(secret, false);
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: url64(secret),
      x: url64(publicKey.subarray(1, 33)),
      y: url64(publicKey.subarray(33)),
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  return {
    sponsor: sponsor.secret(),
    source: sponsor.publicKey(),
    salt: salt.toString("hex"),
    owner: contractAddress(sponsor.publicKey(), salt),
    identity: { key, publicKey, origin: "", rpHash: new Uint8Array(32) },
  };
}
