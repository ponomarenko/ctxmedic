import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ScannedFile } from "@ctxmedic/core";
import { analyze, costOf, parseClaude, parseCodex, costlySkill, repeatedSkill, SkillTracker, unusedSkill, skillName, type SessionStats, type SkillUse } from "@ctxmedic/finops";

const BODY = "Deploy the app.\n".repeat(50);

describe("skillName", () => {
  it("drops the plugin prefix and takes the folder of a SKILL.md path", () => {
    expect(skillName("superpowers:brainstorming")).toBe("brainstorming");
    expect(skillName("/a/.claude/skills/deploy/SKILL.md")).toBe("deploy");
    expect(skillName("deploy")).toBe("deploy");
  });
});

describe("SkillTracker", () => {
  it("prices a window from the call to the step before the next prompt", () => {
    const t = new SkillTracker();
    t.call("c1", "superpowers:deploy", 1);
    t.body("c1", BODY, 1);
    t.prompt(4);
    expect(t.finish([1, 2, 3, 4, 5])).toMatchObject([{ name: "deploy", loads: 1, repeats: 0, windowsUsd: [9] }]);
  });

  it("adds no load and no window when no body arrives (already loaded)", () => {
    const t = new SkillTracker();
    t.call("c1", "deploy", 1);
    expect(t.finish([1, 1, 1])).toMatchObject([{ name: "deploy", loads: 0, windowsUsd: [] }]);
  });

  it("runs the window of the last turn to the end of the session", () => {
    const t = new SkillTracker();
    t.call("c1", "deploy", 3);
    t.body("c1", BODY, 3);
    expect(t.finish([1, 1, 1, 1, 1])[0]!.windowsUsd).toEqual([2]);
  });

  it("counts a second load in one epoch as a repeat, and not across a compaction", () => {
    const same = new SkillTracker();
    for (const [id, step] of [["a", 0], ["b", 2]] as const) same.call(id, "deploy", step), same.body(id, BODY, step);
    const [r] = same.finish([1, 1, 1, 1, 1]);
    expect(r).toMatchObject({ loads: 2, repeats: 1 });
    expect(r!.wastedTokens).toBe(r!.bodyTokens);
    expect(r!.carriedTokens).toBeGreaterThan(0);

    const split = new SkillTracker();
    split.call("a", "deploy", 0), split.body("a", BODY, 0);
    split.compacted(2);
    split.call("b", "deploy", 3), split.body("b", BODY, 3);
    const [s] = split.finish([1, 1, 1, 1, 1]);
    expect(s).toMatchObject({ loads: 2, repeats: 0, wastedTokens: 0, carriedTokens: 0 });
    expect(s!.windowsUsd).toHaveLength(2);
  });
});

