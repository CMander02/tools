---
name: visualization-codex
description: Use with visualization for inline Pele diagrams in Codex chat, including requests for wider layouts.
metadata:
  version: "0.2"
  release-status: internal
---

# Pele diagrams in Codex

Use this guide for the Codex delivery step of [visualization](../visualization/SKILL.md). If selected first, consult that skill for the diagram workflow and use this guide only for inline delivery.

1. Read the sibling [structural diagram guide](../visualization/references/01-structural-pele.md). Render the Mermaid source with `node "<SKILL_DIR>/../visualization/scripts/render-pele.mjs"`, where `<SKILL_DIR>` is this file's directory. Use the user's language for labels.
2. Embed the generated SVG verbatim in a self-contained HTML fragment in the current chat's writable visualization directory. Keep the SVG `viewBox` and set `display: block; width: 100%; height: auto` on the SVG through scoped CSS. Use the structural guide's node colors and neutral edges. In its token mapping, use Codex's `--muted` for the alternate surface, `--border` for the border, `--destructive` for failure or blockers, and `--viz-series-*` for series. Put the escaped Mermaid source in a `<details open>` below the SVG. Let the fragment take its natural height. If scaling the horizontal graph makes labels hard to read on narrow screens, render a vertical layout of the same graph for narrow widths.
3. Include the Codex inline visualization reference in the final response using the fragment's absolute path. For a full-width request, use the host's wide mode, whose container can expand up to 1,024 px. For regular width, omit `mode`.

```text
visualize{"path":"<absolute-path>/diagram.html","mode":"wide"}
```

A fenced `mermaid` block delegates rendering and theming to Codex. Use that format in chat when the user explicitly asks for Codex's native Mermaid preview. For repository Markdown, standalone figures, scientific plots, 3D renders, and interactive comparisons, follow the sibling [visualization skill](../visualization/SKILL.md). If the inline HTML surface is unavailable, use that skill's standalone delivery for Pele diagrams.
