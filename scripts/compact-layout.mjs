#!/usr/bin/env node
// Tighten a draw.io diagram the way a person tidies one by hand, keeping its arrangement:
//   1. read the draft as a rectangle of rows (siblings that overlap vertically form a row;
//      boxes stacked inside one row cell form a column of rows; containers hold their own rows),
//   2. give every box its shortest width, where its text fills about 90% of it,
//   3. the row that needs the most width sets the width of the whole diagram (or container);
//      every other row is stretched to that width so all left and right edges line up:
//      boxes of the same style share the extra width equally, otherwise the widest box takes it;
//      rows with the same make-up (label | value rows in a card) share column widths,
//   4. heights hug the text; boxes in a row share one height,
//   5. gaps are short (24px), except where an arrow crosses them (48px), and next to plain
//      caption text (10px).
// Font sizes are not changed. Edges keep their source/target/ports; waypoints are dropped.
// Usage: node compact-layout.mjs --input in.drawio [--output out.drawio] [--fill 0.9] [--gap 24] [--arrow-gap 48]
import fs from 'node:fs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const input = arg('input');
if (!input) { console.error('Usage: node compact-layout.mjs --input in.drawio [--output out.drawio] [--fill 0.9] [--gap 24] [--arrow-gap 48]'); process.exit(2); }
const output = arg('output', input);
const FILL = Number(arg('fill', 0.9));         // text share of a box's width at its shortest
const GAP = Number(arg('gap', 24));            // gap between neighbouring boxes
const AGAP = Number(arg('arrow-gap', 48));     // gap an arrow runs through
const TGAP = Number(arg('text-gap', 10));      // gap next to plain caption text / between list rows
const PAD = Number(arg('pad', 14));            // container inner padding
const PADY = Number(arg('pady', 10));          // text padding inside a box, top/bottom
const MINPADX = 10;                            // never less than this left/right of the text
const MAXCJK = Number(arg('max-line', 16));    // a line longer than this (CJK chars) is split at punctuation
const LH = 1.4;                                // line height factor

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
  if (c >= 0x2e80 || (c >= 0xff00 && c <= 0xffef)) return 1;        // CJK + full-width punctuation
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

