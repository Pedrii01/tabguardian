const prose = "A membrane separates salts from water by a pressure-driven process. ";
const noise = `<nav><h2>LEAK</h2></nav><div class="cookie-banner"><p>${"LEAK ".repeat(15)}</p></div>
  <aside><h2>LEAK</h2></aside><div hidden><h2>LEAK</h2></div>
  <div class="advertisement"><h2>LEAK</h2></div><footer><h3>LEAK</h3></footer>
  <form><input value="LEAK"><textarea>LEAK</textarea><h2>LEAK</h2></form>
  <div contenteditable><h2>LEAK</h2></div><div class="comments"><h2>LEAK</h2></div>
  <section class="recommendations"><h2>LEAK</h2></section>`;

export default [
  { url: "https://docs.example.org/docs/start", title: "Introduction",
    head: '<link rel="canonical" href="/docs/start?LEAK#LEAK"><meta property="og:site_name" content="Atlas">',
    body: `<main>${noise}<h1>Atlas<span contenteditable>LEAK</span></h1><h2>Installation</h2><h2>Installation</h2>
      <p>${prose.repeat(20)}</p></main>`,
    expected: { type: "documentation", heading: "Atlas", headings: ["Installation"], site: "Atlas",
      canonical: "https://docs.example.org/docs/start", introduction: prose.repeat(20).slice(0, 1000).trim() } },
  { url: "https://journal.test/article", title: "Tutorial",
    head: '<meta property="og:type" content="article"><meta name="description" content="' + "D".repeat(400) + '">',
    body: `<article>${noise}<h1>Separation</h1><h2>Techniques</h2><p>${"LEAK ".repeat(25)}</p></article>`,
    expected: { type: "article", heading: "Separation", description: "D".repeat(300), introduction: "" } },
  { url: "https://github.com/lab/tool", title: "Tool",
    body: `<main><h1>Lab / Tool</h1><h2>README</h2><pre>LEAK</pre><p>${"LEAK ".repeat(15)}</p></main>`,
    expected: { type: "repository", heading: "Lab / Tool", headings: ["README"], introduction: "" } },
  { url: "https://shop.test/products/1", title: "Lamp",
    body: '<main itemtype="https://schema.org/Product"><div itemprop="name">Lunar</div><p itemprop="description">Desk lamp</p><form><input value="LEAK"></form></main>',
    expected: { type: "product", heading: "Lunar", description: "Desk lamp", introduction: "" } },
  { url: "https://www.youtube.com/watch?v=abc", title: "Waves",
    head: '<meta property="og:description" content="Wave motion">',
    body: `<main><video></video><h1>Waves</h1><a rel="author">Physics</a>${noise}
      <ol aria-label="Chapters"><li>Energy</li><li>Speed</li></ol><h2>LEAK</h2></main>`,
    expected: { type: "video", title: "Waves", channel: "Physics", headings: ["Energy", "Speed"], description: "Wave motion" } },
  { url: "https://app.test/dashboard", title: "Dashboard",
    body: "<main><h1>LEAK</h1><h2>LEAK</h2><p>LEAK</p></main>",
    expected: { type: "dashboard", heading: "", headings: [], introduction: "" } },
  { url: "https://example.test/", title: "Home",
    head: '<link rel="canonical" href="https://elsewhere.test/LEAK"><link rel="canonical" href="https://["><meta name="description">',
    body: "<main><h1>Welcome</h1></main>", expected: { type: "website", canonical: "", description: "", heading: "Welcome" } },
  { url: "https://news.test/page", title: "Short article",
    body: `<article><h1>Fresh water</h1>${noise}<p>${prose}</p></article>`,
    expected: { type: "article", heading: "Fresh water", introduction: prose.trim() } },
  { url: "https://large.test/", title: "T".repeat(300),
    body: "<main><h1>" + "H".repeat(300) + "</h1>" + Array.from({ length: 12 }, (_, i) =>
      "<h2>" + i + "水".repeat(200) + "</h2>").join("") + "</main>",
    expected: { title: "T".repeat(240), heading: "H".repeat(180) }, count: 6 },
  { url: "https://article.test/escape", title: "Quoted",
    body: '<article><h1>Quotes</h1><h2>' + "水".repeat(180) + '</h2><p>' + '"'.repeat(1200) + '</p></article>',
    expected: { type: "article", heading: "Quotes", introduction: '"'.repeat(1000) } },
  { url: "https://site.test/login", title: "Sign in", status: "restricted" },
  { url: "https://site.test/payments", title: "Details", status: "restricted" },
  { url: "https://health.test/records", title: "Records", status: "restricted" },
  { url: "https://app.test/messages", title: "Thread", status: "restricted" },
  { url: "https://site.test/access", title: "Welcome", body: '<input type="password" value="LEAK">', status: "restricted" },
  { url: "https://sub.excluded.test/", title: "Excluded", status: "excluded" },
];
