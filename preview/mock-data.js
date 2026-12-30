export const groups = [
  { id: 1, title: "Development", color: "blue", collapsed: false, windowId: 1 },
  { id: 2, title: "Design", color: "purple", collapsed: true, windowId: 1 },
];

export const tabs = [
  { id: 101, title: "TabGuardian — GitHub", url: "https://github.com/Pedrii01/tabguardian", active: true, groupId: 1 },
  { id: 102, title: "Chrome Extensions | Getting Started", url: "https://developer.chrome.com/docs/extensions/", groupId: 1, openerTabId: 101 },
  { id: 103, title: "JavaScript Memory Management", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Memory_management", groupId: 1 },
  { id: 104, title: "Figma — TabGuardian UI", url: "https://www.figma.com/", discarded: true, groupId: 2 },
  { id: 105, title: "Node.js Documentation", url: "https://nodejs.org/docs/latest/api/", pinned: true, groupId: -1 },
  { id: 106, title: "Local development server", url: "http://localhost:5173", groupId: -1, favIconUrl: "../icons/icon16.png" },
  { id: 107, title: "Focus radio", url: "https://radio.example/", audible: true, groupId: -1 },
  { id: 108, title: "Extensions", url: "chrome://extensions/", groupId: -1 },
  { id: 109, title: "New releases — Netflix", url: "https://www.netflix.com/browse" },
  { id: 110, title: "Friends — Discord", url: "https://discord.com/channels/@me" },
  { id: 111, title: "Pull requests — GitHub", url: "https://github.com/pulls" },
  { id: 112, title: "Brand assets — Canva", url: "https://www.canva.com/design/" },
  { id: 113, title: "Steam Store", url: "https://store.steampowered.com/", windowId: 2, active: true },
  { id: 114, title: "GitLab projects", url: "https://gitlab.com/dashboard/projects", windowId: 2 },
  { id: 115, title: "JavaScript and UI Design", url: "https://youtube.com/watch?v=sample", windowId: 2 },
  { id: 116, title: "Release checklist", url: "https://example.com/checklist", discarded: true, groupId: 1 },
  { id: 117, title: "Travel notes", url: "https://example.com/travel", discarded: true },
].map((tab) => ({ windowId: 1, groupId: -1, pinned: false, ...tab }));

export const heapMiB = { 101: 84, 102: 226, 103: 142, 104: 164, 105: 48, 106: 18, 109: 91, 110: 104, 111: 22, 112: 180, 113: 95, 114: 35, 115: 165 };
export const settings = {
  showHeap: true,
  autoSuspendMinutes: 30,
  tabCharacters: { 101: "character-02", 104: "character-03" },
  ownedGroups: { 2: { owner: "tabguardian", category: "design" } },
};

export const downloads = [
  { id: 1, state: "in_progress", referrer: "https://github.com/pulls", paused: false },
];
