---
description: "Large skill bodies and long or overlapping descriptions fill the context. Token budgets for SKILL.md files and how to stay in them."
---

# Skills that are too large or overlap (`WARN_SKILL_BUDGET`)

Keep skill bodies small and skill descriptions short and distinct.

| Property | Value |
|---|---|
| Diagnosis | Skill Hypertrophy |
| Type | `suggestion` |
| Default severity | warning |
| Auto-fix | no |
| Data source | configs |

## Why

Only a skill's name and description sit in the context at session start. When the agent decides a skill fits, it loads the whole body, and that body then stays in the context for the rest of the session. Three problems follow:

- **Too many descriptions** add up. Each one is small, about 100 tokens, but every skill a harness loads pays it in every session, used or not. A few dozen installed skills cost thousands of tokens before the user types anything.
- **A large body** costs its full size on every load, even when the request needs one paragraph of it. Skills are built for progressive disclosure: a short `SKILL.md` that links to reference files the agent opens only when needed.
- **Overlapping descriptions** make skills compete for the same requests. The agent may pick the wrong one, or load both and pay twice.

[`ERR_INVALID_SKILL`](ERR_INVALID_SKILL.md) checks whether a skill can be discovered at all (frontmatter, name, trigger). This rule checks what a valid skill costs, so the two have separate levels and options.

## What it checks

- **Size:** the body (everything after the frontmatter) above `tokens`. One finding per skill.
- **Descriptions:** per harness, the name and description tokens of every skill it loads (project and global), summed, above `descriptionTokens`. One finding per harness, listing the skills from the longest description down. The count matches the skill part of the startup load.
- **Overlap:** for every pair of skills that one harness loads, the similarity of their descriptions above `similarity`. One finding per pair. Similarity is Jaccard over content words:
  - lowercase;
  - trigger boilerplate such as "use", "when", "user", "asks" and "skill" is dropped;
  - simple suffixes are stripped, so "keywords" and "keyword" match.

  Skills without a description are left to `ERR_INVALID_SKILL`, and a symlinked skill counts once.

On a sample of real skill descriptions, skills that do the same job scored around 0.4, and skills that only share a topic (an SEO audit and a technical SEO audit, a content brief and a content strategy) stayed at 0.22 or below. The default threshold sits between the two.

## Examples

Bad: two skills for one job.

```markdown
---
name: cluster
description: Cluster and organize keywords into topical groups. Use when the user asks to group keywords.
---
```

```markdown
---
name: keywords
description: Cluster a list of keywords into topical groups mapped to pages.
---
```

Good: one skill, or descriptions that each name their own trigger.

```markdown
---
name: keyword-clusters
description: Cluster keywords into topical groups and map them to pages. Use when the user has a keyword list.
---
Short summary of the method. Details: [reference/clustering.md](reference/clustering.md).
```

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `tokens` | integer | `5000` | Body tokens above which a skill is reported. |
| `similarity` | number between 0 and 1 | `0.35` | Description similarity above which two skills are reported. |
| `descriptionTokens` | integer | `2000` | Total name and description tokens per harness above which the skill list is reported. |

```json
{ "rules": { "WARN_SKILL_BUDGET": ["on", { "tokens": 8000, "similarity": 0.5 }] } }
```

## How to disable

For the whole project, in `ctxmedic.config.json`:

```json
{ "rules": { "WARN_SKILL_BUDGET": "off" } }
```

For one skill, in its `SKILL.md`:

```markdown
<!-- ctxmedic-disable WARN_SKILL_BUDGET -- reference skill, loaded on purpose -->
```

A file-level comment in either skill of a pair silences the overlap finding for that pair. See [Configuring rules](README.md#configuring-rules) for levels, options and `ignores`.
