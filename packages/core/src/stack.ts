import fs from "node:fs";
import path from "node:path";
import { toPosix } from "./paths.js";
import { parse as parseToml } from "smol-toml";
import { parseJsonLoose } from "./parse.js";

/**
 * The project's stack, read from package manifests (ADR-033): ecosystems that have a manifest, and the packages
 * they declare, as `ecosystem:name` (`npm:react`, `pypi:django`, `go:github.com/gin-gonic/gin`).
 *
 * Monorepos: manifests are collected from the root and from folders up to MAX_DEPTH below it, so a framework
 * counts when any workspace uses it. Lockfiles are not read: declared dependencies are what instructions talk about.
 */
export interface Stack {
  ecosystems: Set<Ecosystem>;
  packages: Set<string>;
  /** Manifests read, relative to the root. Empty means the stack is unknown, not empty. */
  manifests: string[];
}

export type Ecosystem = "node" | "python" | "go" | "rust" | "ruby" | "php" | "jvm";

const MAX_DEPTH = 3;
const MAX_DIRS = 2000;
const SKIP = new Set(["node_modules", "dist", "build", "target", "vendor", "out", "coverage", "venv", "__pycache__", "bower_components"]);

const read = (p: string) => {
  try {
    return fs.readFileSync(p, "utf8");
  } catch {
    return undefined;
  }
};
const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {});
const toml = (text: string) => {
  try {
    return obj(parseToml(text));
  } catch {
    return {};
  }
};
/** `django>=4.2`, `requests[socks]; python_version<"3.12"` -> `django`, `requests` (PEP 503 normalized). */
const pyName = (spec: string) => (spec.trim().split(/[\s<>=!~;[(@,]/)[0] ?? "").toLowerCase().replace(/[-_.]+/g, "-");

type Reader = (text: string) => { eco: Ecosystem; names: string[] };
const READERS: Record<string, Reader> = {
  "package.json": (t) => {
    const p = obj(parseJsonLoose(t));
    return { eco: "node", names: ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((k) => Object.keys(obj(p[k]))) };
  },
  "pyproject.toml": (t) => {
    const p = toml(t);
    const project = obj(p.project);
    const specs = [
      ...(Array.isArray(project.dependencies) ? project.dependencies : []),
      ...Object.values(obj(project["optional-dependencies"])).flat(),
      ...Object.values(obj(p["dependency-groups"])).flat(),
    ].filter((s): s is string => typeof s === "string");
    const poetry = obj(obj(p.tool).poetry);
    const poetryNames = [poetry.dependencies, poetry["dev-dependencies"], ...Object.values(obj(poetry.group)).map((g) => obj(g).dependencies)].flatMap((d) => Object.keys(obj(d)));
    return { eco: "python", names: [...specs, ...poetryNames].map(pyName) };
  },
  "requirements.txt": (t) => ({ eco: "python", names: t.split("\n").filter((l) => /^[A-Za-z0-9]/.test(l.trim())).map(pyName) }),
  Pipfile: (t) => {
    const p = toml(t);
    return { eco: "python", names: [...Object.keys(obj(p.packages)), ...Object.keys(obj(p["dev-packages"]))].map(pyName) };
  },
  "setup.py": () => ({ eco: "python", names: [] }),
  "go.mod": (t) => ({
    eco: "go",
    // `require x v1` and the lines of a `require ( ... )` block both start with a module path.
    names: t.split("\n").map((l) => l.trim().replace(/^require\s+/, "").split(/\s+/)[0] ?? "").filter((m) => m.includes("/") && !m.startsWith("//")),
  }),
  "Cargo.toml": (t) => {
    const p = toml(t);
    return { eco: "rust", names: ["dependencies", "dev-dependencies", "build-dependencies"].flatMap((k) => [...Object.keys(obj(p[k])), ...Object.keys(obj(obj(p.workspace)[k]))]) };
  },
  Gemfile: (t) => ({ eco: "ruby", names: [...t.matchAll(/^\s*gem\s+["']([\w.-]+)["']/gm)].map((m) => m[1]!) }),
  "composer.json": (t) => {
    const p = obj(parseJsonLoose(t));
    return { eco: "php", names: [...Object.keys(obj(p.require)), ...Object.keys(obj(p["require-dev"]))] };
  },
  "pom.xml": () => ({ eco: "jvm", names: [] }),
  "build.gradle": () => ({ eco: "jvm", names: [] }),
  "build.gradle.kts": () => ({ eco: "jvm", names: [] }),
};
const PREFIX: Record<Ecosystem, string> = { node: "npm", python: "pypi", go: "go", rust: "cargo", ruby: "gem", php: "composer", jvm: "maven" };

export function detectStack(root: string): Stack {
  const stack: Stack = { ecosystems: new Set(), packages: new Set(), manifests: [] };
  let queue: string[] = [root];
  let seen = 0;
  for (let depth = 0; depth <= MAX_DEPTH && queue.length; depth++) {
    const next: string[] = [];
    for (const dir of queue) {
      // shortcut: very large trees are sampled breadth-first up to MAX_DIRS; read workspace globs if monorepos get cut off.
      if (++seen > MAX_DIRS) return stack;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        if (e.isDirectory()) {
          if (!e.name.startsWith(".") && !SKIP.has(e.name)) next.push(path.join(dir, e.name));
          continue;
        }
        const reader = READERS[e.name] ?? (/^requirements[\w.-]*\.txt$/.test(e.name) ? READERS["requirements.txt"] : undefined);
        if (!reader || !e.isFile()) continue;
        const text = read(path.join(dir, e.name));
        if (text === undefined) continue;
        const { eco, names } = reader(text);
        stack.ecosystems.add(eco);
        stack.manifests.push(toPosix(path.relative(root, path.join(dir, e.name))));
        for (const n of names) if (n) stack.packages.add(`${PREFIX[eco]}:${n.toLowerCase()}`);
      }
    }
    queue = next;
  }
  return stack;
}
