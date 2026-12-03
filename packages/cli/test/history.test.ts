import { describe, expect, it } from "vitest";
import { DEFAULT_SCAN, Visit } from "@ctxmedic/clinical";
import { history, sparkline, supportsUnicode } from "../src/render.js";

// A fixture history: one project improving over a week with cost falling, the same project scanned once with
// --no-finops (not comparable, its own trend), and a second project with a single visit.
const day = (d: number, h = 10) => `2026-11-${String(d).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00.000Z`;
const visit = (at: string, root: string, healthScore: number, spend: number | undefined, counts: [number, number, number], scan = DEFAULT_SCAN, saves = 0) =>
  Visit.parse({ at, root, scan, healthScore, counts: { resuscitation: counts[0], therapy: counts[1], preventive: counts[2] }, monthlySpendUsd: spend, potentialMonthlySavingsUsd: saves });

const visits: Visit[] = [
  visit(day(1), "/work/api", 58, 64.2, [2, 4, 3], DEFAULT_SCAN, 21.5),
  visit(day(2), "/work/api", 66, 61.0, [1, 4, 3], DEFAULT_SCAN, 18.2),
  visit(day(3), "/work/api", 66, 57.4, [1, 3, 3], DEFAULT_SCAN, 15.0),
  visit(day(3, 15), "/work/api", 100, undefined, [0, 0, 0], { ...DEFAULT_SCAN, finops: false }),
  visit(day(5), "/work/api", 81, 49.9, [0, 3, 2], DEFAULT_SCAN, 9.8),
  visit(day(7), "/work/api", 94, 41.3, [0, 1, 2], DEFAULT_SCAN, 4.1),
  visit(day(6), "/work/web", 72, undefined, [0, 2, 1], { ...DEFAULT_SCAN, finops: false, global: false }),
];

describe("ctxmedic history (#85)", () => {
  it("unicode with color", async () => {
    await expect(history(visits, { lang: "en", unicode: true, color: true })).toMatchFileSnapshot("__snapshots__/history-unicode-color.txt");
  });

  it("unicode without color", async () => {
    const out = history(visits, { lang: "en", unicode: true, color: false });
    expect(out).not.toMatch(/\x1b\[/);
    await expect(out).toMatchFileSnapshot("__snapshots__/history-unicode.txt");
  });

  it("plain text: no Unicode, no color", async () => {
    const out = history(visits, { lang: "en", unicode: false, color: false });
    expect(out).toMatch(/^[\x20-\x7e\n]*$/); // printable ASCII only
    await expect(out).toMatchFileSnapshot("__snapshots__/history-ascii.txt");
  });

  it("compares only visits with the same scan options", () => {
    const out = history(visits, { lang: "en", unicode: false, color: false });
    // Three trends: api (default scan), api (--no-finops), web; the --no-finops 100 is not in the api score line.
    expect(out.split("\n\n")).toHaveLength(3);
    expect(out).toContain("58 -> 94 (+36)");
    expect(out).toContain("$64.20 -> $41.30/mo (-$22.90)");
    expect(out).toContain("5 visits, 2026-11-01 to 2026-11-07");
  });

  it("the list view, and no visits", () => {
    expect(history(visits, { lang: "en", unicode: false, color: false, list: true }).split("\n")).toHaveLength(7);
    expect(history([], { lang: "en", unicode: true, color: false })).toBe("No visits yet. Run `ctxmedic checkup`.");
  });

  it("sparklines scale scores absolutely and costs to their range", () => {
    expect(sparkline([0, 50, 100], true, 0, 100)).toBe("▁▅█");
    expect(sparkline([90, 95, 100], true, 0, 100)).toBe("▇██");
    expect(sparkline([40, 30, 20], false)).toBe("#=_");
    expect(sparkline([5, 5], false)).toBe("==") // a flat series sits mid-height;
  });

  it("detects terminals that cannot show block characters", () => {
    expect(supportsUnicode({ LANG: "en_US.UTF-8" }, "linux")).toBe(true);
    expect(supportsUnicode({ LANG: "C" }, "linux")).toBe(false);
    expect(supportsUnicode({ TERM: "linux" }, "linux")).toBe(false);
    expect(supportsUnicode({ CTXMEDIC_ASCII: "1" }, "darwin")).toBe(false);
    expect(supportsUnicode({}, "win32")).toBe(false);
    expect(supportsUnicode({ WT_SESSION: "x" }, "win32")).toBe(true);
  });
});
