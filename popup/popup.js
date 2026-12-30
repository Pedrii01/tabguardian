import { popupWorkspace } from "./sections.js";
import { ungroupTab } from "../core/groups.js";
import { characters, getCharacter } from "../core/character-library.js";
import { createStorage, intervals } from "../core/storage.js";
import { activitySnapshot, discardInactive, eligible, filterTabs, HEAVY_MIB, readActivity } from "../core/tabs.js";
import { supportsFavicon } from "../core/favicon.js";

// Never delegate a website interaction to the browser's extension APIs.
const preview = location.protocol !== "chrome-extension:" || new URLSearchParams(location.search).has("preview");
const api = preview ? (await import("../preview/mock-chrome.js")).createPreviewChrome() : chrome;
const store = createStorage(api);
const state = {
  tabs: [], groups: [], tabCharacters: {}, ownedGroups: {},
  autoGroup: null, switching: false,
  filter: "all", windows: [], heaps: new Map(), busy: false,
};
const byId = (id) => document.getElementById(id);
const picker = byId("picker");
const heapToggle = byId("heapToggle");
const interval = byId("autoSuspendSelect");
const bulk = byId("suspendAllBtn");
const autoGroup = byId("autoGroupToggle");

if (!preview && api.runtime.getManifest().permissions.includes("offscreen")) {
  const mode = byId("groupMode");
  mode.onclick = () => api.runtime.openOptionsPage();
  const showMode = enabled => {
    mode.hidden = false;
    mode.textContent = "Next AutoGroup run · " + (enabled ? "Page understanding (beta)" : "Titles and URLs") + " ⚙";
  };
  store.getSubjectFirst().then(showMode).catch(() => showError("Couldn’t load AutoGroup mode."));
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.subjectFirst) showMode(changes.subjectFirst.newValue);
  });
}

const notices = {
  "failed-enable": "AutoGroup couldn’t finish. Check your Chrome groups before trying again.",
  "partial-enable": "Some groups couldn’t be set up. Unverified groups were left alone.",
  "retry-disable": "Some changes couldn’t be restored. Switch AutoGroup off again to retry.",
  "partial-disable": "Some groups or tab positions couldn’t be safely restored. They were left as they are.",
  "session-ended": "The previous session ended. Switching off will leave existing groups in place.",
};

function renderSwitch() {
  const enabled = state.autoGroup?.enabled;
  autoGroup.disabled = state.busy || state.switching || enabled === undefined;
  autoGroup.setAttribute("aria-checked", String(enabled === true));
  autoGroup.setAttribute("aria-busy", String(state.switching));
  byId("autoGroupState").textContent = state.switching ? (enabled ? "Restoring…" : "Grouping…") :
    enabled === undefined ? "Unavailable" : enabled ? "ON" : "OFF";
  const note = byId("autoGroupNote");
  note.textContent = notices[state.autoGroup?.notice] ?? "";
  note.hidden = !note.textContent;
}

let statusRequest = 0;
async function syncSwitch() {
  const request = ++statusRequest;
  try {
    const result = await api.runtime.sendMessage({ type: "AUTOGROUP_STATUS" });
    if (request !== statusRequest) return;
    if (typeof result?.enabled !== "boolean") throw new Error();
    state.autoGroup = result;
  } catch {
    if (request !== statusRequest) return;
    state.autoGroup = null;
    showError("Couldn’t check AutoGroup. Reopen the popup to try again.");
  }
  state.switching = false;
  renderSwitch();
}

autoGroup.onclick = () => act(async () => {
  if (!state.autoGroup || state.switching) return;
  state.switching = true;
  renderSwitch();
  try {
    const result = await api.runtime.sendMessage({ type: "AUTOGROUP_TOGGLE", enabled: !state.autoGroup.enabled });
    if (result?.reason === "page-limit") {
      showError("Page understanding supports up to 48 eligible tabs. Close some tabs or select Titles and URLs.");
      return;
    }
    if (!result || result.status === "error") throw new Error();
  } catch {
    showError("AutoGroup was interrupted. Check the current state before trying again.");
  } finally {
    await syncSwitch();
  }
});

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showError(message) {
  byId("error").textContent = message;
  byId("error").hidden = !message;
}

function domain(url) {
  try {
    const page = new URL(url);
    return page.hostname || page.protocol;
  } catch {
    return "Unknown site";
  }
}

