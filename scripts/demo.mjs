#!/usr/bin/env node
// Builds the demo project used for the README sample output, screenshots and GIF.
// Usage: node scripts/demo.mjs <dir>
// Creates <dir> as a fake home folder with Claude Code session logs and
// <dir>/code/my-app, a git repo with typical config problems. Run ctxmedic with
// HOME and CTXMEDIC_HOME set to <dir> so it never reads the real home folder and
// paths print as ~/code/my-app.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.argv[2] ?? "demo");
const app = path.join(dir, "code/my-app");
const logs = path.join(dir, ".claude/projects/my-app");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(app, "src"), { recursive: true });
fs.mkdirSync(path.join(app, "test"), { recursive: true });
fs.mkdirSync(logs, { recursive: true });

const write = (rel, text) => fs.writeFileSync(path.join(app, rel), text);
write(
  "package.json",
  JSON.stringify({ name: "my-app", scripts: { test: "vitest", build: "tsc" }, devDependencies: { prettier: "^3.0.0", typescript: "^5.0.0" } }, null, 2) + "\n",
);
write(".prettierrc", JSON.stringify({ tabWidth: 2, semi: true }) + "\n");
write("src/index.ts", "export const ok = true;\n");
const instructions = `# my-app

TypeScript service. Source in \`src/\`, tests in \`test/\`.

## Commands

- Run \`pnpm test\` before every commit.
- Run \`pnpm run lint:fix\` after editing files.
- See \`docs/architecture.md\` for the module layout.

## Style

- Write clean code.
- Use 2 spaces for indentation and always add semicolons.
- Run \`pnpm test\` before every commit.
`;
// The same text under two names: a common way instructions drift apart.
write("CLAUDE.md", instructions);
write("AGENTS.md", instructions);
fs.mkdirSync(path.join(app, ".cursor/rules"), { recursive: true });
write(".cursor/rules/style.mdc", "---\ndescription: Code style\nalwaysApply: true\n---\n\n- Prefer named exports.\n- Keep functions under 40 lines.\n");
fs.mkdirSync(path.join(app, ".claude/skills/release"), { recursive: true });
write(
  ".claude/skills/release/SKILL.md",
  "---\nname: release\ndescription: Use when the user asks to cut a release or bump the version.\n---\n\n1. Run `pnpm test`.\n2. Run `pnpm build`.\n3. Tag the commit and push the tag.\n",
);
// Two MCP servers; the sessions below only ever call one of them.
write(".mcp.json", JSON.stringify({ mcpServers: { github: { command: "github-mcp" }, postgres: { command: "postgres-mcp" } } }, null, 2) + "\n");

const git = (...args) => execFileSync("git", ["-c", "user.name=demo", "-c", "user.email=demo@example.com", ...args], { cwd: app, stdio: "ignore" });
git("init", "-q");
git("add", "-A");
git("commit", "-qm", "init");

// Twelve long sessions over two weeks whose context grows on every step without /compact.
const now = Date.now();
const step = (session, i) =>
  JSON.stringify({
    type: "assistant",
    timestamp: new Date(now - 14 * 86_400_000 + session * 86_400_000 + i * 1000).toISOString(),
    cwd: app,
    message: {
      id: `msg_${session}_${i}`,
      model: session % 3 === 0 ? "claude-opus-5-5" : "claude-sonnet-5-5",
      content: i === 3 ? [{ type: "tool_use", name: "mcp__github__get_issue" }] : [{ type: "text" }],
      usage: { input_tokens: 1_500, output_tokens: 400, cache_read_input_tokens: 60_000 + i * 2_500, cache_creation_input_tokens: 2_500 },
    },
  });
for (let s = 1; s <= 12; s++) {
  fs.writeFileSync(path.join(logs, `${(0x3f2a91c4 + s * 0x1d4b7).toString(16)}-demo.jsonl`), Array.from({ length: 120 }, (_, i) => step(s, i)).join("\n") + "\n");
}

console.log(`Demo ready:\n  home:    ${dir}\n  project: ${app}`);