// ---- Claude Code parser (Task 2) ----
let step = 0;
const now = new Date("2026-11-20T12:00:00Z");
const ts = () => new Date(now.getTime() - 3_600_000 + step * 1000).toISOString();
const usage = { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 30_000, cache_creation_input_tokens: 0 };
const MODEL = "claude-sonnet-5-5";
const STEP_USD = costOf(MODEL, { input: 10, output: 10, cacheRead: 30_000, cacheWrite: 0 });
const SECRET = "Deploy steps BODY-MARKER\n".repeat(40);
const write = (dir: string, rows: unknown[]) => {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, "s.jsonl");
  fs.writeFileSync(f, rows.map((l) => JSON.stringify(l)).join("\n"));
  return f;
};
const assistant = (content: unknown[] = [{ type: "text", text: "ok" }]) => ({
  type: "assistant",
  cwd: "/p",
  timestamp: ts(),
  message: { id: `m${step++}`, model: MODEL, content, usage },
});
const prompt = (text = "next") => ({ type: "user", cwd: "/p", timestamp: ts(), message: { role: "user", content: text } });
const skillCall = (id: string, skill: string, loaded = true) => [
  assistant([{ type: "tool_use", id, name: "Skill", input: { skill } }]),
  { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: `Launching skill: ${skill}` }] } },
  loaded
    ? { type: "user", isMeta: true, sourceToolUseID: id, timestamp: ts(), message: { role: "user", content: [{ type: "text", text: `Base directory for this skill: /x/deploy\n\n${SECRET}` }] } }
    : { type: "user", isMeta: true, sourceToolUseID: id, timestamp: ts(), message: { role: "user", content: [{ type: "text", text: `Skill /${skill} is already loaded above; instructions unchanged.` }] } },
];
const read = (id: string, file: string) => [
  assistant([{ type: "tool_use", id, name: "Read", input: { file_path: file } }]),
  { type: "user", timestamp: ts(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: SECRET }] } },
];
const parse = async (rows: unknown[]) => parseClaude(write(fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-skill-")), rows));

describe("parseClaude: skills", () => {
  it("records a Skill tool load with the window up to the next prompt, and the cwd", async () => {
    step = 0;
    const s = await parse([prompt("go"), ...skillCall("k1", "superpowers:deploy"), assistant(), assistant(), prompt(), assistant()]);
    expect(s.cwd).toBe("/p");
    expect(s.skills).toHaveLength(1);
    expect(s.skills[0]).toMatchObject({ name: "deploy", loads: 1, repeats: 0 });
    expect(s.skills[0]!.windowsUsd[0]).toBeCloseTo(3 * STEP_USD, 10);
  });

  it("adds no load and no window for an already loaded skill", async () => {
    step = 0;
    const s = await parse([prompt("go"), ...skillCall("k1", "deploy", false), assistant(), prompt()]);
    expect(s.skills[0]).toMatchObject({ name: "deploy", loads: 0, windowsUsd: [] });
  });

  it("runs the last turn's window to the end of the session", async () => {
    step = 0;
    const s = await parse([prompt("go"), ...skillCall("k1", "deploy"), assistant(), assistant(), assistant()]);
    expect(s.skills[0]!.windowsUsd[0]).toBeCloseTo(4 * STEP_USD, 10);
  });

  it("records a slash-command load, and ignores built-in commands without a body", async () => {
    step = 0;
    const s = await parse([
      { type: "user", cwd: "/p", timestamp: ts(), message: { role: "user", content: "<command-message>model</command-message>\n<command-name>/model</command-name>" } },
      assistant(),
      { type: "user", cwd: "/p", timestamp: ts(), message: { role: "user", content: "<command-message>deploy</command-message>\n<command-name>/deploy</command-name>" } },
      { type: "user", isMeta: true, timestamp: ts(), message: { role: "user", content: [{ type: "text", text: `Base directory for this skill: /x/deploy\n\n${SECRET}` }] } },
      assistant(),
    ]);
    expect(s.skills.map((k) => [k.name, k.loads])).toEqual([["deploy", 1]]);
  });

  it("counts a SKILL.md read as a skill load, not as a repeated file read", async () => {
    step = 0;
    const file = "/p/.claude/skills/deploy/SKILL.md";
    const s = await parse([prompt("go"), ...read("r1", file), ...read("r2", file), assistant()]);
    expect(s.skills[0]).toMatchObject({ name: "deploy", loads: 2, repeats: 1 });
    expect(s.reads).toEqual([]);
  });

  it("keeps skill bodies out of the parse cache on disk", async () => {
    step = 0;
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
    process.env.CTXMEDIC_HOME = home;
    write(path.join(home, ".claude/projects/p"), [prompt("go"), ...skillCall("k1", "deploy"), assistant()]);
    await analyze({ root: "/r", files: [], days: 30, now });
    const cache = fs.readFileSync(path.join(home, ".ctxmedic/cache.json"), "utf8");
    expect(cache).toContain('"name":"deploy"');
    expect(cache).not.toContain("BODY-MARKER");
  });
});

// ---- Codex parser (Task 3) ----
describe("parseCodex: skills", () => {
  const call = (id: string, cmd: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call", name: "exec_command", call_id: id, arguments: JSON.stringify({ cmd, workdir: "/p" }) } });
  const out = (id: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call_output", call_id: id, output: JSON.stringify({ output: SECRET }) } });
  let total = 0;
  const tokens = () => ({ timestamp: ts(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: ++total }, last_token_usage: { input_tokens: 30_000, cached_input_tokens: 28_000, output_tokens: 5 } } } });
  const turn = () => ({ timestamp: ts(), type: "turn_context", payload: { model: "gpt-5", cwd: "/p" } });
  const parseRows = async (rows: unknown[]) => parseCodex(write(fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-codex-skill-")), rows));

  it("counts a relative SKILL.md read as a skill load with its window, and takes cwd from session_meta", async () => {
    step = 0;
    const s = await parseRows([
      { timestamp: ts(), type: "session_meta", payload: { id: "x", cwd: "/p" } },
      turn(),
      call("a", "cat skills/deploy/SKILL.md"), out("a"), tokens(), tokens(),
      turn(), tokens(),
    ]);
    expect(s.cwd).toBe("/p");
    expect(s.skills[0]).toMatchObject({ name: "deploy", loads: 1, repeats: 0 });
    expect(s.skills[0]!.windowsUsd).toHaveLength(1);
    expect(s.skills[0]!.windowsUsd[0]).toBeCloseTo((s.models["gpt-5"]!.costUsd * 2) / 3, 10);
    expect(JSON.stringify(s)).not.toContain("BODY-MARKER");
  });

  it("reports a second read in one epoch as a repeat, not as a repeated file read", async () => {
    step = 0;
    const s = await parseRows([turn(), call("a", "cat skills/deploy/SKILL.md"), out("a"), tokens(), call("b", "sed -n '1,200p' skills/deploy/SKILL.md"), out("b"), tokens()]);
    expect(s.skills[0]).toMatchObject({ name: "deploy", loads: 2, repeats: 1 });
    expect(s.reads).toEqual([]);
  });
});

// ---- Detectors (Tasks 4-6) ----
const stats = (skills: Partial<SkillUse>[], extra: Partial<SessionStats> = {}): SessionStats => ({
  file: "s", harness: "claude-code", steps: 10, models: { [MODEL]: { steps: 10, input: 0, output: 0, cacheRead: 300_000, cacheWrite: 0, costUsd: 1 } },
  mcpCalls: {}, mcpSchemaTokens: {}, compactions: 0, maxContext: 0, heavySteps: 0, heavyExcessTokens: 0, reads: [], rereads: [], largeReads: [], images: [], commands: [], outputs: [], fetches: [],
  skills: skills.map((k) => ({ name: "deploy", loads: 1, repeats: 0, bodyTokens: 2_000, wastedTokens: 0, carriedTokens: 0, windowsUsd: [], ...k })),
  cwd: "/r",
  ...extra,
});
const input = (sessions: SessionStats[], files: ScannedFile[] = []) => ({ sessions, days: 30, files, root: "/r" });

describe("FIN_REPEATED_SKILL", () => {
  it("reports avoidable loads with their cost, and names the worst skill", () => {
    const [f, ...rest] = repeatedSkill.check(input([stats([{ loads: 3, repeats: 2, wastedTokens: 4_000, carriedTokens: 20_000 }])]), { minLoads: 2 });
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ ruleId: "FIN_REPEATED_SKILL", data: { repeats: 2, worstSkill: "deploy", worstRepeats: 2, sessions: 1 } });
    expect(f!.monthlySavingsUsd).toBeGreaterThan(0);
  });

  it("ignores loads split by compaction and honors minLoads", () => {
    expect(repeatedSkill.check(input([stats([{ loads: 2, repeats: 0 }])]), { minLoads: 2 })).toEqual([]);
    expect(repeatedSkill.check(input([stats([{ loads: 3, repeats: 2, wastedTokens: 4_000 }])]), { minLoads: 4 })).toEqual([]);
  });
});

describe("FIN_UNUSED_SKILL", () => {
  const skillFile = (name: string, scope: "project" | "global" = "project"): ScannedFile => ({
    path: scope === "project" ? `/r/.claude/skills/${name}/SKILL.md` : `/home/.claude/skills/${name}/SKILL.md`,
    rel: scope === "project" ? `.claude/skills/${name}/SKILL.md` : `~/.claude/skills/${name}/SKILL.md`,
    scope,
    role: "skill",
    harnesses: ["claude-code"],
    isSymlink: false,
    broken: false,
    loop: false,
    text: `---\nname: ${name}\ndescription: Deploys the app to production. Use when the user asks to deploy.\n---\nBody.\n`,
    tokens: 30,
  });

  it("reports a project skill never loaded in the project's sessions", () => {
    const [f, ...rest] = unusedSkill.check(input([stats([{ name: "other" }], { steps: 100_000 })], [skillFile("deploy")]), {});
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ ruleId: "FIN_UNUSED_SKILL", files: [".claude/skills/deploy/SKILL.md"], data: { skills: "deploy", harness: "claude-code" } });
    expect(f!.monthlySavingsUsd).toBeGreaterThan(0);
  });

  it("matches a skill loaded under a plugin prefix by its bare name", () => {
    expect(unusedSkill.check(input([stats([{ name: skillName("superpowers:deploy") }])], [skillFile("deploy")]), {})).toEqual([]);
  });

  it("judges a project skill only on its project's sessions, a global skill on all", () => {
    const elsewhere = stats([], { cwd: "/elsewhere" });
    expect(unusedSkill.check(input([elsewhere], [skillFile("deploy")]), {})).toEqual([]);
    expect(unusedSkill.check(input([elsewhere], [skillFile("deploy", "global")]), {})).toHaveLength(1);
  });

  it("reports nothing without sessions of the harness", () => {
    expect(unusedSkill.check(input([stats([], { harness: "codex" })], [skillFile("deploy")]), {})).toEqual([]);
  });
});

