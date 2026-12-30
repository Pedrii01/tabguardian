// Serialized by scripting.executeScript. All helpers must live inside this
// function. Never return HTML, input values, DOM objects or raw URLs.
export function readDocument(expected, limit, sensitiveSource) {
  if (location.href !== expected) return { status: "stale" };
  if (!document.body || document.readyState !== "complete") return { status: "unsettled" };
  const sensitive = new RegExp(sensitiveSource, "i");
  const denied = { status: "restricted" };
  if (sensitive.test(document.title) || document.designMode === "on" ||
      document.querySelector('input[type="password"],[autocomplete^="cc-"],[role="log"],[role="textbox"][contenteditable],main[data-private],body[contenteditable]')) {
    return denied;
  }
  const clean = (s, n) => (s || "").slice(0, n * 3).replace(/\s+/g, " ").trim().slice(0, n);
  const attr = (el, name) => (el.getAttribute(name) || "").slice(0, 512);
  const meta = new Map();
  let canonical = "";
  const head = document.head?.children;
  for (let i = 0; i < Math.min(head?.length || 0, limit.head); i++) {
    const el = head[i];
    if (el.tagName === "META") {
      const key = (attr(el, "property") || attr(el, "name")).toLowerCase();
      if (["description", "og:description", "og:type", "og:site_name", "og:title"].includes(key)) {
        meta.set(key, clean(attr(el, "content"), limit.description));
      }
    }
    if (el.tagName === "LINK" && el.relList.contains("canonical")) {
      try {
        const href = el.getAttribute("href");
        if (!href || href.length > 512) continue;
        const url = new URL(href, location.href);
        if (url.origin === location.origin && !url.username && !url.password &&
            !sensitive.test(decodeURIComponent(url.pathname)) && url.pathname.length <= 180) {
          canonical = url.origin + url.pathname;
        }
      } catch { /* Ignore malformed or unsafe canonical metadata. */ }
    }
  }

  const noise = /(?:^|[\s_-])(nav|navigation|sidebar|menu|footer|ads?|advert\w*|sponsor\w*|cookies?|consent|banner|promot\w*|related|recommend\w*|suggest\w*|comments?|replies|chats?|messages?|messaging|conversations?|dm|inbox|private|thread|reviews?|breadcrumb|toc|toolbar|popover|modal|newsletter|social|share|hidden|sr-only)(?:$|[\s_-])/i;
  const skip = "nav,footer,aside,form,input,textarea,button,select,option,label,script,style,noscript,template,iframe,svg,canvas,pre,code,dialog,[data-private],[hidden],[inert],[aria-hidden=true],[contenteditable],[role=textbox],[role=searchbox],[role=feed],[role=banner],[role=navigation],[role=complementary],[role=contentinfo],[role=dialog],[role=alert]";
  function excluded(el) {
    if (el.matches(skip) || el.isContentEditable ||
        noise.test([el.localName, attr(el, "id"), attr(el, "class"), attr(el, "aria-label")].join(" "))) return true;
    const style = getComputedStyle(el);
    return style.display === "none" || style.visibility !== "visible" || style.opacity === "0" ||
      style.contentVisibility === "hidden";
  }

  // Traverse only a bounded prefix, pruning entire excluded subtrees. Save
  // references first so Tier 1 never needs to read introductory paragraphs.
  let remaining = limit.nodes;
  const records = [];
  let main, article, schema = "", video = false;
  function walk(parent, depth, chapters = false) {
    if (depth > limit.depth) return;
    for (let el = parent.firstElementChild; el && remaining > 0; el = el.nextElementSibling) {
      remaining--;
      if (excluded(el)) continue;
      if (el.matches('main,[role="main"]')) main ??= el;
      if (el.localName === "article") article ??= el;
      if (el.localName === "video") video = true;
      if (el.hasAttribute("itemtype")) schema ||= attr(el, "itemtype").split("/").pop().toLowerCase();
      const chapter = chapters || /\bchapters?\b/i.test(attr(el, "aria-label") + " " + attr(el, "class"));
      if (el.matches('h1,h2,h3,p,[role=heading],[itemprop=name],[itemprop=description],[itemprop=author],[rel=author],[data-channel]') ||
          (chapter && el.matches("li,a"))) records.push({ el, chapter });
      walk(el, depth + 1, chapter);
    }
  }
  if (excluded(document.documentElement) || excluded(document.body)) return denied;
  walk(document.body, 1);
  const root = main || article || document.body;
  const inside = records.filter(({ el }) => root.contains(el));
  let textNodes = limit.nodes;
  function text(el, size) {
    let value = "";
    function visit(node, depth) {
      if (depth > limit.depth) return;
      for (let child = node.firstChild; child && textNodes > 0 && value.length < size * 3; child = child.nextSibling) {
        textNodes--;
        if (child.nodeType === Node.TEXT_NODE) value += child.data.slice(0, size * 3 - value.length);
        else if (child.nodeType === Node.ELEMENT_NODE && !excluded(child)) visit(child, depth + 1);
      }
    }
    visit(el, 1);
    return clean(value, size);
  }
  const first = (selector, size) => {
    const item = inside.find(({ el }) => el.matches(selector));
    return item ? text(item.el, size) : "";
  };
  const title = clean(document.title || meta.get("og:title"), limit.title);
  const heading = first('h1,[role=heading][aria-level="1"]', limit.heading);
  if (sensitive.test(heading) || sensitive.test(title)) return denied;
  const path = location.pathname.toLowerCase();
  const kind = (meta.get("og:type") || schema).toLowerCase();
  const dashboard = /\b(dashboard|workspace|admin|console)\b/i.test(path + " " + title + " " + heading);
  const repo = /(^|\.)(github|gitlab)\.com$/.test(location.hostname) && /^\/[^/]+\/[^/]+/.test(path);
  const type = dashboard ? "dashboard" : repo ? "repository" :
    video || kind.startsWith("video") || location.hostname.endsWith(".youtube.com") ? "video" :
    kind.startsWith("product") || /\/products?\//.test(path) ? "product" :
    /\b(docs|documentation|reference|manual)\b/i.test(location.hostname + path + " " + title) ? "documentation" :
    article || /article|blogposting|tutorial/.test(kind + " " + title.toLowerCase()) ? "article" : "website";

  // Cap UTF-8 output as well as individual fields. Reserve space for keys.
  let bytes = limit.bytes - 256;
  function take(value, max) {
    let result = "";
    for (const char of clean(value, max)) {
      const code = char.codePointAt(0);
      if (code >= 0xd800 && code <= 0xdfff) break;
      // Count JSON escaping as well as UTF-8, including quotes and backslashes.
      const length = code < 32 ? 6 : code === 34 || code === 92 ? 2 :
        code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
      if (length > bytes) break;
      bytes -= length;
      result += char;
    }
    return result;
  }
  const page = { type, title: take(title, limit.title), heading: "", headings: [], description: "",
    site: "", canonical: "", channel: "", introduction: "" };
  if (!dashboard) {
    page.heading = take(heading || (type === "product" ? first("[itemprop=name]", limit.heading) : ""), limit.heading);
    page.site = take(meta.get("og:site_name"), 80);
    if (canonical.length <= Math.min(bytes, 256)) page.canonical = take(canonical, 256);
    if (type === "video") page.channel = take(first("[itemprop=author],[rel=author],[data-channel]", 100), 100);
    page.description = take(meta.get("description") || meta.get("og:description") ||
      (["product", "video"].includes(type) ? first("[itemprop=description]", limit.description) : ""), limit.description);
    const seen = new Set([page.heading.toLowerCase(), page.title.toLowerCase()]);
    for (const { el, chapter } of inside) {
      if (page.headings.length >= limit.secondary || bytes < 4) break;
      if (type === "video" ? !chapter : !el.matches("h2,h3,[role=heading]")) continue;
      if (chapter && el.localName === "a" && el.closest("li")) continue;
      const label = text(el, limit.secondaryLength);
      if (!label || seen.has(label.toLowerCase())) continue;
      seen.add(label.toLowerCase());
      const bounded = take(label, limit.secondaryLength);
      if (bounded) page.headings.push(bounded);
    }
    // Only use introductory prose from a semantic article/reference region.
    // Generic sites, repositories, video, product and app pages stay Tier 1.
    if (["article", "documentation"].includes(type) && root !== document.body &&
        page.description.length < 100 && page.headings.length < 3) {
      const region = article && root.contains(article) ? article : root;
      for (const { el } of inside) {
        if (el.localName !== "p" || !region.contains(el)) continue;
        const intro = text(el, limit.introduction);
        if (intro.length < 40) continue;
        page.introduction = take(intro, limit.introduction);
        break;
      }
    }
  }
  return { status: "ok", page };
}
