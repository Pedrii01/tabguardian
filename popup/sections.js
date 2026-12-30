import { partitionTabs } from "../core/groups.js";
import { ownership } from "../core/autogroup/metadata.js";

// Unknown, shared or unverified groups stay visible under Your Groups.
// An explicit user action can still ungroup a confirmed member while OFF.
export function popupWorkspace({ tabs, groups, ownedGroups, autoGroup }) {
  const confirmed = new Set();
  const uncertain = new Set(autoGroup?.warnings?.map((warning) => warning.groupId));
  const owners = {};
  for (const group of groups) {
    const owner = ownership(ownedGroups[group.id]);
    if (!autoGroup || !owner || group.shared || uncertain.has(group.id)) continue;
    if (owner.source === "autogroup" && owner.windowId !== group.windowId) continue;
    confirmed.add(group.id);
    if (autoGroup.enabled) owners[group.id] = owner;
  }
  const { manual, categorised, ungrouped } = partitionTabs(tabs, groups, owners);
  const sections = [
    { key: "manual", title: "Your Groups", items: manual, empty: "No groups yet." },
  ];
  if (autoGroup?.enabled) {
    sections.push({ key: "categorised", title: "Auto Groups", items: categorised,
      empty: "No related tabs to group in this run." });
  }
  sections.push({ key: "ungrouped", title: "Ungrouped Tabs", items: ungrouped, empty: "All tabs are grouped." });
  return { sections, confirmed };
}
