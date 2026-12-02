import path from "node:path";
import { countTokens, finopsMeta, mcpServers, parseFrontmatter, type FinId, type FinOptionsOf, type Finding, type RuleMeta, type ScannedFile } from "@ctxmedic/core";
import { cachedCost, carriedCost, costOf, lighterModel, priceOf, share1hOf } from "./pricing.js";
import type { SessionStats } from "./parsers.js";
import { skillName } from "./skills.js";

// Defaults now live with the options contract in core; re-exported for existing imports.
export {
  CACHE_HIT_MIN,
  CACHE_HIT_TARGET,
  CACHE_MIN_TOKENS,
  MCP_SCHEMA_TOKENS,
  OVERKILL_MAX_STEPS,
  OVERKILL_MIN_SESSIONS,
  SNOWBALL_HEAVY_STEPS,
  SNOWBALL_STEPS,
} from "@ctxmedic/core";

export interface DetectorInput {
  sessions: SessionStats[];
  days: number;
  files: ScannedFile[];
  root: string;
}

const monthly = (usd: number, days: number) => (usd * 30) / days;
const round = (n: number) => Math.round(n * 100) / 100;
const dominant = (sessions: SessionStats[]) => {
  const m: Record<string, number> = {};
  for (const s of sessions) for (const [k, u] of Object.entries(s.models)) m[k] = (m[k] ?? 0) + u.steps;
  return Object.entries(m).sort((a, b) => b[1] - a[1])[0]?.[0];
};
const sev = (usd: number): Finding["severity"] => (usd >= 1 ? "warning" : "info");

/** A session-log rule: core holds its `meta` and options contract (`finopsMeta`), finops holds the check. */
export interface Detector<K extends FinId = FinId> {
  id: K;
  meta: RuleMeta<FinOptionsOf<K>>;
  check(input: DetectorInput, options: FinOptionsOf<K>): Finding[];
}
const detector = <K extends FinId>(id: K, check: Detector<K>["check"]): Detector<K> => ({ id, meta: finopsMeta[id] as RuleMeta<FinOptionsOf<K>>, check });

export const unusedMcp = detector("FIN_UNUSED_MCP", ({ sessions, days, files, root }, { schemaTokens: fallback }) => {
  const out: Finding[] = [];
  const calls: Record<string, number> = {};
  for (const s of sessions) for (const [k, n] of Object.entries(s.mcpCalls)) calls[k] = (calls[k] ?? 0) + n;
  for (const f of files) {
    if (f.role !== "mcp" || !f.text) continue;
    for (const hid of f.harnesses) {
      const hs = sessions.filter((s) => s.harness === hid);
      if (!hs.length) continue; // no evidence for this harness
      const steps = hs.reduce((n, s) => n + s.steps, 0);
      const model = dominant(hs) ?? "claude-sonnet-5-5";
      // One finding per config file: a list of idle servers reads better than one card each.
      const idle = Object.keys(mcpServers(f.path, f.text, root)).filter((name) => !calls[name] && !calls[name.replace(/[^\w]/g, "_")]);
      if (!idle.length) continue;
      // Real size from the logs when a session recorded the server's tool definitions (ADR-018).
      const measured = idle.map((name) => Math.max(0, ...hs.map((s) => s.mcpSchemaTokens?.[name] ?? s.mcpSchemaTokens?.[name.replace(/[^\w]/g, "_")] ?? 0)) || null);
      const schemaTokens = measured.reduce<number>((n, t) => n + (t ?? fallback), 0);
      const estimated = measured.some((t) => t === null);
      const usd = monthly((schemaTokens * steps * priceOf(model).price.cacheRead) / 1e6, days);
      out.push({
        ruleId: "FIN_UNUSED_MCP",
        severity: sev(usd),
        message: `${idle.length} MCP server(s) in ${f.rel} were called 0 times in ${days} days across ${steps.toLocaleString("en")} requests: ${idle.join(", ")}`,
        files: [f.rel],
        data: { server: idle.join(", "), harness: hid, scope: f.scope, steps, schemaTokens, estimated, days },
        monthlySavingsUsd: round(usd),
      });
    }
  }
  return out;
});

