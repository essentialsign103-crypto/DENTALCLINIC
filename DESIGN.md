---
name: "dental clinic Design System"
description: "Compact design rules for applying selected visual choices while preserving the existing product style."

# ─── Colors ───────────────────────────────────────────────
colors:
  # Brand
  primary:       "#007d9c"
  primaryStrong: "#164e63"
  primarySoft:   "#67e8f9"
  accent:        "#0891b2"

  # Surfaces
  surface:       "#f0fbfd"
  surfaceMuted:  "#d4f3f8"

  # Text & Border
  text:          "#0d1117"
  border:        "#0e2d3d"

  # Feedback
  success:       "#16A34A"
  warning:       "#D97706"
  danger:        "#DC2626"

# ─── Typography ───────────────────────────────────────────
typography:
  family:        "Geist, system-ui, sans-serif"
  displayFamily: "Geist, system-ui, sans-serif"
  monoFamily:    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
  source:        "Optional Google Font: https://fonts.google.com/specimen/Geist"
  weights:       "400, 500, 600, 700"
  defaultWeight: 600
  tone:          "sans"
---

# Design System Rules

## Selected Direction
- Color: Ocean - Clean cyan UI.
- Typography: Geist UI - Modern SaaS screens.
- Style: preserve the existing product style.

## Style Preservation
Keep the current visual style as the source of truth. Apply the selected color and typography choices without changing the product's existing layout language, component personality, visual metaphor, or brand feel.

Only adjust style details when needed for contrast, accessibility, consistency, responsive behavior, or clear component states.

## Design Tokens
- Primary color: #007d9c.
- Strong primary: #164e63.
- Soft primary: #67e8f9.
- Surface: #f0fbfd.
- Text: #0d1117.
- Border: #0e2d3d.
- Primary font: Geist, system-ui, sans-serif.
- Allowed weights: 400, 500, 600, 700.
- Default UI weight: 600.

## Implementation Rules
- Use the selected color and typography tokens first; avoid scattering raw one-off values.
- Preserve existing content, routes, interactions, layout structure, and component anatomy unless the user asks for deeper redesign.
- Do not introduce a new style family, visual metaphor, or component personality when style was intentionally skipped.
- Keep text readable, focus states visible, and interactive states clear.
- Verify desktop and mobile before finishing.
