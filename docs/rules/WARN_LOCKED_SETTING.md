---
description: "A cloned repository or a pull request could switch off secret checks. Why ctxmedic locks its security rules and who can unlock them."
---

# Project config cannot turn off security rules (`WARN_LOCKED_SETTING`)

Project config cannot turn off or hide security rules.

| Property | Value |
|---|---|
| Diagnosis | Tampered Chart |
| Type | `problem` |
| Default severity | warning |
| Auto-fix | no |
| Data source | configs |
| Locked | yes |

## Why

`ctxmedic.config.json`, `ignores` and `ctxmedic-disable` comments live in the repository. A cloned repository or a single pull request could add `{ "rules": { "CRIT_SECRET_LEAK": "off" } }` and a leaked key would no longer show up, with CI still green. Security rules are therefore **locked**: settings checked into the project cannot weaken them, and every attempt is reported here.

Locked today: [`CRIT_SECRET_LEAK`](CRIT_SECRET_LEAK.md) and this rule itself. Secret masking in output and the limit on writes outside the project have no setting at all, so no config can change them.

## What it reports

For a locked rule, ctxmedic ignores each of these and reports it:

| Setting | Example | What happens instead |
|---|---|---|
| Rule level `"off"`, `"warning"` or `"info"` | `"CRIT_SECRET_LEAK": "off"` | The rule runs and keeps the severity it picks. `"on"` and `"critical"` are fine. |
| `ignores` that match every file of a finding | `"ignores": [".mcp.json"]` | The finding stays. |
| A `ctxmedic-disable` comment that would silence a finding | `<!-- ctxmedic-disable -->` | The finding stays; the comment is reported here, not as unused. |

The message names the file and line of the setting: `ctxmedic.config.json: "CRIT_SECRET_LEAK": "off" would hide CRIT_SECRET_LEAK; security rules ignore project settings`.

## Unlocking, for the user only

The person running ctxmedic can unlock a rule for one run:

```bash
ctxmedic checkup --unlock CRIT_SECRET_LEAK
CTXMEDIC_UNLOCK=CRIT_SECRET_LEAK ctxmedic checkup
```

Both forms take comma-separated rule ids and work for `checkup`, `treat`, `savings`, `consult` and `ui`. With a rule unlocked, project settings apply to it as to any other rule. The run also changes in three ways:

- The report says so: a warning line in the terminal, a banner in the UI, and `unlocked` (rule and `--unlock` or `CTXMEDIC_UNLOCK`) in `checkup --json`.
- An unlocked run keeps its own Health Score trend in the history.
- Unlocking a rule that is not locked is an error.

In CI, `CTXMEDIC_UNLOCK` lives in the workflow file, where a reviewer sees it, not in `ctxmedic.config.json`.

## How to disable

You can't, from the project: this rule is locked too. Remove the setting it reports, or unlock the rule it protects for your run, as shown above.
