import config from "./judge.json";

// Each request gets its own Worker, so its memory is discarded afterwards.
export function ask(request) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./proof.worker.js", import.meta.url), {
      type: "module",
    });
    worker.onerror = (e) => {
      worker.terminate();
      reject(Error(e.message || "Prover failed to start"));
    };
    worker.onmessage = ({ data }) => {
      worker.terminate();
      data.error ? reject(Error(data.error)) : resolve(data);
    };
    worker.postMessage({ digest: config.parameters, request });
  });
}
