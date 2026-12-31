import { extractContext } from "../context.js";
import { implementationRole } from "../constraints.js";
import { restriction } from "../extraction/privacy.js";
import { budgets } from "../extraction/page-context.js";
import { embeddingText } from "../semantic/embeddings.js";
import { maxChars } from "../semantic/configuration.js";
import { taskContext } from "../semantic/task-context.js";

export const viewNames = ["baseline", "metadata", "content", "subject", "purpose", "task"];
const types = ["website", "article", "documentation", "repository", "video", "product", "dashboard"];

// Preserve technical punctuation and Unicode. Never split a surrogate pair.
function clean(value, length = maxChars) {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim().slice(0, length).replace(/[\uD800-\uDBFF]$/, "").trim();
}
const join = (...parts) => clean([...new Set(parts.filter(Boolean))].join(" "));

function valid(page) {
  return page && types.includes(page.type) &&
    ["title", "heading", "site", "channel", "description", "introduction"].every(key =>
      page[key] === undefined || typeof page[key] === "string" && page[key].length <= (budgets[key] ?? 100)) &&
    Array.isArray(page.headings) && page.headings.length <= budgets.secondary &&
    page.headings.every(h => typeof h === "string" && h.length <= budgets.secondaryLength);
}

function purposes(ctx, type, text) {
  const roles = new Set();
  const add = (when, name) => { if (when) roles.add(name); };
  const workflow = taskContext(ctx)?.workflow;
  add(type === "documentation" || /\b(reference|docs|documentation|manual)\b/.test(text), "reference");
  add(workflow === "intent:learning" || /\b(tutorial|learn|lesson|course|lecture|getting started)\b/.test(text), "learning");
  add(type === "repository" || ctx.repo || implementationRole.test(text), "implementation");
  add(workflow === "intent:research" || /\b(research|study|dataset|findings|abstract)\b/.test(text), "research");
  add(/\b(debug\w*|fix|troubleshoot\w*|error|exception)\b/.test(text), "debugging");
  add(ctx.compared || /\b(reviews?|comparison|versus|vs)\b/.test(text), "comparison");
  add(type === "product" || workflow === "intent:shopping" || /\b(buy|price|booking|purchase)\b/.test(text), "purchasing");
  add(/\b(discussion|forum|community)\b/.test(text), "communication");
  add(/\b(itinerary|planning|schedule|checklist)\b/.test(text), "planning");
  add(workflow === "intent:entertainment" || /\b(trailer|concert|soundtrack|gameplay)\b/.test(text), "entertainment");
  add(type === "dashboard" || /\b(admin|administration)\b/.test(text), "administration");
  return [...roles];
}

// Accept only a fresh Stage 1 result for this tab. Absent context supports
// metadata-only experiments. An explicit refusal or stale read never does.
export function represent(tab, snapshot) {
  if (restriction(tab, {}, [])) return null;
  if (snapshot !== undefined && (snapshot?.status !== "ok" || !valid(snapshot.page))) return null;
  const ctx = extractContext(tab);
  const page = snapshot?.page;
  const title = clean(page?.title || (typeof tab.title === "string" ? tab.title.slice(0, budgets.title) : ""));
  const heading = clean(page?.heading ?? "");
  const sections = join(...(page?.headings ?? []).map(h => clean(h)));
  const description = clean(page?.description ?? "");
  const intro = clean(page?.introduction ?? "");
  const roles = purposes(ctx, page?.type, [title, heading, sections, ctx.pathText].join(" "));
  const boilerplate = /\b(cookie (policy|preferences)|accept all|all rights reserved|subscribe to|skip to content|welcome to (our|the) (site|website)|sign in to)\b/;
  const generic = /^(home|overview|introduction|documentation|docs|guide|index|dashboard|welcome|getting started)$/;
  const specific = s => generic.test(s) ? "" : s;
  // Keep scoped identities separate from prose. No repository owner, raw
  // canonical URL or issue number is appended to the model input.
  // Only construct text for the requested views. Production uses roles
  // directly and requests task text only for unresolved project pairs.
  const views = {
    get baseline() { return embeddingText(ctx); },
    get metadata() { return page ? join(title, heading, sections, description) : this.baseline; },
    get content() { return intro ? join(clean(this.metadata, 136), intro) : this.metadata; },
    get subject() {
      const summary = boilerplate.test(description) ? "" : clean(description, 38);
      const lead = boilerplate.test(intro) ? "" : clean(intro, 90);
      if ((!specific(heading) || heading === title) && !sections && !summary && !lead) {
        return this.baseline || title;
      }
      return join(specific(clean(heading, 62)), specific(clean(title, 48)),
        specific(clean(sections, 36)), summary, lead) || this.baseline;
    },
    get purpose() { return roles.join(" "); },
    get task() {
      return ctx.project || ctx.namedProject || roles.length || sections || intro
        ? join(ctx.namedProject, ctx.project?.split("/").at(-1), roles.join(" "),
          clean(heading || title, 64), clean(sections, 40), intro || description || title) : "";
    },
  };
  return { id: tab.id, windowId: ctx.windowId, project: ctx.project, namedProject: ctx.namedProject,
    issue: ctx.issue, roles, views };
}
