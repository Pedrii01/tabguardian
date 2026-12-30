import { env, pipeline } from "@huggingface/transformers";
import { createModel, localPipeline } from "./model.js";

const model = createModel(() => localPipeline({ env, pipeline }, new URL("../models/", import.meta.url).href, import.meta.url));

// This dedicated worker has no tab API or public message listener.
self.onmessage = async ({ data }) => {
  const start = performance.now();
  try {
    await model.initialize();
    const ready = performance.now();
    const vectors = await model.embed(data);
    self.postMessage({ vectors, initMs: ready - start, inferenceMs: performance.now() - ready },
      vectors.map((vector) => vector.buffer));
  } catch {
    self.postMessage({ error: model.state === "failed" ? "model-load" : "inference" });
  }
};
