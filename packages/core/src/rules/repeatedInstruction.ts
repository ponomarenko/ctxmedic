import { z } from "zod";
import { directivesIn } from "../directives.js";
import { normalizeInstruction, segment, type InstructionItem } from "../instructions.js";
import type { Finding, FixPlan, ScannedFile } from "../schema.js";
import { redactSecrets } from "../secrets.js";
import { countTokens } from "../tokens.js";
import { docsUrl, type Rule } from "./types.js";

const ID = "WARN_REPEATED_INSTRUCTION";

const Options = z.object({
  /** Shorter instructions (after normalizing) are not compared: "Example:" or "Yes" repeat by design. */
  minChars: z.number().int().positive().default(20),
});

interface Item extends InstructionItem {
  key: string;
}

const PREVIEW = 80;
const preview = (text: string) => {
  const safe = redactSecrets(text);
  return safe.length > PREVIEW ? `${safe.slice(0, PREVIEW - 1)}…` : safe;
};

/** Instructions of one file that are long enough to compare, in file order. */
function itemsOf(text: string, minChars: number): Item[] {
  return segment(text)
    .items.map((it) => ({ ...it, key: normalizeInstruction(it.text) }))
    .filter((it) => it.key.length >= minChars);
}

/** Splits items into first occurrences and later exact repeats inside the same file. */
function splitRepeats(items: Item[]): { firsts: Item[]; repeats: { item: Item; first: Item }[] } {
  const seen = new Map<string, Item>();
  const firsts: Item[] = [];
  const repeats: { item: Item; first: Item }[] = [];
  for (const it of items) {
    const first = seen.get(it.key);
    if (first) repeats.push({ item: it, first });
    else seen.set(it.key, it), firsts.push(it);
  }
  return { firsts, repeats };
}

/**
 * Deletes every in-file repeat except the ones a line-level disable comment keeps, so one `treat` cleans the
 * whole file and never removes a line the user chose to keep.
 */
function removalFix(file: ScannedFile, repeats: Item[]): FixPlan | undefined {
  const kept = new Set(
    directivesIn(file.text!)
      .filter((d) => d.kind !== "file" && (!d.ids.size || d.ids.has(ID)))
      .map((d) => d.target),
  );
  const drop = repeats.filter((it) => !kept.has(it.start));
  if (!drop.length) return undefined;
  const gone = new Set(drop.flatMap((it) => Array.from({ length: it.end - it.start + 1 }, (_, k) => it.start + k)));
  const content = file.text!
    .split("\n")
    .filter((_, i) => !gone.has(i + 1))
    .join("\n");
  const n = drop.length;
  return { title: `Remove ${n} repeated instruction${n === 1 ? "" : "s"} from ${file.rel}`, ops: [{ kind: "write", path: file.path, content }] };
}

export const repeatedInstruction: Rule<z.infer<typeof Options>> = {
  id: ID,
  meta: {
    description: "Do not repeat an instruction in the files a harness loads together",
    type: "suggestion",
    docs: docsUrl(ID),
    fixable: true,
    options: Options,
  },
  check: ({ files, startup }, { minChars }) => {
    // The files each harness loads at session start (always-on instructions and rules).
    const loads = new Map<string, ScannedFile[]>();
    const byRel = new Map(files.map((f) => [f.rel, f]));
    for (const [harness, load] of Object.entries(startup)) {
      const real = new Set<string>();
      const list: ScannedFile[] = [];
      for (const { rel } of load.files) {
        const f = byRel.get(rel);
        if (!f?.text || f.broken || (f.role !== "instructions" && f.role !== "rules")) continue;
        const id = f.realpath ?? f.path;
        if (real.has(id)) continue; // two paths to one file: WARN_DUPLICATE_RULES territory, not a repeat
        real.add(id);
        list.push(f);
      }
      // Global files first, then instruction files, then rule files: the copy in the later file is the repeat.
      const rank = (f: ScannedFile) => (f.scope === "global" ? 0 : 2) + (f.role === "instructions" ? 0 : 1);
      list.sort((a, b) => rank(a) - rank(b) || a.rel.localeCompare(b.rel));
      if (list.length) loads.set(harness, list);
    }

    const harnessesOf = new Map<ScannedFile, string[]>();
    for (const [h, list] of loads) for (const f of list) harnessesOf.set(f, [...(harnessesOf.get(f) ?? []), h]);

    const out: Finding[] = [];
    const parsed = new Map<ScannedFile, Item[]>();
    // Repeats inside one file are the same whichever harness loads it: report them once, with the fix.
    for (const [f, hs] of harnessesOf) {
      const { firsts, repeats } = splitRepeats(itemsOf(f.text!, minChars));
      parsed.set(f, firsts);
      // shortcut: symlinked and global files get no auto-fix (the write would replace the link or leave the root); fix them by hand.
      const fix = f.scope === "project" && !f.isSymlink ? removalFix(f, repeats.map((r) => r.item)) : undefined;
      for (const { item, first } of repeats)
        out.push({
          ruleId: ID,
          severity: "warning",
          message: `${f.rel}:${item.start}: repeats line ${first.start}`,
          files: [f.rel],
          line: item.start,
          data: { instruction: preview(item.text), first: `${f.rel}:${first.start}`, sameFile: true, wastedTokens: countTokens(item.text), harness: hs.join(", ") },
          fix,
        });
    }

    // Repeats across files: the copy in the later file of the order above is the one reported.
    const across = new Map<string, Finding>();
    for (const [h, list] of loads) {
      const seen = new Map<string, { file: ScannedFile; item: Item }>();
      for (const f of list)
        for (const item of parsed.get(f)!) {
          const first = seen.get(item.key);
          if (!first) {
            seen.set(item.key, { file: f, item });
            continue;
          }
          const key = `${f.rel}:${item.start}`;
          const known = across.get(key);
          if (known) {
            known.data.harness = `${known.data.harness}, ${h}`;
            continue;
          }
          const at = `${first.file.rel}:${first.item.start}`;
          across.set(key, {
            ruleId: ID,
            severity: "warning",
            message: `${key}: repeats ${at}`,
            files: [f.rel, first.file.rel],
            line: item.start,
            data: { instruction: preview(item.text), first: at, sameFile: false, wastedTokens: countTokens(item.text), harness: h },
          });
        }
    }
    return [...out, ...across.values()];
  },
};
