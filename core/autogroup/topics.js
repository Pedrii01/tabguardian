import { termWeight } from "./context.js";
import { entities } from "./entities.js";

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
function topic(title, confidence, evidence) {
  return { type: "topic", contextId: "topic:" + slug(title), title, confidence, evidence };
}

function ordinaryUse(name, text) {
  if (name === "React") {
    return /\b(react to|react with|react when|react quickly|how (do|will|would) .*react|fans react|people react|chemicals? react)\b/.test(text);
  }
  if (name === "Python") return /\b(snake|ball python|reptile|habitat|venom|burmese|reticulated|zoo)\b/.test(text);
  if (name === "Docker") return /\b(dockworker|longshoreman|dock worker|dockers|shipyard)\b/.test(text);
  return false;
}

export function knownTopics(context) {
  if (!context) return [];
  const found = [];
  for (const [name, pattern, ...domains] of entities) {
    const evidence = [];
    const official = domains.some(context.site);
    const inPath = pattern.test(context.pathText);
    const entity = context.titleText.match(pattern);
    if (!official && ordinaryUse(name, context.titleText + " " + context.pathText)) continue;
    if (official) evidence.push("official-domain");
    if (inPath) evidence.push(context.repo ? "repository" : "url-path");
    if (entity) evidence.push("title-entity");
    if (!evidence.length) continue;
    // Count independent fields. A bare mention in prose needs corroboration,
    // while a heading, official site or repository can stand on its own.
    const prefix = entity && context.titleText.slice(0, entity.index);
    const suffix = entity && context.titleText.slice(entity.index + entity[0].length);
    // Separators have already been normalized. Require the entire heading
    // and the entity's own documentation label, never an incidental mention.
    const heading = /^(introduction|overview|getting started) $/.test(prefix) &&
      /^ (docs|documentation|reference|developer guide|manual)$/.test(suffix);
    const primary = heading || prefix === "" ||
      /^(intro(duction)? to|learn|understanding|using|guide to) $/.test(prefix);
    const confidence = evidence.length > 1 ? 0.99 : official ? 0.97 :
      inPath && context.repo ? 0.96 : primary ? 0.94 : inPath ? 0.88 : 0.85;
    if (heading) evidence.push("documentation-heading");
    found.push({ ...topic(name, confidence, evidence), primary });
  }
  // The official landing title starts with Node.js and describes running
  // JavaScript. Keep both hypotheses on comparison and third-party pages.
  if (context.site("nodejs.org") && !context.compared && /^node ?js run javascript\b/.test(context.titleText)) {
    return found.filter(m => m.contextId !== "topic:javascript");
  }
  return found;
}

const hasPhrase = (text, phrase) => (" " + text + " ").includes(" " + phrase + " ");

// Do not rediscover a rejected entity as a dynamic topic on repeated pages.
function discoveryTerms(ctx) {
  const text = ctx.titleText + " " + ctx.pathText;
  const rejected = entities.filter(([name, pattern]) => pattern.test(text) && ordinaryUse(name, text));
  return [...ctx.phrases, ...ctx.terms].filter((term) => !rejected.some(([, pattern]) => pattern.test(term)));
}

export function topicIndex(contexts) {
  const frequency = new Map();
  for (const ctx of contexts) {
    if (ctx.compared || knownTopics(ctx).length) continue;
    for (const term of discoveryTerms(ctx)) {
      if (!term.split(" ").some((token) => termWeight(token) === 1)) continue;
      if (!frequency.has(term)) frequency.set(term, { count: 0, hosts: new Set(), corroborated: 0, paths: new Set() });
      const entry = frequency.get(term);
      entry.count++;
      entry.hosts.add(ctx.host);
      if (ctx.distinctive.has(term) || (hasPhrase(ctx.pathText, term) &&
          (ctx.repo || hasPhrase(ctx.titleText, term)))) {
        entry.corroborated++;
        entry.paths.add(ctx.page);
      }
    }
  }
  return frequency;
}

export function detectTopics(ctx, index, size) {
  const known = knownTopics(ctx);
  if (known.length) return known;
  const candidates = [];
  for (const term of discoveryTerms(ctx)) {
    const entry = index.get(term);
    if (!entry || entry.count < 2) continue;
    const { count, hosts, paths, corroborated } = entry;
    const multi = term.includes(" ");
    const strong = corroborated >= 2 && paths.size >= 2;
    if (hosts.size < 2 && !strong) continue;
    if (!multi && (term.length < 6 || !corroborated)) continue;
    // Repeated site chrome and frequent uncorroborated words are poor anchors.
    const weight = Math.log((size + 1) / (count + 1));
    if (size >= 8 && weight < 0.45 && !strong) continue;
    const confidence = (multi ? 0.91 : 0.86) + Math.min(0.04, 0.03 * weight);
    const match = topic(term[0].toUpperCase() + term.slice(1), confidence,
      [multi ? "shared-phrase" : "corroborated-term", "document-frequency"]);
    if (hasPhrase(ctx.titleText, term)) match.evidence.push("title-entity");
    if (hasPhrase(ctx.pathText, term)) match.evidence.push(ctx.repo ? "repository" : "url-path");
    candidates.push({ term, count, match });
  }
  // Prefer the shared root when it covers more pages. For equal coverage
  // prefer the complete phrase. Unrelated contenders still compete by score.
  return candidates.filter((a) => !candidates.some((b) => a !== b && (
    (hasPhrase(a.term, b.term) && b.count > a.count) ||
    (hasPhrase(b.term, a.term) && b.count === a.count)
  ))).map(({ match }) => match);
}
