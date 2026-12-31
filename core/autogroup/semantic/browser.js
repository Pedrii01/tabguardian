import { diagnostics } from "./diagnostics.js";
import { browserSubjectPlan } from "../representation/planning.js";
import { createViewProvider } from "../representation/provider.js";
import { createProvider } from "./provider.js";
import { planWithEvidence } from "./planning.js";
import { readActivity } from "../../tabs.js";

const documentPath = "semantic/offscreen.html";

// The document initiates a private channel. No general-purpose inference
// command is exposed to popups, content scripts or websites.
function connection(api) {
  let port;
  let cancel;
  let closed = false;
  const url = api.runtime.getURL(documentPath);
  let accept;
  const ready = new Promise((resolve) => { accept = resolve; });
  function connected(candidate) {
    if (candidate.name !== "local-embeddings" || candidate.sender?.id !== api.runtime.id ||
        candidate.sender.url !== url || candidate.sender.tab || port) return;
    port = candidate;
    accept(port);
  }
  const available = async () => {
    if (api.runtime.getContexts) {
      return (await api.runtime.getContexts({ documentUrls: [url], contextTypes: ["OFFSCREEN_DOCUMENT"] })).length > 0;
    }
    return (await self.clients.matchAll()).some((client) => client.url === url);
  };
  async function open() {
    // A previous service worker might have stopped before cleanup.
    if (await available()) await api.offscreen.closeDocument();
    if (closed) throw new Error("Cancelled.");
    api.runtime.onConnect.addListener(connected);
    await api.offscreen.createDocument({ url: documentPath, reasons: ["WORKERS"],
      justification: "Run the packaged tab similarity model in a cancellable local worker during AutoGroup." });
    if (closed) await api.offscreen.closeDocument();
    return ready;
  }
  let opening;
  return {
    async infer(texts) {
      const channel = await (opening ??= open());
      if (!channel || closed) throw new Error("Cancelled.");
      return new Promise((resolve, reject) => {
        function clear() {
          cancel = null;
          channel.onMessage.removeListener(received);
          channel.onDisconnect.removeListener(disconnected);
        }
        function received(data) {
          clear();
          if (data?.error) {
            diagnostics?.failure(data.error === "model-load" ? "model-load" : "inference");
            reject(new Error("Inference unavailable."));
          } else resolve(data);
        }
        function disconnected() { clear(); reject(new Error("Inference unavailable.")); }
        cancel = disconnected;
        channel.onDisconnect.addListener(disconnected);
        channel.onMessage.addListener(received);
        diagnostics?.batch();
        channel.postMessage(texts);
      });
    },
    close() {
      closed = true;
      cancel?.();
      accept(null);
      api.runtime.onConnect.removeListener(connected);
      port?.disconnect();
      if (opening) return api.offscreen.closeDocument().catch(() => {});
    },
  };
}

// Only the built extension has an offscreen permission and packaged assets.
// Keep the source checkout and mock preview fully functional without a build.
export function browserPlanner(api, store) {
  if (!api.offscreen || !api.runtime?.getManifest?.()?.permissions?.includes("offscreen")) return null;
  let session;
  const provider = createProvider((texts) => session.infer(texts));
  const views = createViewProvider(texts => session.infer(texts));
  return async (input, subjectFirst = false) => {
    session = connection(api);
    const abort = new AbortController();
    const deadline = new Promise((resolve) => {
      abort.signal.addEventListener("abort", () => resolve(null), { once: true });
    });
    const timeout = setTimeout(() => {
      diagnostics?.failure("timeout");
      abort.abort();
    }, subjectFirst ? 12000 : 4000);
    try {
      const job = readActivity(api, input.tabs).then(async tabs => {
        const sites = input.sites ?? await store?.getExtractionExclusions() ?? [];
        abort.signal.throwIfAborted();
        const live = { ...input, tabs, sites };
        diagnostics?.eligible(live);
        return subjectFirst ? browserSubjectPlan(api, store, live, views, abort.signal) :
          planWithEvidence(live, provider, abort.signal);
      });
      return await Promise.race([job, deadline]);
    } catch (error) {
      diagnostics?.failure(error instanceof RangeError ? "page-limit" : "analysis-unavailable");
      throw error;
    } finally {
      try {
        await Promise.race([session.close(), deadline]);
      } finally {
        clearTimeout(timeout);
      }
    }
  };
}
