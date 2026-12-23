import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { ClinicalReport } from "@ctxmedic/clinical";
import { ExaminationResult } from "@ctxmedic/core";

// The programmatic API (#87) as a consumer sees it: the built package, installed under node_modules, imported by
// its name through `exports`, with its own type declarations.
const pkg = fileURLToPath(new URL("..", import.meta.url));
// Inside packages/cli/node_modules, so the installed copy resolves the package's npm dependencies (zod, ...).
const consumer = path.join(pkg, "node_modules/.api-test");
const installed = path.join(consumer, "node_modules/ctxmedic");
let home: string;

/** Runs an ES module in the consumer folder and returns what it printed as JSON. */
function run(code: string, env: Record<string, string> = {}) {
  const file = path.join(consumer, `run-${Math.random().toString(36).slice(2)}.mjs`);
  fs.writeFileSync(file, code);
  const r = spawnSync(process.execPath, [file], { cwd: consumer, encoding: "utf8", env: { ...process.env, CTXMEDIC_HOME: home, ...env } });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

beforeAll(() => {
  fs.rmSync(consumer, { recursive: true, force: true });
  const out = path.join(installed, "dist");
  execFileSync(process.execPath, [path.join(pkg, "../../node_modules/tsup/dist/cli-default.js"), "--out-dir", out], { cwd: pkg, stdio: "ignore" });
  // The files npm would publish that the API needs: package.json (exports) and schema.json.
  for (const f of ["package.json", "schema.json"]) fs.copyFileSync(path.join(pkg, f), path.join(installed, f));
  // A package of its own: without it the nearest package.json is ctxmedic's, and "ctxmedic" would resolve to
  // packages/cli itself (a self-reference) instead of the installed copy.
  fs.writeFileSync(path.join(consumer, "package.json"), JSON.stringify({ name: "ctxmedic-api-consumer", private: true, type: "module" }));
  home = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
}, 120_000);

const project = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-api-"));
  fs.writeFileSync(path.join(root, "CLAUDE.md"), "# Project\nUse pnpm.\n\nsee [missing](docs/missing.md)\n");
  return root;
};

describe("programmatic API", () => {
  it("checkup() returns a ClinicalReport and writes no history by default", () => {
    const root = project();
    const r = run(`import { checkup } from "ctxmedic"; console.log(JSON.stringify(await checkup({ root: ${JSON.stringify(root)}, global: false, finops: false })));`);
    const report = ClinicalReport.parse(r);
    expect(report.patient.root).toBe(path.resolve(root));
    expect(report.finops).toBeNull();
    expect(report.diagnoses.length).toBeGreaterThan(0); // the broken link
    expect(fs.existsSync(path.join(home, ".ctxmedic/history.json"))).toBe(false);

    run(`import { checkup } from "ctxmedic"; console.log(JSON.stringify(await checkup({ root: ${JSON.stringify(root)}, global: false, finops: false, record: true })));`);
    expect(fs.existsSync(path.join(home, ".ctxmedic/history.json"))).toBe(true);
  });

  it("examine() returns vitals and findings without file contents", () => {
    const root = project();
    const r = run(`import { examine } from "ctxmedic"; console.log(JSON.stringify(await examine({ root: ${JSON.stringify(root)}, global: false })));`);
    const ex = ExaminationResult.parse(r);
    expect(ex.findings.map((f) => f.ruleId)).toContain("WARN_STALE_REFERENCE");
    expect(Object.keys(r).sort()).toEqual(["findings", "patient"]);
    expect(JSON.stringify(r)).not.toContain("Use pnpm");
  });

  it("exports the schemas, errors and version; rejects bad input", () => {
    const root = project();
    fs.writeFileSync(path.join(root, "ctxmedic.config.json"), '{ "rules": { "NO_SUCH_RULE": "off" }, "unknownKey": 1 }');
    const r = run(`
      import * as api from "ctxmedic";
      const out = { keys: Object.keys(api).sort(), version: api.VERSION };
      try { await api.checkup({ days: 0 }); } catch (e) { out.days = e.constructor.name; }
      try { await api.examine({ root: ${JSON.stringify(root)}, global: false }); } catch (e) { out.config = e instanceof api.ConfigError; }
      out.schema = api.Finding.safeParse({ ruleId: "WARN_STALE_REFERENCE", severity: "warning", message: "x" }).success;
      console.log(JSON.stringify(out));
    `);
    expect(r.keys).toEqual(["ClinicalReport", "ConfigError", "ExaminationResult", "Finding", "FixRefusedError", "PatientVitals", "VERSION", "checkup", "examine"]);
    expect(r.version).toBe(JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).version);
    expect(r).toMatchObject({ days: "RangeError", config: true, schema: true });
    expect(fs.readdirSync(path.join(installed, "dist"))).toContain("api.d.ts");
    expect(run(`console.log(JSON.stringify(import.meta.resolve("ctxmedic")))`)).toBe(pathToFileURL(path.join(installed, "dist/api.js")).href);
  });

  it("type-checks a consumer against the shipped declarations", () => {
    const file = path.join(consumer, "consumer.ts");
    fs.writeFileSync(
      file,
      `import { checkup, examine, ClinicalReport, type CheckupOptions } from "ctxmedic";
const opts: CheckupOptions = { root: ".", finops: false, days: 7 };
const report: ClinicalReport = await checkup(opts);
const score: number = report.healthScore;
const ids: string[] = (await examine()).findings.map((f) => f.ruleId);
// The README example.
for (const d of report.diagnoses) console.log(d.triage, d.code, d.rx.action);
// @ts-expect-error days is a number
await checkup({ days: "7" });
export { score, ids };
`,
    );
    const program = ts.createProgram([file], { lib: ["lib.es2022.d.ts", "lib.dom.d.ts"], module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, target: ts.ScriptTarget.ES2022, strict: true, noEmit: true, skipLibCheck: false, types: [] });
    const resolved = ts.resolveModuleName("ctxmedic", file, program.getCompilerOptions(), ts.sys).resolvedModule?.resolvedFileName;
    expect(path.normalize(resolved!)).toBe(path.join(installed, "dist/api.d.ts"));
    const errors = ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    expect(errors).toEqual([]);
  }, 60_000); // a TypeScript program over zod and the bundled declarations: ~1 s here, over 5 s on busy CI runners
});
