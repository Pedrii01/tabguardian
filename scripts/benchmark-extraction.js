// CHROME_BIN must point to Chrome for Testing or Chromium with extension loading.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import fixtures from "./extraction-fixtures.js";

assert(process.env.CHROME_BIN, "Set CHROME_BIN to a Chrome for Testing executable");
const dir = realpathSync("dist/production");
const extension = createHash("sha256").update(dir).digest("hex").slice(0, 32)
  .replace(/./g, x => String.fromCharCode(97 + parseInt(x, 16)));
const profile = mkdtempSync(join(tmpdir(), "tg-extraction-"));
const browser = spawn(process.env.CHROME_BIN, ["--headless=new", "--no-first-run", "--disable-sync",
  "--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND", "--remote-debugging-pipe",
  "--user-data-dir=" + profile, "--disable-extensions-except=" + dir, "--load-extension=" + dir, "about:blank"],
{ stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const pending = new Map();
let sequence = 0, buffer = "";
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, msg => msg.error ? reject(Error(msg.error.message)) : resolve(msg.result));
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
}
browser.stdio[4].setEncoding("utf8").on("data", chunk => {
  const lines = (buffer + chunk).split("\0");
  buffer = lines.pop();
  for (const line of lines) {
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else if (msg.method === "Fetch.requestPaused") {
      const fixture = fixtures.find(f => f.url === msg.params.request.url);
      const html = fixture ? `<!doctype html><meta charset="utf-8"><title>${fixture.title}</title>
        ${fixture.head || ""}<body>${fixture.body || "<main>LEAK</main>"}` : "";
      send("Fetch.fulfillRequest", { requestId: msg.params.requestId, responseCode: fixture ? 200 : 404,
        responseHeaders: [{ name: "Content-Type", value: "text/html" }],
        body: Buffer.from(html).toString("base64") }, msg.sessionId);
    }
  }
});
async function target(url) {
  const { targetId } = await send("Target.createTarget", { url });
  return (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
}
async function evaluate(id, expression) {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, id);
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
const watchdog = setTimeout(() => browser.kill(), 45000);
const closed = once(browser, "close");
browser.on("close", () => {
  for (const respond of pending.values()) respond({ error: { message: "Chrome closed" } });
});
try {
  await delay(1000);
  const site = await target("about:blank");
  await send("Fetch.enable", {}, site);
  const options = await target("chrome-extension://" + extension + "/popup/page-context.html");
  await delay(400);
  await evaluate(options, `(async () => {
    const {createStorage} = await import("../core/storage.js");
    const {readPage} = await import("../core/autogroup/extraction/page-context.js");
    const store = createStorage(chrome);
    const input = document.querySelector("#sites");
    input.value = "excluded.test";
    input.dispatchEvent(new Event("input"));
    await document.querySelector("#save").onclick();
    if (!(await store.getExtractionExclusions()).includes("excluded.test")) throw Error("Save failed");
    window.spaCheck = async () => {
      const [tab] = await chrome.tabs.query({url:"https://*/*"});
      const scripting = { async executeScript(opts) {
        const frames = await chrome.scripting.executeScript(opts);
        if (!opts.target.documentIds) {
          await chrome.scripting.executeScript({ target: opts.target, func: () => {
            document.querySelector("h1").textContent = "Changed route";
          }});
        }
        return frames;
      }};
      return readPage({tabs: chrome.tabs, downloads: chrome.downloads, scripting}, store, tab);
    };
    window.sample = async () => {
      const [tab] = await chrome.tabs.query({url:"https://*/*"});
      const start = performance.now();
      const out = await readPage(chrome, store, tab);
      return {out, ms: performance.now() - start};
    };
  })()`);
  const times = [];
  let fields = 0, excluded = 0, maximum = 0;
  for (const f of fixtures) {
    await send("Page.navigate", { url: f.url }, site);
    for (let i = 0; i < 100; i++) {
      if (await evaluate(site, 'document.readyState === "complete" && location.href === ' + JSON.stringify(f.url))) break;
      await delay(20);
    }
    await delay(60);
    assert.equal(await evaluate(site, "location.href"), f.url);
    const { out, ms } = await evaluate(options, "sample()");
    assert.equal(out.status, f.status || "ok", f.url + " returned " + out.status);
    if (f.status) {
      assert.deepEqual(out, { status: f.status });
      excluded++;
      continue;
    }
    const json = JSON.stringify(out.page);
    assert(!json.includes("LEAK"), f.url);
    assert(Buffer.byteLength(json) <= 3000);
    maximum = Math.max(maximum, Buffer.byteLength(json));
    for (const [key, value] of Object.entries(f.expected)) {
      assert.deepEqual(out.page[key], value, f.url + " " + key);
      fields++;
    }
    if (f.count) assert.equal(out.page.headings.length, f.count);
    assert(out.page.headings.every(value => value && value.length <= 120));
    if (f === fixtures[0]) {
      const report = await evaluate(options, `(async () => {
        await document.querySelector("#refresh").onclick();
        await document.querySelector("#check").onclick();
        return document.querySelector("#result").textContent;
      })()`);
      assert.match(report, /documentation.*1000 introductory characters/);
      assert.deepEqual(await evaluate(options, "spaCheck()"), { status: "stale" });
      assert.equal((await evaluate(options, "sample()")).out.page.heading, "Changed route");
    }
    times.push(ms);
  }
  times.sort((a, b) => a - b);
  const medianMs = (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2;
  console.log({ pages: times.length, fields, excluded, maximum, medianMs,
    maxMs: times.at(-1), markersLeaked: 0 });
} finally {
  if (browser.exitCode == null && !browser.signalCode) await send("Browser.close").catch(() => browser.kill());
  await closed;
  clearTimeout(watchdog);
  rmSync(profile, { recursive: true, force: true });
}
