import { contradiction } from "../constraints.js";
import { termWeight, usefulTerm, words } from "../context.js";

// Retain subject-bearing words separately from resource and platform vocabulary.
// Neither URL tokens nor entity expansions corroborate the model's own input.
const generic = new Set(("explanation explanations explain explains worked problem problems solution solutions " +
  "practice exercise exercises notes resources fundamentals principles applications methods meaning definition " +
  "implementation configuration deployment debugging strategies common general working practical performance analysis " +
  "system systems network networks model models data management information processing language summary detailed " +
  "case studies results chapter lecture training theory mastering approach simple made handbook manual " +
  "user start first depth basics overview introduction").split(" "));
const stem = t => t.length > 4 && /[^sui]s$/.test(t) ? t.slice(0, -1) : t;
const specific = t => usefulTerm(t) && termWeight(t) === 1 && !generic.has(t);
const instructional = /\b(tutorial|example|exercises?|practice|implementation|walkthrough)\b/;
const conceptual = /\b(explanation|explained|introduction|understanding|theory|principles|fundamentals)\b/;

function profile(page, row) {
  const text = page.ctx.titleText;
  const raw = [...new Set(words(text))];
  const tokens = raw.filter(usefulTerm);
  const title = tokens.filter(specific);
  // Short qualifiers can distinguish two uses of the same noun even
  // when they are too weak to establish a subject by themselves.
  const qualified = raw.filter(t => usefulTerm(t) || (t.length === 2 && !/^(of|in|on|by|at|to|an|or|as|is)$/.test(t)))
    .filter(t => !generic.has(t) || /^(management|systems?|networks?|models?)$/.test(t));
  const headings = (row?.terms ?? []).filter(specific);
  const prose = [...(row?.prose ?? [])].filter(specific);
  const labels = [...new Set([...title, ...headings])];
  const terms = new Set(labels.map(stem));
  const distinct = headings.filter(t => !title.includes(t));
  return { title, tokens, qualified, labels, terms, distinct, prose: new Set(prose.map(stem)),
    quality: Math.min(1, Math.max(terms.size, qualified.length) / 2 + (labels.some(t => t.length >= 7) ? 0.5 : 0)),
    practice: instructional.test(text) || row?.roles?.includes("implementation"),
    theory: conceptual.test(text) || row?.roles?.includes("reference") };
}

const overlap = (left, right) => [...left].filter(t => right.has(t));

