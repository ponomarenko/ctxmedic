import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { ConfigError, describeRules, examine, LOCKED_RULES, loadConfig } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";

const KEY = "sk-ant-api03-" + "a1B2c3D4".repeat(5);
const mcp = JSON.stringify({ mcpServers: { x: { env: { ANTHROPIC_API_KEY: KEY } } } });

/** A git repo (so the leak is exposed and critical) with a key in .mcp.json and the given project files. */
const project = (files: Record<string, string>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-locked-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  fs.writeFileSync(path.join(root, ".mcp.json"), mcp);
  for (const [p, c] of Object.entries(files)) fs.writeFileSync(path.join(root, p), c);
  return root;
};
const config = (c: object) => JSON.stringify(c);
const run = async (root: string, unlock?: string[]) => {
  const f = (await examine(root, harnesses, { global: false, unlock })).findings;
  return {
    leaks: f.filter((x) => x.ruleId === "CRIT_SECRET_LEAK").map((x) => [x.files[0], x.severity]),
    locked: f.filter((x) => x.ruleId === "WARN_LOCKED_SETTING").map((x) => [x.files[0], x.data.setting]),
    unused: f.filter((x) => x.ruleId === "INFO_UNUSED_DISABLE").length,
    raw: JSON.stringify(f),
  };
};

beforeAll(() => {
  process.env.CTXMEDIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
});

describe("locked security rules", () => {
  it("ignores a project config that turns secret detection off, and reports it", async () => {
    const r = await run(project({ "ctxmedic.config.json": config({ rules: { CRIT_SECRET_LEAK: "off" } }) }));
    expect(r.leaks).toEqual([[".mcp.json", "critical"]]);
    expect(r.locked).toEqual([["ctxmedic.config.json", '"CRIT_SECRET_LEAK": "off"']]);
    expect(r.raw).not.toContain("a1B2c3D4a1B2c3D4"); // still masked
  });

  it("keeps the rule's own severity when the config lowers it, and allows raising it", async () => {
    for (const level of ["warning", "info"]) {
      const r = await run(project({ "ctxmedic.config.json": config({ rules: { CRIT_SECRET_LEAK: level } }) }));
      expect(r.leaks, level).toEqual([[".mcp.json", "critical"]]);
      expect(r.locked, level).toHaveLength(1);
    }
    const raised = await run(project({ "ctxmedic.config.json": config({ extends: "ctxmedic:strict", rules: { CRIT_SECRET_LEAK: "critical" } }) }));
    expect(raised.locked).toEqual([]);
  });

  it("does not let ignores or disable comments hide a finding, and reports each attempt", async () => {
    const ignores = await run(project({ "ctxmedic.config.json": config({ ignores: [".mcp.json"] }) }));
    expect(ignores.leaks).toEqual([[".mcp.json", "critical"]]);
    expect(ignores.locked).toEqual([["ctxmedic.config.json", '"ignores" in ctxmedic.config.json']]);

    // A secret finding covers a whole file, so file-level comments are the ones that could hide it: by name or "every rule".
    const comments = await run(
      project({
        "CLAUDE.md": `<!-- ctxmedic-disable CRIT_SECRET_LEAK -- test key -->\nKey: ${KEY}\n`,
        "AGENTS.md": `<!-- ctxmedic-disable -->\nKey: ${KEY}\n`,
      }),
    );
    expect(comments.leaks).toEqual(expect.arrayContaining([["CLAUDE.md", "critical"], ["AGENTS.md", "critical"]]));
    expect(comments.locked.sort()).toEqual([
      ["AGENTS.md", "a ctxmedic-disable comment"],
      ["CLAUDE.md", "a ctxmedic-disable comment"],
    ]);
    expect(comments.unused).toBe(0); // the comments did something: they were caught, not unused
  });

  it("cannot turn off its own report", async () => {
    const r = await run(project({ "ctxmedic.config.json": config({ rules: { CRIT_SECRET_LEAK: "off", WARN_LOCKED_SETTING: "off" } }) }));
    expect(r.locked.map((x) => x[1])).toEqual(['"CRIT_SECRET_LEAK": "off"', '"WARN_LOCKED_SETTING": "off"']);
  });

  it("lets the user unlock a rule for one run, and only locked rules", async () => {
    const root = project({ "ctxmedic.config.json": config({ rules: { CRIT_SECRET_LEAK: "off" } }) });
    expect(await run(root, ["CRIT_SECRET_LEAK"])).toMatchObject({ leaks: [], locked: [] });
    await expect(examine(root, harnesses, { global: false, unlock: ["WARN_CONTEXT_BLOAT"] })).rejects.toThrow(ConfigError);
    expect([...LOCKED_RULES]).toEqual(["CRIT_SECRET_LEAK", "WARN_LOCKED_SETTING"]);
  });

  it("shows the effective level in `ctxmedic rules`", () => {
    const root = project({ "ctxmedic.config.json": config({ rules: { CRIT_SECRET_LEAK: "off", WARN_CONTEXT_BLOAT: "off" } }) });
    const info = describeRules(loadConfig(root));
    expect(info.find((r) => r.id === "CRIT_SECRET_LEAK")!.level).toBe("on");
    expect(info.find((r) => r.id === "WARN_CONTEXT_BLOAT")!.level).toBe("off");
  });
});
