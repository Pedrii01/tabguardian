import { maxChars } from "./configuration.js";
import { knownTopics } from "../topics.js";

// Expand only identified entities. Short product names on their own often
// carry little information for a general-purpose sentence encoder.
const descriptions = {
  "topic:redis": "Redis in memory database and caching",
  "topic:react": "React frontend UI components",
  "topic:postgresql": "PostgreSQL relational SQL database",
  "topic:docker": "Docker application containers",
  "topic:kubernetes": "Kubernetes container orchestration",
};

export function protectedActivity(tab) {
  return tab.active || tab.audible || tab.activity?.downloading || tab.activity?.uncertainDownload ||
    tab.autoDiscardable === false;
}

// Context extraction has already discarded queries, fragments, repository
// owners and opaque video IDs. Never concatenate the original URL here.
export function embeddingText(ctx) {
  const title = ctx.titleText.slice(0, 170);
  const words = new Set(title.split(" "));
  const path = ctx.pathText.split(" ").filter((word) =>
    ctx.terms.has(word) && !words.has(word)).slice(0, 6);
  const aliases = knownTopics(ctx).map((topic) => (descriptions[topic.contextId] ?? topic.title).toLowerCase())
    .filter((term) => !title.includes(term));
  return [...aliases, title, ...new Set(path)].join(" ").trim().slice(0, maxChars);
}
