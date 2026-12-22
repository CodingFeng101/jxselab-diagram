#!/usr/bin/env node
// Tighten a draw.io diagram the way a person tidies one by hand, keeping its arrangement:
//   1. read the draft as a rectangle of rows (siblings that overlap vertically form a row;
//      boxes stacked inside one row cell form a column of rows; containers hold their own rows),
//   2. fit each box to its own text and padding before sharing column widths,
//   3. the row that needs the most width sets the width of the whole diagram (or container);
//      every other row is stretched to that width so all left and right edges line up:
//      equalise similar boxes and matching columns only if they fit;
//      spread any spare width among flexible boxes,
//   4. heights hug the text; boxes in a row share one height,
//   5. gaps are short (5px vertically, 8px horizontally), except where an arrow crosses them (20px), and next to plain
//      caption text (5px).
// Regular layouts drop waypoints. Overlapping layers share a vertical mapping with their waypoints.
// Usage: node compact-layout.mjs --input in.drawio [--output out.drawio] [--keep-breaks] [--keep-icon-layout] [--keep-page-size]
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { isBackdrop, checkLayout } from './check-layout.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const input = arg('input');
if (!input) { console.error('Usage: node compact-layout.mjs --input in.drawio [--output out.drawio] [--fill 0.9] [--gap 8] [--arrow-gap 20]'); process.exit(2); }
const output = arg('output', input);
const FILL = Number(arg('fill', 0.9));         // text share of a box's width at its shortest
const GAP = Number(arg('gap', 8));            // gap between neighbouring boxes
const AGAP = Number(arg('arrow-gap', 20));     // gap an arrow runs through
const TGAP = Number(arg('text-gap', 5));      // gap next to plain caption text / between list rows
const PAD = Number(arg('pad', 8));            // container inner padding
const PADY = Number(arg('pady', 4));          // text padding inside a box, top/bottom
const MINPADX = 10;                            // never less than this left/right of the text
const MAXCJK = Number(arg('max-line', 16));    // a line longer than this (CJK chars) is split at punctuation
const LH = 1.4;                                // line height factor
const keepBreaks = process.argv.includes('--keep-breaks');

const src = fs.readFileSync(input, 'utf8');

// ---------- parse ----------
// attributes are scanned in order, so `style="…"` inside a value is never mistaken for the cell's own
const ATTR = /\s([\w:.-]+)=(?:"([^"]*)"|'([^']*)')/g;
const attr = (tag, name) => { for (const m of tag.matchAll(ATTR)) if (m[1] === name) return m[2] ?? m[3]; return undefined; };
const setAttr = (cellText, name, val) => {
  const start = cellText.match(/^<mxCell\b[^>]*?\/?>/)[0];
  let found = false;
  let tag = start.replace(ATTR, (m, k) => { if (k !== name) return m; found = true; return ` ${k}="${val}"`; });
  if (!found) tag = tag.replace(/^<mxCell\b/, `<mxCell ${name}="${val}"`);
  return tag + cellText.slice(start.length);
};
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#xa;|&#10;/gi, '\n').replace(/&amp;/g, '&');
const encode = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const styleMap = (s = '') => Object.fromEntries(s.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return i < 0 ? [kv, true] : [kv.slice(0, i), kv.slice(i + 1)]; }));

const cells = [];
for (const m of src.matchAll(/<mxCell\b[^>]*?(?:\/>|>[\s\S]*?<\/mxCell>)/g)) {
  const text = m[0];
  const start = text.match(/^<mxCell\b[^>]*?\/?>/)[0];
  const geo = text.match(/<mxGeometry\b[^>]*?(?:\/>|>[\s\S]*?<\/mxGeometry>)/);
  const g = geo ? geo[0].match(/^<mxGeometry\b[^>]*?\/?>/)[0] : '';
  cells.push({
    raw: text, index: m.index, id: attr(start, 'id'), parent: attr(start, 'parent'),
    vertex: attr(start, 'vertex') === '1', edge: attr(start, 'edge') === '1',
    source: attr(start, 'source'), target: attr(start, 'target'),
    value: decode(attr(start, 'value') || ''), style: attr(start, 'style') || '',
    x: Number(attr(g, 'x') || 0), y: Number(attr(g, 'y') || 0),
    w: Number(attr(g, 'width') || 0), h: Number(attr(g, 'height') || 0), relative: attr(g, 'relative') === '1',
  });
}
const byId = new Map(cells.map((c) => [c.id, c]));

// ---------- text ----------
const PUNCT = /[，、；：。,;:）)]/;
const charW = (ch) => {
  const c = ch.codePointAt(0);
  if (c >= 0x2190 && c <= 0x21ff || c >= 0x2e80 || (c >= 0xff00 && c <= 0xffef)) return 1;        // CJK + full-width punctuation
  if (/[A-Z]/.test(ch)) return 0.66;
  if (/[a-z0-9]/.test(ch)) return 0.56;
  if (ch === ' ') return 0.3;
  return 0.45;
};
const units = (s) => [...s].reduce((a, ch) => a + charW(ch), 0);

// split a long line at the punctuation marks nearest its ideal break points; never mid-phrase
function balance(line) {
  const chars = [...line]; const total = units(line);
  if (total <= MAXCJK) return [line];
  const n = Math.ceil(total / MAXCJK);
  const cum = []; let u = 0; for (const ch of chars) { u += charW(ch); cum.push(u); }
  const cuts = [];
  for (let k = 1; k < n; k++) {
    const goal = total * k / n; const lo = cuts.length ? cuts[cuts.length - 1] : 0;
    let best = -1; let bd = Infinity;
    for (let i = lo; i < chars.length - 1; i++) {
      const d = Math.abs(cum[i] - goal);
      if (PUNCT.test(chars[i]) && d < total / n * 0.45 && d < bd) { bd = d; best = i + 1; }
    }
    if (best > 0) cuts.push(best);
  }
  const out = []; let prev = 0;
  for (const c of [...cuts, chars.length]) { if (c > prev) out.push(chars.slice(prev, c).join('')); prev = c; }
  return out;
}

