import { detectors, type Detector } from "./detectors.js";
import type { SessionStats } from "./parsers.js";

/**
 * Detector accuracy on a corpus of session logs (#78, ADR-048): for each FIN_* detector, how many sessions it fires
 * on and what it estimates they would save, at the default options and at half and double each numeric option.
 * Aggregates only: no paths, commands, URLs or finding messages leave this function.
 */
export interface CorpusRun {
  /** Sessions the detector fires on when run on each session alone. */
  hits: number;
  hitRate: number;
  /** Estimated savings over the whole corpus, per 30 days. */
  monthlyUsd: number;
}

export interface CorpusRow extends CorpusRun {
  id: string;
  /** Detectors that need the project's config files (MCP servers, skills) cannot run on logs alone. */
  needsFiles: boolean;
  /** Detectors that compare sessions (one model across tasks, one skill against the others): one session never hits. */
  crossSession: boolean;
  sweep: ({ option: string; value: number } & CorpusRun)[];
}

export interface CorpusReport {
  sessions: number;
  byHarness: Record<string, number>;
  from?: string;
  to?: string;
  /** Days between the first and last session; savings are scaled from it to 30 days. */
  days: number;
  monthlyRunRateUsd: number;
  rows: CorpusRow[];
}

/** Detectors that only report against config files: on logs alone they never fire. */
const NEEDS_FILES = new Set(["FIN_UNUSED_MCP", "FIN_UNUSED_SKILL"]);
const CROSS_SESSION = new Set(["FIN_MODEL_OVERKILL", "FIN_COSTLY_SKILL"]);

function run(d: Detector, sessions: SessionStats[], days: number, options: object): CorpusRun {
  const check = (s: SessionStats[]) => d.check({ sessions: s, days, files: [], root: "/" }, options as never);
  const hits = sessions.filter((s) => check([s]).length).length;
  return {
    hits,
    hitRate: sessions.length ? hits / sessions.length : 0,
    monthlyUsd: check(sessions).reduce((n, f) => n + (f.monthlySavingsUsd ?? 0), 0),
  };
}

export function corpusReport(sessions: SessionStats[]): CorpusReport {
  const starts = sessions.map((s) => s.start).filter(Boolean).sort() as string[];
  const ends = sessions.map((s) => s.end).filter(Boolean).sort() as string[];
  const from = starts[0];
  const to = ends.at(-1);
  const days = from && to ? Math.max(1, (Date.parse(to) - Date.parse(from)) / 86_400_000) : 30;
  const byHarness: Record<string, number> = {};
  let cost = 0;
  for (const s of sessions) {
    byHarness[s.harness] = (byHarness[s.harness] ?? 0) + 1;
    for (const u of Object.values(s.models)) cost += u.costUsd;
  }
  const rows = detectors.map((d) => {
    const defaults = d.meta.options!.parse({}) as Record<string, unknown>;
    const sweep: CorpusRow["sweep"] = [];
    for (const [option, v] of Object.entries(defaults)) {
      if (typeof v !== "number") continue;
      for (const value of [v / 2, v * 2].map((x) => (Number.isInteger(v) ? Math.round(x) : x))) {
        const parsed = d.meta.options!.safeParse({ ...defaults, [option]: value });
        if (parsed.success) sweep.push({ option, value, ...run(d, sessions, days, parsed.data as object) });
      }
    }
    return { id: d.id, needsFiles: NEEDS_FILES.has(d.id), crossSession: CROSS_SESSION.has(d.id), ...run(d, sessions, days, defaults), sweep };
  });
  return { sessions: sessions.length, byHarness, from, to, days, monthlyRunRateUsd: (cost * 30) / days, rows };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (x: number) => `$${x.toFixed(2)}`;

/** The report as Markdown tables, ready for `docs/finops-corpus.md`. */
export function corpusMarkdown(r: CorpusReport): string {
  const harnesses = Object.entries(r.byHarness).map(([h, n]) => `${h} ${n}`).join(", ");
  const lines = [
    `Corpus: ${r.sessions} sessions (${harnesses || "none"}), ${r.from?.slice(0, 10) ?? "?"} to ${r.to?.slice(0, 10) ?? "?"} (${Math.round(r.days)} days). Run rate ${usd(r.monthlyRunRateUsd)}/month.`,
    "",
    "| Rule | Sessions hit | Hit rate | Est. savings / month | Share of run rate |",
    "|---|---|---|---|---|",
    ...r.rows.map((x) =>
      x.needsFiles
        ? `| \`${x.id}\` | n/a | n/a | n/a | needs config files |`
        : `| \`${x.id}\` | ${x.crossSession ? "corpus only" : x.hits} | ${x.crossSession ? "n/a" : pct(x.hitRate)} | ${usd(x.monthlyUsd)} | ${r.monthlyRunRateUsd ? pct(x.monthlyUsd / r.monthlyRunRateUsd) : "n/a"} |`,
    ),
    "",
    "Threshold sweep (each numeric option at half and double its default, the others at default):",
    "",
    "| Rule | Option | Value | Sessions hit | Hit rate | Est. savings / month |",
    "|---|---|---|---|---|---|",
    ...r.rows
      .filter((x) => !x.needsFiles)
      .flatMap((x) => x.sweep.map((s) => `| \`${x.id}\` | \`${s.option}\` | ${s.value} | ${x.crossSession ? "corpus only" : s.hits} | ${x.crossSession ? "n/a" : pct(s.hitRate)} | ${usd(s.monthlyUsd)} |`)),
  ];
  return `${lines.join("\n")}\n`;
}
