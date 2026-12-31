import { implementationRole, referenceConflict, separateWorkflow } from "../constraints.js";
import { knownTopics } from "../topics.js";
import { detectIntents } from "../intents.js";
import { lexicalSimilarity, selectCandidate, thresholds } from "../similarity.js";

// Retrieval cues identify a possible shared activity, never a grouping
// decision. Use narrow subjects, not broad domains such as "technology".
const cues = [
  ["Caching", /\b(redis|cach(e|es|ing|ed)|memcached|in memory data store)\b/],
  ["Frontend components", /\b(react(js)?|jsx|vuejs|frontend components?|component architecture|ui components?)\b/],
  ["Database performance", /\b(postgre(s|sql)|sql|query plans?|database index(es|ing)?|query optimi[sz]ation)\b/],
  ["Container deployment", /\b(docker|kubernetes|k8s|container (orchestration|deployment|images?)|containeri[sz]ation)\b/],
  ["Authentication", /\b(authentication|jwt|oauth2?|json web tokens?|bearer tokens?|single sign on)\b/],
  ["Memory performance", /\b(memory (management|leak|profiling)|browser performance|heap snapshots?|garbage collection)\b/],
  ["Photography", /\b(aperture|shutter speed|photography|camera exposure|depth of field)\b/],
  ["Bread baking", /\b(sourdough|bread baking|dough fermentation|bread proofing|yeast starter)\b/],
];

export function taskContext(ctx) {
  const topics = knownTopics(ctx);
  const topic = selectCandidate(topics);
  const intent = selectCandidate(detectIntents(ctx));
  if (ctx.compared || topic.ambiguous || intent.ambiguous || !ctx.titleText && !ctx.pathText) return null;
  const text = [ctx.titleText, ctx.pathText, topic.match?.title.toLowerCase()].join(" ");
  const separate = separateWorkflow.test(text);
  const implementation = implementationRole.test(text);
  const project = ctx.namedProject;
  // Respect the entity detector's ordinary-language exclusions.
  const subjectText = text.replace(/\b(react|docker)\b/g, (word) =>
    topic.match?.contextId === "topic:" + word ? word : "");
  // "Garbage collection" is also a municipal service. Require an
  // independent programming or memory cue before using that sense.
  const resolved = /\b(heap|memory|runtime|jvm|objects?|javascript|java|python|browser|v8)\b/.test(subjectText)
    ? subjectText : subjectText.replace(/\bgarbage collection\b/g, "");
  const subjects = cues.filter(([, pattern]) => pattern.test(resolved)).map(([label]) => label);
  const workflow = ctx.repo || implementation ? "implementation" :
    intent.match?.contextId ?? (/\b(docs|documentation|guide|tutorial|reference)\b/.test(text) ? "reference" : null);
  return { ctx, subjects, project, workflow, separate, topic: topic.match?.contextId, match: topic.match };
}

// Leave repository and project comparisons on their existing path.
export function ordinaryTopicPair(a, b) {
  return a.topic && a.topic === b.topic && !a.project && !b.project && !a.ctx.project && !b.ctx.project;
}

// The shared alias in embeddingText can make unrelated mentions look alike.
// Require a reference anchor and an independently recognizable guide or
// documentation section on the weaker page before requesting any vectors.
export function verifyReference(a, b) {
  if (!ordinaryTopicPair(a, b) || a.separate || b.separate) return false;
  const reference = a.workflow === "reference" && b.workflow === "reference";
  const applied = p => {
    const name = p.match.title.toLowerCase();
    return p.match.evidence.includes("title-entity") && p.ctx.titleText.endsWith(name) &&
      /^(deploying|implementing|configuring|building|developing|working|troubleshooting|debugging) (with |using |in )?$/
        .test(p.ctx.titleText.slice(0, -name.length));
  };
  if (!reference && !(applied(a) || applied(b))) return false;
  if (referenceConflict(a.ctx) || referenceConflict(b.ctx)) return false;
  const member = (page) => ({ context: page.ctx, match: page.match });
  if (lexicalSimilarity.score(member(a), member(b)) >= thresholds.topicRelationship) return false;
  const anchor = ({ match }) => match.primary || match.evidence.includes("official-domain");
  const section = ({ ctx, match }) => {
    if (!match.evidence.includes("title-entity")) return false;
    const name = match.title.toLowerCase();
    const title = ctx.titleText;
    if (title.endsWith(name) && /^(a |the )?(practical |beginners? |developer )?(guide|introduction) to $/
      .test(title.slice(0, -name.length))) return true;
    return /\b(docs|documentation|manual|reference)\b/.test(ctx.pathText) &&
      ["docs", "documentation", "reference"].some((label) => ctx.titleSuffix === name + " " + label);
  };
  const supports = (x, y) => anchor(x) && (reference && section(y) ||
    x.workflow === "reference" && applied(y));
  return supports(a, b) || supports(b,a);
}

// Only compare members of small inverted lists within one window/profile.
// A high-frequency cue is too broad for retrieval. Exact project matches
// are independent of whether a framework or subject could be identified.
export function candidates(contexts, blocked = () => false) {
  const buckets = new Map();
  function add(key, page) {
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(page);
  }
  for (const ctx of contexts) {
    const page = taskContext(ctx);
    if (!page) continue;
    const scope = ctx.windowId + "/" + ctx.incognito + "/";
    for (const label of page.subjects) add(scope + label, page);
    // Known entities outside the cross-topic dictionary can also have
    // conflicting workflows. Ordinary same-topic pairs still skip inference.
    if (page.topic) add(scope + "entity:" + page.topic, page);
    if (ctx.project) add(scope + "repo:" + ctx.project, page);
    if (page.project && page.workflow === "implementation") {
      add(scope + "project:" + page.project, page);
      // Detect conflicting project names even when a repeated title phrase
      // would otherwise give both pages the same dynamic lexical topic.
      for (const phrase of ctx.phrases) add(scope + "phrase:" + phrase, page);
    }
  }
  const pairs = new Map();
  for (const pages of buckets.values()) {
    if (pages.length > 16) continue;
    for (let i = 0; i < pages.length; i++) {
      for (let j = i + 1; j < pages.length; j++) {
        const a = pages[i], b = pages[j];
        if (ordinaryTopicPair(a, b) && !a.separate && !b.separate &&
            (!verifyReference(a, b) || blocked(a.match))) continue;
        pairs.set(pairKey(a.ctx.id, b.ctx.id), [a, b]);
      }
    }
  }
  return pairs;
}

export const pairKey = (a, b) => Math.min(a, b) + "/" + Math.max(a, b);
