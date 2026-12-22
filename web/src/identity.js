import { phrase } from "./i18n.js";
import { Buffer } from "buffer";
import { xdr } from "@stellar/stellar-sdk";
const bytes = xdr.ScVal.scvBytes;
const random = () => crypto.getRandomValues(new Uint8Array(32));
export const hex = (data) => Buffer.from(data).toString("hex");
export const token = () => hex(random());

export async function enroll(passkey) {
  if (!isSecureContext)
    throw Error(phrase("Open on HTTPS or localhost for device authorization."));
  if (!passkey) {
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign", "verify"],
    );
    return {
      key: pair.privateKey,
      publicKey: new Uint8Array(
        await crypto.subtle.exportKey("raw", pair.publicKey),
      ),
      origin: "",
      rpHash: new Uint8Array(32),
    };
  }
  if (!window.PublicKeyCredential)
    throw Error(
      phrase("Passkeys are unavailable here. Use the browser key option."),
    );
  const result = await navigator.credentials.create({
    publicKey: {
      rp: { name: "SovereignRail", id: location.hostname },
      user: {
        id: random(),
        name: "Voucher " + token().slice(0, 6),
        displayName: "SovereignRail Testnet",
      },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      challenge: random(),
      timeout: 90000,
      authenticatorSelection: { userVerification: "required" },
      attestation: "none",
    },
  });
  const key = await crypto.subtle.importKey(
    "spki",
    result.response.getPublicKey(),
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["verify"],
  );
  return {
    id: new Uint8Array(result.rawId),
    publicKey: new Uint8Array(await crypto.subtle.exportKey("raw", key)),
    origin: location.origin,
    rpHash: new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(location.hostname),
      ),
    ),
  };
}

// WebAuthn returns DER. WebCrypto returns a fixed-width pair. Soroban
// requires the low-S representation of the P-256 signature in both cases.
export function signature(data, der) {
  const b = Buffer.from(data);
  let r, s;
  if (der) {
    if (
      b[0] !== 48 ||
      b[1] !== b.length - 2 ||
      b[2] !== 2 ||
      b[4 + b[3]] !== 2 ||
      6 + b[3] + b[5 + b[3]] !== b.length
    )
      throw Error("Invalid authenticator response");
    r = b.subarray(4, 4 + b[3]);
    s = b.subarray(6 + b[3]);
  } else {
    r = b.subarray(0, 32);
    s = b.subarray(32);
  }
  const order = BigInt(
    "0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
  );
  const int = (v) => BigInt("0x" + hex(v));
  const encode = (n) => n.toString(16).padStart(64, "0");
  const n = int(s);
  if (n < 1n || n >= order || int(r) < 1n || int(r) >= order)
    throw Error("Invalid P-256 signature");
  return Buffer.from(
    encode(int(r)) + encode(n > order / 2n ? order - n : n),
    "hex",
  );
}
export function signWith(identity, address) {
  return async (preimage, payload) => {
    let parts;
    if (identity.id) {
      const res = await navigator.credentials.get({
        publicKey: {
          rpId: location.hostname,
          challenge: payload,
          allowCredentials: [{ type: "public-key", id: identity.id }],
          userVerification: "required",
          timeout: 90000,
        },
      });
      const a = res.response;
      parts = [
        "WebAuthn",
        new Uint8Array(a.authenticatorData),
        new Uint8Array(a.clientDataJSON),
        signature(a.signature, true),
      ];
    } else {
      const sig = await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        identity.key,
        preimage.toXdr(),
      );
      parts = ["Device", signature(sig, false)];
    }
    return {
      address,
      signatureScVal: xdr.ScVal.scvVec([
        xdr.ScVal.scvSymbol(parts[0]),
        ...parts.slice(1).map((a) => bytes(a)),
      ]),
    };
  };
}