describe("FIN_COSTLY_SKILL", () => {
  const opts = { ratio: 3, minCalls: 3, minSkills: 3 };
  const skill = (name: string, usd: number, calls = 3) => ({ name, loads: calls, windowsUsd: Array(calls).fill(usd) });
  const four = [skill("a", 0.1), skill("b", 0.12), skill("c", 0.11), skill("deploy", 0.5)];

  it("reports a skill far above the median of the others, with the matching SKILL.md", () => {
    const file = { path: "/r/.claude/skills/deploy/SKILL.md", rel: ".claude/skills/deploy/SKILL.md", scope: "project", role: "skill", harnesses: ["claude-code"], isSymlink: false, broken: false, loop: false, text: "---\nname: deploy\ndescription: x\n---\n", tokens: 5 } as ScannedFile;
    const [f, ...rest] = costlySkill.check(input([stats(four)], [file]), opts);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ ruleId: "FIN_COSTLY_SKILL", files: [".claude/skills/deploy/SKILL.md"], data: { skill: "deploy", calls: 3 } });
    expect(f!.data.ratio).toBeGreaterThanOrEqual(3);
    expect(f!.monthlySavingsUsd).toBeGreaterThan(0);
  });

  it("needs enough qualifying skills and calls, and honors ratio", () => {
    expect(costlySkill.check(input([stats([skill("a", 0.1), skill("deploy", 0.5)])]), opts)).toEqual([]);
    expect(costlySkill.check(input([stats([skill("a", 0.1), skill("b", 0.12), skill("c", 0.11), skill("deploy", 0.5, 2)])]), opts)).toEqual([]);
    expect(costlySkill.check(input([stats(four)]), { ...opts, ratio: 6 })).toEqual([]);
  });

  it("pools the windows of one skill across sessions", () => {
    const split = [stats([skill("a", 0.1), skill("b", 0.12), skill("c", 0.11), skill("deploy", 0.5, 2)]), stats([skill("deploy", 0.5, 1)])];
    expect(costlySkill.check(input(split), opts)).toHaveLength(1);
  });
});