function canMeasure(tab) {
  if (tab.discarded || tab.frozen || tab.status === "loading" || tab.status === "unloaded") return false;
  return supportsFavicon(tab.url);
}

async function getTabHeapMiB(tabId) {
  let timer;
  try {
    const measurement = api.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: () => performance.memory?.usedJSHeapSize ?? null,
    });
    const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve([]), 1500); });
    const [frame] = await Promise.race([measurement, timeout]);
    const bytes = frame?.result;
    return Number.isFinite(bytes) && bytes >= 0 ? bytes / (1024 * 1024) : null;
  } catch {
    // Restricted documents and pages that went away during inspection.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function createFavicon(tab, site) {
  const icon = element("div", "favicon");
  const fallback = () => { icon.textContent = site.replace(/^www\./, "")[0]?.toUpperCase() || "?"; };
  if (tab.favIconUrl) {
    const image = new Image();
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", fallback, { once: true });
    image.src = tab.favIconUrl;
    icon.append(image);
  } else {
    fallback();
  }
  return icon;
}

function portrait(character) {
  const image = new Image();
  image.alt = "";
  image.loading = "lazy";
  image.decoding = "async";
  image.src = character.image;
  return image;
}

function characterButton(id, title) {
  const assigned = getCharacter(state.tabCharacters[id]);
  const button = element("button", "character");
  button.title = assigned ? `Change ${assigned.name} for ${title}` : `Assign character to ${title}`;
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-haspopup", "dialog");
  button.append(assigned ? portrait(assigned) : "+");
  button.addEventListener("click", () => {
    const choose = (value) => {
      picker.close();
      act(() => store.setTabCharacter(id, value));
    };
    byId("targetName").textContent = title;
    byId("choices").replaceChildren(...characters.map((character) => {
      const option = element("button", "choice");
      option.setAttribute("aria-pressed", String(assigned === character));
      option.append(portrait(character), character.name);
      option.onclick = () => choose(character.id);
      return option;
    }));
    byId("removeCharacter").hidden = !assigned;
    byId("removeCharacter").onclick = () => choose(null);
    picker.showModal();
  });
  return button;
}

function renderRow(tab) {
  const row = element("article", "tab-row");
  row.classList.toggle("is-suspended", Boolean(tab.discarded));
  row.dataset.id = tab.id;
  row.dataset.activity = tab.activity.status;
  const site = domain(tab.url || tab.pendingUrl);
  const name = tab.title || site;
  const info = element("div", "tab-info");
  const title = element("div", "tab-title", name);
  title.title = name;
  const meta = element("div", "tab-meta");
  const host = element("span", "tab-domain", site);
  host.title = site;
  meta.append(host);
  if (!state.switching && state.confirmed.has(tab.groupId)) {
    const remove = element("button", "ungroup", "Ungroup");
    remove.setAttribute("aria-label", "Ungroup " + name);
    remove.onclick = () => act(() => ungroupTab(api, store, tab.id, tab.groupId));
    meta.append(remove);
  } else if (tab.groupId === -1 && state.windows.length > 1) {
    meta.append(element("span", "status", windowLabel(tab.windowId)));
  }
  if (tab.discarded) meta.append(element("span", "status", "Suspended"));
  if (tab.pinned) meta.append(element("span", "status", "Pinned"));
  if (tab.activity.working) meta.append(element("strong", "working-badge", "Working"));
  if (tab.audible && !tab.discarded) meta.append(element("span", "status", "Audio"));
  if (tab.activity.downloading) meta.append(element("span", "status", "Download"));
  if (state.tabCharacters[tab.id] && !supportsFavicon(tab.url)) {
    meta.append(element("span", "status", "Favicon restricted"));
  }
  if (heapToggle.checked) {
    const heap = tab.heap;
    const label = heap == null ? "JS heap unavailable" : `${Math.round(heap)} MiB JS heap`;
    meta.append(element("span", heap >= HEAVY_MIB ? "heavy" : "", label));
  }
  info.append(title, meta);
  row.append(createFavicon(tab, site), info, characterButton(tab.id, name));

  if (tab.activity.selected && !tab.activity.suspended) {
    row.append(element("span", "active-badge", "Active"));
  } else {
    const button = element("button", "tab-action", tab.discarded ? "Resume" : "Suspend");
    button.setAttribute("aria-label", `${button.textContent} ${name}`);
    button.disabled = state.busy;
    button.onclick = () => act(async () => {
      const current = await api.tabs.get(tab.id);
      if (current.active || Boolean(current.discarded) !== Boolean(tab.discarded)) return;
      if (current.discarded) await api.tabs.reload(tab.id);
      else if (!await api.tabs.discard(tab.id)) throw new Error("Chrome declined to suspend this tab.");
    });
    row.append(button);
  }
  return row;
}

