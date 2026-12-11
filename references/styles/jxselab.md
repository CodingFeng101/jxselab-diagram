# Style: jxselab(江西智能软件工程团队)

The house style for every diagram this skill draws: flowcharts, architecture, mind maps, timelines, tables and long promo pages alike.
It was distilled from five promo pages; take the *style* (colour, type, shape, restraint), not their layouts.
For page-like layouts (cards, KPI strips, tables) declare `layout="free"` so the editor keeps positions.

## Tokens (draw.io style values)

| Token | Value | Use |
| --- | --- | --- |
| navy | `#12324A` | title / closing bars, the primary node, group headers |
| teal | `#0F7C80` | accent: headings, key numbers, edges, highlighted node |
| teal-soft | `#DCEFEF` | pills, table header, highlight node fill |
| card | `#EEF4F8` | cards, groups, containers, table body |
| problem | `#F6EEDF` + text `#8A5A1E` | problems / risks / bottlenecks only |
| ink | `#1A1A1A` | body text (near black, no light grey) |
| ink-2 | `#4A4A4A` | secondary text (never lighter) |
| line | `#C9D6DF` | dividers, container borders when needed |

Font `Microsoft YaHei`. Sizes: title 36 bold · subtitle 20 · KPI number 40 bold · section 26 bold · node/body 17–19 · note 15–16.
Shapes: `rounded=1;arcSize=8;strokeColor=none;` — no shadows, gradients, 3D or glossy shapes. At most 3 fill colours besides white.

## Canvas

- Portrait page: width 1200. Landscape: 1600 × 900. Plain diagrams: content decides.
- Outer margin 25, block gap 30, card padding 20–24.
- Brand: the team emblem. On a navy title bar use `assets/logo-on-dark.png`; on white use `assets/logo.png`. Place it at the left of the title bar, 90–100 px, vertically centred, and keep the title centred on the bar. Embed as an image cell: `shape=image;image=data:image/png,<base64>;` (no `;base64` — `;` separates style keys). Without room for it, put `assets/logo.png` at 60 px bottom-right of the page.

## Nodes and edges (flowcharts, architecture, trees, mind maps)

- Primary / start / key node: `fillColor=#12324A;fontColor=#FFFFFF;fontStyle=1;`
- Normal step: `fillColor=#EEF4F8;fontColor=#1A1A1A;`
- Highlight / output: `fillColor=#DCEFEF;fontColor=#0F7C80;fontStyle=1;`
- Decision: `rhombus;fillColor=#FFFFFF;strokeColor=#0F7C80;strokeWidth=2;`
- Problem / risk: `fillColor=#F6EEDF;fontColor=#8A5A1E;`
- Group / layer container: `fillColor=#EEF4F8;strokeColor=none;`, title 20 bold navy at top-left, members white `#FFFFFF`.
- Edge: `edgeStyle=orthogonalEdgeStyle;rounded=1;strokeColor=#0F7C80;strokeWidth=2;endArrow=block;endFill=1;`; labels 15 ink-2.
- Feedback / optional edge: the same plus `dashed=1;`.

## Page components (promo / summary pages)

- **Title bar**: navy, title white 36 bold + subtitle `#D5E3EC` 20.
- **KPI strip**: 3–4 equal cells, number teal 40 bold + label ink-2 17.
- **Table**: header teal-soft bold; rows alternate white / card; status as a teal-soft pill; money right-aligned bold.
- **Step flow**: 3–4 equal white cards inside a card, teal block arrows between.
- **Closing bar**: navy, conclusion white 28 bold + 1–2 lines.

## Examples

- `examples/promo-table-page.drawio` (+ `.png`): portrait promo page — title bar with logo, KPI strip, table with status pills, closing bar. Copy its cell styles rather than inventing new ones.
- `examples/flowchart.drawio` (+ `.png`): `flow-right` flowchart — navy start node, card steps with a grey second line, decision rhombus, teal-soft output, problem-colour issue node, dashed feedback edge with label.

## Rules

1. Navy only for the first and last bar of a page, or the one primary node of a diagram.
2. Counts and money figures become KPI cells, not body text.
3. Four or more blocks with the same fields become a table.
4. Body text ink, secondary ink-2; nothing lighter.
5. Same role, same size and style; one row shares one height.
6. The problem colour only ever means a problem.
