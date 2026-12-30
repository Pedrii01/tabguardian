import { batchSize, dimensions, maxChars, modelId, wasmFile } from "./configuration.js";

export function createModel(load) {
  let pending;
  let state = "idle";
  function initialize() {
    if (!pending) {
      state = "loading";
      pending = Promise.resolve().then(load).then((pipeline) => {
        state = "ready";
        return pipeline;
      }).catch((error) => {
        state = "failed";
        pending = undefined;
        throw error;
      });
    }
    return pending;
  }

  async function embed(texts) {
    if (!Array.isArray(texts) || !texts.length || texts.length > batchSize ||
        texts.some((text) => typeof text !== "string" || !text.trim() || text.length > maxChars)) {
      throw new Error("Invalid embedding batch.");
    }
    const extract = await initialize();
    const tensor = await extract(texts, { pooling: "mean", normalize: true });
    try {
      if (tensor.dims.length !== 2 || tensor.dims[0] !== texts.length || tensor.dims[1] !== dimensions ||
          tensor.data.length !== texts.length * dimensions) throw new Error("Invalid tensor shape.");
      return texts.map((_, i) => {
        const vector = tensor.data.slice(i * dimensions, (i + 1) * dimensions);
        const length = Math.hypot(...vector);
        if (!Number.isFinite(length) || length === 0) throw new Error("Invalid model output.");
        return vector;
      });
    } finally {
      tensor.dispose?.();
    }
  }
  return { initialize, embed, get state() { return state; } };
}

// Pass the platform's runtime explicitly. Node uses its native CPU binding.
// The extension runs only the locally bundled single-threaded WASM backend.
export function localPipeline({ env, pipeline }, models, runtime, benchmarkModel = modelId) {
  Object.assign(env, {
    allowRemoteModels: false, allowLocalModels: true, localModelPath: models,
    useBrowserCache: false, useFSCache: false, useWasmCache: false,
  });
  if (runtime) Object.assign(env.backends.onnx.wasm, {
    proxy: false, numThreads: 1, wasmPaths: { wasm: new URL(wasmFile, runtime).href },
  });
  return pipeline("feature-extraction", runtime ? modelId : benchmarkModel, {
    dtype: "q8", device: runtime ? "wasm" : "cpu", local_files_only: true,
    session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
  });
}