// ---- Final review fixes ----
describe("skills being written", () => {
  it("Claude: reading, editing and reading a SKILL.md is authoring, not a load", async () => {
    step = 0;
    const file = "/p/.claude/skills/deploy/SKILL.md";
    const edit = assistant([{ type: "tool_use", id: "e1", name: "Edit", input: { file_path: file, old_string: "a", new_string: "b" } }]);
    const s = await parse([prompt("go"), ...read("r1", file), edit, ...read("r2", file), assistant()]);
    expect(s.skills).toEqual([]);
  });

  it("Codex: an apply_patch of a SKILL.md makes its reads authoring", async () => {
    step = 0;
    const call = (id: string, cmd: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call", name: "exec_command", call_id: id, arguments: JSON.stringify({ cmd, workdir: "/p" }) } });
    const out = (id: string) => ({ timestamp: ts(), type: "response_item", payload: { type: "function_call_output", call_id: id, output: JSON.stringify({ output: SECRET }) } });
    const tokens = (n: number) => ({ timestamp: ts(), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { total_tokens: n }, last_token_usage: { input_tokens: 30_000, cached_input_tokens: 28_000, output_tokens: 5 } } } });
    const patch = { timestamp: ts(), type: "response_item", payload: { type: "custom_tool_call", name: "apply_patch", call_id: "p", input: "*** Begin Patch\n*** Update File: /p/skills/deploy/SKILL.md\n*** End Patch" } };
    const s = await parseCodex(write(fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-codex-edit-")), [
      { type: "turn_context", payload: { model: "gpt-5", cwd: "/p" } },
      call("a", "cat skills/deploy/SKILL.md"), out("a"), tokens(1), patch, call("b", "cat skills/deploy/SKILL.md"), out("b"), tokens(2),
    ]));
    expect(s.skills).toEqual([]);
  });

  it("still counts Skill tool loads of a skill whose file was edited", async () => {
    step = 0;
    const file = "/x/deploy/SKILL.md";
    const edit = assistant([{ type: "tool_use", id: "e1", name: "Write", input: { file_path: file, content: "x" } }]);
    const s = await parse([prompt("go"), edit, ...skillCall("k1", "deploy"), assistant()]);
    expect(s.skills[0]).toMatchObject({ name: "deploy", loads: 1 });
  });
});

describe("FIN_UNUSED_SKILL: folder and frontmatter names", () => {
  it("matches a load recorded under the folder name of a skill with another frontmatter name", () => {
    const f: ScannedFile = {
      path: "/r/.claude/skills/pdf-tools/SKILL.md", rel: ".claude/skills/pdf-tools/SKILL.md", scope: "project", role: "skill", harnesses: ["claude-code"],
      isSymlink: false, broken: false, loop: false, text: "---\nname: pdf\ndescription: Reads PDFs. Use when asked about a PDF.\n---\n", tokens: 10,
    };
    expect(unusedSkill.check(input([stats([{ name: "pdf-tools" }], { steps: 100_000 })], [f]), {})).toEqual([]);
    expect(unusedSkill.check(input([stats([{ name: "pdf" }], { steps: 100_000 })], [f]), {})).toEqual([]);
  });
});
