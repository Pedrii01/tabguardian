import { extractContext, termWeight, usefulTerm, words } from "../context.js";
import { contradiction, separateWorkflow } from "../constraints.js";
import { restriction } from "../extraction/privacy.js";
import { readPage, sameDocument } from "../extraction/page-context.js";
import { verifySubject } from "../semantic/verification.js";
import { neighbours } from "../semantic/discovery.js";
import { embeddingLimit } from "../semantic/configuration.js";
import { planAutoGroup } from "../planner.js";
import { cuts, evidenceFromEdges, relationship } from "../semantic/task-clustering.js";
import { candidates, pairKey, taskContext } from "../semantic/task-context.js";
import { identityBetween } from "./provider.js";
import { represent } from "./views.js";

// Keep the actual heading out of group names, ownership records and journals.
async function subjectId(anchor) {
  const data = new TextEncoder().encode(anchor);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return "topic:subject-" + Array.from(new Uint8Array(digest, 0, 12), n => n.toString(16).padStart(2, "0")).join("");
}

function describe(entry) {
  const { tab, snapshot } = entry;
  const row = represent(tab, snapshot);
  if (!row) return null;
  const ctx = extractContext(tab);
  const page = taskContext(ctx);
  const { heading, headings } = snapshot.page;
  const text = [heading, ...headings].join(" ").toLowerCase();
  const terms = [...new Set(words(text))].filter(t => usefulTerm(t) && termWeight(t) === 1 && t.length >= 4 &&
    !/^(implementation|configuration|setup|dashboard|project|manual|welcome|quick|start|summary|more|information)$/.test(t));
  const prose = new Set(words([snapshot.page.description, snapshot.page.introduction].join(" ")).filter(t =>
    usefulTerm(t) && termWeight(t) === 1 && t.length >= 5));
  const details = new Set([...terms, ...ctx.terms].filter(t => t.length >= 4 && termWeight(t) === 1 &&
    !/^(implementation|configuration|setup|deployment|integration|debugging|failure|troubleshooting|project|manual|reference|common|problems|solution|guide|quick|start|summary|information)$/.test(t) &&
    t !== ctx.namedProject && t !== ctx.project?.split("/").at(-1)));
  // Diagnostic identifiers must appear in visible labels, never URL parameters.
  const codes = new Set(([tab.title, heading, ...headings].join(" ").match(
    /\b(?:ERR_[A-Z0-9_]{4,}|E(?:CONN|ADDR|HOST|NET|TIMED|NO)[A-Z]{2,}|[A-Z]{2,6}-?\d{3,6}|[A-Za-z]+(?:Exception|Error))\b/g) ?? []));
  const focus = terms.filter(term => !page?.topic?.slice(6).split("-").includes(term));
  return { ...row, page, terms, prose, details, codes, focus, separate: separateWorkflow.test(text) || page?.separate };
}

function mismatch(a, b) {
  const has = (p, role) => p.roles.includes(role);
  return ["research", "implementation", "purchasing", "planning", "entertainment"].some(role =>
    has(a, role) !== has(b, role) && (has(a, role) ? b : a).roles.some(r =>
      ["research", "implementation", "purchasing", "planning", "entertainment", "learning"].includes(r)));
}

const scoped = row => Boolean(row.project || row.namedProject);

// Unknown identity stays unknown. A supporting document needs concrete
// evidence for this task beyond the common framework or platform.
function taskAnchor(a, b) {
  const code = [...a.codes].filter(c => b.codes.has(c)).sort()[0];
  if (code) return code;
  const shared = [...a.details].filter(t => b.details.has(t) &&
    ![a.page.topic, b.page.topic].includes("topic:" + t)).sort();
  if (shared.length < 2 || !shared.some(t => a.terms.includes(t) || b.terms.includes(t))) return;
  return shared.join(" ");
}

function supportingPairs(rows) {
  const matches = new Map();
  for (const doc of rows) {
    if (scoped(doc) || (!doc.codes.size && !doc.roles.some(r => ["reference", "debugging", "communication"].includes(r)))) continue;
    const peers = rows.filter(p => scoped(p) && !mismatch(p, doc) &&
      !contradiction(p.page, doc.page) && taskAnchor(p, doc));
    // Do not select a project by tab order or cosine when two fit.
    if (peers.some(p => peers.some(q => !identityBetween(p, q).startsWith("same-")))) continue;
    for (const p of peers) matches.set(pairKey(p.id, doc.id), taskAnchor(p, doc));
  }
  return matches;
}

