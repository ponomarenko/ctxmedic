import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as p from "@clack/prompts";
import { Command, Option } from "commander";
import pc from "picocolors";
import {
  aiTimeoutMs,
  askAi,
  buildConsult,
  checkup,
  parseConsultAnswer,
  detectProvider,
  loadAnamnesis,
  loadHistory,
  messages,
  resolveLang,
  saveAnamnesis,
  t,
  VERSION,
  type Anamnesis,
  type Lang,
} from "@ctxmedic/clinical";
import { allRuleMeta, applyFix, capabilities, CONFIG_FILE, ConfigError, describeRules, examine, FixRefusedError, listBackups, loadConfig, loadPlugins, restoreBackup, type FixPlan, type Rule, type RuleInfo } from "@ctxmedic/core";
import { analyze } from "@ctxmedic/finops";
import { harnessById, harnesses } from "@ctxmedic/harnesses";
import { startServer } from "@ctxmedic/server";
import { installTargets, inUse, targetOp } from "./install.js";
import * as render from "./render.js";
import { closeRuleIds, ruleDocSections } from "./render.js";

interface Common {
  lang?: string;
  plugins?: boolean;
  days: string;
  finops: boolean;
  global: boolean;
  json?: boolean;
  unlock?: string;
}

const common = (cmd: Command) =>
  cmd
    .option("--lang <lang>", "interface language (only en for now)")
    .option("--days <n>", "how many days of session logs to analyze", "30")
    .option("--no-finops", "skip session-log (cost) analysis")
    .option("--no-global", "skip global configs in the home directory")
    .option("--plugins", "load the plugins listed in ctxmedic.config.json (runs their code; or CTXMEDIC_PLUGINS=1)")
    .option("--unlock <rules>", "let the project config turn off or hide these security rules for this run (comma-separated; or CTXMEDIC_UNLOCK)");

const pluginsAllowed = (o: { plugins?: boolean }) => Boolean(o.plugins) || process.env.CTXMEDIC_PLUGINS === "1";

const ctx = (dir: string | undefined, o: Common) => ({
  root: path.resolve(dir ?? "."),
  lang: resolveLang(o.lang) as Lang,
  days: Math.max(1, Number.parseInt(o.days, 10) || 30),
  finops: o.finops,
  global: o.global,
  plugins: pluginsAllowed(o),
  unlock: o.unlock ? o.unlock.split(",").map((s) => s.trim()).filter(Boolean) : [],
});

function fail(e: unknown): never {
  console.error(pc.red(`✖ ${e instanceof FixRefusedError || e instanceof ConfigError ? e.message : (e as Error).stack ?? e}`));
  process.exit(2);
}

const program = new Command()
  .name("ctxmedic")
  .description("The context medic for your AI coding setup: checkup, treat, savings.")
  .version(VERSION);

common(program.command("checkup [path]").description("examine AI configs and session logs, print clinical cards"))
  .option("--json", "print the full report as JSON")
  .option("--tokens", "show where the tokens of each instruction file go, by section type")
  .addOption(new Option("--badge", "print a README badge with the project's own score (no home folder, no session logs)").conflicts(["json", "tokens"]))
  .addOption(new Option("--fail-on <level>", "exit 1 when there are findings at this level or above").choices(["critical", "warning", "info"]).default("critical"))
  .action(async (dir: string | undefined, o: Common & { tokens?: boolean; badge?: boolean; failOn: "critical" | "warning" | "info" }) => {
    // A badge must not depend on who runs it, and its narrower score stays out of the visit history.
    const r = await checkup({ ...ctx(dir, o), ...(o.badge && { global: false, finops: false, record: false }) }).catch(fail);
    console.log(o.badge ? render.badge(r.healthScore) : o.json ? JSON.stringify(r, null, 2) : o.tokens ? `${render.header(r)}\n${render.tokenBudget(r.patient.tokenBudget, r.lang)}\n` : render.report(r));
    // Exit 1 on findings at --fail-on or above, so CI and git hooks can gate on it; 2 is an error.
    const { resuscitation, therapy, preventive } = r.counts;
    const failing = { critical: resuscitation, warning: resuscitation + therapy, info: resuscitation + therapy + preventive }[o.failOn];
    if (failing > 0) process.exitCode = 1;
  });

