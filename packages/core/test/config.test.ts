import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { allRuleMeta, applyConfig, ConfigError, configHash, configJsonSchema, CtxmedicConfig, directivesIn, disabledIn, examine, finopsMeta, loadConfig, PRESETS, rules } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";

function project(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-cfg-"));
  for (const [p, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), c);
  }
  return root;
}
const cfg = (c: unknown) => ({ "ctxmedic.config.json": JSON.stringify(c) });
const ids = async (root: string) => (await examine(root, harnesses, { global: false })).findings.map((f) => f.ruleId);
const BIG = `# Project\n${"Lorem ipsum dolor sit amet. ".repeat(900)}\n`; // ~5k tokens
const BAD_SKILL = { ".claude/skills/bad/SKILL.md": "no frontmatter here" };

beforeAll(() => {
  process.env.CTXMEDIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
});

describe("ctxmedic.config.json", () => {
  it("turns a rule off", async () => {
    expect(await ids(project(BAD_SKILL))).toContain("ERR_INVALID_SKILL");
    expect(await ids(project({ ...BAD_SKILL, ...cfg({ rules: { ERR_INVALID_SKILL: "off" } }) }))).not.toContain("ERR_INVALID_SKILL");
  });

  it("forces a severity, or keeps the rule's own with \"on\"", async () => {
    const forced = await examine(project({ ...BAD_SKILL, ...cfg({ rules: { ERR_INVALID_SKILL: "critical" } }) }), harnesses, { global: false });
    expect(forced.findings.find((f) => f.ruleId === "ERR_INVALID_SKILL")!.severity).toBe("critical");
    const on = await examine(project({ ...BAD_SKILL, ...cfg({ rules: { ERR_INVALID_SKILL: "on" } }) }), harnesses, { global: false });
    expect(on.findings.find((f) => f.ruleId === "ERR_INVALID_SKILL")!.severity).toBe("warning");
  });

  it("passes rule options", async () => {
    expect(await ids(project({ "CLAUDE.md": BIG }))).toContain("WARN_CONTEXT_BLOAT");
    const root = project({ "CLAUDE.md": BIG, ...cfg({ rules: { WARN_CONTEXT_BLOAT: ["on", { tokens: 50_000 }] } }) });
    expect(await ids(root)).not.toContain("WARN_CONTEXT_BLOAT");
  });

  it("ignores findings whose files all match `ignores`", async () => {
    expect(await ids(project({ ...BAD_SKILL, ...cfg({ ignores: [".claude/skills/**"] }) }))).not.toContain("ERR_INVALID_SKILL");
  });

  it("rejects unknown rules, bad levels and bad options with a clear error", () => {
    expect(() => loadConfig(project(cfg({ rules: { NOPE: "off" } })))).toThrow(ConfigError);
    expect(() => loadConfig(project(cfg({ rules: { ERR_INVALID_SKILL: "error" } })))).toThrow(ConfigError);
    expect(() => loadConfig(project(cfg({ rules: { WARN_CONTEXT_BLOAT: ["on", { tokens: -1 }] } })))).toThrow(/WARN_CONTEXT_BLOAT/);
    expect(() => loadConfig(project(cfg({ rules: { ERR_INVALID_SKILL: ["on", { x: 1 }] } })))).toThrow(/takes no options/);
    expect(() => loadConfig(project({ "ctxmedic.config.json": "{ nope" }))).toThrow(ConfigError);
    // FIN_* detectors run in finops, but core validates their options too (ADR-020).
    expect(loadConfig(project(cfg({ rules: { FIN_CONTEXT_SNOWBALL: ["on", { steps: 50 }] } }))).rules.FIN_CONTEXT_SNOWBALL).toEqual(["on", { steps: 50 }]);
    expect(() => loadConfig(project(cfg({ rules: { FIN_CONTEXT_SNOWBALL: ["on", { steps: -1 }] } })))).toThrow(ConfigError);
    expect(() => loadConfig(project(cfg({ rules: { FIN_CACHE_MISS: ["on", { minHitRatio: 0.8, targetHitRatio: 0.5 }] } })))).toThrow(/targetHitRatio/);
  });

  it("hashes only settings that change the score", () => {
    expect(configHash(CtxmedicConfig.parse({}))).toBe("");
    const a = configHash(CtxmedicConfig.parse({ rules: { ERR_INVALID_SKILL: "off", WARN_CONTEXT_BLOAT: "on" } }));
    const b = configHash(CtxmedicConfig.parse({ rules: { WARN_CONTEXT_BLOAT: "on", ERR_INVALID_SKILL: "off" } }));
    expect(a).toBe(b);
    expect(a).not.toBe("");
  });
});

