---
name: test-budget
description: Choose which tests to run (测试范围), investigate flaky or slow suites, or prune redundant tests.
metadata:
  version: "0.2"
  release-status: internal
---

# Select checks for a change

Follow user requirements and mandatory repository checks. Use these questions to select the remaining checks.

## What uncertainty would another check resolve?

- Review the diff for changes that clearly preserve behavior, such as a spelling correction in a comment. Consider the consequences of an error. Even a one-line change to a deletion condition warrants checking both deleted and retained rows with isolated data.
- For a behavior change, identify the failure a caller would observe. Pick the smallest existing set of tests that can catch it. Use temporary inputs if needed. Check affected callers of a changed shared interface.
- Batch checks after related edits. Reuse passing results while relevant source, tests, inputs, dependencies and environment are unchanged. Diagnose the first relevant failure. Rerun what can explain it or verify the fix. Stop when the uncertainty is resolved and required checks pass.

## What future defect would escape without a permanent test?

- Skip a new test if no specific defect is at stake or a reliable test, compiler, type checker or static analysis already catches it. One-time probes can stay temporary.
- Prefer extending nearby cases for defects, boundary conditions and cross-module contracts. When practical, reproduce the defect before the fix and verify the corrected behavior afterwards. Test observable outcomes to allow refactoring.
- Before merging cases, identify the retained check that still catches the original failure. Shared line coverage, few failures or slow execution alone do not prove duplication.

For suite cleanup, slow tests or intermittent failures, consult the [maintenance guide](references/maintenance.md). Use measured costs and project requirements. Keep required checks and assertions intact.

Summarize the checks performed and their results. Identify material gaps and explain any decision to skip verification.
