// Runs every FIN_* detector over the session logs under $CTXMEDIC_HOME (default: your home) and prints hit rates
// and estimated savings as Markdown (#78). Local only: no network, nothing uploaded, no session content printed.
// Usage: CTXMEDIC_HOME=/path/to/corpus pnpm corpus [--json]
import { corpusMarkdown, corpusReport, loadSessions } from "@ctxmedic/finops";

void loadSessions(365_000).then((sessions) => {
  const report = corpusReport(sessions);
  process.stdout.write(process.argv.includes("--json") ? `${JSON.stringify(report, null, 2)}\n` : corpusMarkdown(report));
});
