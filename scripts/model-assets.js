import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { modelId } from "../core/autogroup/semantic/configuration.js";

const revision = "751bff37182d3f1213fa05d7196b954e230abad9";
const files = {
  "config.json": "7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7",
  "tokenizer.json": "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
  "tokenizer_config.json": "9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3",
  "onnx/model_quantized.onnx": "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
};
const digest = (data) => createHash("sha256").update(data).digest("hex");

// The smaller alternative is an optional Node benchmark only.
const alternative = {
  "config.json": "c8bcaca23b245d64047ee04fa2edcc55867064b67cbbe2772f660cdbdfb1978c",
  "tokenizer.json": "2fc687b11de0bc1b3d8348f92e3b49ef1089a621506c7661fbf3248fcd54947e",
  "tokenizer_config.json": files["tokenizer_config.json"],
  "onnx/model_quantized.onnx": "b190f50dd46296b9895ae8f274c3455762d08610f8788f4a9bd15019f4f7160c",
};
export async function modelAssets(output, download = false, small = false) {
  const name = small ? "Xenova/paraphrase-MiniLM-L3-v2" : modelId;
  const ref = small ? "4b544e74dfc3256b2b56849ea5d7064fee1ac846" : revision;
  for (const [file, expected] of Object.entries(small ? alternative : files)) {
    const local = join("build/models", name, file);
    let data;
    try {
      data = await readFile(local);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (!data || digest(data) !== expected) {
      if (!download) throw new Error("Missing or damaged " + local + ". Run npm run model:prepare.");
      const response = await fetch("https://huggingface.co/" + name + "/resolve/" + ref + "/" + file,
        { signal: AbortSignal.timeout(120000) });
      if (!response.ok) throw new Error("Download failed for " + file + " (HTTP " + response.status + ")");
      data = Buffer.from(await response.arrayBuffer());
      if (digest(data) !== expected) throw new Error("Model checksum mismatch for " + file);
      await mkdir(dirname(local), { recursive: true });
      await writeFile(local, data);
    }
    if (output) {
      const dest = join(output, "models", name, file);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, data);
    }
  }
  return name;
}
if (import.meta.main) {
  console.log("Verified local q8 assets for", await modelAssets(null, true, process.argv.includes("--l3")));
}
