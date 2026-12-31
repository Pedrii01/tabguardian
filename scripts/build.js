import { build } from "esbuild";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { modelAssets } from "./model-assets.js";
import { wasmFile } from "../core/autogroup/semantic/configuration.js";

const dev = process.argv.includes("--dev");
const output = dev ? "dist/development" : "dist/production";
const runtime = join(output, "semantic");
await modelAssets(output);
await mkdir(runtime, { recursive: true });
for (const src of ["background.js", "core", "assets", "icons", "popup", "preview"]) {
  await cp(src, join(output, src), { recursive: true,
    filter: (path) => basename(path) !== ".DS_Store" && path !== "core/autogroup/semantic/worker.js" });
}
const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
manifest.permissions.push("offscreen");
manifest.content_security_policy = {
  extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src 'self'; worker-src 'self'",
};
await writeFile(join(output, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

// ORT's WASM-only ESM export embeds the matching factory. The only sidecar
// is the SIMD binary from the very same locked package.
await build({
  entryPoints: ["core/autogroup/semantic/worker.js"], bundle: true, format: "esm",
  platform: "browser", target: "chrome111", outfile: join(runtime, "worker.js"),
  alias: { "onnxruntime-web/webgpu": "onnxruntime-web/wasm" },
  minify: !dev, legalComments: "eof",
});
await cp("node_modules/onnxruntime-web/dist/" + wasmFile, join(runtime, wasmFile));
for (const file of ["client.js", "offscreen.html", "offscreen.js"]) {
  await cp("core/autogroup/semantic/" + file, join(runtime, file));
}
for (const name of ["transformers", "tokenizers", "jinja"]) {
  await cp("node_modules/@huggingface/" + name + "/LICENSE", join(runtime, name + "-LICENSE.txt"));
}
await cp("scripts/NOTICE.txt", join(runtime, "NOTICE.txt"));
if (dev) {
  await cp("scripts/discovery-diagnostics.js", join(output, "core/autogroup/semantic/diagnostics.js"));
  for (const file of ["diagnostics.html", "diagnostics.js"]) await cp("scripts/" + file, join(runtime, file));
}
console.log("Built", output);
