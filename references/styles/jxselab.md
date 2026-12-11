# Style: jxselab(江西智能软件工程团队)

The team's visual style. It sets only how things look — colours, fonts, shape and edge styles.
It does not set the arrangement, orientation, page size or which components to use: those follow `references/layout-rules.md` and the request. It does set spacing density (below).

## Colours (draw.io style values)

| Token | Value | Use |
| --- | --- | --- |
| navy | `#12324A` | strongest emphasis: the primary node, a title bar, group headers |
| teal | `#0F7C80` | accent: headings, key numbers, edges, highlighted text |
| teal-soft | `#DCEFEF` | highlight fills, labels/pills, table headers |
| card | `#EEF4F8` | ordinary shapes, groups, containers |
| problem | `#F6EEDF` + text `#8A5A1E` | problems / risks / bottlenecks only |
| ink | `#1A1A1A` | body text (near black) |
| ink-2 | `#4A4A4A` | secondary text (nothing lighter) |
| line | `#C9D6DF` | dividers, borders when one is needed |
| on-navy | `#FFFFFF` / `#D5E3EC` | text on navy: main / secondary |

Use no colours outside this table (white `#FFFFFF` is allowed for backgrounds and shapes).

## Type

- Font `Microsoft YaHei` on every text (`fontFamily=Microsoft YaHei;`).
- Bold (`fontStyle=1`) for titles, node names and key numbers; regular for descriptions.
- Size steps: title 30–36 · section 24–26 · node name 17–19 · description 15–16. Keep one size per role.

## Shapes

- `rounded=1;arcSize=8–12;strokeColor=none;` filled shapes, no outline by default.
- No shadows, gradients, 3D, glossy or sketch styles.

## Shape styles by role

- Primary / start / key node: `fillColor=#12324A;fontColor=#FFFFFF;fontStyle=1;`
- Normal node: `fillColor=#EEF4F8;fontColor=#1A1A1A;`
- Highlight / output: `fillColor=#DCEFEF;fontColor=#0F7C80;fontStyle=1;`
- Decision: `rhombus;fillColor=#FFFFFF;strokeColor=#0F7C80;strokeWidth=2;`
- Problem / risk: `fillColor=#F6EEDF;fontColor=#8A5A1E;`
- Group / container: `fillColor=#EEF4F8;strokeColor=none;`, title bold navy, members white `#FFFFFF`.
- Table: header `#DCEFEF` bold navy text; body rows white / `#EEF4F8` alternating.

## Edges

- `edgeStyle=orthogonalEdgeStyle;rounded=1;strokeColor=#0F7C80;strokeWidth=2;endArrow=block;endFill=1;`
- Feedback / optional: the same plus `dashed=1;`.
- Labels: 15, ink-2, `labelBackgroundColor=#FFFFFF;`.

## Density and alignment

The team wants full, tight diagrams — short arrows, text that fills its box, strict alignment. These spacing values override the 40px gaps in `references/layout-rules.md`.

You choose the arrangement (which boxes sit in which row and column), the text and the font sizes. Exact sizes and coordinates are computed by `scripts/compact-layout.mjs` (see SKILL.md step 9), so rough positions are fine:

- Place boxes on a clear grid: boxes in one row share roughly one y, boxes in one column roughly one x. The script snaps them to shared tracks with 28px gaps.
- Node text 20–24px. Boxes stretched wider than their text (to line up with a row) get a bigger font from the script, up to 24px for body text, so text fills about 80% of the box.
- Break long lines by meaning with `<br>` (at a comma or between phrases), 1–3 balanced lines. Lines without `<br>` are broken at punctuation by the script.
- Cells meant to touch (table cells, stacked list rows) should touch in your draft; the script keeps them touching.
- Containers only need to enclose their children; the script makes them hug with 14px padding.
- Load the result with `scripts/load-as-saved.mjs` so the editor's layout correction does not widen the gaps again.

## Rules

1. Navy is the strongest emphasis: use it sparingly (a few shapes at most).
2. The problem colour only ever means a problem.
3. Body text ink, secondary ink-2; no lighter greys.
4. Shapes with the same role share the same style.

## Examples

Show the style only; their layouts are not templates.

- `examples/compact-flow.drawio` (+ `.png`): the target density — short arrows, full text, strict grid.
- `examples/flowchart.drawio` (+ `.png`): a flowchart (colours and shape roles).
- `examples/promo-table-page.drawio` (+ `.png`): a promo page with a table.
