import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, costOf, parseClaude, SkillTracker, skillName } from "@ctxmedic/finops";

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
