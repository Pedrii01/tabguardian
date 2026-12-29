import { getCharacter } from "./character-library.js";

export function supportsFavicon(url) {
  return /^https?:\/\//i.test(url) &&
    !/^https?:\/\/(chromewebstore\.google\.com\/|chrome\.google\.com\/webstore)/i.test(url);
}

// Keep full-size artwork private. Only the worker reads packaged extension URLs.
const thumbnails = new Map();

async function thumbnail(character) {
  const response = await fetch(character.image);
  if (!response.ok) throw new Error("Character image unavailable.");
  const bitmap = await createImageBitmap(await response.blob(), {
    resizeWidth: 64, resizeHeight: 64, resizeQuality: "high",
  });
  const canvas = new OffscreenCanvas(64, 64);
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  bitmap.close();
  const png = await canvas.convertToBlob({ type: "image/png" });
  const bytes = new Uint8Array(await png.arrayBuffer());
  return "data:image/png;base64," + btoa(String.fromCharCode(...bytes));
}

function characterIcon(id) {
  if (!thumbnails.has(id)) {
    thumbnails.set(id, thumbnail(getCharacter(id)).catch((error) => {
      thumbnails.delete(id);
      throw error;
    }));
  }
  return thumbnails.get(id);
}

// Serialized by executeScript into the top frame's isolated world. No module
// references here. The controller belongs to the document, not the worker.
export function setDocumentIcon(url, originalUrl) {
  const current = globalThis.tabGuardianIcon;
  if (current) {
    if (url) current.update(url);
    else current.restore();
    return;
  }
  if (!document.head) return;
  // An extension reload can leave DOM edits behind in an already open page.
  for (const stale of document.head.querySelectorAll("link[data-tabguardian-icon]")) {
    if (stale.href.startsWith("data:image/png;base64,")) stale.remove();
  }
  for (const link of document.head.querySelectorAll("link[data-tabguardian-rel]")) {
    const rel = link.dataset.tabguardianRel;
    if (!link.rel && /^(shortcut\s+)?icon$/i.test(rel.trim())) link.rel = rel;
    delete link.dataset.tabguardianRel;
  }
  if (!url) return;

  const original = new Map();
  const icon = document.createElement("link");
  icon.dataset.tabguardianIcon = "";
  let timer;
  const observer = new MutationObserver((records) => {
    if (timer || !records.some(affectsIcons)) return;
    // Coalesce site updates and avoid competing with a page in a microtask loop.
    timer = setTimeout(apply, 30);
  });

  function affectsIcons(record) {
    if (record.type === "attributes") {
      const link = record.target;
      return link === icon || (link instanceof HTMLLinkElement && record.attributeName === "rel");
    }
    return [...record.addedNodes, ...record.removedNodes].some((node) =>
      node === icon || node.nodeName === "HEAD" || node.nodeName === "LINK");
  }

  function apply() {
    clearTimeout(timer);
    timer = null;
    if (!chrome.runtime?.id) {
      observer.disconnect();
      return;
    }
    const head = document.head;
    if (!head) return;
    observer.disconnect();
    // Preserve the actual nodes, their order, relative hrefs, media and sizes.
    // Only suppress the icon relationship while our own link is active.
    for (const [link, rel] of original) {
      if (!link.isConnected || link.rel !== "") {
        if (!link.isConnected && !link.rel) link.rel = rel;
        delete link.dataset.tabguardianRel;
        original.delete(link);
      }
    }
    for (const link of head.querySelectorAll('link[rel~="icon" i]')) {
      if (link === icon) continue;
      original.set(link, link.rel);
      link.dataset.tabguardianRel = link.rel;
      link.rel = "";
    }
    if (icon.rel !== "icon") icon.rel = "icon";
    if (icon.type !== "image/png") icon.type = "image/png";
    icon.removeAttribute("sizes");
    icon.removeAttribute("media");
    if (icon.href !== url) icon.href = url;
    if (icon.parentNode !== head) head.append(icon);
    observer.observe(document.documentElement, { childList: true });
    observer.observe(head, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["rel", "href", "type", "sizes", "media"],
    });
  }

  function restore() {
    window.removeEventListener("pagehide", onPageHide);
    clearTimeout(timer);
    observer.disconnect();
    icon.remove();
    for (const [link, rel] of original) {
      if (!link.rel) link.rel = rel;
      delete link.dataset.tabguardianRel;
    }
    original.clear();
    // Chrome may keep its last successful icon after the final link vanishes.
    // Briefly offer the site's implicit icon, then return to a link-free head.
    if (document.head && !document.head.querySelector('link[rel~="icon" i]')) {
      const fallback = document.createElement("link");
      fallback.rel = "icon";
      fallback.href = originalUrl || new URL("/favicon.ico", location.href).href;
      document.head.append(fallback);
      setTimeout(() => fallback.remove(), 500);
    }
    delete globalThis.tabGuardianIcon;
  }

  function onPageHide(event) {
    // A back/forward-cached document can outlive the assignment.
    if (event.persisted) restore();
  }

  window.addEventListener("pagehide", onPageHide);
  globalThis.tabGuardianIcon = {
    update(next) {
      url = next;
      apply();
    },
    restore,
  };
  apply();
}

async function readEntry(api, tabId) {
  const [frame] = await api.scripting.executeScript({
    target: { tabId },
    func: () => window.navigation?.currentEntry?.key ?? null,
  });
  return frame;
}

async function uniqueEntry(api, tab, key) {
  // Duplicate Tab can clone the browser's history key. A URL only narrows
  // the collision check, it is never evidence for assigning a character.
  const tabs = await api.tabs.query({});
  const siblings = tabs.filter((other) => other.id !== tab.id &&
    other.incognito === tab.incognito && (other.pendingUrl || other.url) === tab.url);
  for (const sibling of siblings) {
    if (sibling.discarded || sibling.frozen) return false;
    const frame = await readEntry(api, sibling.id);
    if (!frame?.result || frame.result === key) return false;
  }
  return true;
}

// Serialize work per tab so a slow thumbnail cannot undo a later removal.
export function createFaviconSync(api, store) {
  const queues = new Map();

  async function sync(id, changed) {
    const state = await store.faviconState(id);
    if (!changed && !state.character && !state.pending.length) return;
    const tab = await api.tabs.get(id);
    if (tab.discarded || tab.frozen || !supportsFavicon(tab.url)) return;

    const frame = await readEntry(api, id);
    if (!frame) return;
    const key = tab.incognito ? null : frame.result;
    const recovering = state.pending.includes(key);
    if (!state.character && !changed && !recovering) return;
    const unique = !recovering || await uniqueEntry(api, tab, key);
    const character = await store.bindEntry(id, key, unique);
    if (!character && !changed) return;
    const url = character ? await characterIcon(character) : null;
    // Do not carry a previous document's result into a new navigation.
    await api.scripting.executeScript({
      target: { tabId: id, documentIds: [frame.documentId] },
      func: setDocumentIcon,
      args: [url, tab.favIconUrl?.startsWith(new URL(tab.url).origin + "/")
        ? tab.favIconUrl : null],
    });
  }

  return (id, changed = false) => {
    const task = (queues.get(id) ?? Promise.resolve())
      .then(() => sync(id, changed))
      .catch((error) => {
        // A closed tab, navigation, restricted document or withheld site access.
        console.debug("[TabGuardian] Favicon unavailable", id, error.message);
      })
      .finally(() => {
        if (queues.get(id) === task) queues.delete(id);
      });
    queues.set(id, task);
    return task;
  };
}
