---
name: experiment
description: Plan or review experiments (实验设计, 对照组, 实验复盘), compare baselines and choose the next test.
metadata:
  version: "0.1"
  release-status: internal
---

# Experiment

Choose experiments by what their possible outcomes would teach you. Prefer a feasible test that can distinguish plausible explanations or change a decision at reasonable cost. When outcomes would lead to the same conclusion, choose a different test or stop.

## Before the experiment

Record the first four answers before seeing results. Use the project's existing experiment log if it has one. A short note is enough for a small test.

1. **What phenomenon do we want to understand?** Describe the observation, where it occurs, and what remains uncertain.
2. **Why run this experiment?** State the question or decision it will inform. Name the competing explanations when they matter. If the goal is exploratory, state what you want to learn.
3. **Which existing experiment should we compare it with?** Cite the closest comparable run or control and say what changes and what stays fixed. If no suitable comparison exists, establish one or treat the run as exploratory. Use consistent measurement conditions and account for variability when it could affect the conclusion.
4. **What do we predict under the current hypothesis?** Specify the outcome or metric, the expected direction or range, and what would count against the hypothesis. When useful, state what a competing hypothesis predicts for the same test. For an exploratory run, record which observations would motivate a follow-up.

## After the experiment

Report what happened using the observed results, the comparison, and a link or path to evidence when available.

5. **What did the result change in our understanding?** Compare the observed outcome with the recorded prediction. State which explanations gained or lost support and what remains unresolved. If noise, a confound, or an execution failure prevented a conclusion, identify the limitation. For a retrospective with no recorded prediction, mark it as unrecorded and label any post hoc explanation.
6. **What is the next experiment given what we learned?** Name one next test and the uncertainty its outcomes could resolve. Repeat the comparison if the main uncertainty is measurement variability. Stop when the decision is adequately supported or no feasible test would change it.

Answer only the questions relevant to the stage the user is in. For planning, leave questions 5 and 6 pending until results exist. For a review, preserve the original predictions and identify missing evidence. Run experiments only within the user's requested scope.