function availableWidth(c, width) {
  const st = styleMap(c.style);
  const inset = 2 * Number(st.spacing ?? 2) + Number(st.spacingLeft || 0) + Number(st.spacingRight || 0);
  return (Math.floor(width) - inset - (inset ? 2 : 0)) / shapeFactor(c)[0];
}
// Keep explicit breaks. Check the draft width first, then the final aligned width.
function lines(c, available) {
  if (available === undefined && c.lines) return c.lines;
  const st = styleMap(c.style);
  const baseFs = Number(st.fontSize || 12);
  const html = st.html === '1';
  let v = c.originalValue ??= c.value;
  // Only join plain Chinese continuations. Preserve headings, lists and styled runs.
  if (!keepBreaks && !/<(?!br\s*\/?>)/i.test(v) && /[，、；]/.test(v)) {
    const joined = v.replace(/([，、；\u4e00-\u9fff])(?:<br\s*\/?>|\r?\n)(?=[\u4e00-\u9fff])/gi, '$1');
    if (joined !== v && !/<br|\n/i.test(joined) && units(joined) * baseFs * (Number(st.fontStyle) & 1 ? BOLD : 1) <= (available ?? availableWidth(c, c.w))) v = joined;
  }
  if (!v.trim()) return (c.lines = []);
  const segs = html ? v.split(/<br\s*\/?>|<\/div>\s*<div[^>]*>|<\/p>\s*<p[^>]*>/i) : v.split('\n');
  const out = []; let changed = false;
  const plainCell = isPlainText(c);
  const limit = available ?? availableWidth(c, c.w);
  const boldCell = (Number(st.fontStyle || 0) & 1) === 1;
  const newSegs = segs.map((seg) => {
    const fsM = [...seg.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    const fs = fsM.length ? Math.max(...fsM) : baseFs;
    const plain = (html ? seg.replace(/<[^>]+>/g, '') : seg).replace(/\s+/g, ' ').trim();
    if (!plain) { out.push({ u: 0, fs: fs * 0.6 }); return seg; }
    const bold = (boldCell && !/font-weight:\s*(normal|400)/i.test(seg)) || /<b>|<b\s|<strong|font-weight:\s*(bold|[6-9]00)/i.test(seg);
    // plain caption text wraps by itself; boxes get balanced breaks (only lines without inline markup)
    // a line wrapped in tags as a whole (<b>…</b>, <span style>…</span>) is split inside them
    const wrap = seg.trim().match(/^((?:<[^/][^>]*>)*)([^<]*)((?:<\/[^>]+>)*)$/);
    const fits = units(plain) * fs * (bold ? BOLD : 1) <= limit;
    const parts = !keepBreaks && !plainCell && wrap && !fits ? balance(plain) : [plain];
    const flexible = !bold && !seg.includes('<') && /[一-鿿]/.test(plain);
    for (const p of parts) out.push({ u: units(p), fs, bold, flexible });
    if (parts.length < 2) return seg;
    changed = true;
    return wrap[1] + parts.join(html ? '<br>' : '\n') + wrap[3];   // break inside the tags: line height follows their font
  });
  c.value = changed ? newSegs.join(html ? '<br>' : '\n') : v;
  return (c.lines = out);
}
const BOLD = 1.06;                              // bold glyphs run wider
const textW = (c) => Math.max(0, ...lines(c).map((l) => l.u * l.fs * (l.bold ? BOLD : 1)));
// height of the text when it may wrap inside `avail` px
const rowCount = (l, width) => Math.max(1, Math.ceil(l.u * l.fs / Math.max(1, width) - (l.flexible ? 0 : 0.02)));
const textH = (c, avail = Infinity) => lines(c).reduce((a, l) => a + l.fs * LH * rowCount(l, avail), 0);

function isPlainText(c) {
  const st = styleMap(c.style);
  return st.text === true || st.strokeColor === 'none' && (!st.fillColor || st.fillColor === 'none');
}
function isFixed(c) {
  const st = styleMap(c.style);
  return st.shape === 'image' || !!st.image || !c.value.replace(/<[^>]+>/g, '').trim();
}
const shapeFactor = (c) => { const st = styleMap(c.style); return st.rhombus || st.shape === 'rhombus' ? [1.6, 1.9] : st.ellipse || st.shape === 'ellipse' ? [1.3, 1.4] : [1, 1]; };

// ---------- logical tree (real containers + shapes drawn around shapes) ----------
const verts = cells.filter((c) => c.vertex && !c.relative && !byId.get(c.parent)?.edge);
const abs = new Map();
const absOf = (c) => {
  if (abs.has(c.id)) return abs.get(c.id);
  const p = byId.get(c.parent);
  const o = p && p.vertex ? absOf(p) : { x: 0, y: 0 };
  const r = { x: o.x + c.x, y: o.y + c.y, w: c.w, h: c.h };
  abs.set(c.id, r); return r;
};
verts.forEach(absOf);
const endpoints = new Set(cells.filter(c => c.edge).flatMap(e => [e.source, e.target]));
const decor = new Set(verts.filter(c => !endpoints.has(c.id) && isBackdrop(c.style, c.value, c)));
const content = verts.filter(c => !decor.has(c));
const inside = (a, b) => a.x >= b.x - 2 && a.y >= b.y - 2 && a.x + a.w <= b.x + b.w + 2 && a.y + a.h <= b.y + b.h + 2 && a.w * a.h < b.w * b.h;
const kids = new Map(); const rootKids = [];
for (const c of content) {
  const ra = abs.get(c.id); let best = null;
  for (const d of content) {
    if (d === c) continue;
    const rd = abs.get(d.id);
    if (inside(ra, rd) && (!best || rd.w * rd.h < abs.get(best.id).w * abs.get(best.id).h)) best = d;
  }
  c.lparent = best ? best.id : null;
}
for (const c of content) (c.lparent ? (kids.get(c.lparent) || kids.set(c.lparent, []).get(c.lparent)) : rootKids).push(c);

// ---------- arrangement: stacks of rows of columns ----------
// node: {t:'leaf'|'box'|'row'|'stack', cell?, child?, items?, ids:Set}
function bands(list, lo, hi) {   // group by overlap along one axis
  const out = [];
  for (const c of [...list].sort((a, b) => abs.get(a.id)[lo] - abs.get(b.id)[lo])) {
    const r = abs.get(c.id); const a0 = r[lo]; const a1 = r[lo] + r[hi];
    const b = out.find((bd) => a0 < bd.e - 4 && a1 > bd.s + 4);
    if (b) { b.list.push(c); b.e = Math.max(b.e, a1); } else out.push({ s: a0, e: a1, list: [c] });
  }
  return out.sort((a, b) => a.s - b.s).map((b) => b.list);
}
function cellNode(c) {
  const ks = kids.get(c.id);
  const n = ks ? { t: 'box', cell: c, child: stack(ks) } : { t: 'leaf', cell: c };
  // An empty horizontal band follows its siblings' width, unlike a fixed icon.
  const parent = byId.get(c.lparent);
  n.band = !ks && parent && !c.value.trim() && !endpoints.has(c.id) &&
    c.w >= parent.w * 0.9 && c.w >= 4 * c.h && !/(?:shape=|image=|ellipse|locked=1)/.test(c.style);
  n.ids = new Set([c.id, ...(ks ? n.child.ids : [])]);
  n.key = c.style;
  return n;
}
function stack(list) {
  const bs = bands(list, 'y', 'h');
  const rows = [];
  bs.forEach((b, i) => {
    // a lone narrow box under one node of the row above is a side note of that node: it stays under it
    const prev = rows[rows.length - 1];
    if (b.length === 1 && prev && prev.t === 'row' && i > 0) {
      const r = abs.get(b[0].id);
      const span = (l) => [Math.min(...l.map((c) => abs.get(c.id).x)), Math.max(...l.map((c) => abs.get(c.id).x + abs.get(c.id).w))];
      const [x0, x1] = span(bs[i - 1]);
      const over = bs[i - 1].filter((c) => { const q = abs.get(c.id); return r.x < q.x + q.w && r.x + r.w > q.x; });
      if (r.w < 0.5 * (x1 - x0) && over.length === 1) {
        const anchor = prev.items.find((it) => it.ids.has(over[0].id));
        if (anchor && !kids.get(b[0].id)) { const n = cellNode(b[0]); n.t = 'note'; n.anchor = anchor; rows.push(n); return; }
      }
    }
    rows.push(rowOf(b));
  });
  if (rows.length === 1) return rows[0];
  return { t: 'stack', items: rows, ids: new Set(rows.flatMap((r) => [...r.ids])), key: 'stack' };
}
function rowOf(list) {
  const groups = bands(list, 'x', 'w');
  if (groups.length === 1 && list.length > 1) {
    // Neither axis separates these layers. Never recurse on the same set.
    layered = true;
    return { t: 'layers', ids: new Set(list.map(c => c.id)) };
  }
  const cols = groups.map((g) => (g.length === 1 ? cellNode(g[0]) : stack(g)));
  if (cols.length === 1) return cols[0];
  return { t: 'row', items: cols, ids: new Set(cols.flatMap((c) => [...c.ids])), key: 'row' };
}
let layered = decor.size > 0;
// Match repeated card grids by their column centres, not by cell IDs or colours.
const cardRows = bands(rootKids.filter(c => kids.has(c.id)), 'y', 'h')
  .map(row => row.sort((a, b) => a.x - b.x));
const centre = c => c.x + c.w / 2;
for (const row of cardRows) {
  const peers = cardRows.filter(other => other.length === row.length &&
    row.every((c, i) => Math.abs(centre(c) - centre(other[i])) <= 2));
  const targets = row.map((c, i) => Math.max(...peers.map(other => other[i].w)));
  const aligned = row.length > 1 && peers.length > 1 && row.every((c, i) =>
    !i || centre(c) - centre(row[i - 1]) >= (targets[i] + targets[i - 1]) / 2 + 12);
  if (aligned) row.forEach((c, i) => {
    const delta = targets[i] - c.w;
    if (!delta) return;
    layered = true;
    const surfaces = kids.get(c.id).filter(k => !k.value && k.w === c.w && k.parent === c.id);
    for (const part of [c, ...surfaces]) {
      const box = abs.get(part.id);
      box.x -= delta / 2;
      box.w += delta;
    }
  });
  const pairs = row.map((c, i) => {
    const children = kids.get(c.id);
    if (children.length !== 2 || c.value || children.some(k => k.parent !== c.id || kids.has(k.id))) return;
    const icon = children.find(k => styleMap(k.style).shape === 'image');
    const label = children.find(k => isPlainText(k) && k.value && !/<|\n/.test(k.value));
    if (!icon || !label || icon.y + icon.h > label.y || icon.w > 64 || icon.h > 64) return;
    const w = aligned ? targets[i] : c.w;
    const labelW = Math.ceil(textW(label)) + 6;
    if (lines(label).length !== 1) return;
    const total = icon.w + TGAP + labelW;
    const height = Math.max(icon.h, Math.ceil(textH(label)) + 4);
    return { c, icon, label, w, labelW, total, height };
  });
  if (!pairs.every(Boolean)) continue;
  layered = true;
  const horizontal = !process.argv.includes('--keep-icon-layout') &&
    pairs.every(p => p.total + 2 * MINPADX <= p.w && p.height < p.icon.h + textH(p.label));
  for (const { c, icon, label, w, labelW, total } of pairs) {
    const box = abs.get(c.id);
    if (!horizontal) continue;
    const x = box.x + (w - total) / 2;
    const mid = box.y + box.h / 2;
    Object.assign(abs.get(icon.id), { x, y: mid - icon.h / 2 });
    Object.assign(abs.get(label.id), { x: x + icon.w + TGAP, y: mid - label.h / 2, w: labelW });
  }
}
const root = stack(rootKids);

// is there an edge between two nodes (any shapes inside them)?
const edges = cells.filter((c) => c.edge && c.source && c.target);
const linksBetween = (a, b) => edges.filter((e) => (a.ids.has(e.source) && b.ids.has(e.target)) || (a.ids.has(e.target) && b.ids.has(e.source)));
const plainLeaf = (n) => n.t === 'leaf' && isPlainText(n.cell);
function gapBetween(a, b, vertical = false) {
  if (vertical && a.cell && repair?.expand.has(a.cell.id)) return Math.max(24, TGAP);
  const links = linksBetween(a, b);
  if (!links.length) return plainLeaf(a) || plainLeaf(b) ? TGAP : vertical ? Math.min(GAP, TGAP) : GAP;
  const needsRoom = links.some(e => {
    if (e.value.trim() || e.raw.includes('as="points"')) return true;
    const s = abs.get(e.source), t = abs.get(e.target), st = styleMap(e.style);
    const dx = s.x + s.w * (st.exitX ?? 0.5) - t.x - t.w * (st.entryX ?? 0.5);
    const dy = s.y + s.h * (st.exitY ?? 0.5) - t.y - t.h * (st.entryY ?? 0.5);
    return Math.min(Math.abs(dx), Math.abs(dy)) > 8;
  });
  return needsRoom ? Math.max(32, AGAP) : AGAP;
}
const sig = (n) => (n.t === 'row' ? n.items.map((i) => i.key).join('|') : null);

// ---------- widths ----------
function title(c) {
  if (!lines(c).length) return { w: 0, h: 0 };
  // The child already has top padding. Only reserve the title and its top inset here.
  const measured = measurements?.heights[c.id];
  const h = measured ? measured + Math.round(PAD / 2) : Math.ceil(textH(c) + 8);
  return { w: (measurements?.widths[c.id] ?? textW(c)) + 2 * PAD, h: h + (repair?.expand.has(c.id) ? 20 : 0) };
}
let lineLimit = Infinity;
function leafW(c) {
  if (isFixed(c)) return c.w;
  if (isPlainText(c) && measurements?.widths[c.id]) return measurements.widths[c.id] + Math.max(4, c.w - availableWidth(c, c.w) + 4);
  if (isPlainText(c)) {
    const width = Math.ceil(textW(c) + Math.max(4, c.w - availableWidth(c, c.w)));
    return units(c.value.replace(/<[^>]+>/g, '')) <= MAXCJK ? width : Math.min(width, 240);
  }
  const ink = measurements?.widths[c.id];
  if (ink && shapeFactor(c)[0] === 1) {
    const inset = c.w - availableWidth(c, c.w);
    return Math.ceil(ink + Math.max(inset, 2 * MINPADX));
  }
  let tw = textW(c) * shapeFactor(c)[0];
  // Only ordinary Chinese prose can soft-wrap. Keep headings and styled runs intact.
  if (Number.isFinite(lineLimit) && styleMap(c.style).whiteSpace === 'wrap' && shapeFactor(c)[0] === 1) {
    const tokens = c.originalValue.replace(/<[^>]*>/g, ' ').match(/[a-z0-9_.@-]+/gi) || [];
    const limit = Math.max(lineLimit, ...tokens.map(units));
    tw = Math.max(0, ...lines(c).map(l =>
      l.fs * (l.flexible ? Math.min(l.u, limit) : l.u * (l.bold ? BOLD : 1))));
  }
  return Math.ceil(Math.max(tw / FILL, tw + 2 * MINPADX));
}
// shortest width of a node. Plain caption text is flexible: it wraps, so it never sets the width.
function minW(n) {
  if (n.minW !== undefined) return n.minW;
  let w;
  if (n.t === 'note') w = 0;
  else if (n.t === 'leaf') w = n.band ? 4 * n.cell.h : leafW(n.cell);
  else if (n.t === 'box') w = Math.max(minW(n.child) + 2 * PAD, title(n.cell).w);
  else if (n.grid) w = gridWidths(n.grid).reduce((a, b) => a + b, 0) + (n.grid.cols - 1) * GAP;
  else if (n.t === 'row') w = n.items.map(minW).reduce((a, b) => a + b, 0) + gaps(n).reduce((a, b) => a + b, 0);
  else w = Math.max(...n.items.map(minW));
  return (n.minW = w);
}
const gaps = (row) => row.items.slice(1).map((it, i) => gapBetween(row.items[i], it));
// Prefer the most common style when allocating leftover width.
function topKey(row) {
  const count = new Map(); row.items.forEach((it) => count.set(it.key, (count.get(it.key) || 0) + 1));
  const [k, n] = [...count].sort((a, b) => b[1] - a[1])[0];
  return n > 1 ? k : null;
}
// Alignment may spend spare width, never increase the width of the widest row.
function alignedWidths(row, budget) {
  let ws = row.items.map(minW);
  const fits = widths => widths.reduce((a, b) => a + b, 0) <= budget;
  if (row.peers) {
    const shared = ws.map((_, i) => Math.max(...row.peers.map(p => minW(p.items[i]))));
    if (fits(shared)) ws = shared;
    else if (row.items.every(it => it.t === 'box')) splitGrid = true;
  }
  const key = topKey(row);
  if (!key) return ws;
  const widest = Math.max(...ws.map((w, i) => row.items[i].key === key ? w : 0));
  const equal = ws.map((w, i) => row.items[i].key === key ? widest : w);
  return fits(equal) ? equal : ws;
}
// A table reserves a common width per column, including the empty corner above row labels.
function gridWidths(grid) {
  return Array.from({length: grid.cols}, (_, i) => Math.max(...grid.rows.map(r => {
    const item = r.items[i - r.skip];
    return item ? minW(item) : 0;
  })));
}
function markGrids(stack) {
  const rows = stack.items;
  const matches = (a, b, offset = 0) => b?.t === 'row' && a.items.length === b.items.length + offset &&
    b.items.every((it, i) => it.cell && Math.abs(abs.get(it.cell.id).x - abs.get(a.items[i + offset].cell.id).x) <= 2);
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i];
    if (first.t !== 'row' || first.grid || !first.items.every(it => it.cell)) continue;
    const body = [];
    for (let j = i; matches(first, rows[j]); j++) {
      const row = rows[j];
      if (row.items.some(it => endpoints.has(it.cell.id) || isFixed(it.cell) && it.t === 'leaf')) break;
      body.push(row);
    }
    if (body.length < 2) continue;
    const header = rows[i-1];
    const hasHeader = !header?.grid && matches(first, header, 1);
    if (!hasHeader && !first.items.some(it => it.t === 'box') && body.length < 3) continue;
    const grid = { cols: first.items.length, rows: hasHeader ? [header, ...body] : body };
    for (const row of grid.rows) {
      row.grid = grid;
      row.skip = first.items.length - row.items.length;
    }
    i += body.length - 1;
  }
}
(function markPeers(n) {
  if (n.t === 'stack') {
    markGrids(n);
    const groups = new Map();
    for (const r of n.items) if (r.t === 'row') (groups.get(sig(r)) || groups.set(sig(r), []).get(sig(r))).push(r);
    for (const g of groups.values()) if (g.length > 1) for (const r of g) r.peers = g;
  }
  for (const k of n.items || []) markPeers(k);
  if (n.child) markPeers(n.child);
})(root);