common(program.command("treat [rx]").description("apply a prescription (e.g. RX-01), or --all auto-fixes"))
  .option("--all", "apply every auto-fixable prescription")
  .option("--dry-run", "show what would change without writing")
  .option("--force", "allow changes to files with uncommitted git edits")
  .option("-y, --yes", "do not ask for confirmation")
  .action(async (rx: string | undefined, o: Common & { all?: boolean; dryRun?: boolean; force?: boolean; yes?: boolean }) => {
    const c = ctx(undefined, o);
    if (!rx && !o.all) fail(new FixRefusedError("name a prescription (ctxmedic treat RX-01) or pass --all"));
    const report = await checkup({ ...c, record: false }).catch(fail);
    const picked = o.all ? report.diagnoses.filter((d) => d.rx.autoFix) : report.diagnoses.filter((d) => d.rx.id === rx!.toUpperCase());
    if (!picked.length) fail(new FixRefusedError(o.all ? "nothing to auto-fix" : `${rx} not found; run \`ctxmedic checkup\``));
    for (const d of picked) console.log(render.card(d, c.lang) + "\n");
    const manual = picked.filter((d) => !d.rx.autoFix);
    const m = messages(c.lang).cli;
    if (manual.length === picked.length) return console.log(pc.yellow(m.noAutoFix));
    const plans = picked.flatMap((d) => (d.finding.fix ? [d.finding.fix as FixPlan] : []));
    for (const plan of plans) for (const op of plan.ops) console.log(pc.dim(`  ${op.kind.padEnd(7)} ${path.relative(c.root, op.path)}${op.kind === "symlink" ? ` → ${op.target}` : ""}`));
    if (!o.dryRun && !o.yes) {
      const ok = await p.confirm({ message: m.confirmApply });
      if (p.isCancel(ok) || !ok) return p.cancel(m.cancelled);
    }
    for (const plan of plans) {
      const res = await applyFix(plan, { root: c.root, dryRun: o.dryRun, force: o.force, global: false }).catch(fail);
      console.log(`${o.dryRun ? pc.yellow("dry-run") : pc.green("✔")} ${plan.title}${res.dryRun ? "" : pc.dim(`  backup: ${path.relative(c.root, res.backupDir)}`)}`);
    }
  });

program
  .command("restore [backup]")
  .description("undo a fix: list backups, or restore one by id (or latest)")
  .option("--lang <lang>", "interface language (only en for now)")
  .option("--dry-run", "show what would change without writing")
  .option("--force", "restore even if files changed after the fix")
  .action(async (id: string | undefined, o: { lang?: string; dryRun?: boolean; force?: boolean }) => {
    const root = path.resolve(".");
    const m = messages(resolveLang(o.lang) as Lang).cli;
    if (!id) {
      const all = await listBackups(root);
      if (!all.length) return console.log(m.noBackups);
      for (const b of all) console.log(`${pc.cyan(b.id)}  ${b.title}`);
      return console.log(pc.dim(`\n${m.restoreHint}`));
    }
    const r = await restoreBackup(id, { root, dryRun: o.dryRun, force: o.force }).catch(fail);
    for (const line of r.restored) console.log(pc.dim(`  ${line}`));
    console.log(`${r.dryRun ? pc.yellow("dry-run") : pc.green("✔")} ${m.restored(r.id)}: ${r.title}`);
  });

program
  .command("rules [path]")
  .description("list rules with their effective level and options from ctxmedic.config.json")
  .option("--lang <lang>", "interface language (only en for now)")
  .option("--json", "print the rules as JSON")
  .option("--plugins", "also list rules from the plugins in ctxmedic.config.json (runs their code)")
  .action(async (dir: string | undefined, o: { lang?: string; json?: boolean; plugins?: boolean }) => {
    const root = path.resolve(dir ?? ".");
    let list;
    try {
      const extra = pluginsAllowed(o) ? (await loadPlugins(root, loadConfig(root).plugins)).flatMap((p) => p.rules) : [];
      list = describeRules(loadConfig(root, extra), extra);
    } catch (e) {
      fail(e);
    }
    console.log(o.json ? JSON.stringify(list, null, 2) : render.rules(list, resolveLang(o.lang) as Lang, CONFIG_FILE));
  });

/** A rule's docs page: shipped in the package (`rules/`), or read from the repo when run from source. */
function ruleDoc(id: string): string | undefined {
  if (!/^[A-Z][A-Z0-9_]*$/.test(id)) return undefined; // plugin rules (plugin/RULE) bring their own docs URL
  for (const dir of ["../rules/", "../../../docs/rules/"])
    try {
      return fs.readFileSync(new URL(`${dir}${id}.md`, import.meta.url), "utf8");
    } catch {
      /* not here: try the next place */
    }
  return undefined;
}

