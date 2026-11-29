import fs from "node:fs";
import path from "node:path";
import picomatch from "picomatch";
import { z } from "zod";
import { segment } from "../instructions.js";
import type { Finding, HarnessProfile, ScannedFile } from "../schema.js";
import { redactSecrets } from "../secrets.js";
import { countTokens } from "../tokens.js";
import { docsUrl, type Rule } from "./types.js";

const ID = "INFO_PATH_SCOPED_INSTRUCTION";

const Options = z.object({
  /** Only report a line or section that costs at least this many tokens. */
  minTokens: z.number().int().nonnegative().default(0),
  /** Folders (globs) never suggested for scoping, e.g. the one source folder everything lives in. */
  ignore: z.array(z.string()).default([]),
});

// A scope phrase opens the instruction: "In `packages/ui`, …", "When working in apps/web: …", "Files under src/legacy …".
const PREPOSITIONS = new Set(["in", "inside", "under", "within", "for"]);
const LEAD = new Set(["when", "while", "working", "editing", "changing", "writing", "touching", "on", "code", "files", "all", "any"]);
const MIN_REST_WORDS = 2;

/**
 * A token written as a path, Markdown and punctuation stripped: "`packages/ui/`," -> "packages/ui". Only tokens
 * with a slash or in backticks count, so "## Docs" or "in tests" never match a folder by accident.
 */
function cleanPath(token: string): string {
  if (!token.includes("/") && !token.includes("`")) return "";
  let t = token;
  for (const ch of ["`", "*", "_", '"', "'"]) t = t.split(ch).join("");
  let end = t.length;
  while (end > 0 && ",:;.)/".includes(t[end - 1]!)) end--;
  let start = 0;
  while (start < end && "(./".includes(t[start]!)) start++;
  return t.slice(start, end);
}

/** The folder an instruction is scoped to by its opening words, if that folder exists. */
export function scopeOf(text: string, isDir: (rel: string) => boolean): string | undefined {
  const words = text.trim().split(/\s+/);
  for (let i = 0; i < Math.min(words.length - 1, 4); i++) {
    const w = words[i]!.toLowerCase().replace(/[^a-z]/g, "");
    if (PREPOSITIONS.has(w)) {
      const dir = cleanPath(words[i + 1]!);
      const rest = words.length - (i + 2);
      if (!dir || dir.includes("*") || dir.includes("..") || rest < MIN_REST_WORDS) return undefined;
      return isDir(dir) ? dir : undefined;
    }
    if (!LEAD.has(w)) return undefined; // "Tests live in tests/" describes the layout; it is not a scope
  }
  return undefined;
}

/** The scoped file each harness would use for `dir`, from its profile. */
export function scopedTargets(dir: string, harnessIds: string[], profiles: HarnessProfile[]): { harness: string; file: string; frontmatter?: string }[] {
  const name = dir.split(/[^A-Za-z0-9]+/).filter(Boolean).join("-") || "scoped";
  const fill = (s: string) => s.split("{dir}").join(dir).split("{name}").join(name);
  return profiles
    .filter((p) => harnessIds.includes(p.id) && p.scopedRules)
    .map((p) => ({ harness: p.id, file: fill(p.scopedRules!.file), frontmatter: p.scopedRules!.frontmatter ? fill(p.scopedRules!.frontmatter) : undefined }));
}

const PREVIEW = 80;
const preview = (text: string) => {
  const safe = redactSecrets(text);
  return safe.length > PREVIEW ? `${safe.slice(0, PREVIEW - 1)}…` : safe;
};

/** Root-level instruction files: they load in every session, wherever the agent works. */
const isRootInstructions = (f: ScannedFile) => f.scope === "project" && f.role === "instructions" && !!f.text && !f.broken && !f.rel.replace(/^\.(claude|github)\//, "").includes("/");

export const pathScopedInstruction: Rule<z.infer<typeof Options>> = {
  id: ID,
  meta: {
    description: "Move instructions for one folder into that harness's folder-scoped rules",
    type: "suggestion",
    docs: docsUrl(ID),
    fixable: false,
    options: Options,
  },
  check: ({ root, files, profiles }, { minTokens, ignore }) => {
    const ignored = ignore.length ? picomatch(ignore, { dot: true }) : () => false;
    const isDir = (rel: string) => {
      if (ignored(rel) || ignored(`${rel}/`)) return false;
      try {
        return fs.statSync(path.join(root, rel)).isDirectory() && path.resolve(root, rel) !== path.resolve(root);
      } catch {
        return false;
      }
    };
    const out: Finding[] = [];
    for (const f of files.filter(isRootInstructions)) {
      const { lines, items } = segment(f.text!);
      const report = (line: number, dir: string, text: string, kind: "line" | "section", count: number) => {
        const tokens = countTokens(text);
        if (tokens < minTokens) return;
        const targets = scopedTargets(dir, f.harnesses, profiles);
        out.push({
          ruleId: ID,
          severity: "info",
          message: `${f.rel}:${line}: ${kind === "section" ? `section of ${count} lines` : `"${preview(text)}"`} applies only to ${dir}/ but loads in every session`,
          files: [f.rel],
          line,
          data: {
            kind,
            folder: dir,
            tokens,
            targets: targets.map((t) => `${t.harness}: ${t.file}${t.frontmatter ? ` (${t.frontmatter.replace(/\n/g, ", ")})` : ""}`).join("; "),
          },
        });
      };

      // A heading that is a folder scopes the whole section under it ("## packages/ui").
      const covered = new Set<number>();
      lines.forEach((l, i) => {
        if (l.kind !== "heading") return;
        const title = l.section.at(-1) ?? "";
        const dir = cleanPath(title.split(/\s+/)[0] ?? "");
        if (!dir || !isDir(dir)) return;
        const depth = l.section.length;
        const body: string[] = [];
        for (const next of lines.slice(i + 1)) {
          if (next.kind === "heading" && next.section.length <= depth) break;
          covered.add(next.line);
          if (next.kind !== "blank") body.push(next.raw);
        }
        if (body.length) report(l.line, dir, [l.raw, ...body].join("\n"), "section", body.length);
      });

      for (const item of items) {
        if (covered.has(item.start)) continue;
        const dir = scopeOf(item.text, isDir);
        if (dir) report(item.start, dir, item.text, "line", 1);
      }
    }
    return out.sort((a, b) => a.line! - b.line!);
  },
};
