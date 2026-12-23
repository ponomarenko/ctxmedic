import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { builtinModules } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { beforeAll, describe, expect, it } from "vitest";
import { Capabilities, capabilities, toPosix } from "@ctxmedic/core";

// "No network" is a promise (#82, ADR-051): these tests check it on the bundle that ships, not on intentions.
const pkg = fileURLToPath(new URL("..", import.meta.url));
const repo = path.resolve(pkg, "../..");
const NET_MODULE = /^(node:)?(http|https|http2|net|tls|dgram|undici|ws)(\/.*)?$/;
const NET_GLOBAL = new Set(["fetch", "WebSocket", "EventSource", "XMLHttpRequest"]);
/** Files the network capabilities name: the only bundled code allowed to reach the network. */
const allowed = new Set(capabilities.capabilities.filter((c) => c.kind === "network").flatMap((c) => c.enforcedBy));
/**
 * npm packages the bundle imports. Adding one needs a look at whether it can reach the network:
 * only @hono/node-server can (it serves the local UI, see network-ui).
 */
const EXTERNALS = ["@clack/prompts", "@hono/node-server", "@hono/node-server/serve-static", "commander", "hono", "hono/streaming", "js-tiktoken", "jsonc-parser", "picocolors", "picomatch", "smol-toml", "yaml", "zod"];
const NETWORK_PACKAGES = new Set(["@hono/node-server"]);

let meta: { inputs: Record<string, { imports?: { path: string; external?: boolean }[] }> };

/** Network use in one source file: imports of network modules and calls or constructions of network globals. */
function networkUse(file: string): string[] {
  const src = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (n: ts.Node) => {
    const spec =
      (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)
        ? n.moduleSpecifier.text
        : ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === "require")) && n.arguments[0] && ts.isStringLiteral(n.arguments[0])
          ? n.arguments[0].text
          : undefined;
    if (spec && NET_MODULE.test(spec)) found.push(`imports ${spec}`);
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const e = n.expression;
      // fetch(...), globalThis.fetch(...), new WebSocket(...); a method named fetch (app.fetch) is not the global.
      const name = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && ["globalThis", "window", "self"].includes(e.expression.text) ? e.name.text : undefined;
      if (name && NET_GLOBAL.has(name)) found.push(`calls ${name}`);
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return found;
}

const fromRepo = (f: string) => toPosix(path.relative(repo, path.resolve(pkg, f)));

describe("network (#82)", () => {
  beforeAll(() => {
    // Its own output folder, so the build does not race the other CLI tests' build of dist/.
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-bundle-"));
    execFileSync(process.execPath, [path.join(pkg, "../../node_modules/tsup/dist/cli-default.js"), "--metafile", "--out-dir", out], { cwd: pkg, stdio: "ignore", env: { ...process.env, CTXMEDIC_NO_DTS: "1" } });
    meta = JSON.parse(fs.readFileSync(path.join(out, "metafile-esm.json"), "utf8"));
  }, 60_000);

  it("no bundled module but those the network capabilities name can open a connection", () => {
    const inputs = Object.keys(meta.inputs).map(fromRepo);
    expect(inputs.length).toBeGreaterThan(30);
    expect(inputs).toContain("packages/clinical/src/ai.ts");
    const offenders = inputs.filter((f) => !f.startsWith("node_modules/")).flatMap((f) => networkUse(path.join(repo, f)).map((u) => `${f}: ${u}`));
    expect(offenders.filter((o) => !allowed.has(o.slice(0, o.indexOf(":"))))).toEqual([]);
    // The allowance is used: the consult provider really is where fetch lives.
    expect(offenders.some((o) => o.startsWith("packages/clinical/src/ai.ts: calls fetch"))).toBe(true);
  });

  it("the bundle imports only reviewed npm packages, and only the UI server imports the one that serves HTTP", () => {
    const externals = new Map<string, Set<string>>();
    for (const [file, input] of Object.entries(meta.inputs))
      for (const i of input.imports ?? [])
        if (i.external && !i.path.startsWith("node:") && !builtinModules.includes(i.path)) externals.set(i.path, (externals.get(i.path) ?? new Set()).add(fromRepo(file)));
    expect([...externals.keys()].sort()).toEqual(EXTERNALS);
    for (const [name, importers] of externals)
      if (NETWORK_PACKAGES.has(name.split("/").slice(0, 2).join("/"))) for (const f of importers) expect(allowed, `${name} imported by ${f}`).toContain(f);
  });

  it("the detector itself finds network use", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-net-"));
    const f = path.join(dir, "x.ts");
    fs.writeFileSync(f, 'import https from "node:https";\nconst m = await import("undici");\nawait globalThis.fetch("u");\nnew WebSocket("w");\napp.fetch(req);\nconst t = `fetch(es)`;\n');
    expect(networkUse(f)).toEqual(["imports node:https", "imports undici", "calls fetch", "calls WebSocket"]);
  });

  it("capabilities validate against their schema and cite files that exist", () => {
    Capabilities.parse(capabilities);
    for (const c of capabilities.capabilities) for (const f of c.enforcedBy) expect(fs.existsSync(path.join(repo, f)), `${c.id}: ${f}`).toBe(true);
  });
});
