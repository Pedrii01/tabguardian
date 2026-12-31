import { entities } from "./entities.js";
import { implementationRole } from "./constraints.js";
import { placement } from "./metadata.js";
import { validId } from "../relationships.js";

export { projectConflict } from "./constraints.js";

export function exclusion(tab, placements = {}) {
  if (!validId(tab.id) || !validId(tab.windowId)) return "invalid-id";
  if (tab.windowType && tab.windowType !== "normal") return "unsupported-window";
  if (tab.groupId !== -1) return "already-grouped";
  const last = placements[tab.id];
  if (last !== undefined && placement(last).mode !== "ungrouped") return "user-placement";
  if (tab.pinned || tab.discarded || tab.frozen || (tab.splitViewId ?? -1) !== -1) return "protected";
  if (tab.pendingUrl || (tab.status && tab.status !== "complete")) return "loading";
  if (!pageUrl(tab.url)) return "unsupported-url";
  return null;
}

function pageUrl(value) {
  if (typeof value !== "string" || value.length > 16384 || !/^https?:\/\//i.test(value)) return null;
  try { return new URL(value); } catch { return null; }
}

// Retain vocabulary in phrases and similarity, but never build a topic on
// these broad labels alone.
const vocabulary = new Set(("development programming software project projects library code developer developers " +
  "design engineering web systems research gaming music games shopping tools technology service platform").split(" "));
export const termWeight = (word) => vocabulary.has(word) ? 0.12 : 1;

const ignored = new Set((`a an the this these for from to of by it is and or in at with as on your you how what why about
  tutorial tutorials guide guides documentation docs article articles video videos official introduction intro getting started
  learn learning course lesson lessons overview reference examples example complete quick easy best top basic basics advanced
  beginner beginners online free new news home page watch blog post posts index html www com app site help support
  search results review reviews settings account profile dashboard login sign download update latest daily today welcome
  github youtube reddit wikipedia google geeksforgeeks stack overflow gitlab stackoverflow
  files file tips tricks explained
  build using use creating create features product products comparison compare versus vs alternatives playlist
  pull requests issues tree blob main master releases discussion community privacy policy terms contact team
  open source store cart shop series part chapter question answers
  password reset email address contact information access denied error found missing resource forbidden
  ultimate comprehensive step understanding installation install
  concepts website public private untitled document editor editorials channel explore
  skip content cookie cookies consent preferences subscribe subscription browser enabled required captcha
  please verify human accept all rights reserved loading unavailable related recommended popular featured
  navigation menu links more read here click result request next previous back`).split(/\s+/));

export const words = (text) => text.normalize("NFKC").toLowerCase().match(/[a-z0-9]+/g) ?? [];
export const usefulTerm = word => /^[a-z]{3,22}$/.test(word) && !ignored.has(word);
export const domain = (host, name) => host === name || host.endsWith("." + name);

// Keep punctuation until the name boundary is known. Normalizing first
// would turn "Project North-Star" into a spurious project called North.
function projectName(title, segments, compared) {
  if (compared) return;
  // A trailing explicit label can also be a short project code.
  const label = /\bin Project ([A-Z][A-Za-z0-9]{0,30})[.!?]?$/.exec(title.trim());
  if (label && implementationRole.test(title.toLowerCase()) && !vocabulary.has(label[1].toLowerCase()) &&
      !entities.some(([, pattern]) => pattern.test(label[1].toLowerCase()))) return label[1].toLowerCase();
  const match = /^project\s+([a-z][a-z0-9]{3,30})(\s+[-–—]\s+|\s*:\s*|\s+)(.+)$/i.exec(title.trim());
  if (!match) return;
  const [, rawName, separator, description] = match;
  const name = rawName.toLowerCase();
  const detail = words(description.split("|")[0]).join(" ");
  if (!detail || ignored.has(name) || vocabulary.has(name) || implementationRole.test(name) ||
      /^(management|planning|status|tracking|schedule|budget)$/.test(name) ||
      entities.some(([, pattern]) => pattern.test(name))) return;

  // A separate label or an exact path segment corroborates the name.
  // Avoid substring matches, query strings, repository owners and branding.
  if (separator.trim() || segments.some(segment => segment.toLowerCase() === name)) return name;
  // For inline titles, require an implementation role. Don't truncate an
  // ambiguous multiword name, or infer a name from a generic dashboard.
  if (detail === "dashboard" || !implementationRole.test(detail)) return;
  const [first, second] = detail.split(" ");
  if (implementationRole.test(first) || entities.some(([, pattern]) => pattern.test(first)) ||
      (/^[a-z]/.test(description) && implementationRole.test(second))) return name;
}

export function extractContext(tab) {
  const url = pageUrl(tab.url);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const title = typeof tab.title === "string" ? tab.title.slice(0, 300) : "";
  const path = url.pathname.slice(0, 1024).split("/").filter(Boolean).slice(0, 8).map((part) => {
    try { return decodeURIComponent(part.slice(0, 240)).slice(0, 80); } catch { return ""; }
  });
  const site = (name) => domain(host, name);
  const repo = (site("github.com") || site("gitlab.com")) && path.length >= 2 &&
    !/^(users|settings|orgs|marketplace|features|topics|sponsors|login|notifications|search|explore|dashboard|account|collections)$/i.test(path[0]);
  const video = site("youtube.com") || site("youtu.be");
  // Exclude opaque video IDs, repository owners, query strings and fragments.
  const segments = video ? [] : repo ? [path[1]] : path;
  const project = repo ? host + "/" + path.slice(0, 2).join("/").toLowerCase() : null;
  const issue = project && url.pathname.match(/^\/[^/]+\/[^/]+\/(?:-\/)?issues\/(\d+)(?:\/|$)/)?.[1];
  const branding = new Set(words(host));
  const lines = title.split(/\s+[|–—-]\s+|[|:]/).filter((line, i) =>
    i === 0 || !words(line).every((token) => branding.has(token)));
  const titleText = words(lines.join(" ")).join(" ");
  const titleSuffix = lines.length > 1 ? words(lines.at(-1)).join(" ") : "";
  const pathText = words(segments.join(" ")).join(" ");
  const compared = /\b(vs|versus|compare|comparing|comparisons?|alternatives?)\b/.test(titleText + " " + pathText);
  const namedProject = projectName(title, segments, compared);
  const useful = word => usefulTerm(word) && !branding.has(word);
  const terms = new Set();
  const phrases = new Set();
  const distinctive = new Set();
  // Mixed-case product names provide stronger evidence than arbitrary
  // capitalised words at the beginning of a title.
  for (const name of title.match(/\b[A-Z][a-z]+[A-Z][a-zA-Z]+\b/g) ?? []) {
    distinctive.add(name.toLowerCase());
  }
  for (const line of [...lines, ...segments]) {
    const tokens = words(line);
    for (let i = 0; i < tokens.length; i++) {
      if (!useful(tokens[i])) continue;
      terms.add(tokens[i]);
      if (!useful(tokens[i + 1] ?? "")) continue;
      phrases.add(tokens.slice(i, i + 2).join(" "));
      if (useful(tokens[i + 2] ?? "")) phrases.add(tokens.slice(i, i + 3).join(" "));
    }
  }
  return { id: tab.id, windowId: tab.windowId, incognito: Boolean(tab.incognito),
    host, site, repo, project, issue: issue || undefined, namedProject, video, page: url.origin + url.pathname.slice(0, 1024),
    titleText, titleSuffix, pathText, terms, phrases, distinctive,
    compared };
}