program
  .command("explain <rule> [path]")
  .description("explain a rule: why it matters, an example, and its options with effective values")
  .option("--lang <lang>", "interface language (only en for now)")
  .option("--json", "print the rule and its docs sections as JSON")
  .option("--plugins", "also look in the plugins listed in ctxmedic.config.json (runs their code)")
  .action(async (rule: string, dir: string | undefined, o: { lang?: string; json?: boolean; plugins?: boolean }) => {
    const root = path.resolve(dir ?? ".");
    const lang = resolveLang(o.lang) as Lang;
    const m = messages(lang).cli.explain;
    let list: RuleInfo[] = [];
    let extra: Rule[] = [];
    try {
      extra = pluginsAllowed(o) ? (await loadPlugins(root, loadConfig(root).plugins)).flatMap((p) => p.rules) : [];
      list = describeRules(loadConfig(root, extra), extra);
    } catch (e) {
      fail(e);
    }
    const q = rule.toUpperCase();
    // A full id, or a unique id without its prefix (context_bloat → WARN_CONTEXT_BLOAT).
    const suffix = list.filter((r) => r.id.endsWith(`_${q}`) || r.id.endsWith(`/${q}`));
    const r = list.find((x) => x.id === rule || x.id === q) ?? (suffix.length === 1 ? suffix[0] : undefined);
    if (!r) {
      const close = suffix.length > 1 ? [] : closeRuleIds(q, list.map((x) => x.id));
      console.error(suffix.length > 1 ? m.ambiguous(rule, suffix.map((x) => x.id).join(", ")) : [m.unknown(rule), close.length ? m.didYouMean(close.join(", ")) : m.listAll].join(" "));
      process.exit(2);
    }
    const defaults = allRuleMeta(extra).find(([id]) => id === r.id)?.[1].options?.parse({}) ?? {};
    const doc = ruleDoc(r.id);
    if (o.json) return console.log(JSON.stringify({ ...r, ...(doc ? ruleDocSections(doc) : {}) }, null, 2));
    console.log(render.explain(r, lang, defaults as Record<string, unknown>, doc));
  });

common(program.command("savings [path]").description("FinOps: token spend, cache hit ratio and savings prescriptions"))
  .option("--json", "print the FinOps report as JSON")
  .action(async (dir: string | undefined, o: Common) => {
    const c = ctx(dir, o);
    const ex = await examine(c.root, harnesses, { global: c.global }).catch(fail);
    const f = await analyze({ root: c.root, files: ex.files, days: c.days, config: ex.config }).catch(fail);
    if (o.json) return console.log(JSON.stringify(f, null, 2));
    console.log("\n" + render.finopsSummary(f, c.lang) + "\n");
    const r = await checkup({ ...c, record: false });
    for (const d of r.diagnoses.filter((d) => d.code.startsWith("FIN_"))) console.log(render.card(d, c.lang) + "\n");
    console.log(pc.bold(`Total: ${pc.green(`$${f.potentialMonthlySavingsUsd.toFixed(2)}/mo`)}`));
  });

