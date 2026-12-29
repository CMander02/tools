---
name: codex
description: Run a separate Codex CLI on request (exec, resume, review). Skip Codex product questions.
metadata:
  version: "0.2"
  release-status: internal
---

# Codex CLI

Use this workflow only when the user requests a separate Codex process. A mention of Codex, a request to edit code in this session, or a question about Codex settings does not require another model call.

1. Verify `codex --version` and `codex exec --help`. Use the requested model and reasoning level when supported. Otherwise keep the configured defaults.
2. Use the intended project directory. Limit context to the requested task. For analysis, start with `codex exec --sandbox read-only -C "<project>" "<task>"`. A review of current changes can use `codex exec review --uncommitted`. Use `--sandbox workspace-write` only for authorized edits.
3. To continue an identified run, use `codex exec resume <session-id> "<follow-up>"`. Use `--last` only if the latest run in this directory is the intended one. Use `codex exec resume --help` for version-specific options.
4. Check the exit status and relevant diagnostics. Verify findings or edits against the project. Report any missing permissions or unavailable commands and include the session ID when useful.
