import { describe, expect, it } from "vitest";
import { normalizeInstruction, segment } from "@ctxmedic/core";

describe("segment", () => {
  it("types every line and tracks the section", () => {
    const text = [
      "---", // 1
      "description: x", // 2
      "---", // 3
      "# Title", // 4
      "Intro text.", // 5
      "## Rules", // 6
      "- First item", // 7
      "  continues here", // 8
      "lazy continuation", // 9
      "", // 10
      "  1. Nested numbered", // 11
      "<!-- a", // 12
      "comment -->", // 13
      "<!-- inline --> text after", // 14
      "| a | b |", // 15
      "> quoted", // 16
      "---", // 17
      "````md", // 18
      "```", // 19: shorter fence does not close
      "````", // 20
      "### Deep", // 21
      "after", // 22
    ].join("\r\n");
    const { lines } = segment(text);
    expect(lines.map((l) => l.kind)).toEqual([
      "frontmatter", "frontmatter", "frontmatter", "heading", "text", "heading", "bullet", "continuation", "continuation", "blank",
      "bullet", "comment", "comment", "text", "table", "quote", "hr", "fence", "code", "fence", "heading", "text",
    ]);
    expect(lines[4]!.section).toEqual(["Title"]);
    expect(lines[6]!.section).toEqual(["Title", "Rules"]);
    expect(lines[21]!.section).toEqual(["Title", "Rules", "Deep"]);
    expect(lines[0]!.raw).toBe("---"); // the \r is gone
  });

  it("groups list items with their continuation lines", () => {
    // An unindented line right after an item continues it (CommonMark lazy continuation); a blank line ends that.
    const { items } = segment("- [x] Done item\n  more\n\n  after a blank\n\nplain\n> quote");
    expect(items.map(({ kind, start, end, text }) => [kind, start, end, text])).toEqual([
      ["bullet", 1, 4, "Done item more after a blank"],
      ["text", 6, 6, "plain"],
      ["quote", 7, 7, "quote"],
    ]);
  });

  it("starts a section path at the heading level, filling skipped levels", () => {
    const { lines } = segment("### Three\nx\n# One\ny");
    expect(lines[1]!.section).toEqual(["", "", "Three"]);
    expect(lines[3]!.section).toEqual(["One"]);
  });
});

describe("normalizeInstruction", () => {
  it("ignores case, spacing, bold markers and trailing punctuation, but not code", () => {
    expect(normalizeInstruction("  Use **pnpm**   ONLY.  ")).toBe("use pnpm only");
    expect(normalizeInstruction("Run `a`")).not.toBe(normalizeInstruction("Run `b`"));
  });
});

describe("hostile input", () => {
  it("segments and normalizes in linear time", () => {
    const n = 100_000;
    const lines = ["# " + " ".repeat(n) + "x", "* " + "  ".repeat(n) + "x", "-" + " ".repeat(n) + "x", "> " + " ".repeat(n) + "x"];
    const start = performance.now();
    segment(lines.join("\n"));
    normalizeInstruction("__" + "**a".repeat(n));
    normalizeInstruction("a" + " ".repeat(n) + "b"); // the old trailing-punctuation regex took ~1.7 s at half this size
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("reads heading titles, rules and markers without regex backtracking", () => {
    const titles = segment("# Title ##\n## C#\n### ###\n####Not a heading").lines.map((l) => [l.kind, l.section.at(-1)]);
    expect(titles).toEqual([["heading", "Title"], ["heading", "C#"], ["heading", ""], ["text", ""]]);
    expect(segment("* * *\n- - -\n___\n    ---\n--").lines.map((l) => l.kind)).toEqual(["hr", "hr", "hr", "text", "text"]);
    expect(segment("1) [ ] Ship it\n> > nested").items.map((i) => i.text)).toEqual(["Ship it", "> nested"]);
  });
});
