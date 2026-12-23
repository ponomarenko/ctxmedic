import pc from "picocolors";
import { DEFAULT_SCAN, messages, t, type ClinicalDiagnosis, type ClinicalReport, type ConsultAdvice, type Lang, type Visit } from "@ctxmedic/clinical";
import type { Capabilities, FileBudget, FinOpsReport, RuleInfo, SectionType } from "@ctxmedic/core";

const COLOR = { resuscitation: pc.red, therapy: pc.yellow, preventive: pc.green } as const;
const usd = (n: number) => `$${n.toFixed(2)}`;

function wrap(text: string, width: number, indent: string): string {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > width) lines.push(line.trim()), (line = "");
    line += " " + w;
  }
  if (line.trim()) lines.push(line.trim());
  return lines.join("\n" + indent);
}

const scoreColor = (score: number) => (score >= 90 ? "green" : score >= 70 ? "yellow" : "red");

/** Markdown for a README badge. The score is part of the image URL; ctxmedic itself opens no connection. */
export const badge = (score: number) =>
  `[![ctxmedic health](https://img.shields.io/badge/ctxmedic%20health-${score}%2F100-${scoreColor(score).replace(/^green$/, "brightgreen")})](https://github.com/ponomarenko/ctxmedic)`;

function bar(score: number): string {
  const full = Math.round(score / 5);
  const color = pc[scoreColor(score)];
  return color("█".repeat(full)) + pc.dim("░".repeat(20 - full));
}

export function card(d: ClinicalDiagnosis, lang: Lang): string {
  const tx = t(lang);
  const c = COLOR[d.triage];
  const side = c("│");
  const w = Math.min(process.stdout.columns ?? 100, 110) - 16;
  const label = (s: string) => pc.dim(s.padEnd(11));
  const out = [
    c("╭─ ") + c(pc.bold(`${tx.triage[d.triage]} · ${d.rx.id}`)) + "  " + pc.bold(d.diagnosis) + pc.dim(` [${d.code}]`),
    `${side} ${wrap(d.summary, w + 11, `${side} `)}`,
  ];
  d.vitals.forEach((v, i) => out.push(`${side} ${label(i === 0 ? tx.labs.split(" ")[0]! : "")}${pc.cyan(v.label)}: ${wrap(v.value, w - v.label.length, `${side} ${" ".repeat(11)}`)}`));
  out.push(`${side} ${label(tx.prognosis)}${wrap(d.prognosis, w, `${side} ${" ".repeat(11)}`)}`);
  const gains = [d.rx.healthGain ? `+${d.rx.healthGain} health` : "", d.rx.monthlySavingsUsd ? `${usd(d.rx.monthlySavingsUsd)}${tx.perMonth}` : ""].filter(Boolean);
  const indent = `${side} ${" ".repeat(11)}`;
  let rx = wrap(d.rx.action, w, indent);
  if (gains.length) {
    // The note follows the action when it fits on the last line, else it gets a line of its own.
    const note = `${pc.dim("(")}${gains.map((g) => pc.green(g)).join(", ")}${pc.dim(")")}`;
    const last = rx.length - (rx.lastIndexOf("\n") + 1 + (rx.includes("\n") ? indent.length : 0));
    rx += last + 2 + `(${gains.join(", ")})`.length <= w ? `  ${note}` : `\n${indent}${note}`;
  }
  out.push(`${side} ${label("Rx")}${rx}`);
  out.push(`${side} ${" ".repeat(11)}${d.rx.command ? pc.bold(pc.magenta(`→ ${d.rx.command}`)) : pc.dim(tx.manual)}`);
  out.push(c("╰─"));
  return out.join("\n");
}

