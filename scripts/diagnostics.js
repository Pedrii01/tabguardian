import { createClient } from "./client.js";
const client = createClient();
const button = document.querySelector("button");
const report = document.querySelector("pre");
button.onclick = async () => {
  button.disabled = true;
  report.textContent = "Running…";
  try {
    const start = performance.now();
    const texts = ["Database query optimisation", "Improving SQL performance", "Pottery and ceramics"];
    const first = await client.embed(texts.slice(0, 1));
    const coldMs = performance.now() - start;
    const warm = await client.embed(texts.slice(0, 1));
    const batch = await client.embed(texts);
    const [a, b, c] = batch.vectors;
    const dot = (v) => a.reduce((sum, x, i) => sum + x * v[i], 0);
    const ok = batch.vectors.every((v) => v.length === 384 && Math.abs(Math.hypot(...v) - 1) < 0.001);
    if (!ok || !(dot(b) > dot(c))) throw new Error("Invalid result");
    report.textContent = JSON.stringify({ dimensions: a.length, norm: Math.hypot(...a), coldMs,
      initMs: first.initMs, warmMs: warm.inferenceMs, batchMs: batch.inferenceMs,
      related: dot(b), unrelated: dot(c) }, null, 2);
  } catch (error) {
    report.textContent = "Failed " + error.message;
  } finally {
    button.disabled = false;
  }
};
