const state = {
  tabs: [],
  filter: "all",
};

const HEAVY_THRESHOLD_MB = 150;
const MEMORY_BAR_MAX_MB = 300;

async function getTabHeapMb(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: () =>
        performance && performance.memory
          ? performance.memory.usedJSHeapSize
          : null,
    });

    const bytes = results?.[0]?.result;
    return typeof bytes === "number"
      ? Math.round(bytes / (1024 * 1024))
      : null;
  } catch {
    // Some pages (chrome://, Chrome Web Store, PDF viewer) cannot be scripted.
    return null;
  }
}

function getDomain(url = "") {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

async function getTabs() {
  const tabs = await chrome.tabs.query({});

  return Promise.all(
    tabs.map(async (tab) => {
      const memoryMb = tab.discarded ? null : await getTabHeapMb(tab.id);

      return {
        id: tab.id,
        title: tab.title || getDomain(tab.url) || "Untitled tab",
        domain: getDomain(tab.url),
        memoryMb,
        suspended: Boolean(tab.discarded),
        active: Boolean(tab.active),
        pinned: Boolean(tab.pinned),
        audible: Boolean(tab.audible),
        favIconUrl: tab.favIconUrl || "",
        groupId: tab.groupId,
      };
    })
  );
}

function getSuspendableTabs() {
  return state.tabs.filter(
    (tab) => !tab.active && !tab.pinned && !tab.audible && !tab.suspended
  );
}

function createFavicon(tab) {
  const container = document.createElement("div");
  container.className = "tab-favicon";

  if (tab.favIconUrl) {
    const image = document.createElement("img");
    image.src = tab.favIconUrl;
    image.alt = "";
    image.addEventListener("error", () => {
      container.textContent = (tab.domain || "?").charAt(0).toUpperCase();
    }, { once: true });
    container.append(image);
  } else {
    container.textContent = (tab.domain || "?").charAt(0).toUpperCase();
  }

  return container;
}

function createTabCard(tab) {
  const card = document.createElement("article");
  card.className = "tab-card";
  if (tab.suspended) card.classList.add("is-suspended");

  card.append(createFavicon(tab));

  const copy = document.createElement("div");
  copy.className = "tab-copy";

  const title = document.createElement("div");
  title.className = "tab-title";
  title.textContent = tab.title;

  const domain = document.createElement("div");
  domain.className = "tab-domain";
  domain.textContent = tab.domain || "Local page";

  const stats = document.createElement("div");
  stats.className = "tab-stats";

  const memoryLabel = document.createElement("span");
  memoryLabel.className = "memory-label";
  memoryLabel.textContent =
    tab.memoryMb === null ? "JS heap unavailable" : `${tab.memoryMb} MB JS heap`;

  stats.append(memoryLabel);

  if (tab.memoryMb !== null) {
    const track = document.createElement("div");
    track.className = "memory-track";

    const fill = document.createElement("div");
    fill.className = "memory-fill";
    if (tab.memoryMb >= 200) fill.classList.add("danger");
    else if (tab.memoryMb >= 80) fill.classList.add("warn");
    fill.style.width = `${Math.min(tab.memoryMb / MEMORY_BAR_MAX_MB * 100, 100)}%`;

    track.append(fill);
    stats.prepend(track);
  }

  copy.append(title, domain, stats);
  card.append(copy);

  if (tab.active) {
    const active = document.createElement("span");
    active.className = "active-label";
    active.textContent = "ACTIVE";
    card.append(active);
  } else {
    const action = document.createElement("button");
    action.type = "button";
    action.className = "tab-action";
    action.textContent = tab.suspended ? "Resume" : "Suspend";
    if (tab.suspended) action.classList.add("resume");
    action.addEventListener("click", () => toggleSuspend(tab.id));
    card.append(action);
  }

  return card;
}

function render() {
  const list = document.getElementById("tabList");
  const emptyState = document.getElementById("emptyState");
  list.replaceChildren();

  const filtered = state.tabs.filter((tab) => {
    if (state.filter === "heavy") return tab.memoryMb >= HEAVY_THRESHOLD_MB;
    if (state.filter === "suspended") return tab.suspended;
    return true;
  });

  document.getElementById("subtitle").textContent =
    `${state.tabs.length} tabs · ${state.tabs.filter((tab) => tab.suspended).length} suspended`;
  document.getElementById("tabCount").textContent =
    `${filtered.length} SHOWN`;

  emptyState.hidden = filtered.length !== 0;
  for (const tab of filtered) list.append(createTabCard(tab));

  const suspendAll = document.getElementById("suspendAllBtn");
  const eligibleCount = getSuspendableTabs().length;
  suspendAll.disabled = eligibleCount === 0;
  suspendAll.textContent = eligibleCount
    ? `Suspend inactive · ${eligibleCount}`
    : "Suspend inactive";
}

async function loadAndRender() {
  try {
    state.tabs = await getTabs();
    render();
  } catch (error) {
    console.error("[TabGuardian] Could not load tabs", error);
    document.getElementById("subtitle").textContent = "Couldn't load tabs";
  }
}

async function toggleSuspend(tabId) {
  const tab = state.tabs.find((item) => item.id === tabId);
  if (!tab || tab.active) return;

  try {
    if (tab.suspended) await chrome.tabs.reload(tabId);
    else await chrome.tabs.discard(tabId);
  } catch (error) {
    console.warn("[TabGuardian] Tab action failed", tabId, error);
  }

  await loadAndRender();
}

async function suspendAllInactive() {
  const eligible = getSuspendableTabs();
  await Promise.allSettled(
    eligible.map((tab) => chrome.tabs.discard(tab.id))
  );
  await loadAndRender();
}

async function refresh() {
  const button = document.getElementById("refreshBtn");
  button.classList.add("is-spinning");
  await loadAndRender();
  button.classList.remove("is-spinning");
}

function wireEvents() {
  document.getElementById("refreshBtn").addEventListener("click", refresh);
  document.getElementById("suspendAllBtn").addEventListener("click", suspendAllInactive);

  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      state.filter = button.dataset.filter;
      document.querySelectorAll("[data-filter]").forEach((item) => {
        item.classList.toggle("is-active", item === button);
      });
      render();
    });
  });

  document.getElementById("autoSuspendSelect").addEventListener("change", async (event) => {
    await chrome.storage.local.set({
      autoSuspendMinutes: Number(event.target.value),
    });
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  const { autoSuspendMinutes = 30 } =
    await chrome.storage.local.get("autoSuspendMinutes");

  document.getElementById("autoSuspendSelect").value =
    String(autoSuspendMinutes);

  wireEvents();
  await loadAndRender();
});