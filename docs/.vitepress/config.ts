import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitepress";

const site = "https://ponomarenko.github.io/ctxmedic/";
const docsDir = path.join(__dirname, "..");
const rulesDir = path.join(docsDir, "rules");

const groups: Record<string, string[]> = {
  Safety: ["CRIT_SECRET_LEAK", "ERR_BROKEN_LINK", "WARN_LOCKED_SETTING"],
  Size: ["WARN_CONTEXT_BLOAT", "WARN_DUPLICATE_RULES", "WARN_SKILL_BUDGET", "FIN_BLOAT_IGNORE"],
  "Session spend": [],
  Content: [],
};
// New rules land in a group by prefix, so none can be missing from the menu.
const placed = new Set(Object.values(groups).flat());
for (const file of fs.readdirSync(rulesDir).sort()) {
  const id = path.basename(file, ".md");
  if (id !== "README" && !placed.has(id)) groups[id.startsWith("FIN_") ? "Session spend" : "Content"].push(id);
}

/** The page's `# ` heading without the rule id; a test keeps every heading in the form "Title (`ID`)". */
const titleOf = (id: string) => /^# (.+) \(`/m.exec(fs.readFileSync(path.join(rulesDir, `${id}.md`), "utf8"))?.[1] ?? id;

export default defineConfig({
  title: "ctxmedic",
  description: "Linter, auto-fixer and token-cost analyzer for CLAUDE.md, AGENTS.md, Cursor rules, skills and MCP. Runs 100% locally.",
  lang: "en",
  base: "/ctxmedic/",
  // Only the home page and rules/ are public; everything else in docs/ stays on GitHub (ADR-064).
  srcExclude: fs.readdirSync(docsDir).filter((name) => name !== "index.md" && name !== "rules").map((name) => (name.endsWith(".md") ? name : `${name}/**`)),
  rewrites: { "rules/README.md": "rules/index.md" },
  markdown: {
    // `rewrites` moves the page but not the links to it.
    config: (md) => {
      const normalize = md.normalizeLink;
      md.normalizeLink = (url) => normalize(url.replace(/^(?!https?:)(.*\/)?README\.md(?=#|$)/, "$1index.md"));
    },
  },
  sitemap: { hostname: site },
  // Proves site ownership to Google Search Console; public by design.
  head: [["meta", { name: "google-site-verification", content: "wUNrRToKhFU0xuDzwLWV-hn4BhAgqMizaBsz4teQUJQ" }]],
  transformHead: ({ page, title, description }) => {
    if (page === "404.md") return [];
    const url = site + page.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, ".html");
    return [
      ["link", { rel: "canonical", href: url }],
      ["meta", { property: "og:type", content: "website" }],
      ["meta", { property: "og:site_name", content: "ctxmedic" }],
      ["meta", { property: "og:title", content: title }],
      ["meta", { property: "og:description", content: description }],
      ["meta", { property: "og:url", content: url }],
    ];
  },
  themeConfig: {
    nav: [
      { text: "Rules", link: "/rules/" },
      { text: "npm", link: "https://www.npmjs.com/package/ctxmedic" },
    ],
    sidebar: [
      { text: "All rules and configuration", link: "/rules/" },
      ...Object.entries(groups).map(([text, ids]) => ({ text, collapsed: false, items: ids.map((id) => ({ text: titleOf(id), link: `/rules/${id}` })) })),
    ],
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: "https://github.com/ponomarenko/ctxmedic" }],
    editLink: { pattern: "https://github.com/ponomarenko/ctxmedic/edit/main/docs/:path" },
    footer: { message: 'Free to use under <a href="https://github.com/ponomarenko/ctxmedic/blob/main/LICENSE">FSL-1.1-MIT</a>. No analytics on this site.' },
  },
});
