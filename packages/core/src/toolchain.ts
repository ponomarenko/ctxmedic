import fs from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { parseConfig, parseJsonLoose } from "./parse.js";

/**
 * Style settings that formatters and linters enforce, read from the project root (ADR-032).
 *
 * shortcut: JS/TS configs (`prettier.config.js`, `eslint.config.js`, `.eslintrc.js`) are skipped: reading them means
 * running project code. Nested configs and per-glob overrides are ignored; the root config stands for the project.
 * Upgrade if users with JS-only configs ask, through a static AST read, never `import()`.
 */

export type Quotes = "single" | "double";
export type TrailingComma = "all" | "es5" | "none";
export interface Indent {
  style: "space" | "tab";
  size?: number;
}

/** One enforced setting; values are normalized so tools compare with each other and with instructions. */
export type Fact =
  | { setting: "quotes"; value: Quotes; source: string }
  | { setting: "semicolons"; value: boolean; source: string }
  | { setting: "indent"; value: Indent; source: string }
  | { setting: "lineWidth"; value: number; source: string }
  | { setting: "trailingComma"; value: TrailingComma; source: string }
  | { setting: "noVar"; value: true; source: string }
  | { setting: "preferConst"; value: true; source: string };
export type Setting = Fact["setting"];

const read = (root: string, rel: string): string | undefined => {
  try {
    return fs.readFileSync(path.join(root, rel), "utf8");
  } catch {
    return undefined;
  }
};

const obj = (v: unknown): Record<string, any> | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : undefined);

function parseAny(rel: string, text: string): Record<string, any> | undefined {
  if (/\.ya?ml$/.test(rel)) {
    try {
      return obj(parseYaml(text));
    } catch {
      return undefined;
    }
  }
  if (rel.endsWith(".toml")) return obj(parseConfig(rel, text));
  // `.prettierrc` and `.eslintrc` without an extension may be JSON or YAML.
  const json = obj(parseJsonLoose(text));
  if (json || /\.jsonc?$/.test(rel)) return json;
  try {
    return obj(parseYaml(text));
  } catch {
    return undefined;
  }
}

/** The first config file that exists and parses, or a key of package.json. */
function firstConfig(root: string, names: string[], pkgKey: string, pkg: Record<string, any> | undefined): { cfg: Record<string, any>; source: string } | undefined {
  for (const rel of names) {
    const text = read(root, rel);
    if (text === undefined) continue;
    const cfg = parseAny(rel, text);
    if (cfg) return { cfg, source: rel };
  }
  const fromPkg = obj(pkg?.[pkgKey]);
  return fromPkg ? { cfg: fromPkg, source: `package.json "${pkgKey}"` } : undefined;
}

function prettier(root: string, pkg: Record<string, any> | undefined): Fact[] {
  const found = firstConfig(root, [".prettierrc", ".prettierrc.json", ".prettierrc.json5", ".prettierrc.yaml", ".prettierrc.yml", ".prettierrc.toml"], "prettier", pkg);
  if (!found) return [];
  const { cfg, source } = found;
  // An unset option is Prettier's default (v3), which Prettier enforces just the same.
  const at = (key: string, fallback: unknown) => (key in cfg ? `${source} ${key}: ${JSON.stringify(cfg[key])}` : `${source} (Prettier default ${key}: ${JSON.stringify(fallback)})`);
  const useTabs = cfg.useTabs === true;
  const tabWidth = typeof cfg.tabWidth === "number" ? cfg.tabWidth : 2;
  const trailing = ["all", "es5", "none"].includes(cfg.trailingComma) ? (cfg.trailingComma as TrailingComma) : "all";
  return [
    { setting: "quotes", value: cfg.singleQuote === true ? "single" : "double", source: at("singleQuote", false) },
    { setting: "semicolons", value: cfg.semi !== false, source: at("semi", true) },
    { setting: "indent", value: useTabs ? { style: "tab" } : { style: "space", size: tabWidth }, source: at(useTabs ? "useTabs" : "tabWidth", useTabs ? false : 2) },
    { setting: "lineWidth", value: typeof cfg.printWidth === "number" ? cfg.printWidth : 80, source: at("printWidth", 80) },
    { setting: "trailingComma", value: trailing, source: at("trailingComma", "all") },
  ];
}

