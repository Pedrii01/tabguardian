// Usage: CHROME_BIN=/path/to/chrome-for-testing node scripts/smoke-subject.js
import { inspectGraph } from "./smoke-graph.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const binary = process.env.CHROME_BIN;
assert(binary, "Set CHROME_BIN to Chrome for Testing");
const profile = await mkdtemp(resolve(tmpdir(), "tg-subject-"));
const extension = resolve("dist/production");
const pages = [
  ["Manual", "Desk"], ["Redis tutorial", "Redis tutorial"], ["Redis documentation", "Redis documentation"],
  ["Quick start", "Orvellan spectrometer calibration"], ["First lesson", "Calibrating the Orvellan spectrometer"],
  ["Project Lantana: Docker setup", "Docker deployment"], ["Project Juniper: Docker setup", "Docker deployment"],
  ["Project Lantana: API configuration", "Configure service routes"],
];
const server = createServer((req, res) => {
  const page = pages[Number(req.url.split("/").at(-1))];
  if (!page) return res.writeHead(404).end();
  res.setHeader("Content-Type", "text/html");
  res.end('<title>' + page[0] + '</title><main><h1>' + page[1] + '</h1></main>');
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port + "/docs/";

async function check(restart) {
  const log = resolve(profile, "network.json");
  const child = spawn(binary, ["--log-net-log=" + log,"--headless=new", "--log-level=3", "--remote-debugging-pipe", "--no-first-run",
    "--no-default-browser-check", "--disable-background-networking", "--disable-sync",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--user-data-dir=" + profile,
    "--disable-extensions-except=" + extension, "--load-extension=" + extension,
    ...(restart ? ["--restore-last-session"] : ["about:blank"])], { stdio: ["ignore","ignore","inherit","pipe","pipe"] });
  const exited = once(child, "exit");
  let id = 0, buffer = "";
  const pending = new Map(), unexpected = [];
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error(method + " timeout")), 25000);
      pending.set(++id, msg => {
        clearTimeout(timer);
        if (msg.error) reject(Error(msg.error.message));
        else resolve(msg.result);
      });
      child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  }
  child.stdio[4].setEncoding("utf8").on("data", chunk => {
    const parts = (buffer + chunk).split("\0");
    buffer = parts.pop();
    for (const part of parts) {
      const msg = JSON.parse(part);
      if (msg.method === "Runtime.exceptionThrown") console.error(msg.params.exceptionDetails.exception?.description);
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
      if (msg.method === "Network.requestWillBeSent") {
        const url = msg.params.request.url;
        if (/^https?:/.test(url) && !url.startsWith(base)) unexpected.push(url);
      }
    }
  });
  async function poll(fn) {
    for (let n = 0; n < 100; n++) {
      const result = await fn();
      if (result) return result;
      await wait(100);
    }
    throw Error("Timeout " + fn);
  }
  try {
    async function attach(targetId) {
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      await send("Runtime.enable", {}, sessionId);
      await send("Network.enable", {}, sessionId);
      return async expression => {
        const reply = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
        if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception.description);
        return reply.result.value;
      };
    }
    await wait(600);
    let observe;
    const worker = await poll(async () => {
      for (const target of (await send("Target.getTargets")).targetInfos) {
        if (target.type !== "service_worker" || !target.url.endsWith("/background.js")) continue;
        const sw = await attach(target.targetId);
        if (await sw('globalThis.chrome?.runtime?.getManifest()?.name === "TabGuardian"')) {
          observe = sw;
          return target;
        }
      }
    });
    const url = new URL("popup/popup.html", worker.url).href;
    const run = await attach((await send("Target.createTarget", { url })).targetId);
    await wait(600);
    await poll(() => run('document.readyState === "complete" && document.querySelector("#autoGroupToggle")?.disabled === false'));
    const state = () => run('chrome.runtime.sendMessage({type:"AUTOGROUP_STATUS"})');
    const groups = () => run('chrome.tabGroups.query({}).then(gs=>gs.map(g=>g.title).sort())');
    if (restart) {
      const saved = await state();
      console.log("Restart", saved, await groups());
      assert(saved.enabled && !saved.canUndo && saved.notice === "session-ended");
      assert.equal(await run('chrome.storage.local.get("subjectFirst").then(s=>s.subjectFirst)'), true);
      assert.deepEqual(await groups(), ["Manual", "Redis", "Related pages"]);
      await run('chrome.runtime.sendMessage({type:"AUTOGROUP_TOGGLE",enabled:false})');
      assert.deepEqual(await groups(), ["Manual", "Redis", "Related pages"]);
      assert.deepEqual(unexpected, []);
      return;
    }
    const temporary = await run(`(async()=>{
      const ids=[];
      for (const count of [2,2,1]) {
        const win=await chrome.windows.create({url:"about:blank",focused:false});
        const tabs=[];
        for(let i=1;i<=count;i++) tabs.push((await chrome.tabs.create({
          url:"${base}"+i,active:false,windowId:win.id})).id);
        ids.push([win.id,tabs]);
      }
      return ids;
    })()`);
    await poll(() => run('chrome.tabs.query({}).then(t=>t.every(x=>x.status==="complete"))'));
    const switchMode = enabled => run('chrome.runtime.sendMessage({type:"AUTOGROUP_TOGGLE",enabled:'+enabled+'})');
    await switchMode(true);
    assert.deepEqual(await groups(), ["Redis","Redis"]);
    const layout = () => run('chrome.tabs.query({}).then(ts=>ts.map(({id,windowId,groupId})=>({id,windowId,groupId})))');
    const before = await layout();
    for (const [windowId,tabs] of temporary) {
      const members = before.filter(t => tabs.includes(t.id));
      assert.equal(members.length, tabs.length);
      assert(members.every(t => t.windowId === windowId && (t.groupId === -1) === (tabs.length === 1)));
      assert.equal(new Set(members.map(t => t.groupId)).size, 1);
    }
    await switchMode(true);
    assert.deepEqual(await layout(), before);
    await switchMode(false);
    assert.deepEqual(await groups(), []);
    for (const [id] of temporary) await run('chrome.windows.remove('+id+')');
    console.log("Window groups, singleton, repeat and undo passed");
    const ids = await run(`(async()=>{ const ids=[];
      for(let i=0;i<7;i++) ids.push((await chrome.tabs.create({url:"${base}"+i,active:false})).id);
      const groupId=await chrome.tabs.group({tabIds:[ids[0]]});
      await chrome.tabGroups.update(groupId,{title:"Manual",color:"green"});
      return ids; })()`);
    await poll(() => run('chrome.tabs.query({}).then(t=>t.every(x=>x.status==="complete"))'));
    await poll(() => run('!!document.querySelector(".character")'));
    const ui = await run(`(async()=>{
      document.querySelector(".character").click();
      const choices=[...document.querySelectorAll(".choice")];
      await Promise.all(choices.map(c=>c.querySelector("img").decode()));
      const names=choices.map(c=>c.textContent);
      const fits=choices.every(c=>c.clientWidth>0 && c.scrollWidth<=c.clientWidth);
      document.querySelector("#closePicker").click();
      return [document.querySelector("#pickerTitle").textContent,
        document.querySelector("#autoGroupHint").textContent,!!document.querySelector("#refreshBtn"),fits,names];
    })()`);
    assert.deepEqual(ui, ["Assign an Avenger","Smartly group related tabs across all windows.",false,true,
      ["Hulk","Captain America","Thor","Loki","Iron Man","Black Widow","Scarlet Witch",
        "Black Panther","Doctor Strange","Wolverine","Cyclops","Magneto","Hawkeye"]]);
    console.log("Packaged picker, labels and image decoding passed");
    const mode = value => run('chrome.storage.local.set({subjectFirst:'+value+'})');
    const toggle = enabled => run('chrome.runtime.sendMessage({type:"AUTOGROUP_TOGGLE",enabled:'+enabled+'})');
    await mode(false);
    const legacy = await run('chrome.runtime.sendMessage({type:"AUTOGROUP_RUN"})');
    console.log("Original", legacy, await groups());
    assert.deepEqual(await groups(), ["Manual", "Redis"]);
    if (process.argv.includes("--graph")) {
      const peer = await run('chrome.tabs.create({active:false,url:"'+base+'7"}).then(t=>t.id)');
      await poll(() => run('chrome.tabs.get('+peer+').then(t=>t.status==="complete")'));
      const result = await run("("+inspectGraph.toString()+")("+JSON.stringify([...ids,peer])+")");
      console.log("Read-only graph", result);
      assert(result.unchanged && result.manualExcluded && result.heading && result.conflicts);
      assert(result.sameProject && !result.sameTaskInferred && result.repeat);
      assert(result.cold.calls > 0 && result.cold.unavailable === 0);
      assert(result.warm.hits > 0 && result.warm.calls === 0 && result.unavailable === 1);
      await run('chrome.tabs.remove('+peer+')');
    }
    await mode(true);
    const protectedGroups = await run('chrome.tabGroups.query({})');
    await observe(`globalThis.batches = [];
      chrome.runtime.onConnect.addListener(port => {
        if (port.name === "local-embeddings") port.onMessage.addListener(vectors =>
          batches.push(vectors.map(v => v.length)));
      })`);
    const start = performance.now();
    const result = await toggle(true);
    console.log("Subject-first", result, await groups(), Math.round(performance.now()-start), "ms");
    assert.deepEqual(await run('chrome.tabGroups.query({}).then(gs=>gs.filter(g=>g.title!=="Related pages"))'), protectedGroups);
    assert.deepEqual(await observe("batches"), [[384,384]]);
    assert.deepEqual(result.created.map(g => g.tabIds), [ids.slice(3,5)]);
    assert.deepEqual(await groups(), ["Manual", "Redis", "Related pages"]);
    assert.equal((await toggle(false)).enabled, false);
    assert.deepEqual(await groups(), ["Manual", "Redis"]);
    await mode(false);
    assert.equal((await toggle(true)).status, "unchanged");
    await toggle(false);
    await mode(true);
    assert.equal((await toggle(true)).status, "completed");
    assert.deepEqual(await observe("batches"), [[384,384]]);
    assert.deepEqual(unexpected, []);
  } finally {
    await send("Browser.close").catch(() => child.kill());
    await exited;
    const { events } = JSON.parse(await readFile(log, "utf8"));
    const remote = events.filter(({ params }) => params?.initiator?.startsWith("chrome-extension://") &&
      /^https?:/.test(params.url) && !params.url.startsWith(base));
    assert.deepEqual(remote.map(event => event.params.url), []);
    console.log("No external extension requests observed.");

  }
}
try {
  await check(false);
  await check(true);
} finally {
  server.close();
  await rm(profile, { recursive: true, force: true });
}
