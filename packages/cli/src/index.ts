// The `ctxmedic` binary. `statusline` runs on every status-bar refresh of an agent, so it loads only its own small
// module (ADR-050); every other command loads the full CLI.
if (process.argv[2] === "statusline") (await import("./statusline.js")).runStatusline();
else await import("./main.js");

export {};