// lines of a label: [{u: width in em, fs}], explicit breaks kept, long plain lines balanced
function lines(c) {
  if (c.lines) return c.lines;
  const st = styleMap(c.style);
  const baseFs = Number(st.fontSize || 12);
  const html = st.html === '1';
  const v = c.value;
  if (!v.trim()) return (c.lines = []);
  const segs = html ? v.split(/<br\s*\/?>|<\/div>\s*<div[^>]*>|<\/p>\s*<p[^>]*>/i) : v.split('\n');
  const out = []; const full = []; let changed = false;
  const plainCell = isPlainText(c);
  const boldCell = (Number(st.fontStyle || 0) & 1) === 1;
  const newSegs = segs.map((seg) => {
    const fsM = [...seg.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    const fs = fsM.length ? Math.max(...fsM) : baseFs;
    const plain = (html ? seg.replace(/<[^>]+>/g, '') : seg).replace(/\s+/g, ' ').trim();
    if (!plain) { out.push({ u: 0, fs: fs * 0.6 }); full.push({ u: 0, fs: fs * 0.6 }); return seg; }
    const bold = boldCell || /<b>|<b\s|<strong|font-weight:\s*(bold|[6-9]00)/i.test(seg);
    // plain caption text wraps by itself; boxes get balanced breaks (only lines without inline markup)
    // a line wrapped in tags as a whole (<b>…</b>, <span style>…</span>) is split inside them
    const wrap = seg.trim().match(/^((?:<[^/][^>]*>)*)([^<]*)((?:<\/[^>]+>)*)$/);
    const parts = !plainCell && wrap ? balance(plain) : [plain];
    for (const p of parts) out.push({ u: units(p), fs, bold });
    full.push({ u: units(plain), fs, bold });
    if (parts.length < 2) return seg;
    changed = true;
    return wrap[1] + parts.join(html ? '<br>' : '\n') + wrap[3];   // break inside the tags: line height follows their font
  });
  // both versions are kept: split lines set the shortest width; a box that ends up wide
  // enough keeps its original lines (see setW)
  c.full = { lines: full, value: v };
  if (changed) c.value = newSegs.join(html ? '<br>' : '\n');
  return (c.lines = out);
}
function unsplitIfFits(c, w) {
  lines(c);
  if (!c.full || c.full.value === c.value) return;
  const tw = Math.max(0, ...c.full.lines.map((l) => l.u * l.fs * (l.bold ? BOLD : 1))) * shapeFactor(c)[0];
  if (tw / FILL <= w) { c.lines = c.full.lines; c.value = c.full.value; }
}
const BOLD = 1.06;                              // bold glyphs run wider
const textW = (c) => Math.max(0, ...lines(c).map((l) => l.u * l.fs * (l.bold ? BOLD : 1)));
// height of the text when it may wrap inside `avail` px
const textH = (c, avail = Infinity) => lines(c).reduce((a, l) => a + l.fs * LH * Math.max(1, Math.ceil((l.u * l.fs) / Math.max(1, avail) - 0.02)), 0);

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
const inside = (a, b) => a.x >= b.x - 2 && a.y >= b.y - 2 && a.x + a.w <= b.x + b.w + 2 && a.y + a.h <= b.y + b.h + 2 && a.w * a.h < b.w * b.h;
const kids = new Map(); const rootKids = [];
for (const c of verts) {
  const ra = abs.get(c.id); let best = null;
  for (const d of verts) {
    if (d === c) continue;
    const rd = abs.get(d.id);
    if (inside(ra, rd) && (!best || rd.w * rd.h < abs.get(best.id).w * abs.get(best.id).h)) best = d;
  }
  c.lparent = best ? best.id : null;
}
for (const c of verts) (c.lparent ? (kids.get(c.lparent) || kids.set(c.lparent, []).get(c.lparent)) : rootKids).push(c);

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
  const cols = bands(list, 'x', 'w').map((g) => (g.length === 1 ? cellNode(g[0]) : stack(g)));
  if (cols.length === 1) return cols[0];
  return { t: 'row', items: cols, ids: new Set(cols.flatMap((c) => [...c.ids])), key: 'row' };
}
const root = stack(rootKids);

// is there an edge between two nodes (any shapes inside them)?
const edges = cells.filter((c) => c.edge && c.source && c.target);
const linked = (a, b) => edges.some((e) => (a.ids.has(e.source) && b.ids.has(e.target)) || (a.ids.has(e.target) && b.ids.has(e.source)));
const plainLeaf = (n) => n.t === 'leaf' && isPlainText(n.cell);
const gapBetween = (a, b) => (linked(a, b) ? AGAP : plainLeaf(a) || plainLeaf(b) ? TGAP : GAP);
const sig = (n) => (n.t === 'row' ? n.items.map((i) => i.key).join('|') : null);

