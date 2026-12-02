import { Finding } from "../schema.js";
import { bloatIgnore } from "./bloatIgnore.js";
import { brokenLink } from "./brokenLink.js";
import { contextBloat } from "./contextBloat.js";
import { duplicates } from "./duplicates.js";
import { secretLeak } from "./secretLeak.js";
import { skillBudget } from "./skillBudget.js";
import { skillStructure } from "./skillStructure.js";
import { skills } from "./skills.js";
import { noEffectInstruction } from "./noEffectInstruction.js";
import { offStackInstruction } from "./offStackInstruction.js";
import { pathScopedInstruction } from "./pathScopedInstruction.js";
import { repeatedInstruction } from "./repeatedInstruction.js";
import { staleReference } from "./staleReference.js";
import { syntax } from "./syntax.js";
import { toolchainOverlap } from "./toolchainOverlap.js";
import { finopsMeta } from "./finopsMeta.js";
import { docsUrl, type Rule, type RuleContext, type RuleMeta } from "./types.js";

export * from "./types.js";
export * from "./finopsMeta.js";
export { similarity, wordSimilarity } from "./duplicates.js";
export { toolchainClaims, type Claim } from "./toolchainOverlap.js";
export { STACK_TECHNOLOGIES, stackMentions } from "./offStackInstruction.js";
export { scopeOf, scopedTargets } from "./pathScopedInstruction.js";
export { staleReferences } from "./staleReference.js";
export { NO_EFFECT_ADJECTIVES, NO_EFFECT_PHRASES, noEffectPhrase } from "./noEffectInstruction.js";

export const rules: Rule[] = [brokenLink, contextBloat, duplicates, skills, secretLeak, syntax, bloatIgnore, staleReference, repeatedInstruction, noEffectInstruction, skillBudget, skillStructure, toolchainOverlap, offStackInstruction, pathScopedInstruction];

/** Reported by `applyConfig`, not by a check of its own, so it has meta but no `Rule` object. */
export const unusedDisableMeta: RuleMeta = {
  description: "Remove ctxmedic-disable comments that silence nothing",
  type: "suggestion",
  docs: docsUrl("INFO_UNUSED_DISABLE"),
  fixable: false,
};

/** Reported by `applyConfig` when a project setting tries to weaken a locked rule; locked itself. */
export const lockedSettingMeta: RuleMeta = {
  description: "Project config cannot turn off or hide security rules",
  type: "problem",
  docs: docsUrl("WARN_LOCKED_SETTING"),
  fixable: false,
  locked: true,
};

/** Built-in rules a project config cannot weaken (ADR-035). Rules from plugins cannot lock themselves. */
export const LOCKED_RULES: ReadonlySet<string> = new Set([...rules.filter((r) => r.meta.locked).map((r) => r.id), "WARN_LOCKED_SETTING"]);

/** Every configurable rule id (built-in, plus `extraRules` from outside) with its meta and what it reads. */
export const allRuleMeta = (extraRules: Rule[] = []): [Finding["ruleId"], RuleMeta<any>, "config" | "session-logs"][] => [
  ...[...rules, ...extraRules].map((r) => [r.id, r.meta, "config"] as [Finding["ruleId"], RuleMeta<any>, "config"]),
  ["INFO_UNUSED_DISABLE", unusedDisableMeta, "config"],
  ["WARN_LOCKED_SETTING", lockedSettingMeta, "config"],
  ...Object.entries(finopsMeta).map(([id, meta]) => [id, meta, "session-logs"] as [Finding["ruleId"], RuleMeta<any>, "session-logs"]),
];

/** Runs every rule except the ones a config turns off. `options` holds raw per-rule options; each rule parses its own. */
export async function runRules(
  ctx: RuleContext,
  list: Rule[] = rules,
  options: Partial<Record<Finding["ruleId"], Record<string, unknown>>> = {},
  off: ReadonlySet<string> = new Set(),
): Promise<Finding[]> {
  const out: Finding[] = [];
  for (const r of list) {
    if (off.has(r.id)) continue;
    const opts = r.meta.options ? r.meta.options.parse(options[r.id] ?? {}) : {};
    for (const f of await r.check(ctx, opts)) out.push(Finding.parse(f));
  }
  return out;
}
