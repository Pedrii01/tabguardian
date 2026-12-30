// Only one batch may occupy the worker. Termination also cancels a stuck
// WASM call, which a Promise timeout in the service worker could not do.
export function createClient(timeoutMs = 10000) {
  let worker;
  let active = false;
  function close() {
    worker?.terminate();
    worker = null;
  }
  function embed(texts) {
    if (active) return Promise.reject(new Error("Worker busy."));
    return new Promise((resolve, reject) => {
      worker ??= new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
      active = true;
      const timer = setTimeout(() => fail("timeout"), timeoutMs);
      function fail(code) {
        clearTimeout(timer);
        active = false;
        close();
        reject(new Error(code));
      }
      worker.onerror = () => fail("worker-load");
      worker.onmessageerror = () => fail("worker-message");
      worker.onmessage = ({ data }) => {
        if (data.error) return fail(data.error);
        clearTimeout(timer);
        active = false;
        resolve(data);
      };
      worker.postMessage(texts);
    });
  }
  return { embed, close };
}