// stretch a node to width W
function setW(n, W) {
  n.w = W;
  // Reflow each paragraph independently once aligned rows have their final widths.
  if (n.t === 'leaf' && !isPlainText(n.cell)) {
    n.available = availableWidth(n.cell, W);
    lines(n.cell, n.available);
  }
  if (n.t === 'box') lines(n.cell, W - 2 * PAD);
  if (n.t === 'note') { n.w = Math.max(n.anchor.w, leafW(n.cell)); return; }
  if (n.t === 'box') setW(n.child, W - 2 * PAD);
  else if (n.t === 'stack') for (const r of n.items) setW(r, W);
  else if (n.grid) {
    const ws = gridWidths(n.grid);
    const extra = W - (ws.length - 1) * GAP - ws.reduce((a, b) => a + b, 0);
    const start = n.grid.rows[0].skip;
    for (let i = start; i < ws.length; i++) ws[i] += extra / (ws.length - start);
    n.indent = n.skip ? ws[0] + GAP : 0;
    n.items.forEach((it, i) => setW(it, ws[i + n.skip]));
    n.gaps = Array(n.items.length - 1).fill(GAP);
  } else if (n.t === 'row') {
    const gs = gaps(n);
    const budget = W - gs.reduce((a, b) => a + b, 0);
    const ws = alignedWidths(n, budget);
    const extra = budget - ws.reduce((a, b) => a + b, 0);
    if (extra > 0) {
      // the style most columns share takes the extra equally; otherwise the widest column
      const k = topKey(n);
      let idx = k ? n.items.map((it, i) => (it.key === k ? i : -1)).filter((i) => i >= 0) : [ws.indexOf(Math.max(...ws))];
      idx = idx.filter((i) => !(n.items[i].t === 'leaf' && isFixed(n.items[i].cell)));
      if (!idx.length) idx = [ws.indexOf(Math.max(...ws))];
      const pool = idx.reduce((a, i) => a + ws[i], 0);
      idx.forEach(i => { ws[i] += pool ? extra * ws[i] / pool : extra / idx.length; });
    }
    n.items.forEach((it, i) => setW(it, ws[i]));
    n.gaps = gs;
  }
}

