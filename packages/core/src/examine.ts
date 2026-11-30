import path from "node:path";
import { tokenBudget } from "./budget.js";
import { applyConfig, ConfigError, levelOf, loadConfig, lockedNow, optionsOf, type CtxmedicConfig } from "./config.js";
import { LOCKED_RULES, rules, runRules, type Rule } from "./rules/index.js";
import { scan, type ScanOptions } from "./scan.js";
import { PatientVitals, type Finding, type HarnessProfile, type ScannedFile } from "./schema.js";
import { detectedHarnesses, startupLoad, type StartupLoad } from "./vitals.js";

export interface Examination {
  vitals: PatientVitals;
  files: ScannedFile[];
  startup: Record<string, StartupLoad>;
  findings: Finding[];
  /** `ctxmedic.config.json`, already applied to `findings`; pass it on to `analyze`. */
  config: CtxmedicConfig;
}

/** Scan + rules: everything about the config, nothing about logs. */
export interface ExamineOptions extends ScanOptions {
  /** Rules from outside ctxmedic (namespaced ids, ADR-026); they run after the built-in ones. */
  extraRules?: Rule[];
  /** Locked rules the user unlocked for this run (`--unlock`, `CTXMEDIC_UNLOCK`; ADR-035). */
  unlock?: string[];
}

/** Token budget of every readable instruction, rule and skill file; one entry per real file, largest first. */
function budgets(files: ScannedFile[]) {
  const seen = new Set<string>();
  return files
    .filter((f) => f.text && !f.broken && ["instructions", "rules", "skill"].includes(f.role))
    .sort((a, b) => Number(a.isSymlink) - Number(b.isSymlink)) // name a file by its real path, not a link to it
    .filter((f) => !seen.has(f.realpath ?? f.path) && seen.add(f.realpath ?? f.path))
    .map((f) => ({ rel: f.rel, ...tokenBudget(f.text!, f.tokens) }))
    .sort((a, b) => b.tokens - a.tokens || a.rel.localeCompare(b.rel));
}

export async function examine(root: string, profiles: HarnessProfile[], opts: ExamineOptions = {}): Promise<Examination> {
  root = path.resolve(root);
  const extraRules = opts.extraRules ?? [];
  const config = loadConfig(root, extraRules);
  const files = await scan(root, profiles, opts);
  const startup = startupLoad(files, profiles);
  const entries = Object.entries(config.rules);
  for (const id of opts.unlock ?? []) if (!LOCKED_RULES.has(id)) throw new ConfigError(`--unlock ${id}: not a locked rule (locked: ${[...LOCKED_RULES].join(", ")})`);
  const unlocked = new Set(opts.unlock ?? []);
  const locked = lockedNow(unlocked);
  // A locked rule always runs, whatever the project config says.
  const off = new Set(entries.filter(([id, e]) => levelOf(e) === "off" && !locked.has(id)).map(([id]) => id));
  const options = Object.fromEntries(entries.map(([id, e]) => [id, optionsOf(e)]));
  // Unused disable comments are judged here: FIN_* log findings never point at Markdown files.
  const findings = applyConfig(await runRules({ root, files, profiles, startup }, [...rules, ...extraRules], options, off), files, config, { reportUnused: true, reportLocked: true, unlocked });
  const vitals = PatientVitals.parse({
    root,
    scannedAt: new Date().toISOString(),
    filesScanned: files.length,
    harnesses: detectedHarnesses(files),
    startupTokens: Object.fromEntries(Object.entries(startup).map(([k, v]) => [k, v.tokens])),
    tokenBudget: budgets(files),
  });
  return { vitals, files, startup, findings, config };
}