export function finopsSummary(f: FinOpsReport, lang: Lang): string {
  const tx = t(lang);
  if (!f.sessions) return pc.dim(tx.noLogs);
  const top = f.byModel.slice(0, 4).map((m) => `${m.model} ${m.estimated ? "≈" : ""}${usd(m.costUsd)}`).join(pc.dim(" · "));
  const estimated = f.byModel.some((m) => m.estimated);
  return [
    `${pc.bold("FinOps")} ${pc.dim(`(${f.periodDays}d, ${f.sessions} sessions, ${f.steps.toLocaleString("en")} requests, prices as of ${f.pricingAsOf})`)}`,
    `  ${tx.spend}: ${pc.bold(usd(f.costUsd))}  ·  ${tx.runRate} ${usd(f.monthlyRunRateUsd)}${tx.perMonth}  ·  cache hit ${f.cacheHitRatio === null ? "n/a" : `${Math.round(f.cacheHitRatio * 100)}%`}`,
    top ? `  ${top}` : "",
    estimated ? pc.dim(`  ${tx.estimatedPrice}`) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Which plugins ran, or which were skipped because the run did not pass --plugins (ADR-027). */
function plugins(r: ClinicalReport): string[] {
  const tx = t(r.lang);
  const loaded = r.plugins.filter((p) => p.loaded).map((p) => `${p.name}${p.version ? `@${p.version}` : ""}`);
  const skipped = r.plugins.filter((p) => !p.loaded).map((p) => p.name);
  return [loaded.length ? pc.dim(`   ${tx.pluginsLoaded(loaded.join(", "))}`) : "", skipped.length ? pc.yellow(`   ${tx.pluginsSkipped(skipped.join(", "))}`) : ""].filter(Boolean);
}

export function header(r: ClinicalReport): string {
  const tx = t(r.lang);
  const delta = r.previous ? r.healthScore - r.previous.healthScore : null;
  const trend = delta === null ? "" : pc.dim(`  (${tx.since(delta)})`);
  return [
    "",
    pc.bold(`🩺 ctxmedic ${r.version}`) + pc.dim(` · ${r.patient.root}`),
    pc.dim(`   ${r.patient.filesScanned} files · ${r.patient.harnesses.join(", ") || "no AI harness detected"}`),
    "",
    `   ${tx.health}: ${bar(r.healthScore)} ${pc.bold(String(r.healthScore))}/100${trend}`,
    `   ${pc.italic(r.opinion)}`,
    ...plugins(r),
    ...(r.unlocked.length ? [pc.yellow(`   ⚠ ${tx.unlocked(r.unlocked.map((u) => `${u.rule} (${u.via})`).join(", "))}`)] : []),
    `   ${tx.triage.resuscitation} ${r.counts.resuscitation}   ${tx.triage.therapy} ${r.counts.therapy}   ${tx.triage.preventive} ${r.counts.preventive}` +
      (r.potentialMonthlySavingsUsd ? `   ·   ${tx.savings}: ${pc.green(pc.bold(usd(r.potentialMonthlySavingsUsd) + tx.perMonth))}` : ""),
    "",
  ].join("\n");
}

export function report(r: ClinicalReport): string {
  return [header(r), ...r.diagnoses.map((d) => card(d, r.lang) + "\n"), r.finops ? finopsSummary(r.finops, r.lang) : ""].join("\n");
}

/** CLI flags of a non-default scan, so groups that are not comparable are told apart. */
const scanFlagList = ({ scan: s }: Visit) =>
  [!s.global && "--no-global", !s.finops && "--no-finops", s.finops && s.days !== DEFAULT_SCAN.days && `--days ${s.days}`, s.config && `config ${s.config}`].filter(Boolean) as string[];

export interface HistoryOptions {
  lang: Lang;
  /** Block characters and emoji; false prints ASCII (`--ascii`, or a terminal that cannot show them). */
  unicode: boolean;
  color: boolean;
  /** One line per visit (the pre-#85 view) instead of trends. */
  list?: boolean;
}

/** Whether the terminal can show block characters and emoji: not the Linux console, not a C locale, not legacy Windows. */
export function supportsUnicode(env: NodeJS.ProcessEnv = process.env, platform = process.platform): boolean {
  if (env.CTXMEDIC_ASCII === "1" || env.TERM === "linux") return false;
  if (/^(C|POSIX)$/.test(env.LC_ALL || env.LC_CTYPE || env.LANG || "")) return false;
  return platform !== "win32" || Boolean(env.WT_SESSION || env.TERM_PROGRAM || env.TERMINAL_EMULATOR);
}

const SPARK = { unicode: "▁▂▃▄▅▆▇█", ascii: "_.-:=+*#" };
const SPARK_WIDTH = 30;

/** One character per value; `lo`/`hi` fix the scale (a score is 0-100), else the series sets it. */
export function sparkline(values: number[], unicode: boolean, lo?: number, hi?: number): string {
  const chars = unicode ? SPARK.unicode : SPARK.ascii;
  const min = lo ?? Math.min(...values);
  const max = hi ?? Math.max(...values);
  const top = chars.length - 1;
  return values.map((v) => chars[max === min ? Math.ceil(top / 2) : Math.round(((Math.min(max, Math.max(min, v)) - min) / (max - min)) * top)]).join("");
}

/** Visits grouped by project and scan settings (ADR-017: only those are comparable), newest group first. */
function trends(visits: Visit[]): Visit[][] {
  const groups = new Map<string, Visit[]>();
  for (const v of visits) {
    const s = v.scan;
    const key = [v.root, s.global, s.finops, s.finops ? s.days : "", s.config].join("\0");
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  return [...groups.values()].sort((a, b) => b.at(-1)!.at.localeCompare(a.at(-1)!.at));
}

export function history(visits: Visit[], o: HistoryOptions): string {
  const c = pc.createColors(o.color);
  const m = messages(o.lang).cli.history;
  if (!visits.length) return c.dim(m.none);
  const arrow = o.unicode ? "→" : "->";
  const counts = (v: Visit) =>
    o.unicode
      ? `🔴${v.counts.resuscitation} 🟡${v.counts.therapy} 🟢${v.counts.preventive}`
      : `${m.severity.resuscitation} ${v.counts.resuscitation}  ${m.severity.therapy} ${v.counts.therapy}  ${m.severity.preventive} ${v.counts.preventive}`;
  const scoreColor = (n: number) => (n >= 90 ? c.green : n >= 70 ? c.yellow : c.red);
  const flags = (v: Visit) => {
    const f = scanFlagList(v);
    return f.length ? c.yellow(f.join(" ")) : c.dim(m.defaultScan);
  };
  const signed = (n: number, fmt: (x: number) => string) => `${n > 0 ? "+" : n < 0 ? "-" : "±"}${fmt(Math.abs(n))}`;

  if (o.list)
    return visits
      .slice(-20)
      .map((v) => `${v.at.slice(0, 16).replace("T", " ")}  ${scoreColor(v.healthScore)(String(v.healthScore).padStart(3))}  ${counts(v)}  ${c.dim(v.root)}  ${flags(v)}`)
      .join("\n");

  const label = (s: string) => `  ${s.padEnd(7)}`;
  const groups = trends(visits);
  // Sparklines line up across projects, no wider than the longest one needs.
  const width = Math.min(SPARK_WIDTH, Math.max(...groups.map((g) => g.length)));
  return groups
    .map((g) => {
      const shown = g.slice(-SPARK_WIDTH);
      const first = shown[0]!;
      const last = shown.at(-1)!;
      const out = [`${c.bold(last.root)}  ${flags(last)}`];
      const dScore = last.healthScore - first.healthScore;
      out.push(
        label(m.score) +
          scoreColor(last.healthScore)(sparkline(shown.map((v) => v.healthScore), o.unicode, 0, 100).padEnd(width)) +
          `  ${first.healthScore} ${arrow} ${c.bold(String(last.healthScore))}` +
          (shown.length > 1 ? ` (${(dScore > 0 ? c.green : dScore < 0 ? c.red : c.dim)(signed(dScore, String))})` : ""),
      );
      const spend = shown.filter((v) => v.monthlySpendUsd !== undefined);
      if (spend.length) {
        const a = spend[0]!.monthlySpendUsd!;
        const b = spend.at(-1)!.monthlySpendUsd!;
        out.push(
          label(m.cost) +
            sparkline(spend.map((v) => v.monthlySpendUsd!), o.unicode).padEnd(width) +
            `  ${usd(a)} ${arrow} ${c.bold(usd(b))}/mo` +
            (spend.length > 1 ? ` (${(b < a ? c.green : b > a ? c.red : c.dim)(signed(b - a, usd))})` : ""),
        );
      } else out.push(label(m.cost) + c.dim(m.noCost));
      out.push(
        label(m.latest) +
          counts(last) +
          (last.potentialMonthlySavingsUsd ? `   ${c.green(m.saves(usd(last.potentialMonthlySavingsUsd)))}` : "") +
          c.dim(`   ${m.visits(g.length, first.at.slice(0, 10), last.at.slice(0, 10))}`),
      );
      return out.join("\n");
    })
    .join("\n\n");
}

/** `ctxmedic rules`: one line per rule; rules turned off are dimmed. */
export function rules(list: RuleInfo[], lang: Lang, configFile: string): string {
  const m = messages(lang).cli;
  const c = m.rulesColumns;
  const w = Math.max(c.rule.length, ...list.map((r) => r.id.length)) + 2;
  const row = (a: string, b: string, d: string, e: string, f: string) => `${a.padEnd(w)}${b.padEnd(10)}${d.padEnd(12)}${e.padEnd(5)}${f}`.trimEnd();
  const lines = list.map((r) => {
    const changed = Object.entries(r.changed).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(" ");
    const line = row(r.id, r.level, r.type, r.fixable ? "✔" : "", changed);
    return r.level === "off" ? pc.dim(line) : line;
  });
  return [pc.bold(row(c.rule, c.level, c.type, c.fix, c.changed)), ...lines, "", pc.dim(m.rulesHint(configFile))].join("\n");
}

/** `ctxmedic capabilities`: each capability with what turns it on and where its limits are enforced. */
export function capabilities(c: Capabilities, lang: Lang): string {
  const m = messages(lang).cli.capabilities;
  const out = [pc.bold(m.title), pc.green(m.telemetry)];
  for (const x of c.capabilities) {
    const text = m.items[x.id];
    out.push("", `${pc.bold(text.title)}  ${pc.dim(`[${m.kinds[x.kind]} · ${x.optIn ? m.optIn : m.always}]`)}`, `  ${wrap(text.does, 96, "  ")}`);
    out.push(pc.dim(`  ${m.settings}: ${x.settings.join(", ")}`), pc.dim(`  ${m.enforcedBy}: ${x.enforcedBy.join(", ")}`));
  }
  return out.join("\n");
}

/** The `## Why` and `## Example(s)` sections of a rule's docs page, without code fences. */
export function ruleDocSections(markdown: string): { why?: string; example?: string } {
  const sections = new Map<string, string>();
  for (const part of markdown.split(/^## /m).slice(1)) {
    const nl = part.indexOf("\n");
    sections.set(part.slice(0, nl).trim().toLowerCase(), part.slice(nl + 1).replace(/^```.*$\n?/gm, "").trim());
  }
  return { why: sections.get("why"), example: sections.get("example") ?? sections.get("examples") };
}

/** `ctxmedic explain <RULE>`: the card name, the rule's meta and effective options, and its docs page's why and example. */
export function explain(r: RuleInfo, lang: Lang, defaults: Record<string, unknown>, doc?: string): string {
  const m = messages(lang).cli.explain;
  const name = (messages(lang).cards as Record<string, { name: string } | undefined>)[r.id]?.name;
  const { why, example } = doc ? ruleDocSections(doc) : {};
  const facts = [
    `${m.level}: ${r.level}`,
    `${m.type}: ${r.type}`,
    `${m.fix}: ${r.fixable ? m.yes : m.no}`,
    `${m.source}: ${m.sources[r.source]}`,
  ].join("   ");
  const opts = Object.entries(r.options);
  const w = Math.max(0, ...opts.map(([k]) => k.length)) + 2;
  const out = [pc.bold(r.id) + (name ? `  ${pc.cyan(name)}` : ""), r.description, pc.dim(facts)];
  if (why) out.push("", pc.bold(m.why), why);
  if (example) out.push("", pc.bold(m.example), example);
  out.push("", pc.bold(m.options));
  if (!opts.length) out.push(pc.dim(`  ${m.noOptions}`));
  for (const [k, v] of opts) {
    const line = `  ${k.padEnd(w)}${JSON.stringify(v)}`;
    out.push(k in r.changed ? `${line}  ${pc.yellow(`(${m.defaultValue(JSON.stringify(defaults[k]))})`)}` : line);
  }
  out.push("", `${m.docs}: ${r.docs}`);
  return out.join("\n");
}

/** Rule ids close to `query`: those containing it, then the nearest by edit distance; at most 3. */
export function closeRuleIds(query: string, ids: string[]): string[] {
  const q = query.toUpperCase();
  const dist = (a: string, b: string) => {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length]!;
  };
  const scored = ids.map((id) => ({ id, d: id.includes(q) || q.includes(id) ? 0 : dist(q, id) }));
  const near = scored.filter((s) => s.d <= Math.max(3, Math.floor(q.length / 3)));
  return near.sort((a, b) => a.d - b.d || a.id.localeCompare(b.id)).slice(0, 3).map((s) => s.id);
}

const TYPE_COLOR: Record<SectionType, (s: string) => string> = {
  rules: pc.green,
  examples: pc.magenta,
  tables: pc.cyan,
  prose: pc.blue,
  headings: pc.white,
  decoration: pc.yellow,
  metadata: pc.gray,
};
const BUDGET_BAR = 30;

/** One stacked bar per file, a legend with shares, and the trimmable blocks (`checkup --tokens`, #67). */
export function tokenBudget(files: FileBudget[], lang: Lang): string {
  const m = messages(lang).cli;
  if (!files.length) return pc.dim(m.noTokenBudget);
  const n = (x: number) => x.toLocaleString("en");
  const w = Math.min(Math.max(...files.map((f) => f.rel.length)), 48) + 2;
  const out = [pc.bold(m.tokenBudget), ""];
  for (const f of files) {
    const types = (Object.entries(f.byType) as [SectionType, number][]).filter(([, t]) => t > 0).sort((a, b) => b[1] - a[1]);
    // Whole cells per type, at least one for any type that has tokens, trimmed back to the bar width.
    const cells = types.map(([t, v]) => [t, Math.max(1, Math.round((v / (f.tokens || 1)) * BUDGET_BAR))] as [SectionType, number]);
    // Rounding can miss the width by a cell or two: the largest part absorbs the difference.
    const diff = BUDGET_BAR - cells.reduce((a, [, c]) => a + c, 0);
    if (cells.length) cells[0]![1] = Math.max(1, cells[0]![1] + diff);
    let bar = cells.map(([t, c]) => TYPE_COLOR[t]("█".repeat(c))).join("");
    if (!f.tokens) bar = pc.dim("░".repeat(BUDGET_BAR));
    out.push(`  ${f.rel.padEnd(w)}${pc.bold(m.tokens(n(f.tokens)).padStart(16))}  ${bar}`);
    if (types.length) out.push(`  ${" ".repeat(w)}${types.map(([t, v]) => TYPE_COLOR[t](`${m.sectionTypes[t]} ${Math.round((v / f.tokens) * 100)}%`)).join(pc.dim(" · "))}`);
    if (f.trimmableTokens) {
      const blocks = f.trimmable.slice(0, 4).map((b) => `${m.sectionTypes[b.type]} ${m.lines(b.start, b.end)} (${n(b.tokens)})`);
      const more = f.trimmable.length > 4 ? ` +${f.trimmable.length - 4}` : "";
      out.push(`  ${" ".repeat(w)}${pc.yellow(`✂ ${m.trimmable(n(f.trimmableTokens))}`)}${blocks.length ? pc.dim(`: ${blocks.join(", ")}${more}`) : ""}`);
    }
  }
  return out.join("\n");
}

/** `consult --ai`: the prose review, then the checked contradictions and rewrites (#69). Nothing is written. */
export function consultAnswer(a: { prose: string; advice: ConsultAdvice; dropped: number }, lang: Lang): string {
  const m = messages(lang).cli;
  const ref = (r: { file: string; line: number }) => pc.cyan(`${r.file}:${r.line}`);
  const out = [a.prose];
  const { contradictions, rewrites } = a.advice;
  if (contradictions.length) {
    out.push("", pc.bold(m.contradictionsTitle));
    for (const c of contradictions) out.push(`  ${ref(c.a)} ↔ ${ref(c.b)}  ${c.problem}`);
  }
  if (rewrites.length) {
    const total = rewrites.reduce((n, r) => n + r.tokensSaved, 0);
    out.push("", pc.bold(m.rewritesTitle(total.toLocaleString("en"))));
    for (const r of rewrites)
      out.push(`  ${ref(r)} ${pc.green(`-${r.tokensSaved}`)}`, `    ${pc.red(`- ${r.original.trim()}`)}`, `    ${pc.green(`+ ${r.rewrite.trim()}`)}`, ...(r.reason ? [`    ${pc.dim(r.reason)}`] : []));
  }
  if (a.dropped) out.push("", pc.yellow(m.droppedSuggestions(a.dropped)));
  if (contradictions.length || rewrites.length) out.push("", pc.dim(m.suggestionsOnly));
  return out.join("\n");
}