// Only unscoped, newly retrieved subjects enter here. Repository/issue and
// established entity decisions retain their existing specialized checks.
export function verifySubject(hit, left, right) {
  const { a, b, cosine, mutual, reciprocal, margin } = hit;
  const reject = reason => ({ reason, cosine });
  const conflict = contradiction(a, b);
  if (conflict) return reject(conflict);
  if (a.ctx.project || b.ctx.project || a.project || b.project) return reject("unknown-project");
  if (a.topic || b.topic || a.ctx.compared || b.ctx.compared) return reject("specific-context");
  if ([a,b].some(p => p.workflow && !["reference","intent:learning","intent:research","implementation"].includes(p.workflow))) {
    return reject("different-workflow");
  }

  const x = profile(a, left), y = profile(b, right);
  if (!x.terms.size || !y.terms.size) return reject("generic-subject");
  const shared = overlap(x.terms, y.terms);
  const coverage = shared.length / Math.min(x.terms.size, y.terms.size);
  const quality = Math.min(x.quality, y.quality);
  const extra = overlap(x.prose, y.prose).some(t => !shared.includes(t));
  const corroborated = [...x.distinct, ...y.distinct].some(t => shared.includes(stem(t)));
  const complementary = Boolean(x.theory && y.practice || y.theory && x.practice);
  const relative = margin == null ? 0 : Math.max(-1, Math.min(1, margin / 0.15));
  // Parallel qualifications of a common noun can refer to different tasks.
  // Unmatched terms anywhere reduce confidence. Different leading qualifiers
  // in two compact names are particularly risky.
  const rival = p => p.qualified.some(t => !shared.includes(stem(t)));
  const competing = shared.length === 1 && rival(x) && rival(y) && !corroborated && !extra;
  const ambiguity = competing && x.qualified[0] !== y.qualified[0];
  const evidence = { coverage, quality, complementary, mutual, reciprocal, margin, competing,
    shared: shared.length, additionalField: Boolean(corroborated || extra) };

  // Bounded contributions, not probabilities. Strong local separation can
  // compensate for sparse wording, but a lone cosine cannot pass.
  const strength = 0.50 * cosine + 0.10 * quality + 0.12 * coverage +
    0.08 * Math.min(2, shared.length) + (corroborated || extra ? 0.10 : 0) +
    (reciprocal ? 0.04 : 0) + (mutual ? 0.05 : 0) + 0.06 * relative +
    (complementary ? 0.035 : 0) - (ambiguity ? 0.14 : competing ? 0.07 : 0);
  const assessment = { evidence, strength, cosine };
  if ((ambiguity || (!shared.length && overlap(x.qualified, new Set(y.qualified)).length)) &&
      Math.max(x.qualified.length, y.qualified.length) <= 2) {
    return { ...assessment, reason: "competing-subjects" };
  }
  let anchor;
  if (shared.length && strength >= 0.57 && (!competing || cosine >= 0.60)) {
    anchor = x.labels.filter(t => shared.includes(stem(t))).slice(0, 3);
  } else if (!shared.length && mutual && cosine < 0.999 &&
      (extra || (complementary && cosine >= 0.48 && (margin === null || margin >= 0.08))) && strength >= 0.45) {
    const source = x.theory !== y.theory ? (x.theory ? x : y) :
      (x.labels.length <= y.labels.length ? x : y);
    anchor = source.tokens.filter(t => source.labels.includes(t) || /^(systems?|networks?|models?)$/.test(t));
    if (!anchor.length) anchor = source.labels;
  }
  if (!anchor) return { ...assessment, reason: "insufficient-subject-evidence" };
  const label = anchor.slice(0, 3).join(" ");
  return { ...assessment, reason: shared.length ? "shared-terminology" : "complementary-resources",
    quality: "probable", title: label[0].toUpperCase() + label.slice(1), contextId: "topic:" + label.replaceAll(" ", "-") };
}

// Only reconcile names inside a closed clique of independently verified
// edges. Identical closed neighbourhoods prove all members have all edges.
// A single outside alternative prevents this preference for the entire set.
export function coherentSubjects(pairs, edges) {
  const links = new Map(), preferred = new Map();
  if (![...edges.values()].some(edge => edge.contextId && edge.strength !== undefined)) return preferred;
  for (const [key, edge] of edges) {
    if (!edge.contextId) continue;
    const [a, b] = pairs.get(key);
    for (const [from, to] of [[a.ctx.id, b.ctx.id], [b.ctx.id, a.ctx.id]]) {
      if (!links.has(from)) links.set(from, new Map());
      links.get(from).set(to, edge);
    }
  }
  for (const [id, peers] of links) {
    if (peers.size < 2 || preferred.has(id)) continue;
    const members = [id, ...peers.keys()];
    const complete = members.every(i => {
      const adjacent = links.get(i);
      return adjacent.size === peers.size &&
        members.every(j => i === j || adjacent.get(j)?.strength !== undefined);
    });
    if (!complete) continue;
    const verified = new Set(members.flatMap(i => [...links.get(i).values()]));
    const best = [...verified].sort((a, b) => b.strength - a.strength ||
      a.contextId.localeCompare(b.contextId))[0];
    const labels = [...verified].map(({contextId, title}) => ({contextId, title}));
    for (const i of members) preferred.set(i, labels);
    for (const edge of verified) {
      edge.contextId = best.contextId;
      edge.title = best.title;
    }
  }
  return preferred;
}