export const modelOverkill = detector("FIN_MODEL_OVERKILL", ({ sessions, days }, { maxSteps, minSessions }) => {
  const byModel = new Map<string, { n: number; cost: number; cheaper: number; to: string }>();
  for (const s of sessions) {
    if (s.steps === 0 || s.steps > maxSteps) continue;
    for (const [model, u] of Object.entries(s.models)) {
      const to = lighterModel(model);
      if (!to) continue;
      const e = byModel.get(model) ?? { n: 0, cost: 0, cheaper: 0, to };
      e.n++;
      e.cost += u.costUsd;
      e.cheaper += costOf(to, u);
      byModel.set(model, e);
    }
  }
  return [...byModel]
    .filter(([, e]) => e.n >= minSessions)
    .map(([model, e]) => {
      const usd = monthly(e.cost - e.cheaper, days);
      return {
        ruleId: "FIN_MODEL_OVERKILL" as const,
        severity: sev(usd),
        message: `${e.n} one-shot sessions ran on ${model}; ${e.to} would handle them`,
        files: [],
        data: { model, suggested: e.to, sessions: e.n, costUsd: round(e.cost), days },
        monthlySavingsUsd: round(usd),
      };
    });
});

export const contextSnowball = detector("FIN_CONTEXT_SNOWBALL", ({ sessions, days }, { steps, heavySteps }) => {
  const bad = sessions.filter((s) => s.steps > steps && s.heavySteps >= heavySteps && s.compactions === 0);
  if (!bad.length) return [];
  let usd = 0;
  for (const s of bad) {
    const model = Object.keys(s.models)[0] ?? "claude-sonnet-5-5";
    usd += (s.heavyExcessTokens * priceOf(model).price.cacheRead) / 1e6;
  }
  usd = monthly(usd, days);
  const worst = [...bad].sort((a, b) => b.heavyExcessTokens - a.heavyExcessTokens)[0]!;
  return [
    {
      ruleId: "FIN_CONTEXT_SNOWBALL",
      severity: sev(usd),
      message: `${bad.length} session(s) ran >${steps} steps with 100k+ context and no /clear or /compact`,
      files: bad.slice(0, 5).map((s) => `session ${path.basename(s.file, ".jsonl")}`),
      data: { sessions: bad.length, worstSteps: worst.steps, worstMaxContext: worst.maxContext, days },
      monthlySavingsUsd: round(usd),
    },
  ];
});

export const cacheMiss = detector("FIN_CACHE_MISS", ({ sessions, days }, { minHitRatio, targetHitRatio, minTokens }) => {
  const out: Finding[] = [];
  for (const h of ["claude-code", "codex"] as const) {
    const hs = sessions.filter((s) => s.harness === h);
    let input = 0;
    let read = 0;
    let write = 0;
    for (const s of hs) for (const u of Object.values(s.models)) (input += u.input), (read += u.cacheRead), (write += u.cacheWrite);
    const total = input + read + write;
    if (total < minTokens) continue;
    const ratio = read / total;
    if (ratio >= minHitRatio) continue;
    const p = priceOf(dominant(hs) ?? "claude-sonnet-5-5").price;
    const usd = monthly(((targetHitRatio - ratio) * total * (p.input - p.cacheRead)) / 1e6, days);
    out.push({
      ruleId: "FIN_CACHE_MISS",
      severity: sev(usd),
      message: `${h} prompt-cache hit ratio is ${Math.round(ratio * 100)}% (healthy: ≥${Math.round(minHitRatio * 100)}%)`,
      files: [],
      data: { harness: h, cacheHitRatio: ratio, totalInputTokens: total, days },
      monthlySavingsUsd: round(Math.max(0, usd)),
    });
  }
  return out;
});

/** Where a path is shown from: project-relative inside the project, as logged elsewhere. */
const shown = (root: string, p: string) => {
  const rel = path.relative(root, p);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : p;
};