describe("presets (extends)", () => {
  const load = (c: unknown) => loadConfig(project(cfg(c)));

  it("ctxmedic:strict lowers thresholds and raises info-only rules", async () => {
    const strict = load({ extends: "ctxmedic:strict" });
    expect(strict.rules.WARN_CONTEXT_BLOAT).toEqual(["on", { tokens: 2000 }]);
    expect(strict.rules.INFO_UNSUPPORTED_SYNTAX).toBe("warning");
    // ~2.5k startup tokens: fine by default, bloat under strict.
    const mid = { "CLAUDE.md": `# Project\n${"Lorem ipsum dolor sit amet. ".repeat(450)}\n` };
    expect(await ids(project(mid))).not.toContain("WARN_CONTEXT_BLOAT");
    expect(await ids(project({ ...mid, ...cfg({ extends: "ctxmedic:strict" }) }))).toContain("WARN_CONTEXT_BLOAT");
  });

  it("lets the file's own rules win; a level alone keeps the preset's options", () => {
    const c = load({ extends: ["ctxmedic:recommended", "ctxmedic:strict"], rules: { WARN_CONTEXT_BLOAT: "critical", FIN_CACHE_MISS: ["on", { minHitRatio: 0.3 }] }, ignores: ["a/**"] });
    expect(c.rules.WARN_CONTEXT_BLOAT).toEqual(["critical", { tokens: 2000 }]);
    expect(c.rules.FIN_CACHE_MISS).toEqual(["on", { minHitRatio: 0.3 }]);
    expect(c.ignores).toEqual(["a/**"]);
    // The resolved rules feed the history hash, so a preset starts a new trend.
    expect(configHash(load({ extends: "ctxmedic:strict" }))).not.toBe("");
    expect(configHash(load({ extends: "ctxmedic:recommended" }))).toBe("");
  });

  it("rejects an unknown preset", () => {
    expect(() => load({ extends: "ctxmedic:lenient" })).toThrow(ConfigError);
  });

  it("every preset passes the same option checks as a user config", () => {
    for (const name of Object.keys(PRESETS)) expect(() => load({ extends: name })).not.toThrow();
  });

  it("the docs list every rule the strict preset changes", () => {
    const doc = fs.readFileSync(path.join(__dirname, "../../../docs/rules/README.md"), "utf8");
    const section = doc.slice(doc.indexOf("### Presets"));
    for (const id of Object.keys(PRESETS["ctxmedic:strict"].rules)) expect(section, id).toContain(`\`${id}\``);
  });
});

describe("inline disable comments", () => {
  it("parses ids, wildcard and reason", () => {
    expect([...disabledIn("<!-- ctxmedic-disable ERR_INVALID_SKILL, CRIT_SECRET_LEAK -- test key -->")]).toEqual(["ERR_INVALID_SKILL", "CRIT_SECRET_LEAK"]);
    expect([...disabledIn("<!--ctxmedic-disable-->")]).toEqual(["*"]);
    expect(disabledIn("plain text").size).toBe(0);
  });

  // A Markdown file and findings on it; applyConfig is pure, so no scan is needed.
  const md = (text: string) => [{ path: "/p/AGENTS.md", rel: "AGENTS.md", scope: "project" as const, role: "instructions" as const, harnesses: ["codex"], isSymlink: false, broken: false, loop: false, text, tokens: 1 }];
  const on = (line: number) => ({ ruleId: "INFO_UNSUPPORTED_SYNTAX" as const, severity: "info" as const, message: "m", files: ["AGENTS.md"], line, data: {} });
  const none = CtxmedicConfig.parse({});

  it("tells file-level and line-level comments apart", () => {
    const ds = directivesIn("a\n<!-- ctxmedic-disable-next-line INFO_UNSUPPORTED_SYNTAX -->\nb <!-- ctxmedic-disable-line -->\n<!--ctxmedic-disable-->");
    expect(ds.map((d) => [d.kind, d.line, d.target])).toEqual([["next-line", 2, 3], ["line", 3, 3], ["file", 4, undefined]]);
    expect(disabledIn("<!-- ctxmedic-disable-next-line ERR_INVALID_SKILL -->").size).toBe(0);
  });

  it("silences only the finding on the line a line comment covers", () => {
    const files = md("x\n<!-- ctxmedic-disable-next-line INFO_UNSUPPORTED_SYNTAX -->\n@a.md\n@b.md");
    expect(applyConfig([on(3), on(4)], files, none).map((f) => f.line)).toEqual([4]);
    // A line comment never silences a finding without a line.
    const { line: _, ...whole } = on(3);
    expect(applyConfig([whole], files, none)).toHaveLength(1);
  });

  it("reports comments that silence nothing, with their line", () => {
    const files = md("x\n<!-- ctxmedic-disable-next-line INFO_UNSUPPORTED_SYNTAX -->\n@a.md\n<!-- ctxmedic-disable WARN_CONTEXT_BLOAT -->");
    const out = applyConfig([on(3)], files, none, { reportUnused: true });
    expect(out.map((f) => [f.ruleId, f.line])).toEqual([["INFO_UNUSED_DISABLE", 4]]);
    // Not reported without the flag (finops), and the rule can be turned off.
    expect(applyConfig([on(3)], files, none)).toHaveLength(0);
    expect(applyConfig([on(3)], files, CtxmedicConfig.parse({ rules: { INFO_UNUSED_DISABLE: "off" } }), { reportUnused: true })).toHaveLength(0);
    // A comment for a rule that is "off" in the config silences nothing.
    expect(applyConfig([on(3)], files, CtxmedicConfig.parse({ rules: { INFO_UNSUPPORTED_SYNTAX: "off" } }), { reportUnused: true }).map((f) => f.line)).toEqual([2, 4]);
  });

  it("silences a rule in the file that carries the comment", async () => {
    const skill = (c: string) => ({ ".claude/skills/bad/SKILL.md": `no frontmatter here\n${c}` });
    expect(await ids(project(skill("<!-- ctxmedic-disable ERR_INVALID_SKILL -->")))).not.toContain("ERR_INVALID_SKILL");
    expect(await ids(project(skill("<!-- ctxmedic-disable -->")))).not.toContain("ERR_INVALID_SKILL");
    expect(await ids(project(skill("<!-- ctxmedic-disable WARN_CONTEXT_BLOAT -->")))).toContain("ERR_INVALID_SKILL");
  });
});

