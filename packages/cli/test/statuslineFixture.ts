import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const now = new Date(2026, 11, 3, 15, 0); // local time: "today" starts at local midnight
const at = (h: number) => new Date(2026, 11, 3, h).toISOString();

/** A fixture state folder: two visits for /p, one for another project, and a parse cache with three sessions. */
export function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-sl-"));
  const state = path.join(home, ".ctxmedic");
  fs.mkdirSync(state);
  const visit = (root: string, healthScore: number, resuscitation = 0) => ({ at: at(9), root: path.resolve(root), healthScore, counts: { resuscitation, therapy: 1, preventive: 2 }, potentialMonthlySavingsUsd: 0 });
  fs.writeFileSync(path.join(state, "history.json"), JSON.stringify([visit("/p", 70), visit("/other", 10), visit("/p", 82, 2)]));
  const session = (end: string, costUsd: number) => ({ mtimeMs: 0, size: 0, stats: { end, models: { "claude-sonnet-5-5": { costUsd } } } });
  fs.writeFileSync(
    path.join(state, "cache.json"),
    JSON.stringify({ v: 11, files: { "/logs/a.jsonl": session(at(10), 1.5), "/logs/live.jsonl": session(at(11), 0.5), "/logs/old.jsonl": session(new Date(2026, 11, 2, 23).toISOString(), 9) } }),
  );
  return home;
}