export const repeatedRead = detector("FIN_REPEATED_READ", ({ sessions, days, root }, { minRepeats }) => {
  const byFile = new Map<string, { repeats: number; wasted: number; carried: number }>();
  let usd = 0;
  let repeats = 0;
  let wasted = 0;
  let carried = 0;
  let affected = 0;
  for (const s of sessions) {
    const reads = s.reads ?? []; // sessions parsed before #70 have none
    if (!reads.length) continue;
    affected++;
    const p = priceOf(Object.keys(s.models)[0] ?? "claude-sonnet-5-5").price;
    const share1h = share1hOf(s);
    for (const r of reads) {
      repeats += r.repeats;
      wasted += r.wastedTokens;
      carried += r.carriedTokens;
      // A repeated result is written to the cache once, then read back on every later step.
      usd += cachedCost(r.wastedTokens, r.carriedTokens, p, share1h);
      const f = byFile.get(r.path) ?? { repeats: 0, wasted: 0, carried: 0 };
      f.repeats += r.repeats;
      f.wasted += r.wastedTokens;
      f.carried += r.carriedTokens;
      byFile.set(r.path, f);
    }
  }
  if (repeats < minRepeats) return [];
  usd = monthly(usd, days);
  const top = [...byFile].sort((a, b) => b[1].wasted - a[1].wasted || b[1].repeats - a[1].repeats);
  const [worstPath, worst] = top[0]!;
  return [
    {
      ruleId: "FIN_REPEATED_READ",
      severity: sev(usd),
      message: `${repeats} repeated read(s) of unchanged files in ${affected} session(s) put ${wasted.toLocaleString("en")} tokens into context again`,
      files: top.slice(0, 5).map(([p]) => shown(root, p)),
      data: { repeats, files: byFile.size, sessions: affected, wastedTokens: wasted, carriedTokens: carried, worstFile: shown(root, worstPath), worstRepeats: worst.repeats, days },
      monthlySavingsUsd: round(usd),
    },
  ];
});

export const repeatedCommand = detector("FIN_REPEATED_COMMAND", ({ sessions, days }, { minRuns, maxFindings }) => {
  const byCmd = new Map<string, { streak: number; runs: number; repeats: number; wasted: number; carried: number; sessions: number; usd: number }>();
  for (const s of sessions) {
    const p = priceOf(Object.keys(s.models)[0] ?? "claude-sonnet-5-5").price;
    const share1h = share1hOf(s);
    for (const c of s.commands ?? []) {
      if (c.streak < minRuns) continue; // a re-run or two after looking elsewhere is normal; a streak is not
      const e = byCmd.get(c.command) ?? { streak: 0, runs: 0, repeats: 0, wasted: 0, carried: 0, sessions: 0, usd: 0 };
      e.streak = Math.max(e.streak, c.streak);
      e.runs += c.runs;
      e.repeats += c.repeats;
      e.wasted += c.wastedTokens;
      e.carried += c.carriedTokens;
      e.sessions++;
      e.usd += cachedCost(c.wastedTokens, c.carriedTokens, p, share1h);
      byCmd.set(c.command, e);
    }
  }
  return [...byCmd]
    .sort((a, b) => b[1].usd - a[1].usd || b[1].streak - a[1].streak || a[0].localeCompare(b[0]))
    .slice(0, maxFindings)
    .map(([command, e]) => {
      const usd = monthly(e.usd, days);
      return {
        ruleId: "FIN_REPEATED_COMMAND" as const,
        severity: sev(usd),
        message: `\`${command}\` ran ${e.streak} times in a row with nothing changed in between (${e.sessions} session(s), ${e.repeats} repeat(s), ${e.wasted.toLocaleString("en")} output tokens again)`,
        files: [],
        data: { command, count: e.streak, runs: e.runs, repeats: e.repeats, sessions: e.sessions, wastedTokens: e.wasted, carriedTokens: e.carried, days },
        monthlySavingsUsd: round(usd),
      };
    });
});

