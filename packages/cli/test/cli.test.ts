import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { ClinicalReport } from "@ctxmedic/clinical";
import { RuleInfo } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";
import { fixture } from "./statuslineFixture.js";

const pkg = fileURLToPath(new URL("..", import.meta.url));
const bin = path.join(pkg, "dist/index.js");
let home: string;

const project = (files: Record<string, string>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-cli-"));
  for (const [rel, text] of Object.entries(files)) fs.writeFileSync(path.join(root, rel), text);
  return root;
};
const run = (args: string[], cwd: string) =>
  spawnSync(process.execPath, [bin, ...args, "--no-global", "--no-finops"], { cwd, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, NO_COLOR: "1" } });
const snapshot = (root: string) => fs.readdirSync(root, { recursive: true, encoding: "utf8" }).sort();

beforeAll(() => {
  // Rebuild so the test runs the current source, not a stale dist/.
  execFileSync(process.execPath, [path.join(pkg, "../../node_modules/tsup/dist/cli-default.js")], { cwd: pkg, stdio: "ignore", env: { ...process.env, CTXMEDIC_NO_DTS: "1" } });
  home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
}, 60_000);

describe("cli", () => {
  it("checkup --json prints a valid ClinicalReport and exits 0 when healthy", () => {
    const r = run(["checkup", ".", "--json"], project({ "CLAUDE.md": "# Project\nUse pnpm." }));
    expect(r.status).toBe(0);
    expect(ClinicalReport.parse(JSON.parse(r.stdout)).counts.resuscitation).toBe(0);
  });

  it("checkup --badge prints one line of Markdown with the project's own score, and records no visit", () => {
    const root = project({ "CLAUDE.md": "# Project\nUse pnpm." });
    const own = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    fs.mkdirSync(path.join(own, ".claude"));
    fs.writeFileSync(path.join(own, ".claude/CLAUDE.md"), "See `src/missing.ts`.\n".repeat(3)); // must not count
    const r = spawnSync(process.execPath, [bin, "checkup", ".", "--badge"], { cwd: root, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: own } });
    expect(r.stdout).toBe("[![ctxmedic health](https://img.shields.io/badge/ctxmedic%20health-100%2F100-brightgreen)](https://github.com/ponomarenko/ctxmedic)\n");
    expect(fs.existsSync(path.join(own, ".ctxmedic/history.json"))).toBe(false);
  });

  it("checkup --tokens shows the budget by section type, and --json carries it", () => {
    const md = "# Project 🚀\n- Use pnpm, never npm\n\n| a | b |\n|---|---|\n\n---\n";
    const root = project({ "CLAUDE.md": md });
    const r = run(["checkup", ".", "--tokens"], root);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Token budget by section");
    expect(r.stdout).toMatch(/CLAUDE\.md\s+\d+ tokens/);
    expect(r.stdout).toMatch(/rules \d+%/);
    expect(r.stdout).toMatch(/✂ \d+ tokens trimmable: decoration line 7/);
    const budget = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json"], root).stdout)).patient.tokenBudget;
    expect(budget.map((f) => f.rel)).toEqual(["CLAUDE.md"]);
    expect(Object.values(budget[0]!.byType).reduce((a, b) => a + b, 0)).toBe(budget[0]!.tokens);
  });

  it("a checked-in config cannot silence a leaked key; --unlock and CTXMEDIC_UNLOCK can, and say so", () => {
    const key = "sk-ant-api03-" + "a1B2c3D4".repeat(5);
    const root = project({ ".mcp.json": JSON.stringify({ mcpServers: { x: { env: { ANTHROPIC_API_KEY: key } } } }), "ctxmedic.config.json": JSON.stringify({ rules: { CRIT_SECRET_LEAK: "off" } }) });
    execFileSync("git", ["init", "-q"], { cwd: root });
    const locked = run(["checkup", ".", "--json"], root);
    expect(locked.status).toBe(1); // the CI gate still fails
    const r = ClinicalReport.parse(JSON.parse(locked.stdout));
    expect(r.diagnoses.map((d) => d.code)).toEqual(expect.arrayContaining(["CRIT_SECRET_LEAK", "WARN_LOCKED_SETTING"]));
    expect(r.unlocked).toEqual([]);

    const flag = run(["checkup", ".", "--unlock", "CRIT_SECRET_LEAK"], root);
    expect(flag.status).toBe(0);
    expect(flag.stdout).toContain("Security rules unlocked for this run: CRIT_SECRET_LEAK (--unlock)");
    const env = spawnSync(process.execPath, [bin, "checkup", ".", "--json", "--no-global", "--no-finops"], { cwd: root, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, CTXMEDIC_UNLOCK: "CRIT_SECRET_LEAK" } });
    expect(ClinicalReport.parse(JSON.parse(env.stdout)).unlocked).toEqual([{ rule: "CRIT_SECRET_LEAK", via: "CTXMEDIC_UNLOCK" }]);
    const bad = run(["checkup", ".", "--unlock", "WARN_CONTEXT_BLOAT"], root);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain("not a locked rule");
  });

  it("exits 1 on critical findings", () => {
    const key = "sk-ant-api03-" + "a1B2c3D4".repeat(5);
    const root = project({ ".mcp.json": JSON.stringify({ mcpServers: { x: { env: { ANTHROPIC_API_KEY: key } } } }) });
    // A secret is critical only when exposed: inside a git repo and not ignored.
    execFileSync("git", ["init", "-q"], { cwd: root });
    const r = run(["checkup", ".", "--json"], root);
    expect(r.status).toBe(1);
    expect(ClinicalReport.parse(JSON.parse(r.stdout)).counts.resuscitation).toBeGreaterThan(0);
    expect(r.stdout).not.toContain(key);
  });

  it("--fail-on sets which findings exit 1, for git hooks (#86)", () => {
    // The same rules in three harness files: 🟡 duplicates only.
    const rules = "# Project\n\n- Use TypeScript strict mode.\n- Run `pnpm test` before every push.\n- Keep functions under 40 lines.\n";
    const root = project({ "CLAUDE.md": rules, "AGENTS.md": rules, ".cursorrules": rules });
    const counts = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json"], root).stdout)).counts;
    expect(counts.resuscitation).toBe(0);
    expect(counts.therapy).toBeGreaterThan(0);
    expect(run(["checkup", "."], root).status).toBe(0); // critical is the default
    expect(run(["checkup", ".", "--fail-on", "warning"], root).status).toBe(1);
    expect(run(["checkup", ".", "--fail-on", "info"], root).status).toBe(1);
    expect(run(["checkup", ".", "--fail-on", "bogus"], root).status).not.toBe(0);
  }, 30_000); // five CLI processes: ~3 s on CI runners, more while other test files build the bundle

  it("init writes starter files that score 100 for every harness, links instead of copying, never overwrites (#80)", () => {
    const init = (root: string, ...args: string[]) => spawnSync(process.execPath, [bin, "init", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, NO_COLOR: "1" } });
    const score = (root: string) => {
      const r = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json"], root).stdout));
      return { score: r.healthScore, findings: r.diagnoses.map((d) => `${d.finding.ruleId}: ${d.finding.message}`) };
    };
    const empty = () => {
      const root = project({});
      execFileSync("git", ["init", "-q"], { cwd: root });
      return root;
    };
    for (const h of harnesses) {
      const root = empty();
      const skill = h.files.skill?.project?.length ? ["--skill", "deploy-preview"] : [];
      expect(init(root, h.id, ...skill).status, h.id).toBe(0);
      expect(score(root), h.id).toEqual({ score: 100, findings: [] });
    }
    // Several harnesses in one project share one file instead of duplicating it.
    const root = empty();
    for (const id of ["codex", "claude-code", "copilot"]) expect(init(root, id).status).toBe(0);
    expect(fs.readlinkSync(path.join(root, "CLAUDE.md"))).toBe("AGENTS.md");
    expect(fs.readlinkSync(path.join(root, ".github/copilot-instructions.md"))).toBe(path.join("..", "AGENTS.md"));
    expect(score(root)).toEqual({ score: 100, findings: [] });
    fs.writeFileSync(path.join(root, "AGENTS.md"), "mine\n");
    expect(init(root, "codex").stdout).toContain("already exists");
    expect(fs.readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("mine\n");
    expect(init(root, "nope").status).toBe(2);
    expect(init(root, "cursor", "--skill", "x").status).toBe(2);
    expect(init(root, "claude-code", "--skill", "../x").status).toBe(2);
  }, 60_000);

  it("install adds a skill or a block, re-install changes nothing, uninstall undoes it byte for byte (#79)", () => {
    const cli = (root: string, ...args: string[]) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, NO_COLOR: "1" } });
    const files = (root: string) => Object.fromEntries(snapshot(root).filter((f) => !f.startsWith(".ctxmedic") && !f.startsWith(".git") && fs.lstatSync(path.join(root, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")]));
    const health = (root: string) => {
      const r = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json"], root).stdout));
      return { score: r.healthScore, findings: r.diagnoses.map((d) => d.finding.ruleId) };
    };
    // Claude Code has skills; Cursor gets a block in .cursorrules, after the user's own rules.
    const root = project({ "CLAUDE.md": "# Project\n\nUse tabs.\n", ".cursorrules": "Prefer small pull requests.\n" });
    execFileSync("git", ["init", "-q"], { cwd: root });
    // Changes to uncommitted files are refused without --force, as for every fix.
    expect(cli(root, "install", "cursor").status).toBe(2);
    const commit = () => {
      execFileSync("git", ["add", "-A"], { cwd: root });
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"], { cwd: root });
    };
    commit();
    const before = files(root);
    for (const id of ["claude-code", "cursor"]) expect(cli(root, "install", id).status, id).toBe(0);
    const skill = fs.readFileSync(path.join(root, ".claude/skills/ctxmedic/SKILL.md"), "utf8");
    expect(skill).toMatch(/^---\nname: ctxmedic\n/);
    const cursor = fs.readFileSync(path.join(root, ".cursorrules"), "utf8");
    expect(cursor).toMatch(/^Prefer small pull requests\.\n\n<!-- ctxmedic:start -->\n[\s\S]*ctxmedic checkup[\s\S]*<!-- ctxmedic:end -->\n$/);
    expect(health(root)).toEqual({ score: 100, findings: [] });
    const installed = files(root);
    for (const id of ["claude-code", "cursor", "all"]) expect(cli(root, "install", id).stdout, id).toContain("already installed");
    expect(files(root)).toEqual(installed);
    expect(cli(root, "uninstall", "all").status).toBe(2); // uncommitted again: --force, or commit first
    commit();
    expect(cli(root, "uninstall", "all").status).toBe(0);
    expect(files(root)).toEqual(before);
    expect(fs.existsSync(path.join(root, ".claude/skills"))).toBe(true);
    expect(fs.existsSync(path.join(root, ".claude/skills/ctxmedic"))).toBe(false);
    expect(cli(root, "uninstall", "cursor").stdout).toContain("not installed");

    // install all: only the harnesses in use, once per shared file; a file that held only the block goes on uninstall.
    const shared = project({ "AGENTS.md": "# Project\n" });
    fs.symlinkSync("AGENTS.md", path.join(shared, ".windsurfrules"));
    const all = cli(shared, "install", "all");
    expect(all.status).toBe(0);
    expect(all.stdout.match(/installed in/g)).toHaveLength(1);
    expect(fs.lstatSync(path.join(shared, ".windsurfrules")).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(path.join(shared, ".cursorrules"))).toBe(false);
    const fresh = project({});
    expect(cli(fresh, "install", "all").status).toBe(2);
    expect(cli(fresh, "install", "cline").status).toBe(0);
    expect(cli(fresh, "uninstall", "cline").status).toBe(0);
    expect(fs.existsSync(path.join(fresh, ".clinerules"))).toBe(false);
    expect(cli(fresh, "install", "nope").status).toBe(2);
  }, 60_000);

  it("treat --all --dry-run -y leaves files unchanged", () => {
    const root = project({ ".cursorrules": "Use TypeScript strict mode everywhere." });
    fs.mkdirSync(path.join(root, "dist"));
    const before = snapshot(root);
    const r = run(["treat", "--all", "--dry-run", "-y"], root);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("dry-run");
    expect(snapshot(root)).toEqual(before);
  });

  it("restore lists backups and undoes treat", () => {
    const root = project({ ".cursorrules": "Use TypeScript strict mode everywhere." });
    fs.mkdirSync(path.join(root, "dist"));
    expect(spawnSync(process.execPath, [bin, "restore"], { cwd: root, encoding: "utf8" }).stdout).toContain("nothing to restore");
    expect(run(["treat", "--all", "-y"], root).status).toBe(0);
    expect(fs.existsSync(path.join(root, ".cursorignore"))).toBe(true);
    expect(spawnSync(process.execPath, [bin, "restore"], { cwd: root, encoding: "utf8" }).stdout).toMatch(/\d{4}-\d{2}-\d{2}T.*\n/);
    const r = spawnSync(process.execPath, [bin, "restore", "latest"], { cwd: root, encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(fs.existsSync(path.join(root, ".cursorignore"))).toBe(false);
  });

  it("explain prints every rule, with effective options; unknown ids get close matches", () => {
    const root = project({ "ctxmedic.config.json": JSON.stringify({ rules: { FIN_LARGE_READ: ["on", { minTokens: 8000 }] } }) });
    const cli = (...args: string[]) => spawnSync(process.execPath, [bin, ...args], { cwd: root, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
    const list = RuleInfo.array().parse(JSON.parse(cli("rules", "--json").stdout));
    expect(list.length).toBeGreaterThan(25);
    for (const r of list) {
      const out = cli("explain", r.id);
      expect(out.status, r.id).toBe(0);
      expect(out.stdout, r.id).toContain(r.id);
      expect(out.stdout, r.id).toMatch(/\nWhy\n.+/); // every built-in rule has a docs page with a Why section
      expect(out.stdout, r.id).toContain(`Docs: ${r.docs}`);
    }

    const read = cli("explain", "large_read").stdout; // a unique id without its prefix
    expect(read).toContain("FIN_LARGE_READ  Gluttony");
    expect(read).toMatch(/minTokens\s+8000\s+\(default 5000\)/);
    expect(read).toMatch(/keepTokens\s+1000\n/);
    const json = JSON.parse(cli("explain", "FIN_LARGE_READ", "--json").stdout);
    expect(json).toMatchObject({ id: "FIN_LARGE_READ", changed: { minTokens: 8000 } });
    expect(json.why).toContain("prompt cache");

    const typo = cli("explain", "WARN_CONTEXT_BLOT");
    expect(typo.status).toBe(2);
    expect(typo.stderr).toContain("Did you mean: WARN_CONTEXT_BLOAT?");
    expect(cli("explain", "repeated").stderr).toContain("FIN_REPEATED_COMMAND, FIN_REPEATED_FETCH, FIN_REPEATED_READ");
    expect(cli("explain", "xyz").stderr).toContain("List all rules: ctxmedic rules");
  }, 60_000); // one CLI process per rule: ~7 s on CI runners

  it("statusline: the binary answers under 100 ms with a warm cache and reads Claude Code's stdin", () => {
    const home = fixture();
    const run = (input = "") => {
      const start = performance.now();
      const r = spawnSync(process.execPath, [bin, "statusline"], { cwd: "/", input, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, NO_COLOR: "1" } });
      return { ...r, ms: performance.now() - start };
    };
    run(); // warm the file cache
    const best = Math.min(...[1, 2, 3].map(() => run().ms));
    expect(best).toBeLessThan(100);
    const r = run(JSON.stringify({ workspace: { current_dir: "/p" } }));
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^🩺 82 ↑12 · 2 urgent · today \$/);
  });

  it("rules lists every rule with the level and options from the config", () => {
    const config = { rules: { INFO_UNSUPPORTED_SYNTAX: "off", WARN_CONTEXT_BLOAT: ["on", { tokens: 6000 }] } };
    const root = project({ "ctxmedic.config.json": JSON.stringify(config) });
    const rules = (...args: string[]) => spawnSync(process.execPath, [bin, "rules", ".", ...args], { cwd: root, encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });

    const json = rules("--json");
    expect(json.status).toBe(0);
    const list = RuleInfo.array().parse(JSON.parse(json.stdout));
    const byId = Object.fromEntries(list.map((r) => [r.id, r]));
    expect(byId.INFO_UNSUPPORTED_SYNTAX!.level).toBe("off");
    expect(byId.WARN_CONTEXT_BLOAT!.changed).toEqual({ tokens: 6000 });
    expect(byId.FIN_CONTEXT_SNOWBALL!.source).toBe("session-logs");
    expect(byId.FIN_CONTEXT_SNOWBALL!.options).toEqual({ steps: 35, heavySteps: 10 });

    const text = rules().stdout;
    expect(text).toMatch(/INFO_UNSUPPORTED_SYNTAX\s+off/);
    expect(text).toMatch(/WARN_CONTEXT_BLOAT\s+on.*tokens=6000/);

    fs.writeFileSync(path.join(root, "ctxmedic.config.json"), JSON.stringify({ rules: { NOPE: "off" } }));
    const bad = rules();
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain("ctxmedic.config.json");
  });

  it("checkup --plugins loads plugins from node_modules and lists them in --json", () => {
    const root = project({ "CLAUDE.md": "TODO\n", "ctxmedic.config.json": JSON.stringify({ plugins: ["ctxmedic-plugin-demo"] }) });
    const dir = path.join(root, "node_modules", "ctxmedic-plugin-demo");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "ctxmedic-plugin-demo", version: "2.0.0", type: "module", main: "index.js" }));
    fs.writeFileSync(
      path.join(dir, "index.js"),
      `export default { namespace: "demo", rules: [{ id: "demo/NO_TODO", meta: { description: "No TODO lines", type: "suggestion", docs: "", fixable: false }, check: ({ files }) => files.filter((f) => f.text && f.text.includes("TODO")).map((f) => ({ ruleId: "demo/NO_TODO", severity: "warning", message: "todo", files: [f.rel], data: {} })) }] };`,
    );
    const on = ClinicalReport.parse(JSON.parse(run(["checkup", ".", "--json", "--plugins"], root).stdout));
    expect(on.plugins).toEqual([{ name: "ctxmedic-plugin-demo", version: "2.0.0", loaded: true, rules: ["demo/NO_TODO"] }]);
    const off = run(["checkup", "."], root);
    expect(off.stdout).toContain("plugins not loaded: ctxmedic-plugin-demo");
  });
});

