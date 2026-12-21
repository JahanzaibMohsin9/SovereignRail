async function load(url) {
  const res = await fetch(url);
  if (!res.ok) throw Error("Missing proof assets. Run npm run proof first.");
  return new Uint8Array(await res.arrayBuffer());
}
// Only proofs need the megabyte of proving parameters.
async function loadParameters(digest) {
  const params = await load("/parameters.bin");
  const sum = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", params)),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
  if (sum !== digest)
    throw Error("The proving parameters do not match this deployment.");
  return params;
}
self.onmessage = async ({ data: { request, digest } }) => {
  try {
    const proving = request.op === "prove";
    const [wasm, params] = await Promise.all([
      load("/prover.wasm"),
      proving ? loadParameters(digest) : new Uint8Array(),
    ]);
    const {
      instance: { exports: p },
    } = await WebAssembly.instantiate(wasm, {});
    if (proving)
      request.entropy = Array.from(crypto.getRandomValues(new Uint8Array(32)));
    const bytes = new TextEncoder().encode(JSON.stringify(request));
    const ptr = p.reserve(bytes.length + params.length);
    const view = new Uint8Array(p.memory.buffer);
    view.set(params, ptr);
    view.set(bytes, ptr + params.length);
    const start = performance.now();
    const out = p.run(params.length);
    const result = JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(p.memory.buffer, out, p.result_len()),
      ),
    );
    postMessage({ result, ms: Math.round(performance.now() - start) });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
