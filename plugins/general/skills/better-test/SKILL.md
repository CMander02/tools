---
name: better-test
description: Design or review regression, unit and integration tests (补测试, 评审用例). Choose inputs and assertions.
metadata:
  version: "0.2"
  release-status: internal
---

# Design tests that survive refactoring

Honor the user's requirements and mandatory repository checks. Decide separately what to verify now and which cases to retain.

## What defect would escape without this case?

- Identify a plausible failure. A behavior-preserving edit may need only diff review. Reuse a reliable existing test or static check. A temporary input is enough for a one-time verification.
- Prioritize real defects, boundaries and cross-module contracts. For a cheap reproduction, check that it fails for the intended reason before the fix and passes afterwards.
- Exercise the smallest entry point that exposes the defect. Test a calculation directly and a database constraint through the database. Prefer extending a nearby case. Each input should catch a different error.

## Can this test detect a behavior change and survive an internal refactor?

- Derive expectations from requirements, independent examples or an external specification. Check observable results, errors, persisted state or requests. Avoid reproducing the implementation, checking private call order or testing mock data alone.
- For order deduplication, deliver one order twice and two different orders once each. Inventory should decrease once and twice respectively. The first case alone misses a filter that rejects every second order.
- Isolate data. Control the clock or random seed when relevant. Wait for observable completion of asynchronous actions.

Batch checks after related edits. Reuse passing results while the relevant code, tests, data, dependencies and environment are unchanged. Before combining cases, verify that the retained checks still catch the original defects. Stop once the goal and mandatory checks are met. Summarize results and residual risks.