common(program.command("consult [path]").description("interactive appointment: anamnesis, personal treatment plan, optional AI review"))
  .option("--ai", "ask an LLM (local Ollama, or your Anthropic/OpenAI key) to look for contradictions")
  .action(async (dir: string | undefined, o: Common & { ai?: boolean }) => {
    const c = ctx(dir, o);
    const m = messages(c.lang).cli;
    p.intro(pc.bold(m.consultTitle));
    const prev = loadAnamnesis();
    const priority = await p.select({
      message: m.askPriority,
      initialValue: prev.priority,
      options: (["economy", "balanced", "quality"] as const).map((value) => ({ value, label: m.priority[value] })),
    });
    if (p.isCancel(priority)) return p.cancel(m.cancelled);
    const primaryHarness = await p.select({
      message: m.askHarness,
      initialValue: prev.primaryHarness ?? "claude-code",
      options: harnesses.map((h) => ({ value: h.id, label: h.name })),
    });
    if (p.isCancel(primaryHarness)) return p.cancel(m.cancelled);
    const budget = await p.text({
      message: m.askBudget,
      initialValue: prev.monthlyBudgetUsd?.toString() ?? "",
      validate: (v) => (v && !(Number(v) >= 0) ? m.enterNumber : undefined),
    });
    if (p.isCancel(budget)) return p.cancel(m.cancelled);
    const a: Anamnesis = { priority, primaryHarness, monthlyBudgetUsd: budget ? Number(budget) : undefined };
    saveAnamnesis(a);

    const s = p.spinner();
    s.start(m.examining);
    const r = await checkup(c).catch(fail);
    s.stop(`${t(c.lang).health}: ${r.healthScore}/100`);
    const course = r.diagnoses.filter((d) => !a.primaryHarness || !d.finding.data.harness || d.finding.data.harness === a.primaryHarness || d.triage === "resuscitation").slice(0, 5);
    p.note(course.map((d, i) => `${i + 1}. ${d.rx.id} ${d.diagnosis}: ${d.rx.action}${d.rx.command ? `\n   → ${d.rx.command}` : ""}`).join("\n") || r.opinion, m.treatmentPlan);
    if (a.monthlyBudgetUsd !== undefined && r.finops?.sessions) {
      const over = r.finops.monthlyRunRateUsd - a.monthlyBudgetUsd;
      p.log.message(over > 0 ? pc.red(m.overBudget(over)) : pc.green(m.withinBudget));
    }

    if (o.ai) {
      const provider = await detectProvider();
      if (!provider) return p.outro(m.noAiProvider);
      const { prompt, files } = await buildConsult(c.root, r);
      if (provider !== "ollama") {
        const ok = await p.confirm({ message: m.confirmSend(prompt.length, provider), initialValue: false });
        if (p.isCancel(ok) || !ok) return p.outro(m.nothingSent);
      }
      s.start(m.consulting(provider));
      const res = await askAi(provider, prompt, (chars) => s.message(m.receiving(chars))).catch((e: Error) =>
        e.message === "timeout" ? m.aiTimeout(aiTimeoutMs() / 1000) : `Error: ${e.message}`,
      );
      if (typeof res === "string") {
        s.stop(m.secondOpinion);
        console.log(res);
      } else {
        s.stop(res.model ? m.answeredBy(res.model) : m.secondOpinion);
        if (res.refused) console.log(m.aiRefused);
        else console.log(render.consultAnswer(parseConsultAnswer(res.text, files), c.lang));
      }
    }
    p.outro(m.goodbye);
  });

program
  .command("init [harness]")
  .description("write a starter instruction file that passes every rule (default: claude-code); never overwrites")
  .option("--lang <lang>", "interface language (only en for now)")
  .option("--skill <name>", "also write a SKILL.md template for a procedure skill")
  .option("--dry-run", "show what would be written without writing")
  .action(async (id: string = "claude-code", o: { lang?: string; skill?: string; dryRun?: boolean }) => {
    const root = path.resolve(".");
    const m = messages(resolveLang(o.lang) as Lang).cli.init;
    const h = harnessById(id) ?? fail(new FixRefusedError(m.unknownHarness(id, harnesses.map((x) => x.id).join(", "))));
    const main = h.files.instructions!.project![0]!;
    // Another harness's file already here: link to it, as WARN_DUPLICATE_RULES would, instead of a second copy.
    const other = harnesses.map((x) => x.files.instructions?.project?.[0]).find((f) => f && f !== main && fs.existsSync(path.join(root, f)));
    const files: [string, string][] = [[main, m.instructions]];
    if (o.skill !== undefined) {
      const pattern = h.files.skill?.project?.[0];
      if (!pattern) fail(new FixRefusedError(m.noSkills(h.id, harnesses.filter((x) => x.files.skill?.project?.length).map((x) => x.id).join(", "))));
      // The name becomes a folder: allow only what skill names allow.
      if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(o.skill)) fail(new FixRefusedError(m.badSkillName(o.skill)));
      files.push([pattern.replaceAll("*", o.skill), m.skill(o.skill)]);
    }
    const fresh = files.filter(([rel]) => {
      const there = fs.existsSync(path.join(root, rel));
      if (there) console.log(pc.yellow(m.exists(rel)));
      return !there;
    });
    if (!fresh.length) return;
    const ops = fresh.map(([rel, content]) => {
      const abs = path.join(root, rel);
      return rel === main && other
        ? { kind: "symlink" as const, path: abs, target: path.relative(path.dirname(abs), fs.realpathSync(path.join(root, other))) }
        : { kind: "write" as const, path: abs, content };
    });
    await applyFix({ title: m.title(h.name), ops }, { root, dryRun: o.dryRun, force: false, global: false }).catch(fail);
    for (const op of ops) {
      const rel = path.relative(root, op.path);
      console.log(`${o.dryRun ? pc.yellow("dry-run") : pc.green("✔")} ${op.kind === "symlink" ? m.linked(rel, op.target) : m.created(rel)}`);
    }
    console.log(pc.dim(m.next));
  });