export const repeatedFetch = detector("FIN_REPEATED_FETCH", ({ sessions, days }, { minRepeats }) => {
  const byUrl = new Map<string, { repeats: number; wasted: number }>();
  let usd = 0;
  let repeats = 0;
  let wasted = 0;
  let carried = 0;
  let affected = 0;
  for (const s of sessions) {
    const fetches = s.fetches ?? []; // sessions parsed before #74 have none
    if (!fetches.length) continue;
    affected++;
    const p = priceOf(Object.keys(s.models)[0] ?? "claude-sonnet-5-5").price;
    const share1h = share1hOf(s);
    for (const f of fetches) {
      repeats += f.repeats;
      wasted += f.wastedTokens;
      carried += f.carriedTokens;
      usd += cachedCost(f.wastedTokens, f.carriedTokens, p, share1h);
      const u = byUrl.get(f.url) ?? { repeats: 0, wasted: 0 };
      u.repeats += f.repeats;
      u.wasted += f.wastedTokens;
      byUrl.set(f.url, u);
    }
  }
  if (repeats < minRepeats) return [];
  usd = monthly(usd, days);
  const [worstUrl, worst] = [...byUrl].sort((a, b) => b[1].wasted - a[1].wasted || b[1].repeats - a[1].repeats || a[0].localeCompare(b[0]))[0]!;
  return [
    {
      ruleId: "FIN_REPEATED_FETCH",
      severity: sev(usd),
      message: `${repeats} repeated fetch(es) of ${byUrl.size} URL(s) in ${affected} session(s) put ${wasted.toLocaleString("en")} tokens into context again (most: ${worstUrl}, ${worst.repeats} repeat(s))`,
      files: [],
      data: { repeats, urls: byUrl.size, sessions: affected, wastedTokens: wasted, carriedTokens: carried, worstUrl, worstRepeats: worst.repeats, days },
      monthlySavingsUsd: round(usd),
    },
  ];
});

export const compactionReread = detector("FIN_COMPACTION_REREAD", ({ sessions, days, root }, { minRereads }) => {
  const byFile = new Map<string, { rereads: number; tokens: number }>();
  let usd = 0;
  let rereads = 0;
  let tokens = 0;
  let carried = 0;
  let affected = 0;
  let compactions = 0;
  for (const s of sessions) {
    const lost = s.rereads ?? []; // sessions parsed before #77 have none
    if (!lost.length) continue;
    affected++;
    compactions += s.compactions;
    const p = priceOf(Object.keys(s.models)[0] ?? "claude-sonnet-5-5").price;
    const share1h = share1hOf(s);
    for (const r of lost) {
      rereads += r.rereads;
      tokens += r.tokens;
      carried += r.carriedTokens;
      // Priced like a repeated read (ADR-037): one cache write, then a cache read on every step until it leaves.
      usd += cachedCost(r.tokens, r.carriedTokens, p, share1h);
      const f = byFile.get(r.path) ?? { rereads: 0, tokens: 0 };
      f.rereads += r.rereads;
      f.tokens += r.tokens;
      byFile.set(r.path, f);
    }
  }
  if (rereads < minRereads) return [];
  usd = monthly(usd, days);
  const top = [...byFile].sort((a, b) => b[1].tokens - a[1].tokens || b[1].rereads - a[1].rereads);
  const [worstPath, worst] = top[0]!;
  return [
    {
      ruleId: "FIN_COMPACTION_REREAD",
      severity: sev(usd),
      message: `${rereads} file(s) read again after compaction in ${affected} session(s) put ${tokens.toLocaleString("en")} tokens back into context`,
      files: top.slice(0, 5).map(([p]) => shown(root, p)),
      data: { rereads, files: byFile.size, sessions: affected, compactions, tokens, carriedTokens: carried, worstFile: shown(root, worstPath), worstRereads: worst.rereads, days },
      monthlySavingsUsd: round(usd),
    },
  ];
});