function renderGroup({ group, tabs }, multipleWindows) {
  const card = element("div", "group");
  card.dataset.group = group.id;
  const toggle = element("button", "group-toggle");
  const name = group.title || "Untitled group";
  const label = element("span", "group-title", name);
  label.title = name;
  const dot = element("span", "colour");
  dot.dataset.color = group.color;
  dot.title = group.color;
  dot.setAttribute("aria-label", group.color);
  toggle.append(dot, label, element("span", "count", tabs.length));
  if (multipleWindows) toggle.append(element("span", "window", windowLabel(group.windowId)));
  toggle.setAttribute("aria-expanded", String(!group.collapsed));
  toggle.onclick = () => act(async () => {
    const current = await api.tabGroups.get(group.id);
    if (current.collapsed === group.collapsed) {
      await api.tabGroups.update(group.id, { collapsed: !current.collapsed });
    }
  });
  card.append(toggle);
  if (!group.collapsed) card.append(...tabs.map(renderRow));
  return card;
}

function windowLabel(id) {
  return "Window " + (state.windows.indexOf(id) + 1);
}

function renderSection({ key, title, items, empty }) {
  const section = element("section", "workspace-section");
  section.dataset.section = key;
  const heading = element("h2", "section-heading", title);
  heading.id = key + "Heading";
  section.setAttribute("aria-labelledby", heading.id);
  section.append(heading);
  if (!items.length) section.append(element("p", "empty-state", empty));
  else if (key === "ungrouped") section.append(...items.map(renderRow));
  else section.append(...items.map((item) => renderGroup(item, state.windows.length > 1)));
  return section;
}

function render() {
  const { tabs, groups, filter } = state;
  state.windows = [...new Set(tabs.map((tab) => tab.windowId))];
  const views = { all: tabs, heavy: filterTabs(tabs, "heavy"), suspended: filterTabs(tabs, "suspended") };
  const list = byId("tabList");
  const { sections, confirmed } = popupWorkspace(state);
  state.confirmed = confirmed;
  if (filter === "all") {
    list.replaceChildren(...sections.map(renderSection));
  } else {
    list.replaceChildren(...views[filter].map(renderRow));
    if (!views[filter].length) {
      const heavy = heapToggle.checked ? "No JS heaps of 150 MiB or more." : "Enable Show JS heap to find heavy tabs.";
      list.append(element("p", "empty-state", filter === "heavy" ? heavy : "No suspended tabs."));
    }
  }

  for (const chip of document.querySelectorAll(".chip")) {
    const key = chip.dataset.filter;
    chip.querySelector(".filter-count").textContent = key === "heavy" && !heapToggle.checked
      ? "–" : views[key].length;
  }
  const total = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  byId("subtitle").textContent = `${total(tabs.length, "tab")} · ${total(groups.length, "group")} · ${views.suspended.length} suspended`;
  const count = tabs.filter(eligible).length;
  bulk.disabled = !count || state.busy;
  bulk.textContent = count ? `Suspend inactive (${count})` : "Suspend inactive";
  byId("downloadNote").hidden = !tabs.some((tab) => tab.activity.uncertainDownload);
}

let generation = 0;
let refreshTimer;

async function loadAndRender() {
  clearTimeout(refreshTimer);
  const request = ++generation;
  try {
    const [tabs, groups, assignments] = await Promise.all([
      api.tabs.query({}).then((tabs) => readActivity(api, tabs).catch(() => {
        showError("Download status unavailable. Bulk suspension is paused.");
        return activitySnapshot(tabs, []).map((tab) => ({ ...tab, autoDiscardable: false }));
      })),
      api.tabGroups.query({}),
      store.getWorkspace().catch(() => {
        showError("Couldn't load assignments or ownership. Reopen the popup to try again.");
        return { tabCharacters: {}, ownedGroups: {} };
      }),
    ]);
    if (request !== generation) return;
    Object.assign(state, { tabs, groups }, assignments);
    const pending = [];
    if (heapToggle.checked && !heapToggle.disabled) {
      for (const tab of tabs) {
        if (!canMeasure(tab)) continue;
        // Reuse each document's sample across title, group and favicon updates.
        if (!state.heaps.has(tab.id)) state.heaps.set(tab.id, getTabHeapMiB(tab.id));
        pending.push(state.heaps.get(tab.id).then((heap) => { tab.heap = heap; }));
      }
    }
    if (pending.length) {
      // Never block the initial tab controls on a slow page.
      if (!byId("tabList").childElementCount) render();
      await Promise.all(pending);
    }
    if (request === generation) render();
  } catch (error) {
    if (request !== generation) return;
    byId("subtitle").textContent = "Couldn't refresh tabs";
    showError(error.message || "Unable to load tabs. Try reopening the popup.");
  }
}

