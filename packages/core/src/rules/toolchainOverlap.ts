import { z } from "zod";
import { segment } from "../instructions.js";
import type { Finding } from "../schema.js";
import { redactSecrets } from "../secrets.js";
import { countTokens } from "../tokens.js";
import { toolchainFacts, type Fact, type Indent, type Quotes, type Setting, type TrailingComma } from "../toolchain.js";
import { docsUrl, type Rule } from "./types.js";

const ID = "WARN_TOOLCHAIN_OVERLAP";

const Options = z.object({
  /** Also report instructions that agree with the toolchain (redundant). Contradictions are always reported. */
  redundant: z.boolean().default(true),
});

/** What an instruction says about a setting the toolchain may enforce. */
export type Claim =
  | { setting: "quotes"; value: Quotes }
  | { setting: "semicolons"; value: boolean }
  | { setting: "indent"; value: Indent }
  | { setting: "lineWidth"; value: number }
  | { setting: "trailingComma"; value: TrailingComma }
  | { setting: "noVar"; value: true }
  | { setting: "preferConst"; value: true };

const NEGATIONS = new Set(["never", "no", "avoid", "not", "don't", "dont", "without", "omit", "skip", "disallow", "forbid", "forbidden", "ban", "banned"]);
// Formatter settings for JS/TS do not reach these; an instruction about them is not about the toolchain.
const OTHER_LANGUAGES = new Set(["json", "yaml", "yml", "css", "scss", "html", "sql", "python", "py", "markdown", "md", "bash", "shell", "sh", "go", "golang", "rust", "java", "ruby", "php", "c#", "csharp"]);

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .split(/[^a-z0-9'#]+/)
    .filter(Boolean);

const negatedBefore = (w: string[], i: number) => w.slice(Math.max(0, i - 3), i).some((x) => NEGATIONS.has(x));
const num = (s: string | undefined) => (s !== undefined && /^\d{1,3}$/.test(s) ? Number(s) : undefined);

/** Settings an instruction states, read word by word (ADR-032). Mentions without a value are not claims. */
export function toolchainClaims(text: string): Claim[] {
  const w = wordsOf(text);
  if (w.some((x) => OTHER_LANGUAGES.has(x))) return [];
  const out: Claim[] = [];
  const has = (pred: (x: string) => boolean) => w.findIndex(pred);

  const q = w.findIndex((x, i) => (x === "single" || x === "double") && w[i + 1]?.startsWith("quot"));
  if (q >= 0) {
    const said = w[q] as Quotes;
    out.push({ setting: "quotes", value: negatedBefore(w, q) ? (said === "single" ? "double" : "single") : said });
  }

  const s = has((x) => x.startsWith("semicolon"));
  if (s >= 0) {
    if (negatedBefore(w, s)) out.push({ setting: "semicolons", value: false });
    else if (w.slice(Math.max(0, s - 3), s).some((x) => ["use", "always", "require", "required", "add", "include", "with", "end", "terminate"].includes(x)))
      out.push({ setting: "semicolons", value: true });
  }

  if (has((x) => x.startsWith("indent")) >= 0) {
    const sp = w.findIndex((x, i) => (x === "space" || x === "spaces") && num(w[i - 1]) !== undefined);
    const tab = has((x) => x === "tab" || x === "tabs");
    if (sp >= 0) out.push({ setting: "indent", value: { style: "space", size: num(w[sp - 1]) } });
    else if (tab >= 0) out.push({ setting: "indent", value: negatedBefore(w, tab) ? { style: "space" } : { style: "tab" } });
  }

  if (w.some((x) => x === "line" || x === "lines") && w.some((x) => ["length", "width", "wide", "long", "characters", "chars", "columns", "cols"].includes(x))) {
    const n = w.map(num).find((x) => x !== undefined && x >= 40 && x <= 400);
    if (n !== undefined) out.push({ setting: "lineWidth", value: n });
  }

  const tc = w.findIndex((x, i) => x === "trailing" && w[i + 1]?.startsWith("comma"));
  if (tc >= 0) out.push({ setting: "trailingComma", value: negatedBefore(w, tc) ? "none" : "all" });

  const v = w.indexOf("var");
  if (v >= 0 && (negatedBefore(w, v) || w[v - 1] === "over" || (w[v - 2] === "instead" && w[v - 1] === "of"))) out.push({ setting: "noVar", value: true });

  const c = w.findIndex((x, i) => x === "const" && w[i + 1] !== "enum" && w[i - 1] !== "as" && ["prefer", "use", "to"].includes(w[i - 1] ?? ""));
  if (c >= 0 && !negatedBefore(w, c)) out.push({ setting: "preferConst", value: true });
  return out;
}

const show = (setting: Setting, value: unknown): string => {
  if (setting === "indent") {
    const i = value as Indent;
    return i.style === "tab" ? "tabs" : i.size ? `${i.size} spaces` : "spaces";
  }
  if (setting === "semicolons") return value ? "semicolons" : "no semicolons";
  if (setting === "noVar") return "no var";
  if (setting === "preferConst") return "prefer const";
  return String(value);
};

function agrees(claim: Claim, fact: Fact): boolean {
  if (claim.setting === "indent" && fact.setting === "indent")
    return claim.value.style === fact.value.style && (claim.value.size === undefined || fact.value.size === undefined || claim.value.size === fact.value.size);
  if (claim.setting === "trailingComma" && fact.setting === "trailingComma") return (claim.value === "none") === (fact.value === "none");
  return claim.value === fact.value;
}

const PREVIEW = 80;
const preview = (text: string) => {
  const safe = redactSecrets(text);
  return safe.length > PREVIEW ? `${safe.slice(0, PREVIEW - 1)}…` : safe;
};

export const toolchainOverlap: Rule<z.infer<typeof Options>> = {
  id: ID,
  meta: {
    description: "Leave formatting and lint rules to the tools that enforce them",
    type: "suggestion",
    docs: docsUrl(ID),
    fixable: false,
    options: Options,
  },
  check: ({ root, files }, { redundant }) => {
    const docs = files.filter((f) => f.scope === "project" && f.text && !f.broken && ["instructions", "rules", "skill"].includes(f.role));
    if (!docs.length) return [];
    const facts = toolchainFacts(root);
    if (!facts.length) return [];
    const out: Finding[] = [];
    for (const f of docs)
      for (const item of segment(f.text!).items) {
        const matched = toolchainClaims(item.text).flatMap((claim) => {
          const fact = facts.find((x) => x.setting === claim.setting);
          return fact ? [{ claim, fact, ok: agrees(claim, fact) }] : [];
        });
        if (!matched.length) continue;
        const wrong = matched.filter((m) => !m.ok);
        if (!wrong.length && !redundant) continue;
        const shown = wrong.length ? wrong : matched;
        const enforcedBy = shown.map((m) => m.fact.source).join("; ");
        out.push({
          ruleId: ID,
          severity: wrong.length ? "warning" : "info",
          message: `${f.rel}:${item.start}: "${preview(item.text)}" ${wrong.length ? "contradicts" : "restates"} ${enforcedBy}`,
          files: [f.rel],
          line: item.start,
          data: {
            kind: wrong.length ? "contradiction" : "redundant",
            instruction: preview(item.text),
            settings: shown.map((m) => m.claim.setting).join(", "),
            claimed: shown.map((m) => show(m.claim.setting, m.claim.value)).join(", "),
            enforced: shown.map((m) => show(m.fact.setting, m.fact.value)).join(", "),
            enforcedBy,
            tokens: countTokens(item.text),
          },
        });
      }
    return out;
  },
};