export const largeOutput = detector("FIN_LARGE_OUTPUT", ({ sessions, days }, { minTokens, keepTokens }) => {
  const byFamily = new Map<string, { results: number; tokens: number; excess: number; carried: number; max: number; command: string; sessions: number; usd: number }>();
  for (const s of sessions) {
    const p = priceOf(Object.keys(s.models)[0] ?? "claude-sonnet-5-5").price;
    const share1h = share1hOf(s);
    for (const o of s.outputs ?? []) {
      // sessions parsed before #72 have none
      const large = o.outputs.filter((x) => x.tokens >= minTokens);
      if (!large.length) continue;
      const e = byFamily.get(o.family) ?? { results: 0, tokens: 0, excess: 0, carried: 0, max: 0, command: "", sessions: 0, usd: 0 };
      for (const x of large) {
        // What trimming saves: the tokens above `keepTokens`, written to the cache once and read back while they stay.
        const excess = x.tokens - keepTokens;
        e.results++;
        e.tokens += x.tokens;
        e.excess += excess;
        e.carried += excess * x.steps;
        e.usd += carriedCost(excess, x.steps, p, share1h);
      }
      if (large[0]!.tokens > e.max) (e.max = large[0]!.tokens), (e.command = o.command);
      e.sessions++;
      byFamily.set(o.family, e);
    }
  }
  return [...byFamily]
    .sort((a, b) => b[1].usd - a[1].usd || a[0].localeCompare(b[0]))
    .map(([family, e]) => {
      const usd = monthly(e.usd, days);
      return {
        ruleId: "FIN_LARGE_OUTPUT" as const,
        severity: sev(usd),
        message: `${e.results} ${family} output(s) of ${minTokens.toLocaleString("en")}+ tokens in ${e.sessions} session(s) put ${e.tokens.toLocaleString("en")} tokens into context (largest ${e.max.toLocaleString("en")} from \`${e.command}\`)`,
        files: [],
        data: { family, results: e.results, sessions: e.sessions, tokens: e.tokens, excessTokens: e.excess, carriedTokens: e.carried, maxTokens: e.max, command: e.command, days },
        monthlySavingsUsd: round(usd),
      };
    });
});

export const largeRead = detector("FIN_LARGE_READ", ({ sessions, days, root }, { minTokens, keepTokens }) => {
  const byFile = new Map<string, { reads: number; max: number; usd: number }>();
  let usd = 0;
  let reads = 0;
  let tokens = 0;
  let excess = 0;
  let carried = 0;
  let affected = 0;
  for (const s of sessions) {
    const large = (s.largeReads ?? []).filter((r) => r.tokens >= minTokens); // sessions parsed before #76 have none
    if (!large.length) continue;
    affected++;
    const p = priceOf(Object.keys(s.models)[0] ?? "claude-sonnet-5-5").price;
    const share1h = share1hOf(s);
    for (const r of large) {
      // What a narrower read saves: the tokens above `keepTokens`, written once and read back while they stay.
      const x = r.tokens - keepTokens;
      const cost = carriedCost(x, r.steps, p, share1h);
      reads++;
      tokens += r.tokens;
      excess += x;
      carried += x * r.steps;
      usd += cost;
      const f = byFile.get(r.path) ?? { reads: 0, max: 0, usd: 0 };
      f.reads++;
      f.max = Math.max(f.max, r.tokens);
      f.usd += cost;
      byFile.set(r.path, f);
    }
  }
  if (!reads) return [];
  usd = monthly(usd, days);
  const top = [...byFile].sort((a, b) => b[1].usd - a[1].usd || a[0].localeCompare(b[0]));
  const [worstPath, worst] = top[0]!;
  return [
    {
      ruleId: "FIN_LARGE_READ",
      severity: sev(usd),
      message: `${reads} file read(s) of ${minTokens.toLocaleString("en")}+ tokens in ${affected} session(s) stayed in the prompt cache for ${carried.toLocaleString("en")} token-steps beyond a ${keepTokens.toLocaleString("en")}-token read (costliest: ${shown(root, worstPath)})`,
      files: top.slice(0, 5).map(([p]) => shown(root, p)),
      data: { reads, files: byFile.size, sessions: affected, tokens, excessTokens: excess, carriedTokens: carried, worstFile: shown(root, worstPath), worstTokens: worst.max, worstReads: worst.reads, days },
      monthlySavingsUsd: round(usd),
    },
  ];
});

