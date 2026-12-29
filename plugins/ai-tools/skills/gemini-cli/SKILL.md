---
name: gemini-cli
description: Run Gemini CLI when the user requests it (用 Gemini CLI, 让 Gemini 审查). Skip general research.
allowed-tools: Bash Read Write Grep Glob
metadata:
  version: "0.2"
  release-status: internal
---

# Gemini CLI

Use the requested Gemini CLI process for a specific task. A generic request for research, code review or another perspective does not identify Gemini. Share only authorized context.

1. Check `gemini --version` and `gemini --help` for the installed options. Keep the configured model unless the user specifies one.
2. For analysis, use `gemini --approval-mode plan -p "<task>" -o json` when the CLI supports plan mode. Inspect the response and any error field. For requested edits, use the narrowest available approval mode that permits the task.
3. Use `gemini --list-sessions` to identify a prior run and `gemini --resume <index> -p "<follow-up>" -o json` to resume it. Avoid `latest` when another run may be active.
4. Verify the result against local evidence. Report failures, incomplete work and quota limits. Do not switch providers or broaden permissions just to make a run succeed.