describe("rule meta", () => {
  it("every rule and FIN_* detector has a description and a docs page that lists its options", () => {
    const all = allRuleMeta().map(([id, meta]) => [id, meta] as const);
    const index = fs.readFileSync(path.join(__dirname, "../../../docs/rules/README.md"), "utf8");
    for (const [id, meta] of all) {
      expect(meta.description.length).toBeGreaterThan(10);
      const doc = path.join(__dirname, "../../../docs/rules", `${id}.md`);
      expect(fs.existsSync(doc)).toBe(true);
      expect(index, "the index is also the site menu").toContain(`](${id}.md)`);
      // The site takes the page title and search snippet from here (ADR-063). VitePress does not escape quotes in it.
      expect(fs.readFileSync(doc, "utf8"), id).toMatch(new RegExp(`^---\\r?\\ndescription: "[^"]+"\\r?\\n---\\r?\\n\\r?\\n# .+ \\(\`${id}\`\\)\\r?\\n`));
      // Every option key appears in the page's options table.
      const shape = (meta.options as { shape?: Record<string, unknown>; def?: { schema?: { shape?: Record<string, unknown> } } } | undefined);
      for (const key of Object.keys(shape?.shape ?? shape?.def?.schema?.shape ?? {})) expect(fs.readFileSync(doc, "utf8"), `${id}: ${key}`).toContain(`\`${key}\``);
    }
  });
});

describe("JSON Schema for editors", () => {
  const schema = configJsonSchema() as any;
  const ruleProps = schema.properties.rules.properties;

  it("lists every rule with its options and flags unknown ids", () => {
    expect(Object.keys(ruleProps).sort()).toEqual(allRuleMeta().map(([id]) => id).sort());
    expect(schema.properties.rules.additionalProperties).toBe(false);
    // Namespaced plugin ids pass by pattern (ADR-026).
    expect(Object.keys(schema.properties.rules.patternProperties)).toEqual(["^[a-z][a-z0-9-]*\\/[A-Z][A-Z0-9_]*$"]);
    const options = (id: string) => ruleProps[id].anyOf.find((v: any) => Array.isArray(v.items) && v.items.length === 2).items[1].properties;
    expect(options("WARN_CONTEXT_BLOAT").tokens.default).toBe(3500);
    expect(options("FIN_CONTEXT_SNOWBALL").steps.default).toBe(35);
    expect(ruleProps.WARN_CONTEXT_BLOAT.description).toContain("docs/rules/WARN_CONTEXT_BLOAT.md");
  });

  it("matches the published packages/cli/schema.json (update with `pnpm vitest -u`)", async () => {
    await expect(`${JSON.stringify(schema, null, 2)}\n`).toMatchFileSnapshot("../../cli/schema.json");
  });
});