for (const mode of ["install", "uninstall"] as const)
  program
    .command(`${mode} <harness>`)
    .description(
      mode === "install"
        ? "let an agent run a checkup on request: a skill, or a block in its instruction file (<harness>, or all the project uses)"
        : "remove what `ctxmedic install` added (<harness> or all)",
    )
    .option("--lang <lang>", "interface language (only en for now)")
    .option("--dry-run", "show what would change without writing")
    .option("--force", "allow changes to files with uncommitted git edits")
    .action(async (id: string, o: { lang?: string; dryRun?: boolean; force?: boolean }) => {
      const root = path.resolve(".");
      const m = messages(resolveLang(o.lang) as Lang).cli.install;
      // install all: only the harnesses the project uses, not a new file for every tool; uninstall all: wherever it is.
      const picked = id === "all" ? (mode === "install" ? inUse(root, harnesses) : harnesses) : [harnessById(id) ?? fail(new FixRefusedError(m.unknownHarness(id, harnesses.map((x) => x.id).join(", "))))];
      const changes = installTargets(root, picked).flatMap((t) => {
        const op = targetOp(root, t, m, mode);
        return op ? [{ t, op }] : [];
      });
      if (!picked.length) fail(new FixRefusedError(m.noneInUse));
      if (!changes.length) return console.log(m.nothing(mode));
      await applyFix({ title: m.title(mode), ops: changes.map((c) => c.op) }, { root, dryRun: o.dryRun, force: o.force, global: false }).catch(fail);
      for (const { t } of changes) console.log(`${o.dryRun ? pc.yellow("dry-run") : pc.green("✔")} ${m.done(mode, t.file, t.harness)}`);
    });

program
  .command("capabilities")
  .description("what this build can do (network, writes, running code), what turns each on and the code that enforces it")
  .option("--lang <lang>", "interface language (only en for now)")
  .option("--json", "print the capabilities as JSON")
  .action((o: { lang?: string; json?: boolean }) =>
    console.log(o.json ? JSON.stringify(capabilities, null, 2) : render.capabilities(capabilities, resolveLang(o.lang) as Lang)),
  );

// Handled in index.ts without loading this module; listed here for `--help`.
program
  .command("statusline")
  .description("one short line for an agent's status bar: Health Score and today's cost, from cached results (fast)")
  .option("--lang <lang>", "interface language (only en for now)")
  .action(async () => (await import("./statusline.js")).runStatusline());

program
  .command("history [path]")
  .description("Health Score and cost trends for a project (or all with --all); only visits with the same scan options are compared")
  .option("--all", "show every project")
  .option("--list", "one line per visit instead of trends")
  .option("--ascii", "plain characters instead of block sparklines and emoji (or CTXMEDIC_ASCII=1)")
  .option("--lang <lang>", "interface language (only en for now)")
  .action((dir: string | undefined, o: { all?: boolean; list?: boolean; ascii?: boolean; lang?: string }) =>
    console.log(
      render.history(loadHistory(o.all ? undefined : path.resolve(dir ?? ".")), {
        lang: resolveLang(o.lang) as Lang,
        unicode: !o.ascii && render.supportsUnicode(),
        color: pc.isColorSupported,
        list: o.list,
      }),
    ),
  );

common(program.command("ui [path]").description("open the local Web UI (127.0.0.1 only)"))
  .option("--port <n>", "port", "7337")
  .option("--no-open", "do not open the browser")
  .action(async (dir: string | undefined, o: Common & { port: string; open: boolean }) => {
    const c = ctx(dir, o);
    const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
    const { url } = await startServer({ root: c.root, lang: c.lang, days: c.days, plugins: c.plugins, unlock: c.unlock, port: Number(o.port), publicDir }).catch(fail);
    console.log(`${pc.bold("🩺 ctxmedic UI")}  ${pc.cyan(url)}\n${pc.dim("Ctrl+C to stop. Listening on 127.0.0.1 only.")}`);
    if (o.open) {
      const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
      spawn(cmd, [url], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
    }
  });

program.parseAsync().catch(fail);