// The subject provider is refreshed for task scoring. Materialize decisions
// before that refresh, retaining neither vectors nor prose in planner evidence.
async function discover(entries, provider, signal) {
  const rows = entries.map(e => e.row);
  const pairs = candidates(rows.map(r => r.page.ctx));
  const edges = new Map(), veto = new Set(), pending = new Set(), tasks = new Set();
  const viable = [], pool = new Set();
  const support = supportingPairs(rows);
  // Reject deterministic conflicts before sending any text to the model.
  // Only score pages with at least one compatible peer in this window.
  for (const [i, a] of rows.entries()) {
    for (const b of rows.slice(i + 1)) {
      const key = pairKey(a.id, b.id);
      const identity = identityBetween(a, b);
      const project = identity === "same-project" || identity === "same-issue";
      const anchor = support.get(key) || (!scoped(a) && !scoped(b) &&
        (a.roles.includes("debugging") || b.roles.includes("debugging") || [...a.codes].some(c => b.codes.has(c))) && taskAnchor(a, b));
      const conflict = contradiction(a.page, b.page) || (identity === "different-issue" && "different-task") ||
        ((scoped(a) || scoped(b)) && !project && !anchor && "unknown-project") || (mismatch(a, b) && "different-workflow");
      if (conflict) {
        veto.add(key);
        if (pairs.has(key)) edges.set(key, { reason: conflict });
        continue;
      }
      // Two specific sections can have the same product title but completely
      // different content. Verify those pairs before allowing a lexical pass.
      const checkFocus = !project && a.page.topic && a.page.topic === b.page.topic &&
        a.focus.length && b.focus.length && !a.focus.some(t => b.focus.includes(t));
      if (!project && !anchor && !checkFocus && !pairs.has(key) && (a.page.topic || b.page.topic)) continue;
      viable.push({ a, b, key, project, identity, anchor, checkFocus });
      pool.add(a.id);
      pool.add(b.id);
    }
  }
  const subjects = pool.size && await provider.prepare(entries.filter(e => pool.has(e.tab.id)), ["subject"], signal);
  if (pool.size && !subjects) throw Error("Subject inference unavailable.");
  const scores = new Map(viable.map(({a,b,key}) => [key, subjects.similarity(a.id, b.id, "subject")]));
  const found = neighbours(rows.filter(r => pool.has(r.id)).map(r => r.page),
    (a,b) => scores.get(pairKey(a,b)), cuts.subject);
  const stats = { ...subjects?.stats };
  for (const { a, b, key, project, identity, anchor, checkFocus } of viable) {
    const score = scores.get(key);
    const common = a.terms.filter(t => b.terms.includes(t)).sort();
    const samePurpose = a.roles.some(r => b.roles.includes(r));
    let edge = relationship(a.page, b.page, score);
    if (checkFocus && (!Number.isFinite(score) || score < cuts.subject || score > 1)) {
      veto.add(key);
      edge = { reason: "different-focus" };
    } else if (anchor) {
      // Every pair must independently clear both model checks. The digest
      // names the shared task, never a guessed repository or raw page text.
      if (!Number.isFinite(score) || score > 1 || score < cuts.subject) {
        veto.add(key);
        edge = { reason: "unknown-task" };
      } else {
        edge = { reason: "supporting-document", quality: "strong",
          contextId: await subjectId(anchor), title: "Related pages" };
        pending.add(key);
        tasks.add(a.id);
        tasks.add(b.id);
      }
    } else if (project) {
      // Project membership alone cannot establish a task. Require a
      // scoped issue or a common concrete subject beyond the project name.
      const names = [a.namedProject, a.project?.split("/").at(-1)];
      const specific = common.some(t => !names.includes(t) &&
        ![a.page.topic, b.page.topic].includes("topic:" + t));
      if (!edge.contextId || (identity !== "same-issue" && !specific)) {
        veto.add(key);
        edge = { reason: "unknown-task" };
      } else if (identity !== "same-issue") {
        pending.add(key);
        tasks.add(a.id);
        tasks.add(b.id);
      } else edge.reason = "same-issue";
    } else if (checkFocus && !pairs.has(key)) {
      continue;
    } else if (!pairs.has(key)) {
      const hit = found.get(key);
      if (!hit) continue;
      edge = verifySubject({ ...hit, a: a.page, b: b.page }, a, b);
      if (edge.contextId) {
        edge.contextId = await subjectId(edge.contextId);
        edge.title = "Related pages";
      }
    }
    pairs.set(key, [a.page, b.page]);
    edges.set(key, { ...edge, cosine: score, identity, samePurpose });
  }
  if (tasks.size) {
    const result = await provider.prepare(entries.filter(e => tasks.has(e.tab.id)), ["task"], signal);
    if (!result) throw Error("Task inference unavailable.");
    for (const name of ["calls", "hits", "inputs", "unique"]) {
      stats[name] = (stats[name] ?? 0) + (result.stats?.[name] ?? 0);
    }
    for (const key of pending) {
      const [a, b] = pairs.get(key);
      const score = result.similarity(a.ctx.id, b.ctx.id, "task");
      if (!Number.isFinite(score) || score > 1 || score < cuts.subject) {
        veto.add(key);
        edges.set(key, { reason: "unknown-task" });
      } else if (edges.get(key).reason !== "supporting-document") {
        edges.get(key).reason = "shared-task-evidence";
      }
    }
  }
  const evidence = evidenceFromEdges(pairs, edges, stats, found);
  // Explicit projects never fall through to generic topic/intent grouping.
  for (const row of rows) if (row.project || row.namedProject) evidence.isolated.add(row.id);
  for (const [key, edge] of edges) {
    if (edge.reason === "supporting-document") {
      for (const peer of pairs.get(key)) evidence.isolated.add(peer.ctx.id);
    }
  }
  return { ...evidence, veto };
}