// ---------- widths ----------
function title(c) {
  if (!lines(c).length) return { w: 0, h: 0 };
  return { w: textW(c) + 2 * PAD, h: Math.ceil(textH(c) + 8) };
}
function leafW(c) {
  if (isFixed(c)) return c.w;
  if (isPlainText(c)) return units(c.value.replace(/<[^>]+>/g, '')) <= 8 ? Math.ceil(textW(c) + 4) : Math.min(Math.ceil(textW(c) + 4), 240);
  const tw = textW(c) * shapeFactor(c)[0];
  return Math.ceil(Math.max(tw / FILL, tw + 2 * MINPADX));
}
// shortest width of a node. Plain caption text is flexible: it wraps, so it never sets the width.
function minW(n) {
  if (n.minW !== undefined) return n.minW;
  let w;
  if (n.t === 'note') w = 0;
  else if (n.t === 'leaf') w = leafW(n.cell);
  else if (n.t === 'box') w = Math.max(minW(n.child) + 2 * PAD, title(n.cell).w);
  else if (n.t === 'row') w = colMins(n).reduce((a, b) => a + b, 0) + gaps(n).reduce((a, b) => a + b, 0);
  else w = Math.max(...n.items.map(minW));
  return (n.minW = w);
}
const gaps = (row) => row.items.slice(1).map((it, i) => gapBetween(row.items[i], it));
// rows of the same make-up inside one stack share column widths
// and boxes of the style most columns share get one width (the widest of them needs)
function topKey(row) {
  const count = new Map(); row.items.forEach((it) => count.set(it.key, (count.get(it.key) || 0) + 1));
  const [k, n] = [...count].sort((a, b) => b[1] - a[1])[0];
  return n > 1 ? k : null;
}
function colMins(row) {
  let ws = row.items.map(minW);
  if (row.peers) ws = ws.map((_, i) => Math.max(...row.peers.map((p) => minW(p.items[i]))));
  const k = topKey(row);
  if (k) { const m = Math.max(...row.items.map((it, i) => (it.key === k ? ws[i] : 0))); ws = ws.map((w, i) => (row.items[i].key === k ? m : w)); }
  return ws;
}
(function markPeers(n) {
  if (n.t === 'stack') {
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
  if (n.t === 'leaf' && !isPlainText(n.cell)) unsplitIfFits(n.cell, W);
  if (n.t === 'box') unsplitIfFits(n.cell, W - 2 * PAD);
  if (n.t === 'note') { n.w = Math.max(n.anchor.w, leafW(n.cell)); return; }
  if (n.t === 'box') setW(n.child, W - 2 * PAD);
  else if (n.t === 'stack') for (const r of n.items) setW(r, W);
  else if (n.t === 'row') {
    const mins = colMins(n); const gs = gaps(n);
    const ws = [...mins];
    let extra = W - mins.reduce((a, b) => a + b, 0) - gs.reduce((a, b) => a + b, 0);
    if (extra > 0) {
      // the style most columns share takes the extra equally; otherwise the widest column
      const k = topKey(n);
      let idx = k ? n.items.map((it, i) => (it.key === k ? i : -1)).filter((i) => i >= 0) : [mins.indexOf(Math.max(...mins))];
      idx = idx.filter((i) => !(n.items[i].t === 'leaf' && isFixed(n.items[i].cell)));
      if (!idx.length) idx = [mins.indexOf(Math.max(...mins))];
      // equal shares: level the chosen columns up to a common width first
      const pool = idx.reduce((a, i) => a + ws[i], 0) + extra;
      const each = pool / idx.length;
      if (idx.every((i) => ws[i] <= each)) idx.forEach((i) => { ws[i] = each; });
      else idx.forEach((i) => { ws[i] += extra / idx.length; });
    }
    n.items.forEach((it, i) => setW(it, ws[i]));
    n.gaps = gs;
  }
}

// ---------- heights ----------
function needH(n) {
  if (n.twins) return Math.max(...n.twins.map(ownH));
  return ownH(n);
}
function ownH(n) {
  if (n.t === 'leaf' || n.t === 'note') {
    const c = n.cell;
    if (isFixed(c)) return c.h;
    if (isPlainText(c)) return Math.ceil(textH(c, n.w - 4) + 4);
    return Math.ceil(textH(c, n.w - 2 * MINPADX) * shapeFactor(c)[1] + 2 * PADY);
  }
  if (n.t === 'box') return title(n.cell).h + needH(n.child) + 2 * PAD;
  if (n.t === 'row') return Math.max(...n.items.map(needH));
  return n.items.reduce((a, r) => a + needH(r), 0) + vgaps(n).reduce((a, b) => a + b, 0);
}
const vgaps = (st) => st.items.slice(1).map((it, i) => gapBetween(st.items[i], it));
// place a node at (x, y) with height H (rows stretch their boxes to the row height)
function place(n, x, y, H) {
  n.x = x; n.y = y; n.h = H;
  if (n.t === 'note') { n.cell.out = { x: n.anchor.x + (n.anchor.w - n.w) / 2, y, w: n.w, h: H }; return; }
  if (n.t === 'leaf') {
    const c = n.cell;
    if (isFixed(c)) c.out = { x: x + (n.w - c.w) / 2, y: y + (H - c.h) / 2, w: c.w, h: c.h };
    else c.out = { x, y, w: n.w, h: H };
  } else if (n.t === 'box') {
    n.cell.out = { x, y, w: n.w, h: H };
    n.cell.title = title(n.cell).h;
    place(n.child, x + PAD, y + PAD + n.cell.title, needH(n.child));
  } else if (n.t === 'row') {
    let cx = x;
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

// boxes of one style side by side whose insides have the same rows: their rows line up
(function markTwins(n) {
  if (n.t === 'row') {
    const boxes = n.items.filter((it) => it.t === 'box' && it.child.t === 'stack');
    const byKey = new Map(); for (const b of boxes) (byKey.get(b.key) || byKey.set(b.key, []).get(b.key)).push(b);
    for (const g of byKey.values()) {
      if (g.length < 2) continue;
      const len = g[0].child.items.length;
      if (!g.every((b) => b.child.items.length === len)) continue;
      for (let i = 0; i < len; i++) {
        const rows = g.map((b) => b.child.items[i]);
        if (rows.every((r) => (sig(r) || r.key) === (sig(rows[0]) || rows[0].key))) for (const r of rows) r.twins = rows;
      }
    }
  }
  for (const k of n.items || []) markTwins(k);
  if (n.child) markTwins(n.child);
})(root);

const origin = rootKids.length ? { x: Math.min(...rootKids.map((c) => abs.get(c.id).x)), y: Math.min(...rootKids.map((c) => abs.get(c.id).y)) } : { x: 0, y: 0 };
const W = minW(root);
setW(root, W);
const H = needH(root);
place(root, origin.x, origin.y, H);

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
    if (kids.get(c.id) && /(^|;)rounded=1/.test(c.style) && !/absoluteArcSize=1/.test(c.style)) {  // big boxes: fixed 16px corners
      c.style = `${c.style.replace(/(^|;)arcSize=[^;]*/g, '$1').replace(/;?$/, ';')}absoluteArcSize=1;arcSize=16;`.replace(/;;+/g, ';');
      text = setAttr(text, 'style', c.style);
    }
    if (kids.get(c.id) && c.title) {  // container label sits in its title band
      let st = c.style.replace(/(^|;)verticalAlign=[^;]*/g, '$1').replace(/(^|;)spacingTop=[^;]*/g, '$1');
      st = `${st.replace(/;?$/, ';')}verticalAlign=top;spacingTop=${Math.round(PAD / 2)};`.replace(/;;+/g, ';');
      text = setAttr(text, 'style', st);
    }
    if (c.value !== decode(attr(text.match(/^<mxCell\b[^>]*?\/?>/)[0], 'value') || '')) {
      text = setAttr(text, 'value', encode(c.value));
    }
  }
  if (c.edge) text = text.replace(/<Array as="points">[\s\S]*?<\/Array>/, '').replace(/<mxPoint[^>]*as="(?:sourcePoint|targetPoint)"[^>]*\/>/g, '');
  if (text !== c.raw) edits.push([c.index, c.raw.length, text]);
}
for (const [i, len, t] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, i) + t + out.slice(i + len);
out = out.replace(/pageWidth="[^"]*"/, `pageWidth="${fmt(origin.x + W + 10)}"`).replace(/pageHeight="[^"]*"/, `pageHeight="${fmt(origin.y + H + 10)}"`);
fs.writeFileSync(output, out);

const before = verts.reduce((a, c) => a + c.w * c.h, 0);
const after = verts.reduce((a, c) => a + (c.out ? c.out.w * c.out.h : c.w * c.h), 0);
const draftW = Math.max(...rootKids.map((c) => abs.get(c.id).x + abs.get(c.id).w)) - origin.x;
const draftH = Math.max(...rootKids.map((c) => abs.get(c.id).y + abs.get(c.id).h)) - origin.y;
console.log(JSON.stringify({ output, shapes: verts.length, draft: { w: Math.round(draftW), h: Math.round(draftH) }, size: { w: Math.round(W), h: Math.round(H) }, boxAreaChange: `${Math.round((after / before - 1) * 100)}%` }));
