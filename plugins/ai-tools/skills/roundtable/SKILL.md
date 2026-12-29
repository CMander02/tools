---
name: roundtable
description: Use for requested multi-model discussions (多模型圆桌, 让几个模型讨论). Skip ordinary code reviews.
allowed-tools: Bash Read Write Grep Glob
metadata:
  version: "0.2"
  release-status: internal
---

# Multi-model discussion

Use this workflow for a requested discussion among independent models. A normal review, debugging request or desire for a second opinion does not by itself authorize external model calls.

1. Identify the question, participating models, allowed context and requested number of rounds. Ask only for missing decisions that affect what can be shared. Keep the moderator separate from the participants.
2. Check the requested local CLIs with `--help`. In the first round give each participant the same question and authorized evidence without showing the others' answers. For Codex or Gemini, use the sibling [Codex](../codex/SKILL.md) or [Gemini CLI](../gemini-cli/SKILL.md) guide. For Claude Code, use a non-interactive read-only review, for example `claude -p --permission-mode plan "<question>"` when supported.
3. Compare claims against the evidence. If further rounds are requested, pass only the material disagreements and relevant evidence to each participant. Stop at agreement, the requested limit, or when another round cannot resolve the disagreement.
4. Report each participant's conclusion, shared findings, disagreements, actual round count and a recommendation. Identify unavailable participants. Never simulate their answers.

If the user supplies an existing roundtable runner or session archive, follow its own submission and query commands. This plugin does not bundle a runner. Preserve transcripts only in a requested location.
