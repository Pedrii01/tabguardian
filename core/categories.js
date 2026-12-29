// Keep stable category IDs separate from the names users can edit in Chrome.
export const categories = {
  entertainment: {
    title: "Entertainment", color: "red",
    domains: ["youtube.com", "youtu.be", "netflix.com", "primevideo.com", "disneyplus.com",
      "spotify.com", "soundcloud.com", "hulu.com", "music.apple.com"],
  },
  social: {
    title: "Social", color: "pink",
    domains: ["instagram.com", "reddit.com", "redd.it", "discord.com", "discord.gg", "x.com",
      "twitter.com", "facebook.com", "threads.net", "threads.com", "bsky.app"],
  },
  tech: {
    title: "Tech", color: "blue",
    domains: ["github.com", "gitlab.com", "stackoverflow.com", "developer.mozilla.org", "vercel.com",
      "npmjs.com", "npmjs.org", "supabase.com", "developer.chrome.com", "developer.apple.com",
      "developer.android.com", "nodejs.org", "docs.python.org", "react.dev", "dev.to",
      "codepen.io", "codesandbox.io", "docker.com", "developer.microsoft.com"],
  },
  design: {
    title: "Design", color: "purple",
    domains: ["figma.com", "canva.com", "behance.net", "dribbble.com", "adobe.com", "adobe.design"],
  },
  gaming: {
    title: "Gaming", color: "green",
    domains: ["steampowered.com", "steamcommunity.com", "epicgames.com", "gog.com", "itch.io",
      "twitch.tv", "ign.com", "gamespot.com", "minecraft.wiki", "wiki.gg", "pcgamer.com"],
  },
};

const contextRules = [
  ["reddit.com", /^\/r\/(programming|webdev|javascript|python|linux)(\/|$)/i, "tech"],
  ["reddit.com", /^\/r\/(gaming|games|pcgaming|minecraft)(\/|$)/i, "gaming"],
  ["reddit.com", /^\/r\/(graphic_design|web_design|figmadesign)(\/|$)/i, "design"],
  ["amazon.com", /^\/(gp\/video|primevideo)(\/|$)/i, "entertainment"],
  ["developer.adobe.com", /^\//, "tech"],
  ["developers.figma.com", /^\//, "tech"],
  ["dev.epicgames.com", /^\/documentation(\/|$)/, "tech"],
  ["fandom.com", /^\/wiki\//i, "gaming", /\b(gameplay|walkthrough|minecraft|terraria|elden ring)\b/i],
];

const titleHints = {
  tech: /\b(javascript|typescript|python programming|web development|coding tutorial|react tutorial)\b/i,
  design: /\b(figma tutorial|graphic design|ux design|ui design|typography)\b/i,
  gaming: /\b(gameplay|gaming|speedrun|game walkthrough|minecraft)\b/i,
};

function matches(host, domain) {
  return host === domain || host.endsWith("." + domain);
}

// Scores reflect specificity of local rules. Unknowns and conflicting signals abstain.
export function classifyTab({ url, title = "" }) {
  let page;
  try { page = new URL(url); } catch { return null; }
  if (!["http:", "https:"].includes(page.protocol)) return null;
  const host = page.hostname.toLowerCase().replace(/\.$/, "");
  for (const [domain, path, category, hint] of contextRules) {
    if (matches(host, domain) && path.test(page.pathname) && (!hint || hint.test(title))) {
      return { category, confidence: 0.98 };
    }
  }
  const candidates = Object.keys(categories).filter((key) =>
    categories[key].domains.some((domain) => matches(host, domain)));
  if (candidates.length !== 1) return null;
  if (["youtube.com", "youtu.be", "reddit.com"].some((domain) => matches(host, domain))) {
    const hints = Object.keys(titleHints).filter((key) => titleHints[key].test(title));
    if (hints.length > 1) return null;
    if (hints.length === 1) return { category: hints[0], confidence: 0.86 };
  }
  return { category: candidates[0], confidence: 0.93 };
}
