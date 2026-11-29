import { segment, type LineKind } from "./instructions.js";
import type { FileBudget, SectionType, TokenBlock } from "./schema.js";
import { SectionType as SectionTypes } from "./schema.js";
import { countTokens } from "./tokens.js";

/** Code blocks and example sections above this size are worth trimming or moving to a skill (ADR-030). */
export const LONG_EXAMPLE_TOKENS = 150;

// Emoji, arrows, box drawing, block elements, dingbats and similar ornaments.
const DECORATION = /[\p{Extended_Pictographic}\u{2190}-\u{21FF}\u{2500}-\u{259F}\u{25A0}-\u{25FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;
// A line made only of these (plus spaces) is a banner: "=====", "~~~~ ~~~~", "* * *" variants the segmenter does not catch.
const BANNER_CHARS = "=~-_*#+.·•:|/\\";
// Words that make a text line an instruction rather than prose (checked as whole words, no backtracking).
const DIRECTIVES = new Set(["must", "never", "always", "should", "avoid", "prefer", "don't", "do", "use", "run", "keep", "make", "ensure", "write", "add", "remove", "only", "required", "forbidden"]);

/**
 * What a line of text is: an instruction ("Never edit gen/") or explanation ("This repo holds the API").
 * shortcut: English keyword heuristic (first word, or a modal anywhere); list items always count as rules. Use a
 * classifier if per-type numbers need to be exact, or when instructions in other languages are measured.
 */
function isDirective(text: string): boolean {
  const words = text.toLowerCase().replace(/[’]/g, "'").split(/[^a-z']+/).filter(Boolean);
  if (!words.length) return false;
  if (DIRECTIVES.has(words[0]!)) return true;
  return words.some((w) => w === "must" || w === "never" || w === "should" || w === "don't" || w === "always");
}

const isBanner = (raw: string) => {
  const s = raw.replace(DECORATION, "").replace(/\s/g, "");
  return [...s].every((c) => BANNER_CHARS.includes(c));
};

function lineType(kind: LineKind, raw: string, section: string[]): SectionType | null {
  if (kind === "blank") return null; // joins the block around it
  if (kind === "frontmatter" || kind === "comment") return "metadata";
  if (kind === "hr" || ((kind === "text" || kind === "heading") && isBanner(raw))) return "decoration";
  if (kind === "heading") return "headings";
  if (kind === "fence" || kind === "code") return "examples";
  if (kind === "table") return "tables";
  if (section.some((h) => /example/i.test(h))) return "examples";
  if (kind === "bullet" || kind === "continuation") return "rules";
  return isDirective(raw) ? "rules" : "prose";
}

/**
 * Rounds `parts` to integers that sum to exactly `total` (largest remainder). Token counts are not additive (a
 * line counted alone can differ from the same line in context), so per-line counts are scaled to the file total.
 */
export function apportion(parts: number[], total: number): number[] {
  const sum = parts.reduce((a, b) => a + b, 0);
  if (!sum) return parts.map(() => 0);
  const exact = parts.map((p) => (p / sum) * total);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i]!++;
    left--;
  }
  return out;
}

/** Splits a file's tokens by section type and marks what can be trimmed. `total` defaults to the whole file's count. */
export function tokenBudget(text: string, total = countTokens(text)): Omit<FileBudget, "rel"> {
  const { lines } = segment(text);
  // Raw per-line counts: the line without its ornaments, and the ornaments as inline decoration.
  const blocks: { type: SectionType; start: number; end: number; raw: number }[] = [];
  const inline: number[] = [];
  let pendingBlank = 0; // tokens of blank lines not yet given to a block
  for (const { line, raw, kind, section } of lines) {
    const nl = line < lines.length ? "\n" : "";
    const type = lineType(kind, raw, section);
    if (!type) {
      const t = countTokens(raw + nl);
      if (blocks.length) blocks.at(-1)!.raw += t;
      else pendingBlank += t;
      continue;
    }
    let body = raw;
    if (type !== "decoration" && type !== "examples" && type !== "metadata") {
      const ornaments = raw.match(DECORATION)?.join("") ?? "";
      if (ornaments) {
        inline.push(countTokens(ornaments));
        body = raw.replace(DECORATION, "");
      }
    }
    const t = countTokens(body + nl) + pendingBlank;
    pendingBlank = 0;
    const last = blocks.at(-1);
    // Blank lines between two lines of one type keep them in one block (a loose list, a long example).
    if (last && last.type === type) (last.end = line), (last.raw += t);
    else blocks.push({ type, start: line, end: line, raw: t });
  }
  if (pendingBlank && !blocks.length) blocks.push({ type: "prose", start: 1, end: 1, raw: pendingBlank });

  const shares = apportion([...blocks.map((b) => b.raw), ...inline], total);
  const byType = Object.fromEntries(SectionTypes.options.map((t) => [t, 0])) as Record<SectionType, number>;
  const scored: TokenBlock[] = blocks.map((b, i) => {
    const tokens = shares[i]!;
    byType[b.type] += tokens;
    return { type: b.type, start: b.start, end: b.end, tokens, trimmable: b.type === "decoration" || (b.type === "examples" && tokens > LONG_EXAMPLE_TOKENS) };
  });
  const inlineTokens = shares.slice(blocks.length).reduce((a, b) => a + b, 0);
  byType.decoration += inlineTokens;
  const trimmable = scored.filter((b) => b.trimmable).sort((a, b) => b.tokens - a.tokens || a.start - b.start);
  return { tokens: total, byType, trimmableTokens: trimmable.reduce((a, b) => a + b.tokens, 0) + inlineTokens, trimmable };
}
