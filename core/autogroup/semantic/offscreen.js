import { createClient } from "./client.js";

const client = createClient();
const port = chrome.runtime.connect({ name: "local-embeddings" });
port.onDisconnect.addListener(() => client.close());
port.onMessage.addListener(async (texts) => {
  try {
    const { vectors } = await client.embed(texts);
    port.postMessage(vectors.map((vector) => Array.from(vector)));
  } catch (error) {
    try {
      port.postMessage({ error: error.message === "model-load" ? "model-load" : "inference" });
    } catch { /* The caller cancelled the request. */ }
  }
});
