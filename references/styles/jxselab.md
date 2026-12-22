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
- Size steps: title 30–36 · section 24–26 · node name 20–22 · description 16–18. Keep one size per role. The compact script never changes font sizes.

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

You choose the arrangement, the text and the font sizes; `scripts/compact-layout.mjs` (SKILL.md step 9) then tidies it the way the team does by hand, so rough positions are fine:

- Draw the diagram as a rectangle of rows (portrait) or of columns inside rows (landscape). Shapes whose y-ranges overlap form a row; shapes stacked inside one slot of a row form a column; a shape drawn around others is their container.
- For overlapping layers, group each column and its labels together. Independent stacks pack from the inside out. Aligned table rows, overhanging icons and connector bends use a shared vertical mapping. Locked, borderless white margins and vertical dividers follow the content without reserving their full height.
- Treat low text fill, long straight arrows and oversized gaps as review prompts. Preserve the page dimensions separately with `--keep-page-size` when required. Do not stretch content to fill the page.
- Fit each box to its text height and width plus padding. Measure each row independently, including connector clearances. The widest row sets the rectangle width. Then expand shorter rows to align the outer edges. Share column widths only if they fit within this width. Leave alignment space in place and keep the original font sizes.
- Use separate image and text cells inside a group for an icon and short label. The script tries side-by-side placement if every pair fits and the row becomes shorter. Use `--keep-icon-layout` for an explicitly requested vertical arrangement. Repeated card rows with matching column centres share widths where clearance permits.
- For tables and repeated card grids, use the maximum required width in each column, including its header. Leave the corner above row labels empty. Keep outer cards equally tall within each row and size inner labels independently.
- Use 5px between unconnected rows, 8px between columns and 8px inside containers. Leave 5px next to plain captions, 20px for straight arrows and 32px for labelled or routed connectors. Keep parallel straight arrows short even when they share a source or target.
- A lone small box placed under one node of the row above (a side note, e.g. a problem under a flow step) stays under that node instead of becoming a row of its own.
- Keep each sentence on one line whenever it fits. Reserve `<br>` for distinct roles such as a title and description. The script estimates initial widths using punctuation, then checks each line against the final available width. Keep 4px above and below measured text. When estimating multiline labels, allow at least 6px per side. Plain caption text (no fill) wraps on its own and never sets the width.
- If `check-layout.mjs` reports an error after compacting (e.g. an edge through a shape), change the arrangement in the draft (move or reorder that shape) and compact again; do not hand-edit the compacted coordinates.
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
