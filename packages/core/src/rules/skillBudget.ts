import { z } from "zod";
import { parseFrontmatter } from "../parse.js";
import type { Finding, ScannedFile } from "../schema.js";
import { countTokens } from "../tokens.js";
import { wordSimilarity } from "./duplicates.js";
import { docsUrl, type Rule } from "./types.js";

const ID = "WARN_SKILL_BUDGET";

const Options = z.object({
  /** Body tokens (without frontmatter) above which a skill should be split or summarized. */
  tokens: z.number().int().positive().default(5000),
  /** Description similarity (content words, Jaccard) above which two skills compete for the same requests. */
  similarity: z.number().gt(0).lt(1).default(0.35),
  /** Name + description tokens of all skills one harness loads; they sit in the context from session start. */
  descriptionTokens: z.number().int().positive().default(2000),
});

interface Skill {
  file: ScannedFile;
  name: string;
  description: string;
}

/**
 * Size and overlap of skills (ADR-031). ERR_INVALID_SKILL says whether a skill can load at all; this rule says
 * what it costs once it does, so the two keep separate levels and options.
 */
export const skillBudget: Rule<z.infer<typeof Options>> = {
  id: ID,
  meta: {
    description: "Keep skill bodies small and skill descriptions short and distinct",
    type: "suggestion",
    docs: docsUrl(ID),
    fixable: false,
    options: Options,
  },
  check: ({ files }, { tokens: limit, similarity: threshold, descriptionTokens }) => {
    const out: Finding[] = [];
    const skills: Skill[] = [];
    const seen = new Set<string>();
    const listed = new Map<string, { rel: string; tokens: number }[]>();
    for (const f of files) {
      if (f.role !== "skill" || !f.text || f.broken) continue;
      const real = f.realpath ?? f.path;
      if (seen.has(real)) continue; // a symlinked skill is one skill
      seen.add(real);
      const { data, body } = parseFrontmatter(f.text);
      const bodyTokens = countTokens(body);
      if (bodyTokens > limit)
        out.push({
          ruleId: ID,
          severity: "warning",
          message: `${f.rel}: skill body is ${bodyTokens.toLocaleString("en")} tokens (limit ${limit.toLocaleString("en")})`,
          files: [f.rel],
          data: { kind: "size", tokens: bodyTokens, threshold: limit },
        });
      const description = typeof data?.description === "string" ? data.description : "";
      // Same count as the startup load in vitals.ts.
      const listing = countTokens(`${data?.name ?? ""} ${data?.description ?? ""}`);
      for (const h of f.harnesses) listed.set(h, [...(listed.get(h) ?? []), { rel: f.rel, tokens: listing }]);
      // Skills without a usable description are ERR_INVALID_SKILL's to report.
      if (description) skills.push({ file: f, name: typeof data?.name === "string" ? data.name : f.rel, description });
    }

    for (const [harness, list] of listed) {
      const total = list.reduce((sum, s) => sum + s.tokens, 0);
      if (total <= descriptionTokens) continue;
      list.sort((a, b) => b.tokens - a.tokens);
      out.push({
        ruleId: ID,
        severity: "warning",
        message: `${harness}: ${list.length} skill descriptions take ${total.toLocaleString("en")} tokens at session start (limit ${descriptionTokens.toLocaleString("en")})`,
        files: list.map((s) => s.rel),
        data: { kind: "descriptions", harness, skills: list.length, tokens: total, threshold: descriptionTokens },
      });
    }

    for (let i = 0; i < skills.length; i++)
      for (let j = i + 1; j < skills.length; j++) {
        const a = skills[i]!;
        const b = skills[j]!;
        // Only skills one harness can load together compete.
        if (!a.file.harnesses.some((h) => b.file.harnesses.includes(h))) continue;
        const sim = wordSimilarity(a.description, b.description);
        if (sim <= threshold) continue;
        out.push({
          ruleId: ID,
          severity: "warning",
          message: `skills "${a.name}" and "${b.name}" have ${Math.round(sim * 100)}% alike descriptions`,
          files: [a.file.rel, b.file.rel],
          data: { kind: "overlap", similarity: sim, skills: `${a.name}, ${b.name}` },
        });
      }
    return out;
  },
};
