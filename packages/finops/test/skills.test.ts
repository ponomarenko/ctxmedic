import { describe, expect, it } from "vitest";
import { SkillTracker, skillName } from "@ctxmedic/finops";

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
