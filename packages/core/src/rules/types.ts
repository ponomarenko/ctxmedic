import type { z } from "zod";
import type { Finding, HarnessProfile, ScannedFile } from "../schema.js";
import type { StartupLoad } from "../vitals.js";

export interface RuleContext {
  root: string;
  files: ScannedFile[];
  profiles: HarnessProfile[];
  startup: Record<string, StartupLoad>;
}

/** Describes a rule the way ESLint's `meta` does; `docs/rules/<id>.md` is the full page (ADR-020). */
export interface RuleMeta<O = Record<string, never>> {
  description: string;
  /** "problem": something is broken or leaks; "suggestion": it works but costs tokens or money. */
  type: "problem" | "suggestion";
  docs: string;
  /** True when some findings carry an auto-fix (`ctxmedic treat`). */
  fixable: boolean;
  /**
   * Security rule (ADR-035): a project's `ctxmedic.config.json`, `ignores` and disable comments cannot turn it off,
   * lower its severity or hide its findings. Only the user can, per run, with `--unlock` or `CTXMEDIC_UNLOCK`.
   */
  locked?: boolean;
  /** Options a config may pass; defaults make `{}` valid. */
  options?: z.ZodType<O>;
  /**
   * Card text for rules that ship outside ctxmedic (built-in cards live in the clinical catalogs).
   * Without it the card is built from `description` and `docs` (ADR-026).
   */
  card?: { name: string; prognosis(f: Finding): string; action(f: Finding): string };
}

export interface Rule<O = any> {
  id: Finding["ruleId"];
  meta: RuleMeta<O>;
  check(ctx: RuleContext, options: O): Finding[] | Promise<Finding[]>;
}

export const docsUrl = (id: Finding["ruleId"]) => `https://github.com/ponomarenko/ctxmedic/blob/main/docs/rules/${id}.md`;

export const BLOAT_TOKENS = 3_500;
export const DUPLICATE_SIMILARITY = 0.75;
