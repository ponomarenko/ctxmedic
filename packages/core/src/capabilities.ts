import { Capabilities } from "./schema.js";

/** Data for `ctxmedic capabilities` (#82, ADR-051); the contract is `Capabilities` in schema.ts. */
export const capabilities: Capabilities = Capabilities.parse({
  telemetry: false,
  capabilities: [
    {
      id: "network-ai",
      kind: "network",
      optIn: true,
      settings: ["consult --ai", "OLLAMA_HOST", "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "OPENAI_API_KEY", "CTXMEDIC_AI_TIMEOUT_MS"],
      enforcedBy: ["packages/clinical/src/ai.ts", "packages/core/src/secrets.ts", "packages/cli/src/main.ts"],
    },
    {
      id: "network-ui",
      kind: "network",
      optIn: true,
      settings: ["ui", "--port"],
      enforcedBy: ["packages/server/src/index.ts"],
    },
    {
      id: "plugins",
      kind: "execute",
      optIn: true,
      settings: ["--plugins", "CTXMEDIC_PLUGINS=1", "plugins (ctxmedic.config.json)"],
      enforcedBy: ["packages/core/src/plugins.ts"],
    },
    {
      id: "write-project",
      kind: "write",
      optIn: true,
      settings: ["treat", "init", "install", "uninstall", "restore", "--dry-run", "--force", "--global"],
      enforcedBy: ["packages/core/src/fix.ts", "packages/core/src/git.ts"],
    },
    {
      id: "write-state",
      kind: "write",
      optIn: false,
      settings: ["CTXMEDIC_HOME"],
      enforcedBy: ["packages/clinical/src/store.ts", "packages/finops/src/cache.ts"],
    },
    {
      id: "run-programs",
      kind: "execute",
      optIn: false,
      settings: ["ui --no-open"],
      enforcedBy: ["packages/core/src/git.ts", "packages/cli/src/main.ts"],
    },
    {
      id: "read-home",
      kind: "read",
      optIn: false,
      settings: ["--no-global", "CTXMEDIC_HOME"],
      enforcedBy: ["packages/core/src/scan.ts"],
    },
    {
      id: "read-logs",
      kind: "read",
      optIn: false,
      settings: ["--no-finops", "--days", "CTXMEDIC_HOME"],
      enforcedBy: ["packages/finops/src/parsers.ts", "packages/finops/src/cache.ts"],
    },
    {
      id: "secrets",
      kind: "protect",
      optIn: false,
      settings: ["--unlock", "CTXMEDIC_UNLOCK"],
      enforcedBy: ["packages/core/src/secrets.ts", "packages/core/src/config.ts"],
    },
  ],
});
