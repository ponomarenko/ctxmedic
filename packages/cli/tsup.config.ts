import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

export default defineConfig({
  // index: the binary; api: the programmatic API (#87, ADR-055), with bundled type declarations.
  entry: ["src/index.ts", "src/api.ts"],
  // Maps @ctxmedic/* to their sources, so their types are inlined into api.d.ts.
  tsconfig: "tsconfig.dts.json",
  format: ["esm"],
  target: "node20",
  platform: "node",
  clean: true,
  // Bundle internal workspace packages; keep npm deps external (declared in package.json).
  noExternal: [/^@ctxmedic\//],
  // Declarations for the API only; internal packages are inlined, npm types (zod) stay imports. Tests that only run
  // the bundle skip them (CTXMEDIC_NO_DTS=1): the declaration build is the slow part.
  dts: process.env.CTXMEDIC_NO_DTS === "1" ? false : { entry: "src/api.ts" },
  banner: { js: "#!/usr/bin/env node" },
  define: { __CTXMEDIC_VERSION__: JSON.stringify(version) },
});
