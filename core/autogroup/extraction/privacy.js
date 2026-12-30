import { exclusion } from "../context.js";
import { protectedActivity } from "../semantic/embeddings.js";

// Share the same test with the isolated renderer without passing a site list.
export const sensitive = /(?:^|[^a-z0-9])(?:auth(?:entication)?|oauth2?|sso|login|log[- ]?in|sign[- ]?(?:in|up)|register|passwords?|reset[- ]?password|accounts?|myaccount|settings|profile|billing|checkout|payments?|wallet|(?:online)?bank(?:ing)?|credit[- ]?card|health(?:care)?|mychart|clinical|clinic|medical|patients?|patientportal|pharmacy|diagnosis|therapy|hospital|mail|webmail|inbox|chats?|messag(?:es?|ing)|conversations?|direct|dms?|private|messenger|whatsapp|discord|slack|gmail|outlook|token|secret|sessionid)(?:$|[^a-z0-9])/i;

export function siteList(value) {
  const sites = new Set();
  for (const entry of value.split(/\s+/).filter(Boolean)) {
    if (!/^[\p{L}\p{N}.-]+$/u.test(entry)) throw new Error("Enter hostnames only.");
    const host = new URL("https://" + entry).hostname.replace(/\.$/, "");
    if (!host || host.split(".").some(part => !part || part.startsWith("-") || part.endsWith("-"))) {
      throw new Error("Invalid hostname.");
    }
    sites.add(host);
  }
  return [...sites].sort();
}

export function restriction(tab, placements, sites) {
  if (!tab) return "closed";
  if (tab.incognito) return "private";
  const reason = exclusion(tab, placements);
  if (reason || protectedActivity(tab)) return reason || "protected";
  const url = new URL(tab.url);
  const host = url.hostname.replace(/\.$/, "");
  if (sites.some(site => host === site || host.endsWith("." + site))) return "excluded";
  try {
    if (url.username || url.password || sensitive.test(decodeURIComponent(tab.url)) ||
        sensitive.test(tab.title || "") || /^(?:chromewebstore\.google\.com|chrome\.google\.com)$/.test(host)) {
      return "restricted";
    }
  } catch {
    return "restricted";
  }
}