export async function planSubjectFirst(input, provider, read, signal, sites = [], enabled = async () => true) {
  const exclusions = new Map(), windows = new Map(), snapshots = new Map(), evidence = new Map();
  for (const tab of [...input.tabs].sort((a, b) => a.id - b.id)) {
    const reason = restriction(tab, input.placements, sites);
    if (reason) {
      exclusions.set(tab.id, reason);
      continue;
    }
    if (!windows.has(tab.windowId)) windows.set(tab.windowId, []);
    windows.get(tab.windowId).push(tab);
  }
  const pools = [...windows.values()].filter(tabs => tabs.length > 1);
  if (pools.flat().length > embeddingLimit) throw new RangeError("Page analysis limit exceeded.");
  for (const tabs of pools) {
    const entries = [];
    for (let i = 0; i < tabs.length; i += 8) {
      signal?.throwIfAborted();
      const batch = await Promise.all(tabs.slice(i, i + 8).map(async tab => ({ tab, snapshot: await read(tab, signal) })));
      for (const entry of batch) {
        const { tab, snapshot } = entry;
        if (["stale", "cancelled", "closed", "timeout"].includes(snapshot?.status)) throw Error("Stale analysis.");
        const row = snapshot?.status === "ok" && describe(entry);
        if (!row || row.separate || !row.page) {
          exclusions.set(tab.id, "unavailable-context");
          continue;
        }
        snapshots.set(tab.id, entry);
        entries.push({ ...entry, row });
      }
    }
    signal?.throwIfAborted();
    if (entries.length >= 2) evidence.set(tabs[0].windowId + "/false", await discover(entries, provider, signal));
  }
  signal?.throwIfAborted();
  // Called after the executor's pending checkpoint, before its live metadata
  // and layout check. A stale document is never retried via the legacy path.
  async function guard(ids) {
    if (signal?.aborted || !await enabled()) return false;
    const checks = await Promise.all(ids.map(async id => {
      const { tab, snapshot } = snapshots.get(id);
      const current = await read(tab, signal);
      return current?.status === "ok" && sameDocument(snapshot, current) &&
        JSON.stringify(snapshot.page) === JSON.stringify(current.page);
    }));
    return checks.every(Boolean) && await enabled() && !signal?.aborted;
  }
  return { plan: planAutoGroup(input, { evidence, exclusions, guard }), evidence };
}

export async function browserSubjectPlan(api, store, input, provider, signal) {
  return planSubjectFirst(input, provider, (tab, signal) => readPage(api, store, tab, { signal }),
    signal, input.sites ?? await store.getExtractionExclusions(), store.getSubjectFirst);
}