// ---------- heights ----------
function needH(n) {
  if (n.t === 'leaf' || n.t === 'note') {
    const c = n.cell;
    if (isFixed(c)) return c.h;
    if (isPlainText(c)) return Math.ceil((measurements?.heights[c.id] ?? textH(c, n.w - 4)) + 4);
    const measured = measurements?.heights[c.id];
    if (measured && shapeFactor(c)[1] === 1) {
      return measured + 2 * PADY;
    }
    const padding = lines(c).length > 1 ? Math.max(6, PADY) : PADY;
    return Math.ceil(textH(c, n.available) * shapeFactor(c)[1] + 2 * padding);
  }
  if (n.t === 'box') return title(n.cell).h + needH(n.child) + 2 * PAD;
  if (n.t === 'row') return Math.max(...n.items.map(needH));
  return n.items.reduce((a, r) => a + needH(r), 0) + vgaps(n).reduce((a, b) => a + b, 0);
}
const vgaps = (st) => st.items.slice(1).map((it, i) => gapBetween(st.items[i], it, true));
// place a node at (x, y) with height H (rows stretch their boxes to the row height)
function place(n, x, y, H) {
  n.x = x; n.y = y; n.h = H;
  if (n.t === 'note') { n.cell.out = { x: n.anchor.x + (n.anchor.w - n.w) / 2, y, w: n.w, h: H }; return; }
  if (n.t === 'leaf') {
    const c = n.cell;
    if (isFixed(c) && !n.band) c.out = { x: x + (n.w - c.w) / 2, y: y + (H - c.h) / 2, w: c.w, h: c.h };
    else c.out = { x, y, w: n.w, h: H };
    if (repair?.labels.has(c.id) && !endpoints.has(c.id) && isPlainText(c) && styleMap(c.style).align === 'left') {
      c.out.w = Math.min(c.out.w, leafW(c));
    }
  } else if (n.t === 'box') {
    n.cell.out = { x, y, w: n.w, h: H };
    n.cell.title = title(n.cell).h;
    place(n.child, x + PAD, y + PAD + n.cell.title, needH(n.child));
  } else if (n.t === 'row') {
    let cx = x + (n.indent || 0);
    n.items.forEach((it, i) => {
      if (i) cx += n.gaps[i - 1];
      const h = it.t === 'stack' ? needH(it) : H;
      place(it, cx, y + (H - h) / 2, h);
      cx += it.w;
    });
  } else {
    let cy = y; const gs = vgaps(n);
    n.items.forEach((r, i) => { if (i) cy += gs[i - 1]; const h = needH(r); place(r, x, cy, h); cy += h; });
  }
}

