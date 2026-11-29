/**
 * Splits a Markdown instruction file into typed lines and instruction items (ADR-028). Content rules read
 * this instead of scanning raw text, so every rule agrees on what is code, a comment, a heading or a bullet.
 *
 * shortcut: CommonMark subset (ATX headings, fenced code, `|` tables, HTML comments, lists, quotes); setext
 * headings and indented code blocks are read as text. Use a real Markdown parser if a rule needs nesting.
 */

export type LineKind =
  | "frontmatter" // YAML block at the top of the file, delimiters included
  | "heading"
  | "bullet" // first line of a list item
  | "continuation" // further lines of the list item above
  | "text"
  | "quote"
  | "table"
  | "fence" // the ``` or ~~~ line that opens or closes a code block
  | "code" // a line inside a fenced code block
  | "comment" // a line that is part of an HTML comment, and nothing else
  | "hr"
  | "blank";

export interface InstructionLine {
  /** 1-based line number. */
  line: number;
  /** The line as written, without the line break. */
  raw: string;
  kind: LineKind;
  /** Headings above this line, outermost first. */
  section: string[];
}

/** One instruction: a list item with its continuation lines, a line of text, or a line of a quote. */
export interface InstructionItem {
  kind: "bullet" | "text" | "quote";
  /** 1-based first and last line, inclusive. */
  start: number;
  end: number;
  /** Content without list, checkbox or quote markers; continuation lines joined with a space. */
  text: string;
  section: string[];
}

export interface Segmented {
  lines: InstructionLine[];
  items: InstructionItem[];
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
// Every pattern matches a prefix only, without two quantifiers competing for the same characters, so a hostile
// line cannot make it backtrack (CodeQL js/polynomial-redos). The rest of the line is handled with string methods.
const HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)/;
const BULLET = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const CHECKBOX = /^\[[ xX]\][ \t]+/;
const QUOTE = /^ {0,3}>[ \t]?/;

/** Strips characters in `set` from the end of `s`, without a regex. */
function trimEndOf(s: string, set: string): string {
  let end = s.length;
  while (end > 0 && set.includes(s[end - 1]!)) end--;
  return s.slice(0, end);
}

/** `## Title ##` -> `Title`: the closing #s count only after a space (CommonMark). */
function headingText(raw: string, level: number): string {
  const rest = raw.trimStart().slice(level).trim();
  const bare = trimEndOf(rest, "#");
  return bare.length === rest.length || bare === "" || /\s$/.test(bare) ? bare.trim() : rest;
}

/** `---`, `* * *`, `___`: three or more of one character, with optional spaces, indented at most 3. */
function isHr(raw: string): boolean {
  if (raw.length - raw.trimStart().length > 3) return false;
  const s = raw.replace(/[ \t]/g, "");
  return s.length >= 3 && "-*_".includes(s[0]!) && [...s].every((c) => c === s[0]);
}

const bulletText = (raw: string) => raw.slice(BULLET.exec(raw)![0].length).replace(CHECKBOX, "").trim();
const quoteText = (raw: string) => raw.slice(QUOTE.exec(raw)![0].length).trim();

/** Classifies every line of `text`, then groups list items with their continuation lines. */
export function segment(text: string): Segmented {
  const raws = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const lines: InstructionLine[] = [];
  const headings: string[] = [];
  let fence: { char: string; len: number } | null = null;
  let inComment = false;
  let inFrontmatter = raws[0] === "---";
  let itemOpen = false; // an indented line here continues the last list item
  let lazy = false; // an unindented text line here continues it too (no blank line in between)

  raws.forEach((raw, i) => {
    const push = (kind: LineKind) => lines.push({ line: i + 1, raw, kind, section: [...headings] });
    if (inFrontmatter) {
      push("frontmatter");
      if (i > 0 && /^(---|\.\.\.)\s*$/.test(raw)) inFrontmatter = false;
      return;
    }
    if (fence) {
      const m = FENCE.exec(raw);
      if (m && m[1]![0] === fence.char && m[1]!.length >= fence.len && raw.trim() === m[1]) {
        fence = null;
        push("fence");
      } else push("code");
      return;
    }
    const end = () => ((itemOpen = lazy = false), true);
    if (inComment) {
      if (raw.includes("-->")) inComment = false;
      return end() && push("comment");
    }
    const trimmed = raw.trim();
    if (!trimmed) return (lazy = false), push("blank");
    const f = FENCE.exec(raw);
    if (f) {
      fence = { char: f[1]![0]!, len: f[1]!.length };
      end();
      return push("fence");
    }
    if (trimmed.startsWith("<!--")) {
      const close = trimmed.indexOf("-->");
      // A comment followed by text on the same line is text (`<!-- x --> rule`); a lone comment is a comment.
      if (close === -1) return (inComment = true), end() && push("comment");
      if (close + 3 === trimmed.length) return end() && push("comment");
    }
    const h = HEADING.exec(raw);
    if (h) {
      const level = h[1]!.length;
      headings.length = Math.min(headings.length, level - 1);
      while (headings.length < level - 1) headings.push("");
      headings.push(headingText(raw, level));
      end();
      // The heading belongs to its own section.
      return lines.push({ line: i + 1, raw, kind: "heading", section: [...headings] });
    }
    if (isHr(raw)) return end() && push("hr");
    if (BULLET.test(raw)) return (itemOpen = lazy = true), push("bullet");
    if (trimmed.startsWith("|")) return end() && push("table");
    if (QUOTE.test(raw)) return end() && push("quote");
    // Indented lines, and lazy lines right after an item, continue it (CommonMark).
    if ((itemOpen && /^\s{2,}/.test(raw)) || lazy) return (lazy = true), push("continuation");
    end();
    push("text");
  });

  const items: InstructionItem[] = [];
  for (const l of lines) {
    if (l.kind === "bullet") items.push({ kind: "bullet", start: l.line, end: l.line, text: bulletText(l.raw), section: l.section });
    else if (l.kind === "continuation") {
      const it = items.at(-1);
      // A blank line between an item and its indented continuation keeps the item open (a loose list).
      if (it?.kind === "bullet") (it.end = l.line), (it.text = `${it.text} ${l.raw.trim()}`.trim());
    } else if (l.kind === "text") items.push({ kind: "text", start: l.line, end: l.line, text: l.raw.trim(), section: l.section });
    else if (l.kind === "quote") items.push({ kind: "quote", start: l.line, end: l.line, text: quoteText(l.raw), section: l.section });
  }
  return { lines, items };
}

/** Compares instructions by meaning-preserving form: case, spacing, emphasis and trailing punctuation do not count. */
export function normalizeInstruction(text: string): string {
  const flat = text.toLowerCase().replaceAll("**", "").replaceAll("__", "").replace(/\s+/g, " ");
  return trimEndOf(flat.trim(), " .,;:!");
}