export const largeImage = detector("FIN_LARGE_IMAGE", ({ sessions, days }, { minTokens, keepTokens }) => {
  let usd = 0;
  let count = 0;
  let tokens = 0;
  let excess = 0;
  let carried = 0;
  let affected = 0;
  let largest: { width: number; height: number; tokens: number } | undefined;
  for (const s of sessions) {
    const large = (s.images ?? []).filter((i) => i.tokens >= minTokens); // sessions parsed before #73 have none
    if (!large.length) continue;
    affected++;
    const p = priceOf(Object.keys(s.models)[0] ?? "claude-sonnet-5-5").price;
    const share1h = share1hOf(s);
    for (const i of large) {
      // What a smaller image saves: the tokens above `keepTokens`, written once and read back while it stays.
      const x = i.tokens - keepTokens;
      count++;
      tokens += i.tokens;
      excess += x;
      carried += x * i.steps;
      usd += carriedCost(x, i.steps, p, share1h);
      if (!largest || i.tokens > largest.tokens) largest = i;
    }
  }
  if (!count) return [];
  usd = monthly(usd, days);
  const size = `${largest!.width}×${largest!.height}`;
  return [
    {
      ruleId: "FIN_LARGE_IMAGE",
      severity: sev(usd),
      message: `${count} image(s) of ${minTokens.toLocaleString("en")}+ tokens in ${affected} session(s) put ${tokens.toLocaleString("en")} tokens into context (largest ${size}, ${largest!.tokens.toLocaleString("en")} tokens)`,
      files: [],
      data: { images: count, sessions: affected, tokens, excessTokens: excess, carriedTokens: carried, largestSize: size, largestTokens: largest!.tokens, keepTokens, days },
      monthlySavingsUsd: round(usd),
    },
  ];
});

export const repeatedSkill = detector("FIN_REPEATED_SKILL", ({ sessions, days }, { minLoads }) => {
  const bySkill = new Map<string, { repeats: number; wasted: number }>();
  let usd = 0;
  let repeats = 0;
  let wasted = 0;
  let carried = 0;
  let affected = 0;
  for (const s of sessions) {
    const hit = (s.skills ?? []).filter((k) => k.repeats > 0 && k.loads >= minLoads); // sessions parsed before #75 have none
    if (!hit.length) continue;
    affected++;
    const p = priceOf(Object.keys(s.models)[0] ?? "claude-sonnet-5-5").price;
    const share1h = share1hOf(s);
    for (const k of hit) {
      repeats += k.repeats;
      wasted += k.wastedTokens;
      carried += k.carriedTokens;
      // Like a repeated read: the body is written to the cache again, then read back on every later step.
      usd += cachedCost(k.wastedTokens, k.carriedTokens, p, share1h);
      const b = bySkill.get(k.name) ?? { repeats: 0, wasted: 0 };
      b.repeats += k.repeats;
      b.wasted += k.wastedTokens;
      bySkill.set(k.name, b);
    }
  }
  if (!repeats) return [];
  usd = monthly(usd, days);
  const [worstSkill, worst] = [...bySkill].sort((a, b) => b[1].wasted - a[1].wasted || b[1].repeats - a[1].repeats)[0]!;
  return [
    {
      ruleId: "FIN_REPEATED_SKILL",
      severity: sev(usd),
      message: `${repeats} repeated skill load(s) in ${affected} session(s) put ${wasted.toLocaleString("en")} tokens of skill instructions into context again`,
      files: [],
      data: { repeats, skills: bySkill.size, sessions: affected, wastedTokens: wasted, carriedTokens: carried, worstSkill, worstRepeats: worst.repeats, days },
      monthlySavingsUsd: round(usd),
    },
  ];
});