const origin = verts.length ? { x: Math.min(...verts.map(c => abs.get(c.id).x)), y: Math.min(...verts.map(c => abs.get(c.id).y)) } : { x: 0, y: 0 };
const draftW = Math.max(origin.x, ...verts.map(c => abs.get(c.id).x + abs.get(c.id).w)) - origin.x;
const draftH = Math.max(origin.y, ...verts.map(c => abs.get(c.id).y + abs.get(c.id).h)) - origin.y;
// Fit independent stacks from the leaves up. Keep aligned table cells on the
// same track and leave connected subtrees to the shared coordinate map.
function fitStack(c) {
  const children = kids.get(c.id) || [];
  const box = abs.get(c.id);
  const parts = new Map(children.map(k => [k, fitStack(k)]));
  const subtree = [c, ...Array.from(parts.values()).flat()];
  if (!children.length || c.value.trim() || subtree.some(k => endpoints.has(k.id))) return subtree;
  const rows = bands(children, 'y', 'h');
  if (rows.length < 2 || rows.some(r => r.length !== 1)) return subtree;
  // Separate columns of a matrix must not collapse their row heights independently.
  if (children.some(k => kids.has(k.id) && abs.get(k.id).w >= box.w * 0.9)) return subtree;
  // The first row may sit below an overhanging badge owned by a sibling.
  let bottom = abs.get(rows[0][0].id).y;
  for (const [k] of rows) {
    const r = abs.get(k.id);
    const gap = isPlainText(k) ? TGAP : GAP;
    const shift = Math.max(0, r.y - bottom - gap);
    for (const part of parts.get(k)) abs.get(part.id).y -= shift;
    if (!kids.has(k.id) && k.value && isPlainText(k)) {
      const available = availableWidth(k, r.w);
      lines(k, available);
      r.h = Math.min(r.h, Math.ceil(textH(k, available)) + 4);
    }
    bottom = r.y + r.h;
  }
  const siblings = kids.get(c.lparent) || rootKids;
  const shared = siblings.some(k => k !== c && kids.has(k.id) && k.y === c.y && k.h === c.h);
  if (!shared && box.y + box.h - bottom > GAP) box.h = bottom - box.y + PADY;
  return subtree;
}

