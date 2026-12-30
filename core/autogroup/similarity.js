import { termWeight, words } from "./context.js";
import { knownTopics } from "./topics.js";
import { detectIntents } from "./intents.js";

// Heuristics, not calibrated probabilities.
export const thresholds = Object.freeze({
  topic: 0.85, topicRelationship: 0.80, intent: 0.80, intentRelationship: 0.80, lead: 0.15,
});

export function selectCandidate(candidates, limits = thresholds) {
  const [best, next] = [...candidates].sort((a, b) => b.confidence - a.confidence);
  if (!best) return {};
  if (next && best.confidence - next.confidence < limits.lead) return { ambiguous: true };
  return best.confidence >= limits[best.type] ? { match: best } : {};
}

function overlap(left, right, weight) {
  let intersection = 0;
  let union = 0;
  for (const term of new Set([...left, ...right])) {
    const w = weight(term);
    union += w;
    if (left.has(term) && right.has(term)) intersection += w;
  }
  return intersection / Math.max(1, union);
}

// Recheck the page's lexical evidence independently of the classifier's
// confidence. A label supplied by a caller is never sufficient evidence.
function focus({ context: ctx, match }, peer) {
  if (!ctx.titleText && !ctx.pathText) return 0;
  if (match.type === "intent") {
    if (!ctx.page || (!ctx.terms.size && !ctx.repo &&
        /^(login|sign in|account|settings|home|loading)$/.test(ctx.pathText || ctx.titleText))) return 0;
    const signal = detectIntents(ctx).find((m) => m.contextId === match.contextId);
    if (!signal) return 0;
    // Intent is supported by a specific workflow or a specialist site.
    return signal.evidence.includes("specialist-platform") ? 0.81 : 0.87;
  }
  const known = knownTopics(ctx).find((m) => m.contextId === match.contextId);
  if (known) {
    const fields = known.evidence;
    // A heading describes the title field, not a second independent source.
    if (fields.length > (fields.includes("documentation-heading") ? 2 : 1)) return 0.91;
    // A product host alone also covers jobs, login, billing, etc. Require
    // subject-oriented navigation when the entity itself is absent.
    const reference = /\b(docs|documentation|reference|guides?|tutorials?|start|installation|manual|learn)\b/
      .test(ctx.titleText + " " + ctx.pathText);
    if (fields.includes("official-domain")) return reference ? 0.88 : 0;
    if (fields.includes("repository")) {
      // Repository names are scoped by owner. Two unrelated forks or
      // lookalikes need more than the same final path segment.
      return peer.project && ctx.project !== peer.project ? 0 : 0.88;
    }
    if (fields.includes("url-path")) return reference ? 0.81 : 0;
    // Repeated incidental mentions (e.g. sponsorship boilerplate) can
    // otherwise earn enough overlap to pass even with a low initial score.
    return known.primary ? 0.82 : 0;
  }
  const phrase = match.contextId.slice(6).replaceAll("-", " ");
  if (ctx.phrases.has(phrase) && phrase.split(" ").some((word) => termWeight(word) === 1)) return 0.78;
  if (!ctx.terms.has(phrase) || termWeight(phrase) < 1 || !match.evidence?.includes("corroborated-term")) return 0;
  return ctx.distinctive.has(phrase) || ctx.pathText.split(" ").includes(phrase) ? 0.81 : 0.73;
}

function lexicalScore(a, b) {
  const left = a?.context;
  const right = b?.context;
  if (!left?.terms || !right?.terms || !left.phrases || !right.phrases ||
      !left.site || !right.site || !a.match?.contextId || !b.match?.contextId ||
      a.match.type !== b.match.type || a.match.contextId !== b.match.contextId) return 0;
  const support = Math.min(focus(a, right), focus(b, left));
  if (!support) return 0;
  // Shared workflow evidence drives intent similarity. A common host alone
  // earns no bonus. Exact repository identity is a stronger workflow match.
  const project = left.project && left.project === right.project ? 1 : 0;
  if (a.match.type === "intent") return Math.min(1, support + 0.08 * project);

  // Distinctive phrases carry more weight than isolated terms. Title
  // agreement and URL structure corroborate, but cannot rescue empty input.
  const terms = overlap(left.terms, right.terms, termWeight);
  const phrases = overlap(left.phrases, right.phrases, (phrase) =>
    Math.max(...phrase.split(" ").map(termWeight)));
  const title = (ctx) => new Set(words(ctx.titleText).filter((word) => ctx.terms.has(word)));
  const titles = overlap(title(left), title(right), termWeight);
  const path = left.pathText && left.pathText === right.pathText &&
    left.pathText.split(" ").some((word) => left.terms.has(word) && termWeight(word) === 1) ? 1 : 0;
  // Allocate the remaining headroom to pair-specific evidence. Adding
  // fixed bonuses would saturate on a shared path before testing project
  // identity, e.g. identically named repositories under different owners.
  const agreement = 0.21 * terms + 0.32 * phrases + 0.13 * titles + 0.12 * path + 0.22 * project;
  return Math.min(1, support + (1 - support) * agreement);
}

export const lexicalSimilarity = { score: lexicalScore };
