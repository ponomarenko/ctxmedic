import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitepress";

const site = "https://ponomarenko.github.io/ctxmedic/";
const docsDir = path.join(__dirname, "..");

/** The menu repeats the groups and links of rules/README.md, so there is one list to maintain. */
const index = fs.readFileSync(path.join(docsDir, "rules/README.md"), "utf8").split("\n## Configuring rules")[0];
const groups = index.split(/^## /m).slice(1).map((section) => ({
  text: section.split("\n")[0].trim(),
  collapsed: true, // VitePress opens the group of the current page
  items: [...section.matchAll(/^- \[(.+)\]\((\w+)\.md\)/gm)].map(([, text, id]) => ({ text, link: `/rules/${id}` })),
}));

export default defineConfig({
  title: "ctxmedic",
  description: "Linter, auto-fixer and token-cost analyzer for CLAUDE.md, AGENTS.md, Cursor rules, skills and MCP. Runs 100% locally.",
  lang: "en",
  base: "/ctxmedic/",
  // Only the home page and rules/ are public; everything else in docs/ stays on GitHub (ADR-064).
  srcExclude: fs.readdirSync(docsDir).filter((name) => name !== "index.md" && name !== "rules").map((name) => (name.endsWith(".md") ? name : `${name}/**`)),
  rewrites: { "rules/README.md": "rules/index.md" },
  markdown: {
    // The default themes' comment color is below the 4.5:1 contrast minimum.
    theme: { light: "github-light-high-contrast", dark: "github-dark-high-contrast" },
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
      // Source: scripts/social-card.html
      ["meta", { property: "og:image", content: `${site}social-card.png` }],
      ["meta", { property: "og:image:width", content: "1200" }],
      ["meta", { property: "og:image:height", content: "630" }],
      ["meta", { property: "og:image:alt", content: "ctxmedic: find out what your AI coding setup costs you, and fix it" }],
      ["meta", { name: "twitter:card", content: "summary_large_image" }],
    ];
  },
  themeConfig: {
    nav: [
      { text: "Rules", link: "/rules/" },
      { text: "npm", link: "https://www.npmjs.com/package/ctxmedic" },
    ],
    sidebar: [
      { text: "All rules and configuration", link: "/rules/" },
      ...groups,
    ],
    outline: [2, 3],
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: "https://github.com/ponomarenko/ctxmedic" }],
    editLink: { pattern: "https://github.com/ponomarenko/ctxmedic/edit/main/docs/:path" },
    footer: { message: 'Free to use under <a href="https://github.com/ponomarenko/ctxmedic/blob/main/LICENSE">FSL-1.1-MIT</a>. No analytics on this site.' },
  },
});