function compactLayers() {
  rootKids.forEach(fitStack);
  const ranges = [];
  for (const c of content) {
    const { y, h, w } = abs.get(c.id);
    const bottom = y + h;
    const pad = w <= 2 && h <= 2 ? Math.max(12, AGAP / 4) : PADY;
    if (!c.value.trim() || !isPlainText(c)) ranges.push([y - pad, y + pad], [bottom - pad, bottom + pad]);
    if (c.value.trim()) {
      const avail = availableWidth(c, w);
      lines(c, avail);
      const height = Math.min(h, Math.ceil(textH(c, avail) * 1.25 / LH) + 4);
      const align = styleMap(c.style).verticalAlign;
      const top = y + (align === 'top' ? 0 : align === 'bottom' ? h - height : (h - height) / 2);
      ranges.push([top - 2, top + height + 2]);
    } else if ((!kids.has(c.id) && w > 2) || styleMap(c.style).ellipse) ranges.push([y, bottom]);
  }
  for (const c of decor) {
    const { y, h } = abs.get(c.id);
    ranges.push([y, y + Math.min(h, 1)], [y + h - Math.min(h, 1), y + h]);
  }
  const cuts = [];
  let end = origin.y;
  for (const [a, b] of ranges.sort((a, b) => a[0] - b[0])) {
    if (a > end) cuts.push([end, a]);
    end = Math.max(end, b);
  }
  const mapY = y => Math.round(y - cuts.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(y, b) - a), 0));
  for (const c of verts) {
    const r = abs.get(c.id);
    c.out = { ...r, y: mapY(r.y), h: mapY(r.y + r.h) - mapY(r.y) };
  }
  return mapY;
}
const mapY = layered && compactLayers();
const extent = (axis, size) => Math.max(...verts.map(c => c.out[axis] + c.out[size])) - origin[axis];
// Rebalance only a run that actually left one or two characters on a separate line.
const words = new Intl.Segmenter('zh', { granularity: 'word' });
function rebalance(run) {
  const mid = units(run) / 2;
  const cuts = [...words.segment(run)].filter(w => w.index && w.isWordLike);
  const distance = w => Math.abs(units(run.slice(0, w.index)) - mid);
  const cut = cuts.sort((a, b) => distance(a) - distance(b))[0]?.index;
  return cut ? run.slice(0, cut) + '<br>' + run.slice(cut) : run;
}

// Retry downward connectors using the rendered label bounds in diagram coordinates.
function routeAroundLabel(edge, text, hit) {
  const s = byId.get(edge.source)?.out, t = byId.get(edge.target)?.out;
  const obstacle = byId.get(hit)?.out, b = repair.bounds[hit];
  const st = styleMap(edge.style);
  if (!s || !t || !obstacle || !b || st.exitY !== '1' || st.entryY !== '0' || s.y + s.h >= t.y) return text;
  const tx = t.x + t.w * Number(st.entryX ?? 0.5);
  const left = obstacle.x + b.left - 12, right = obstacle.x + b.right + 12;
  const x = [left, right].filter(v => v >= s.x + PAD && v <= s.x + s.w - PAD)
    .sort((a, b) => Math.abs(a-tx) - Math.abs(b-tx))[0];
  if (x === undefined) return text;
  const straight = x >= t.x + PAD && x <= t.x + t.w - PAD;
  if (!straight && repair.step === 1) return text;
  let style = edge.style.replace(/(^|;)(exitX|entryX|edgeStyle|noEdgeStyle)=[^;]*/g, '$1');
  style += ';exitX=' + ((x-s.x)/s.w).toFixed(6) + ';entryX=' + ((straight ? x-t.x : tx-t.x)/t.w).toFixed(6) + ';noEdgeStyle=1;';
  if (!straight) {
    const bottom = obstacle.y + b.bottom;
    if (t.y - bottom < 18) return text;
    const parent = byId.get(edge.parent)?.out;
    const y = Math.round((bottom + t.y)/2 - (parent?.y || 0));
    const points = [x, tx].map(v => '<mxPoint x="' + Math.round(v - (parent?.x || 0)) + '" y="' + y + '"/>').join('');
    text = text.replace(/<mxGeometry\b([^>]*?)\s*\/>/, '<mxGeometry$1></mxGeometry>')
      .replace('</mxGeometry>', '<Array as="points">' + points + '</Array></mxGeometry>');
  }
  return setAttr(text, 'style', style);
}