/** A project skill is only available in sessions that ran in the project. */
const inProject = (s: SessionStats, root: string) => {
  if (!s.cwd) return false;
  const rel = path.relative(path.resolve(root), path.resolve(s.cwd));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

export const unusedSkill = detector("FIN_UNUSED_SKILL", ({ sessions, days, files, root }) => {
  const out: Finding[] = [];
  const byHarness = new Map<string, { rel: string; name: string; tokens: number; steps: number; model: string }[]>();
  for (const f of files) {
    if (f.role !== "skill" || !f.text || f.broken) continue;
    const { data } = parseFrontmatter(f.text);
    const name = scannedName(f);
    for (const hid of f.harnesses) {
      // shortcut: only harnesses whose profile lists skill paths (Claude Code) have scanned skills; Codex needs its paths in the profile first.
      const hs = sessions.filter((s) => s.harness === hid && (f.scope === "global" || inProject(s, root)));
      if (!hs.length) continue; // no evidence
      if (hs.some((s) => (s.skills ?? []).some((k) => isSkill(f, k.name)))) continue;
      const list = byHarness.get(hid) ?? [];
      list.push({ rel: f.rel, name, tokens: countTokens(`${data?.name ?? ""} ${data?.description ?? ""}`), steps: hs.reduce((n, s) => n + s.steps, 0), model: dominant(hs) ?? "claude-sonnet-5-5" });
      byHarness.set(hid, list);
    }
  }
  for (const [harness, idle] of byHarness) {
    // Name and description ride in every request of every session that could load the skill.
    const usd = monthly(idle.reduce((n, k) => n + (k.tokens * k.steps * priceOf(k.model).price.cacheRead) / 1e6, 0), days);
    const tokens = idle.reduce((n, k) => n + k.tokens, 0);
    out.push({
      ruleId: "FIN_UNUSED_SKILL",
      severity: sev(usd),
      message: `${idle.length} skill(s) were never loaded in ${days} days of ${harness} sessions: ${idle.map((k) => k.name).join(", ")}`,
      files: idle.map((k) => k.rel),
      data: { skills: idle.map((k) => k.name).join(", "), harness, descriptionTokens: tokens, steps: Math.max(...idle.map((k) => k.steps)), days },
      monthlySavingsUsd: round(usd),
    });
  }
  return out;
});

/** The name a scanned skill is loaded under: frontmatter `name`, else its folder. */
const scannedName = (f: ScannedFile) => {
  const { data } = parseFrontmatter(f.text ?? "");
  return typeof data?.name === "string" ? data.name : skillName(f.path);
};
/** A load matches a scanned skill by its name, or by its folder (a SKILL.md read only knows the folder). */
const isSkill = (f: ScannedFile, name: string) => name === scannedName(f) || name === skillName(f.path);

export const costlySkill = detector("FIN_COSTLY_SKILL", ({ sessions, days, files }, { ratio, minCalls, minSkills }) => {
  const windows = new Map<string, number[]>();
  for (const s of sessions) for (const k of s.skills ?? []) windows.set(k.name, [...(windows.get(k.name) ?? []), ...k.windowsUsd]);
  // Only skills with enough calls give a fair mean; without enough of them there is no fair median.
  const means = [...windows]
    .filter(([, w]) => w.length >= minCalls)
    .map(([name, w]) => ({ name, calls: w.length, mean: w.reduce((n, x) => n + x, 0) / w.length }));
  if (means.length < minSkills) return [];
  const sorted = means.map((m) => m.mean).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  if (median <= 0) return [];
  return means
    .filter((m) => m.mean >= ratio * median)
    .sort((a, b) => b.mean - a.mean)
    .map((m) => {
      // Estimate: the calls priced at the median instead of their own mean.
      const usd = monthly((m.mean - median) * m.calls, days);
      const file = files.find((f) => f.role === "skill" && f.text && isSkill(f, m.name));
      const times = m.mean / median;
      return {
        ruleId: "FIN_COSTLY_SKILL" as const,
        severity: sev(usd),
        message: `skill "${m.name}" costs about ${m.mean.toFixed(2)} USD per use, ${times.toFixed(1)}x the median of your skills (${median.toFixed(2)} USD), over ${m.calls} uses`,
        files: file ? [file.rel] : [],
        data: { skill: m.name, calls: m.calls, meanUsd: round(m.mean), medianUsd: round(median), ratio: Math.round(times * 10) / 10, days },
        monthlySavingsUsd: round(usd),
      };
    });
});

export const detectors: Detector[] = [unusedMcp, modelOverkill, contextSnowball, cacheMiss, repeatedRead, repeatedCommand, repeatedFetch, compactionReread, largeOutput, largeRead, largeImage, repeatedSkill, unusedSkill, costlySkill] as Detector[];