function biome(root: string): Fact[] {
  const found = firstConfig(root, ["biome.json", "biome.jsonc"], "", undefined);
  if (!found) return [];
  const { cfg, source } = found;
  const fmt = obj(cfg.formatter) ?? {};
  const js = obj(obj(cfg.javascript)?.formatter) ?? {};
  if (fmt.enabled === false) return lint(cfg, source);
  const at = (where: string, key: string, have: Record<string, any>, fallback: unknown) =>
    key in have ? `${source} ${where}.${key}: ${JSON.stringify(have[key])}` : `${source} (Biome default ${key}: ${JSON.stringify(fallback)})`;
  const indentStyle = (js.indentStyle ?? fmt.indentStyle ?? "tab") === "space" ? "space" : "tab";
  const indentWidth = Number(js.indentWidth ?? fmt.indentWidth ?? 2);
  const trailing = js.trailingCommas ?? js.trailingComma ?? "all";
  return [
    { setting: "quotes", value: js.quoteStyle === "single" ? "single" : "double", source: at("javascript.formatter", "quoteStyle", js, "double") },
    { setting: "semicolons", value: js.semicolons !== "asNeeded", source: at("javascript.formatter", "semicolons", js, "always") },
    { setting: "indent", value: indentStyle === "tab" ? { style: "tab" } : { style: "space", size: indentWidth }, source: at("formatter", "indentStyle", { ...fmt, ...js }, "tab") },
    { setting: "lineWidth", value: Number(js.lineWidth ?? fmt.lineWidth ?? 80), source: at("formatter", "lineWidth", { ...fmt, ...js }, 80) },
    { setting: "trailingComma", value: ["all", "es5", "none"].includes(trailing) ? trailing : "all", source: at("javascript.formatter", "trailingCommas", js, "all") },
    ...lint(cfg, source),
  ];
}

/** Biome lint rules that state a style: `style.noVar`, `style.useConst`. */
function lint(cfg: Record<string, any>, source: string): Fact[] {
  const style = obj(obj(obj(cfg.linter)?.rules)?.style) ?? {};
  const on = (v: unknown) => {
    const level = typeof v === "string" ? v : obj(v)?.level;
    return level !== undefined && level !== "off";
  };
  const out: Fact[] = [];
  if (on(style.noVar)) out.push({ setting: "noVar", value: true, source: `${source} linter.rules.style.noVar` });
  if (on(style.useConst)) out.push({ setting: "preferConst", value: true, source: `${source} linter.rules.style.useConst` });
  return out;
}

function eslint(root: string, pkg: Record<string, any> | undefined): Fact[] {
  const found = firstConfig(root, [".eslintrc", ".eslintrc.json", ".eslintrc.yaml", ".eslintrc.yml"], "eslintConfig", pkg);
  const rules = obj(found?.cfg.rules);
  if (!found || !rules) return [];
  const out: Fact[] = [];
  for (const [name, entry] of Object.entries(rules)) {
    const id = name.replace(/^@stylistic\/(?:js\/|ts\/)?/, "");
    const [level, ...args] = Array.isArray(entry) ? entry : [entry];
    if (level === "off" || level === 0 || level === undefined) continue;
    const source = `${found.source} rules["${name}"]`;
    const a = args[0];
    if (id === "quotes") out.push({ setting: "quotes", value: a === "single" ? "single" : "double", source });
    else if (id === "semi") out.push({ setting: "semicolons", value: a !== "never", source });
    else if (id === "indent") out.push({ setting: "indent", value: a === "tab" ? { style: "tab" } : { style: "space", size: typeof a === "number" ? a : 4 }, source });
    else if (id === "max-len") {
      const code = typeof a === "number" ? a : typeof obj(a)?.code === "number" ? obj(a)!.code : 80;
      out.push({ setting: "lineWidth", value: code, source });
    } else if (id === "comma-dangle") {
      const mode = typeof a === "string" ? a : "never";
      out.push({ setting: "trailingComma", value: mode === "never" ? "none" : "all", source });
    } else if (id === "no-var") out.push({ setting: "noVar", value: true, source });
    else if (id === "prefer-const") out.push({ setting: "preferConst", value: true, source });
  }
  return out;
}

/** `[*]` of `.editorconfig`: the settings that apply to every file. */
function editorconfig(root: string): Fact[] {
  const text = read(root, ".editorconfig");
  if (text === undefined) return [];
  const all: Record<string, string> = {};
  let section = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = line.slice(1, -1).trim();
      continue;
    }
    const eq = line.indexOf("=");
    if (section === "*" && eq > 0) all[line.slice(0, eq).trim().toLowerCase()] = line.slice(eq + 1).trim().toLowerCase();
  }
  const out: Fact[] = [];
  const source = (k: string) => `.editorconfig [*] ${k} = ${all[k]}`;
  if (all.indent_style === "tab") out.push({ setting: "indent", value: { style: "tab" }, source: source("indent_style") });
  else if (all.indent_style === "space") {
    const size = Number(all.indent_size);
    out.push({ setting: "indent", value: Number.isInteger(size) && size > 0 ? { style: "space", size } : { style: "space" }, source: source("indent_style") });
  }
  const width = Number(all.max_line_length);
  if (Number.isInteger(width) && width > 0) out.push({ setting: "lineWidth", value: width, source: source("max_line_length") });
  return out;
}

/**
 * Every enforced setting, formatters first: Prettier, Biome, ESLint, EditorConfig. When two tools set the same
 * thing, the first one listed is the one an instruction is compared with.
 */
export function toolchainFacts(root: string): Fact[] {
  let pkg: Record<string, any> | undefined;
  const text = read(root, "package.json");
  if (text) pkg = obj(parseJsonLoose(text));
  return [...prettier(root, pkg), ...biome(root), ...eslint(root, pkg), ...editorconfig(root)];
}