async function act(operation) {
  if (state.busy) return;
  state.busy = true;
  renderSwitch();
  clearTimeout(refreshTimer);
  bulk.disabled = true;
  showError("");
  try {
    await operation();
  } catch (error) {
    showError(error.message || "Action failed. Try reopening the popup.");
  } finally {
    state.busy = false;
    renderSwitch();
    await loadAndRender();
  }
}

function wireLiveUpdates() {
  function refreshSoon() {
    if (state.busy) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(loadAndRender, 120);
  }
  api.downloads.onChanged.addListener((change) => {
    if (change.state || change.paused) refreshSoon();
  });
  api.storage.onChanged?.addListener((changes, area) => {
    const receipt = area === "session" && changes.autoGroupJournal;
    const before = receipt?.oldValue?.toggle;
    const after = receipt?.newValue?.toggle;
    if ((area === "local" && changes.autoGroupEnabled) || before?.pending !== after?.pending) {
      if (state.switching && state.busy) return;
      state.switching = true;
      renderSwitch();
      syncSwitch().then(refreshSoon);
    }
    if (area === "local" && (changes.ownedGroups || changes.tabCharacters)) refreshSoon();
  });
  api.tabs.onUpdated.addListener((id, change) => {
    if (change.url || change.status || "discarded" in change || "frozen" in change) state.heaps.delete(id);
    refreshSoon();
  });
  api.tabs.onRemoved.addListener((id) => {
    state.heaps.delete(id);
    refreshSoon();
  });
  for (const event of [
    api.tabs.onCreated, api.tabs.onActivated, api.tabs.onMoved, api.tabs.onAttached,
    api.tabs.onReplaced, api.tabGroups.onCreated, api.tabGroups.onUpdated,
    api.tabs.onDetached, api.tabGroups.onMoved, api.tabGroups.onRemoved,
    api.downloads.onCreated, api.downloads.onErased,
  ]) event.addListener(refreshSoon);
}

byId("closePicker").onclick = () => picker.close();
bulk.onclick = () => act(async () => {
  const failures = await discardInactive(api, state.tabs);
  if (failures.length) showError(`Couldn't suspend ${failures.length} tab(s). Reopen the popup to retry.`);
});

for (const button of document.querySelectorAll(".chip")) {
  button.onclick = () => {
    state.filter = button.dataset.filter;
    byId("tabList").scrollTop = 0;
    for (const item of document.querySelectorAll(".chip")) {
      item.classList.toggle("is-active", item === button);
      item.setAttribute("aria-pressed", String(item === button));
    }
    render();
  };
}

for (const minutes of intervals) {
  const label = minutes === 0 ? "Off" : minutes === 60 ? "1 hour" : `${minutes} min`;
  interval.add(new Option(label, minutes));
}
let savedInterval;
interval.onchange = async () => {
  interval.disabled = true;
  try {
    await store.setInterval(Number(interval.value));
    savedInterval = interval.value;
    showError("");
  } catch (error) {
    interval.value = savedInterval;
    showError(error.message);
  } finally {
    interval.disabled = false;
  }
};

heapToggle.onchange = async () => {
  heapToggle.disabled = true;
  showError("");
  try {
    await store.setHeapEnabled(heapToggle.checked);
  } catch (error) {
    heapToggle.checked = false;
    showError(error.message);
  } finally {
    heapToggle.disabled = false;
    state.heaps.clear();
    await loadAndRender();
  }
};

try {
  const settings = await store.getSettings();
  savedInterval = String(settings.autoSuspendMinutes);
  interval.value = savedInterval;
  interval.disabled = false;
  heapToggle.checked = settings.showHeap;
  heapToggle.disabled = false;
} catch (error) {
  showError(error.message);
}
wireLiveUpdates();
await syncSwitch();
await loadAndRender();
