/**
 * The programmatic API of the `ctxmedic` package (#87, ADR-055): `import { checkup, examine } from "ctxmedic"`.
 * Internal packages are bundled; this module is the only public surface besides the CLI and `schema.json`.
 * Results are parsed with the exported Zod schemas, so they match what `checkup --json` prints.
 */
import path from "node:path";
import { checkup as runCheckup, ClinicalReport, resolveLang, unlockedRules, VERSION, type Lang } from "@ctxmedic/clinical";
import { ConfigError, examine as runExamine, ExaminationResult, Finding, FixRefusedError, PatientVitals } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";

export { ClinicalReport, ConfigError, ExaminationResult, Finding, FixRefusedError, PatientVitals, VERSION };
export type { Lang };

/** Options shared by `checkup` and `examine`. */
export interface ExamineOptions {
  /** Project folder to examine. Default: the current directory. */
  root?: string;
  /** Also scan global configs in the home directory (`~/.claude`, `~/.codex`, ...). Default true, like the CLI. */
  global?: boolean;
  /** Locked security rules the project config may weaken for this run (`--unlock`). `CTXMEDIC_UNLOCK` adds to it. */
  unlock?: string[];
}

export interface CheckupOptions extends ExamineOptions {
  /** Language of the diagnosis texts. Default: `CTXMEDIC_LANG`, else `en`. */
  lang?: Lang;
  /** Analyze local session logs for cost findings. Default true, like the CLI. */
  finops?: boolean;
  /** Days of session logs to analyze. Default 30. */
  days?: number;
  /** Load the plugins listed in `ctxmedic.config.json`; their code runs in your process. Default false. */
  plugins?: boolean;
  /** Save the visit to the history in `~/.ctxmedic` (trends, `previous`). Default false, unlike the CLI. */
  record?: boolean;
}

const rootOf = (o: ExamineOptions) => path.resolve(o.root ?? ".");

function days(n: number | undefined): number {
  if (n === undefined) return 30;
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`days must be a positive integer, got ${n}`);
  return n;
}

/**
 * The full checkup: config rules, session-log cost detectors, diagnoses, prescriptions and the Health Score. The
 * same report as `ctxmedic checkup --json`. Throws `ConfigError` for an invalid `ctxmedic.config.json`.
 */
export async function checkup(opts: CheckupOptions = {}): Promise<ClinicalReport> {
  const report = await runCheckup({
    root: rootOf(opts),
    lang: resolveLang(opts.lang),
    days: days(opts.days),
    finops: opts.finops,
    global: opts.global,
    plugins: opts.plugins ?? false,
    unlock: opts.unlock ?? [],
    record: opts.record ?? false,
  });
  return ClinicalReport.parse(report);
}

/** The config scan alone: rules over instruction files, no session logs, no diagnoses, nothing written. */
export async function examine(opts: ExamineOptions = {}): Promise<ExaminationResult> {
  const unlock = unlockedRules(opts.unlock).map((u) => u.rule); // CTXMEDIC_UNLOCK applies here too, as in checkup
  const ex = await runExamine(rootOf(opts), harnesses, { global: opts.global, unlock });
  return ExaminationResult.parse({ patient: ex.vitals, findings: ex.findings });
}
