# Style: team-navy-teal(可信人工智能创新团队)

Standard: `reference-images/image7–11.png` of the project. Use `layout="free"` so the editor keeps card positions.

## Canvas

- Portrait long page: width 1200, height as content needs.
- Landscape slide: 1600 × 900.
- Outer margin 25; gap between blocks 30; card padding 24.

## Tokens (draw.io style values)

| Token | Value | Use |
| --- | --- | --- |
| navy | `#12324A` | header and closing bars only |
| teal | `#0F7C80` | headings inside cards, key numbers, row numbers |
| teal-soft | `#DCEFEF` | status pills, table header |
| card | `#EEF4F8` | card / table body background |
| problem | `#F6EEDF` + text `#8A5A1E` | "problem / bottleneck" cards only |
| ink | `#1A1A1A` | body text (near black, not light grey) |
| ink-2 | `#4A4A4A` | secondary text (never lighter than this) |
| line | `#C9D6DF` | dividers |

Font `Microsoft YaHei`. Sizes: page title 36 bold · bar subtitle 20 · KPI number 44 bold · section title 26 bold · body 18 · note 16.
Cards: `rounded=1;arcSize=6;strokeColor=none;`. No shadows, no gradients.

## Components

- **Header bar**: navy, rounded, title white 36 bold + subtitle `#D5E3EC` 20.
- **KPI strip**: 3–4 equal cells, number teal 44 bold + label ink-2 18. Use whenever the content has counts or amounts.
- **Table**: replaces ≥4 cards with the same fields. Header row teal-soft, bold; body rows alternate `#FFFFFF` / card; status as a teal-soft pill; amounts right-aligned bold.
- **Step flow**: 3 equal white cards inside a card, arrow `endArrow=block;strokeWidth=3;strokeColor=teal`.
- **Closing bar**: navy, conclusion white 28 bold + 1–2 lines.

## Rules

1. Navy only for the first and last bar.
2. Any count or money figure goes into the KPI strip, not body text.
3. ≥4 blocks with the same fields → table, not cards.
4. Body text ink, secondary ink-2; no lighter greys.
5. Same role, same size; all cards in a row share height.
