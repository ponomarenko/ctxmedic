import fs from "node:fs";
import path from "node:path";
import type { FixOp, ScannedFile } from "../schema.js";
import { z } from "zod";
import { DUPLICATE_SIMILARITY, docsUrl, type Rule } from "./types.js";

const Options = z.object({ similarity: z.number().gt(0).lt(1).default(DUPLICATE_SIMILARITY) });

const normLine = (l: string) => l.toLowerCase().replace(/\s+/g, " ").trim();

/** Length where a Chinese, Japanese or Korean character counts as two: it says about as much as two Latin letters or more. */
export const textWidth = (t: string) => t.length + (t.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu)?.length ?? 0);

const norm = (text: string) => new Set(text.split("\n").map(normLine).filter((l) => textWidth(l) >= 8));

function jaccard(A: Set<string>, B: Set<string>): number {
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const l of A) if (B.has(l)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Jaccard similarity of normalized line sets (ADR-010). */
export function similarity(a: string, b: string): number {
  return jaccard(norm(a), norm(b));
}

// Words every trigger description uses; they say nothing about what the skill is for.
const STOPWORDS = new Set(
  "a an the and or of to in on for with by from at as is are be it its this that these those when whenever use used using user users asks asked ask wants want needs need any some about into via skill skills claude agent request requests task tasks help helps".split(" "),
);

/** Jaccard similarity of content-word sets, for one-line texts such as skill descriptions (ADR-031). */
export function wordSimilarity(a: string, b: string): number {
  const words = (t: string) => new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOPWORDS.has(w)).map(stem));
  return jaccard(words(a), words(b));
}

/** Crude English suffix stripping, so "keywords", "keyword" and "organized", "organize" meet. Stable, not linguistic. */
function stem(w: string): string {
  if (w.length <= 4) return w;
  const s = w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.replace(/(?:ing|ed|s)$/, "").replace(/e$/, "");
  return s.length >= 3 ? s : w;
}

const HUB = ".ai/INSTRUCTIONS.md";

/** Hub-and-spoke: one canonical file in `.ai/`, the originals become relative symlinks. Nothing is lost:
 * lines that exist only in the smaller file are appended under a "merged" heading. */
function hubFix(root: string, a: ScannedFile, b: ScannedFile): FixOp[] {
  const [big, small] = a.text!.length >= b.text!.length ? [a, b] : [b, a];
  const have = new Set(big.text!.split("\n").map(normLine));
  // Short lines count here, unlike in `norm`. Code fences do not: one without its pair would swallow the rest of the file.
  const extra = small.text!.split("\n").filter((l) => /[\p{L}\p{N}]/u.test(l) && !/^\s*(```|~~~)/.test(l) && !have.has(normLine(l)));
  let content = big.text!;
  if (extra.length) content += `\n\n## Merged from ${small.rel}\n\n${extra.join("\n")}\n`;
  const hub = path.join(root, HUB);
  if (fs.existsSync(hub)) return []; // never overwrite an existing hub automatically
  return [
    { kind: "write", path: hub, content },
    ...[big, small].map((f) => ({ kind: "symlink" as const, path: f.path, target: path.relative(path.dirname(f.path), hub) })),
  ];
}

export const duplicates: Rule<z.infer<typeof Options>> = {
  id: "WARN_DUPLICATE_RULES",
  meta: {
    description: "Do not keep near-identical instruction files for different harnesses",
    type: "suggestion",
    docs: docsUrl("WARN_DUPLICATE_RULES"),
    fixable: true,
    options: Options,
  },
  check: ({ root, files }, { similarity: threshold }) => {
    const docs = files.filter((f) => f.role === "instructions" && f.text && !f.broken);
    const out = [];
    const seen = new Set<string>();
    for (let i = 0; i < docs.length; i++)
      for (let j = i + 1; j < docs.length; j++) {
        const a = docs[i]!;
        const b = docs[j]!;
        if ((a.realpath ?? a.path) === (b.realpath ?? b.path)) continue; // already symlinked together
        const key = [a.realpath ?? a.path, b.realpath ?? b.path].sort().join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        const sim = similarity(a.text!, b.text!);
        if (sim <= threshold) continue;
        const ops = a.scope === "project" && b.scope === "project" && !a.isSymlink && !b.isSymlink ? hubFix(root, a, b) : [];
        out.push({
          ruleId: "WARN_DUPLICATE_RULES" as const,
          severity: "warning" as const,
          message: `${a.rel} and ${b.rel} are ${Math.round(sim * 100)}% identical`,
          files: [a.rel, b.rel],
          data: { similarity: sim, wastedTokens: Math.min(a.tokens, b.tokens), hub: HUB },
          fix: ops.length ? { title: `Merge into ${HUB} and symlink both files to it`, ops } : undefined,
        });
      }
    return out;
  },
};
