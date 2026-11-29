import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { examine, toolchainClaims, toolchainFacts } from "@ctxmedic/core";
import { harnesses } from "@ctxmedic/harnesses";

const project = (files: Record<string, string>) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-tool-"));
  for (const [p, c] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true });
    fs.writeFileSync(path.join(root, p), c);
  }
  return root;
};
const overlap = async (root: string) =>
  (await examine(root, harnesses, { global: false })).findings
    .filter((f) => f.ruleId === "WARN_TOOLCHAIN_OVERLAP")
    .map((f) => [f.line, f.data.kind, f.severity, f.data.settings]);

beforeAll(() => {
  process.env.CTXMEDIC_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ctxmedic-home-"));
});

describe("toolchainClaims", () => {
  const claims = (t: string) => toolchainClaims(t).map((c) => [c.setting, c.value]);
  it("reads settings stated in instructions", () => {
    expect(claims("Use double quotes for strings")).toEqual([["quotes", "double"]]);
    expect(claims("Never use single quotes")).toEqual([["quotes", "double"]]);
    expect(claims("No semicolons")).toEqual([["semicolons", false]]);
    expect(claims("Always end statements with semicolons")).toEqual([["semicolons", true]]);
    expect(claims("Indent with 4 spaces")).toEqual([["indent", { style: "space", size: 4 }]]);
    expect(claims("Use 2-space indentation")).toEqual([["indent", { style: "space", size: 2 }]]);
    expect(claims("Indent with tabs")).toEqual([["indent", { style: "tab" }]]);
    expect(claims("Keep lines under 100 characters")).toEqual([["lineWidth", 100]]);
    expect(claims("Add trailing commas")).toEqual([["trailingComma", "all"]]);
    expect(claims("No trailing commas")).toEqual([["trailingComma", "none"]]);
    expect(claims("Don't use var; use const by default, let otherwise")).toEqual([["noVar", true], ["preferConst", true]]);
    expect(claims("Use let or const instead of var")).toEqual([["noVar", true]]);
  });

  it("ignores mentions without a value, other languages and other meanings", () => {
    for (const t of ["Semicolons are handled by Prettier", "Use double quotes in JSON files", "Indent YAML with 2 spaces", "Use `as const` for literal types", "Prefer const enum over enum", "Write 100 tests", "The var keyword is legacy"])
      expect(toolchainClaims(t), t).toEqual([]);
  });
});

describe("toolchainFacts", () => {
  it("reads Prettier with defaults, ESLint legacy rules, Biome and EditorConfig", () => {
    const facts = (files: Record<string, string>) => toolchainFacts(project(files)).map((f) => [f.setting, f.value]);
    expect(facts({ ".prettierrc": "singleQuote: true\nsemi: false\n" })).toEqual([
      ["quotes", "single"], ["semicolons", false], ["indent", { style: "space", size: 2 }], ["lineWidth", 80], ["trailingComma", "all"],
    ]);
    expect(facts({ "package.json": JSON.stringify({ prettier: { useTabs: true, printWidth: 120 } }) }).slice(2, 4)).toEqual([["indent", { style: "tab" }], ["lineWidth", 120]]);
    expect(facts({ ".prettierrc.toml": "trailingComma = \"none\"\n" }).at(-1)).toEqual(["trailingComma", "none"]);
    expect(facts({ ".eslintrc.json": JSON.stringify({ rules: { quotes: ["error", "single"], semi: "off", "no-var": "error", "@stylistic/indent": ["warn", 4], "max-len": ["error", { code: 100 }] } }) })).toEqual([
      ["quotes", "single"], ["noVar", true], ["indent", { style: "space", size: 4 }], ["lineWidth", 100],
    ]);
    expect(facts({ "biome.json": JSON.stringify({ formatter: { indentStyle: "space" }, javascript: { formatter: { quoteStyle: "single" } }, linter: { rules: { style: { useConst: "error" } } } }) })).toEqual([
      ["quotes", "single"], ["semicolons", true], ["indent", { style: "space", size: 2 }], ["lineWidth", 80], ["trailingComma", "all"], ["preferConst", true],
    ]);
    expect(facts({ ".editorconfig": "root = true\n[*]\nindent_style = space\nindent_size = 4\nmax_line_length = 120\n[*.md]\nindent_size = 2\n" })).toEqual([
      ["indent", { style: "space", size: 4 }], ["lineWidth", 120],
    ]);
    expect(facts({ "prettier.config.js": "export default { singleQuote: true }" })).toEqual([]); // JS configs are not run
  });
});

describe("WARN_TOOLCHAIN_OVERLAP", () => {
  const md = [
    "# Style", // 1
    "- Use double quotes for strings", // 2: contradicts singleQuote: true
    "- Indent with 2 spaces", // 3: restates the Prettier default
    "- Write tests with Vitest", // 4: nothing to compare
    "- No semicolons, and keep lines under 100 characters", // 5: semi agrees, width contradicts printWidth 80
  ].join("\n");

  it("reports a contradiction when values differ and redundancy when they match", async () => {
    const root = project({ ".prettierrc": JSON.stringify({ singleQuote: true, semi: false }), "CLAUDE.md": md });
    expect(await overlap(root)).toEqual([
      [2, "contradiction", "warning", "quotes"],
      [3, "redundant", "info", "indent"],
      [5, "contradiction", "warning", "lineWidth"],
    ]);
    const f = (await examine(root, harnesses, { global: false })).findings.find((x) => x.line === 2)!;
    expect(f.message).toBe('CLAUDE.md:2: "Use double quotes for strings" contradicts .prettierrc singleQuote: true');
    expect(f.data).toMatchObject({ claimed: "double", enforced: "single" });
  });

  it("stays silent without a toolchain, and the redundant option hides agreements", async () => {
    expect(await overlap(project({ "CLAUDE.md": md }))).toEqual([]);
    const quiet = project({ ".prettierrc": JSON.stringify({ singleQuote: true, semi: false }), "CLAUDE.md": md, "ctxmedic.config.json": JSON.stringify({ rules: { WARN_TOOLCHAIN_OVERLAP: ["on", { redundant: false }] } }) });
    expect((await overlap(quiet)).map((x) => x[1])).toEqual(["contradiction", "contradiction"]);
  });
});