function serialize(W, H) {
  // ---------- write back ----------
  const fmt = (n) => String(Math.round(n));
  let out = src;
  const edits = [];
  for (const c of cells) {
    let text = c.raw;
    if (c.vertex && c.out) {
      const r = c.out;
      const p = byId.get(c.parent);
      const po = p && p.vertex && p.out ? p.out : { x: 0, y: 0 };
      text = text.replace(/<mxGeometry\b[^>]*?(\/?)>/, (g) => {
        let s = g;
        for (const [k, v] of [['x', r.x - po.x], ['y', r.y - po.y], ['width', r.w], ['height', r.h]]) {
          s = new RegExp(`\\s${k}="`).test(s) ? s.replace(new RegExp(`\\s${k}="[^"]*"`), ` ${k}="${fmt(v)}"`) : s.replace(/<mxGeometry\b/, `<mxGeometry ${k}="${fmt(v)}"`);
        }
        return s;
      });
      let style = c.style;
      // A soft-wrapped line should not touch a card edge or the arrow beside it.
      if (!layered && !kids.has(c.id) && !isPlainText(c) && c.lines?.some(l => l.flexible) &&
          /whiteSpace=wrap/.test(style) && !/(^|;)spacing(Left|Right)?=/.test(style)) {
        style = style.replace(/;?$/, ';spacingLeft=5;spacingRight=5;');
        text = setAttr(text, 'style', style);
      }
      if (!layered && kids.get(c.id) && /(^|;)rounded=1/.test(c.style) && !/absoluteArcSize=1/.test(c.style)) {  // big boxes: fixed 16px corners
        style = `${c.style.replace(/(^|;)arcSize=[^;]*/g, '$1').replace(/;?$/, ';')}absoluteArcSize=1;arcSize=16;`.replace(/;;+/g, ';');
        text = setAttr(text, 'style', style);
      }
      if (kids.get(c.id) && c.title) {  // container label sits in its title band
        let st = style.replace(/(^|;)verticalAlign=[^;]*/g, '$1').replace(/(^|;)spacingTop=[^;]*/g, '$1');
        // draw.io adds the cell's general spacing to spacingTop.
        const inset = Math.round(PAD / 2);
        const top = measurements?.heights[c.id] ? Math.max(0, inset - Number(styleMap(style).spacing ?? 2)) : inset;
        st = `${st.replace(/;?$/, ';')}verticalAlign=top;spacingTop=${top};`.replace(/;;+/g, ';');
        text = setAttr(text, 'style', st);
      }
      if (!layered && !keepBreaks && measurements && /html=1/.test(c.style)) {
        for (const [id, run] of measurements.orphans) {
          if (id === c.id) c.value = c.value.split(/(<br\s*\/?>)/i).map(s => s === run ? rebalance(s) : s).join('');
        }
      }
      if (c.value !== decode(attr(text.match(/^<mxCell\b[^>]*?\/?>/)[0], 'value') || '')) {
        text = setAttr(text, 'value', encode(c.value));
      }
    }
    // Snap near-vertical fan-out and fan-in ports after the columns have been rounded.
    if (c.edge && !layered && c.source && c.target) {
      const s = byId.get(c.source)?.out, t = byId.get(c.target)?.out, st = styleMap(c.style);
      if (s && t && st.exitY === '1' && st.entryY === '0' && !Number(st.exitDx) && !Number(st.entryDx)) {
        const from = Math.round(s.x) + Math.round(s.w) * Number(st.exitX);
        const to = Math.round(t.x) + Math.round(t.w) * Number(st.entryX);
        // An incoming edge to a nested column must clear the parent's left-hand title.
        const parent = byId.get(byId.get(c.target).lparent);
        const header = parent?.out;
        const clear = header && header.x + textW(parent) + 2 * PAD;
        if (parent?.title && styleMap(parent.style).align === 'left' &&
            s.y + s.h <= header.y && to < clear && clear < Math.min(t.x + t.w, s.x + s.w) - PAD) {
          const style = c.style.replace(/exitX=[^;]*/, 'exitX=' + ((clear - s.x) / s.w).toFixed(6))
            .replace(/entryX=[^;]*/, 'entryX=' + ((clear - t.x) / t.w).toFixed(6));
          text = setAttr(text, 'style', style);
        } else if (repair?.sources.has(c.source) && s.w > t.w && to > s.x && to < s.x + s.w) {
          // Separate adjacent branches when the bypass runs close to the next port.
          let x = to;
          for (const [id, label] of repair.hits) {
            if (byId.get(id).source !== c.source) continue;
            const clearX = byId.get(label).out.x + repair.bounds[label].right + 32;
            if (x < clearX && clearX < Math.min(t.x + t.w, s.x + s.w) - PAD) x = clearX;
          }
          const style = c.style.replace(/exitX=[^;]*/, 'exitX=' + ((x-s.x)/s.w).toFixed(6))
            .replace(/entryX=[^;]*/, 'entryX=' + ((x-t.x)/t.w).toFixed(6));
          text = setAttr(text, 'style', style);
        } else if (repair?.groups.has(byId.get(c.source).lparent) && t.w > s.w && from > t.x && from < t.x + t.w) {
          text = setAttr(text, 'style', c.style.replace(/entryX=[^;]*/, 'entryX=' + ((from-t.x)/t.w).toFixed(6)));
        } else if (Math.abs(from - to) <= 8 && from !== to) {
          const exit = Number(st.entryX) === 0.5;
          const box = exit ? s : t;
          const x = ((exit ? to : from) - Math.round(box.x)) / Math.round(box.w);
          if (x > 0 && x < 1 && (exit || Number(st.exitX) === 0.5)) {
            const key = exit ? 'exitX' : 'entryX';
            text = setAttr(text, 'style', c.style.replace(new RegExp(key + '=[^;]*'), key + '=' + x.toFixed(6)));
          }
        }
      }
    }
    if (c.edge && layered) {
      const base = abs.get(c.parent)?.y ?? 0;
      text = text.replace(/<mxPoint\b[^>]*>/g, point => attr(point, 'as') === 'offset' ? point :
        point.replace(/\by="([^"]+)"/, (_, y) => 'y="' + (mapY(base + Number(y)) - mapY(base)) + '"'));
    } else if (c.edge) text = text.replace(/<Array as="points">[\s\S]*?<\/Array>/, '').replace(/<mxPoint[^>]*as="(?:sourcePoint|targetPoint)"[^>]*\/>/g, '');
    const hit = repair?.hits.get(c.id);
    if (hit) text = routeAroundLabel(c, text, hit);
    if (text !== c.raw) edits.push([c.index, c.raw.length, text]);
  }
  for (const [i, len, t] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, i) + t + out.slice(i + len);
  if (!process.argv.includes('--keep-page-size')) {
    out = out.replace(/pageWidth=(["'])[^"']*\1/, `pageWidth="${fmt(origin.x + W + (origin.x ? 10 : 0))}"`).replace(/pageHeight=(["'])[^"']*\1/, `pageHeight="${fmt(origin.y + H + (origin.y ? 10 : 0))}"`);
  }
  return out;
}

function resetWidths(n) {
  n.minW = undefined;
  if (n.cell) {
    n.cell.lines = undefined;
    n.cell.value = n.cell.originalValue ?? n.cell.value;
  }
  if (n.child) resetWidths(n.child);
  for (const item of n.items || []) resetWidths(item);
}

let measurements, splitGrid, repair;
function layout(limit, maxWidth = Infinity, rendered, retry) {
  repair = retry;
  splitGrid = false;
  measurements = rendered;
  lineLimit = limit;
  if (!layered) resetWidths(root);
  const W = layered ? extent('x', 'w') : minW(root);
  if (W >= maxWidth) return null;
  if (!layered) setW(root, W);
  const H = layered ? extent('y', 'h') : needH(root);
  if (!layered) place(root, origin.x, origin.y, H);

  const out = serialize(W, H);
  const report = checkLayout(out);
  const after = verts.reduce((a, c) => a + (c.out ? c.out.w * c.out.h : c.w * c.h), 0);
  let rows = 0;
  for (const c of verts) {
    if (!c.out || kids.has(c.id) || !c.lines) continue;
    const width = Math.max(1, availableWidth(c, c.out.w));
    for (const l of c.lines) rows += rowCount(l, width);
  }
  return { W, H, out, report, after, rows, limit, splitGrid };
}

// Use one local browser for all trials and check again after fitting the measured heights.
async function renderTrials(trials, viewer) {
  const script = fileURLToPath(new URL('./measure-layout.py', import.meta.url));
  const proc = spawn('python', ['-X', 'utf8', script, viewer], { windowsHide: true });
  proc.on('error', e => console.error(e.message));
  proc.stdin.on('error', e => console.error(e.message));
  proc.stderr.pipe(process.stderr);
  const replies = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  async function measure(batch) {
    proc.stdin.write(JSON.stringify(batch.map(t => t.out)) + '\n');
    const reply = await replies.next();
    if (reply.done) throw new Error('Browser did not return measurements');
    return JSON.parse(reply.value);
  }
  try {
    const metrics = await measure(trials);
    const fitted = trials.map((t, i) => layout(t.limit, Infinity, metrics[i]));
    const checked = await measure(fitted);
    // Keep each retry isolated from other widths. Grow only the affected title band.
    if (!layered) for (let i = 0; i < fitted.length; i++) {
      const {crossings, bounds} = checked[i];
      if (!crossings.length) continue;
      const hits = new Map(crossings);
      const labels = new Set(hits.values());
      const sources = new Set(), groups = new Set();
      for (const id of hits.keys()) {
        const edge = byId.get(id);
        sources.add(edge.source);
        const group = byId.get(edge.target)?.lparent;
        if (group) groups.add(group);
      }
      for (let step = 1; step <= 3; step++) {
        const expand = step === 3 ? labels : new Set();
        const next = layout(trials[i].limit, Infinity, metrics[i], {hits, labels, sources, groups, bounds, step, expand});
        const [visual] = await measure([next]);
        if (!visual.crossings.length && !visual.clipped.length && !next.report.errors) {
          fitted[i] = next;
          checked[i] = visual;
          break;
        }
      }
    }
    return fitted.map((t, i) => ({ ...t, visual: checked[i], rows: checked[i].rows || t.rows }));
  } finally {
    proc.stdin.end();
  }
}

const initial = layout(Infinity);
let trials = [initial];
if (!layered && !keepBreaks) {
  for (const limit of [25, 24, 20, 18, 16, 14, 13, 12, 11.5, 11, 10]) {
    const trial = layout(limit, initial.W);
    if (trial && !trials.some(t => t.out === trial.out)) trials.push(trial);
  }
}
const viewer = process.env.LOCALAPPDATA + '/Programs/CanvasAnvil/resources/app/dist/drawio/js/viewer-static.min.js';
if (fs.existsSync(viewer) && (src.includes('whiteSpace=wrap') || edges.length)) {
  try {
    trials = await renderTrials(trials, viewer);
  } catch (err) {
    console.error('Render check unavailable, using estimated sizes.', err.message);
  }
}
const base = trials[0];
const unsafe = t => t.report.errors || t.report.issues.some(i => i.rule === 'text-overflow') ||
  t.visual?.clipped.length || t.visual?.crossings.length;
// Aligned rows may have spare space. Score the whole rectangle and actual line count.
const cost = r => r.W * r.H / (base.W * base.H) +
  0.25 * (r.rows - base.rows) / Math.max(1, base.rows) + (r.visual?.orphans.length || 0);
const safe = trials.filter(t => !unsafe(t) && (unsafe(base) || t === base || (t.W <= base.W && t.W * t.H < base.W * base.H)));
const aligned = safe.filter(t => !t.splitGrid && !t.visual?.orphans.length);
const candidates = aligned.length ? aligned : safe;
const lowest = Math.min(...candidates.map(cost));
// A small saving is not worth making a whole row of neighbouring cards taller.
const best = candidates.filter(t => cost(t) <= lowest + 0.04)
  .sort((a, b) => a.H - b.H || cost(a) - cost(b))[0] ?? base;
if (best.visual) {
  const { orphans, clipped, crossings } = best.visual;
  console.error(JSON.stringify({ orphans: orphans.map(([id]) => id), clipped, crossings }));
  if (clipped.length || crossings.length) process.exit(1);
}
const { W, H, out, after, report } = best;
fs.writeFileSync(output, out);

const before = verts.reduce((a, c) => a + c.w * c.h, 0);
if (Math.round(H) >= Math.round(draftH) && Math.round(W) >= Math.round(draftW)) {
  const remaining = report.issues.filter(i => ['large-gap', 'excess-padding', 'low-text-fill', 'long-arrow'].includes(i.rule));
  if (remaining.length) console.error(JSON.stringify({ warning: 'No size reduction; review remaining whitespace', remaining }));
}
console.log(JSON.stringify({ output, rendered: Boolean(best.visual), shapes: verts.length, draft: { w: Math.round(draftW), h: Math.round(draftH) }, size: { w: Math.round(W), h: Math.round(H) }, boxAreaChange: `${Math.round((after / before - 1) * 100)}%` }));
