import { classifyTab } from "../categories.js";

export function detectIntents(ctx) {
  const { site, titleText: title, pathText: path, video, repo } = ctx;
  const scores = new Map();
  function add(id, confidence, reason) {
    if ((scores.get(id)?.confidence ?? 0) >= confidence) return;
    scores.set(id, { type: "intent", contextId: "intent:" + id,
      title: id[0].toUpperCase() + id.slice(1), confidence, evidence: [reason] });
  }

  const matches = (...hosts) => hosts.some(site);
  const course = /\b(course|lesson|lecture|tutorial|classroom|training)\b/.test(title);
  const music = /\b(music video|official audio|soundtrack|album|concert|movie trailer|lyrics)\b/.test(title);
  if (video) {
    if (course && (ctx.terms.size || music)) add("learning", 0.91, "video-lesson");
    if (music) add("entertainment", 0.94, "music-or-film");
    if (/\b(gameplay|speedrun|walkthrough)\b/.test(title)) add("gaming", 0.93, "game-video");
    return [...scores.values()];
  }
  if (matches("github.com", "gitlab.com")) {
    if (repo || /^(pulls|issues|projects|dashboard projects)$/.test(path)) add("development", 0.9, "repository");
    return [...scores.values()];
  }
  if (matches("coursera.org", "edx.org", "khanacademy.org", "udemy.com", "geeksforgeeks.org") ||
      (course && ctx.terms.size && /\b(course|lesson|tutorial|learn)\b/.test(path))) add("learning", 0.9, "course");
  if (matches("arxiv.org", "pubmed.ncbi.nlm.nih.gov", "scholar.google.com", "jstor.org", "semanticscholar.org"))
    add("research", 0.93, "research-library");
  if (matches("docs.google.com", "calendar.google.com", "notion.so", "trello.com", "asana.com", "linear.app"))
    add("productivity", 0.91, "workspace");
  if (matches("amazon.com", "ebay.com", "etsy.com", "walmart.com", "flipkart.com") &&
      /\b(dp|product|products|cart|item|itm|listing|checkout)\b/.test(path)) add("shopping", 0.93, "store-page");

  const rule = classifyTab({ url: ctx.page, title });
  if (rule?.confidence === 0.98) add(rule.category === "tech" ? "development" : rule.category, 0.97, "context-rule");
  else if (rule?.confidence === 0.93) {
    const id = rule.category === "tech" ? "development" : rule.category;
    if (site("reddit.com") && path.startsWith("r ")) return [...scores.values()];
    if (matches("adobe.com", "apple.com") && !site("music.apple.com")) return [...scores.values()];
    add(id, 0.88, "specialist-platform");
  }
  return [...scores.values()];
}
