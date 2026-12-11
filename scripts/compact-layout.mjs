#!/usr/bin/env node
// Compact a draw.io diagram while keeping its arrangement:
//   1. measure each label and balance long lines at punctuation,
//   2. size every box to its text (+ padding),
//   3. snap siblings onto a shared grid (columns/rows from their edges) and size the grid
//      tracks like CSS grid auto-sizing, so columns share x/width, rows share y/height,
//      and every gap is the same short gutter (touching cells, e.g. tables, stay touching),
//   4. shrink containers (real `parent` containers and shapes drawn around others) to hug
//      their content; a container widened by its row hands the extra width to its right column,
//   5. fill: where a box ended up wider than its text (rows stretched to the page width), grow
//      the font (same factor for every box of one style; label/value rows in a card together;
//      body text up to --max-font 24, titles up to --max-title 40), splitting a long line at
//      punctuation when that lets it grow, then lay out again.
// Edges keep their source/target/ports; waypoints are dropped so they re-route.
// Usage: node compact-layout.mjs --input in.drawio [--output out.drawio] [--gap 28] [--pad 14] [--fill 0.82] [--max-font 24]
import fs from 'node:fs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const input = arg('input');
if (!input) { console.error('Usage: node compact-layout.mjs --input in.drawio [--output out.drawio] [--gap 28] [--pad 14]'); process.exit(2); }
const output = arg('output', input);
const GAP = Number(arg('gap', 28));        // gutter between neighbouring boxes
const TGAP = Number(arg('text-gap', 10));  // gutter between plain text cells (list rows)
const PAD = Number(arg('pad', 14));        // container inner padding
const PADX = Number(arg('padx', 14));      // text padding inside a box, left/right
const PADY = Number(arg('pady', 10));      // text padding inside a box, top/bottom
const TOL = 12;                            // edges closer than this count as aligned
const MAXCJK = Number(arg('max-line', 18)); // longest line (in CJK chars) before balancing

const src = fs.readFileSync(input, 'utf8');

// ---------- parse ----------
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`)); return m ? m[1] : undefined; };
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#xa;|&#10;/gi, '\n').replace(/&amp;/g, '&');
const encode = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const styleMap = (s = '') => Object.fromEntries(s.split(';').filter(Boolean).map((kv) => { const i = kv.indexOf('='); return i < 0 ? [kv, true] : [kv.slice(0, i), kv.slice(i + 1)]; }));

const cellRe = /<mxCell\b[^>]*?(?:\/>|>[\s\S]*?<\/mxCell>)/g;
const cells = [];
for (const m of src.matchAll(cellRe)) {
  const text = m[0];
  const start = text.match(/^<mxCell\b[^>]*?\/?>/)[0];
  const geo = text.match(/<mxGeometry\b[^>]*?(?:\/>|>[\s\S]*?<\/mxGeometry>)/);
  const g = geo ? geo[0].match(/^<mxGeometry\b[^>]*?\/?>/)[0] : '';
  cells.push({
    raw: text, index: m.index, id: attr(start, 'id'), parent: attr(start, 'parent'),
    vertex: attr(start, 'vertex') === '1', edge: attr(start, 'edge') === '1',
    value: decode(attr(start, 'value') || ''), style: attr(start, 'style') || '',
    x: Number(attr(g, 'x') || 0), y: Number(attr(g, 'y') || 0),
    w: Number(attr(g, 'width') || 0), h: Number(attr(g, 'height') || 0), relative: attr(g, 'relative') === '1',
  });
}
const byId = new Map(cells.map((c) => [c.id, c]));

// ---------- text ----------
const charW = (ch) => {
  const c = ch.codePointAt(0);
  if (c >= 0x2e80 || (c >= 0xff00 && c <= 0xffef)) return 1;        // CJK + full-width punctuation
  if (/[A-Z]/.test(ch)) return 0.66;
  if (/[a-z0-9]/.test(ch)) return 0.56;
  if (ch === ' ') return 0.3;
  return 0.45;
};
const textWidth = (s, fs) => [...s].reduce((a, ch) => a + charW(ch), 0) * fs;

// split a long CJK line into balanced lines, preferring breaks after punctuation
function balance(line, force = 0) {
  const chars = [...line];
  const units = chars.reduce((a, ch) => a + charW(ch), 0);
  if (!force && units <= MAXCJK) return [line];
  const n = force || Math.ceil(units / MAXCJK);
  // each break goes after the punctuation mark nearest its ideal spot, else at that spot
  const cum = []; let u = 0; for (const ch of chars) { u += charW(ch); cum.push(u); }
  const cuts = [];
  for (let k = 1; k < n; k++) {
    const goal = units * k / n; const lo = cuts.length ? cuts[cuts.length - 1] : 0;
    let best = -1; let bd = Infinity;
    for (let i = lo; i < chars.length - 1; i++) {
      const d = Math.abs(cum[i] - goal);
      if (/[，、；：。,;:）)]/.test(chars[i]) && d < units / n * 0.4 && d < bd) { bd = d; best = i + 1; }
    }
    if (best < 0) { best = lo + 1; while (best < chars.length - 1 && cum[best - 1] < goal) best++; }
    cuts.push(best);
  }
  const out = []; let prev = 0;
  for (const c of [...cuts, chars.length]) { if (c > prev) out.push(chars.slice(prev, c).join('')); prev = c; }
  return out;
}

// parse an HTML label into lines with font sizes; rewrite it with balanced <br>s
function measure(c) {
  const st = styleMap(c.style);
  const baseFs = Number(st.fontSize || 12);
  const html = st.html === '1';
  let v = c.value;
  if (!v.trim()) return null;
  const segs = html ? v.split(/<br\s*\/?>|<\/div>\s*<div[^>]*>|<\/p>\s*<p[^>]*>/i) : v.split('\n');
  const lines = [];
  let changed = false;
  const newSegs = segs.map((seg) => {
    const fsM = [...seg.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
    const fs = fsM.length ? Math.max(...fsM) : baseFs;
    const plain = (html ? seg.replace(/<[^>]+>/g, '') : seg).replace(/\s+/g, ' ').trim();
    if (!plain) { lines.push({ w: 0, fs: fs * 0.6 }); return seg; }
    const simple = !/<[^>]+>/.test(seg);      // only rebalance lines without inline markup
    const parts = simple ? balance(plain) : [plain];
    for (const p of parts) lines.push({ w: textWidth(p, fs), fs });
    if (parts.length < 2) return seg;          // keep inline markup (bold, spans) untouched
    changed = true;
    return parts.join(html ? '<br>' : '\n');
  });
  if (changed) c.value = newSegs.join(html ? '<br>' : '\n');
  const w = Math.max(...lines.map((l) => l.w));
  const h = lines.reduce((a, l) => a + l.fs * 1.4, 0);
  return { w, h, fs: baseFs, sizes: lines.filter((l) => l.w).map((l) => l.fs) };
}

// ---------- needed size of a leaf ----------
function isPlainText(c) {
  const st = styleMap(c.style);
  return st.text === true || st.strokeColor === 'none' && (!st.fillColor || st.fillColor === 'none');
}
function leafSize(c) {
  const st = styleMap(c.style);
  if (st.shape === 'image' || st.image || /mxgraph\./.test(st.shape || '') && !c.value.trim()) return { w: c.w, h: c.h, fixed: true };
  const t = measure(c);
  if (!t) return { w: c.w, h: c.h, fixed: true };                     // dots, lines, empty boxes
  const isText = isPlainText(c);
  const px = isText ? 2 : PADX; const py = isText ? 2 : PADY;
  let w = Math.max(Math.ceil(t.w + 2 * px), c.minW || 0); let h = Math.ceil(t.h + 2 * py);
  if (st.rhombus || st.shape === 'rhombus') { w = Math.ceil(t.w * 1.6 + 2 * px); h = Math.ceil(t.h * 1.9 + 2 * py); }
  if (st.ellipse || st.shape === 'ellipse') { w = Math.ceil(t.w * 1.3 + 2 * px); h = Math.ceil(t.h * 1.4 + 2 * py); }
  return { w, h };
}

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
const kids = new Map(); const root = { id: '__root', kids: [] };
for (const c of verts) {
  const ra = abs.get(c.id);
  let best = null;
  for (const d of verts) {
    if (d === c) continue;
    const rd = abs.get(d.id);
    if (inside(ra, rd) && (!best || rd.w * rd.h < abs.get(best.id).w * abs.get(best.id).h)) best = d;
  }
  c.lparent = best ? best.id : '__root';
}
for (const c of verts) (c.lparent === '__root' ? root.kids : (kids.get(c.lparent) || kids.set(c.lparent, []).get(c.lparent))).push(c);

// ---------- grid compaction of one sibling group ----------
function cluster(vals) {
  const s = [...vals].sort((a, b) => a - b); const out = [];
  for (const v of s) { if (out.length && v - out[out.length - 1].max <= TOL) { const k = out[out.length - 1]; k.max = v; k.sum += v; k.n++; } else out.push({ min: v, max: v, sum: v, n: 1 }); }
  return out.map((k) => ({ ...k, c: k.sum / k.n }));
}
function tracks(items, lo, hi, need, equalize = false) {
  // boundaries from item edges; spans; drop gutters; size tracks; return per-item [start, size]
  const ks = cluster(items.flatMap((it) => [it.r[lo], it.r[lo] + it.r[hi]]));
  const idx = (v) => ks.findIndex((k) => v >= k.min - 0.01 && v <= k.max + 0.01);
  for (const it of items) { it.s0 = idx(it.r[lo]); it.s1 = idx(it.r[lo] + it.r[hi]); if (it.s1 <= it.s0) it.s1 = it.s0 + 1; }
  const n = Math.max(1, ks.length - 1);
  const single = new Array(n).fill(false); const covered = new Array(n).fill(false);
  for (const it of items) for (let t = it.s0; t < it.s1; t++) { covered[t] = true; if (it.s1 - it.s0 === 1) single[t] = true; }
  // a track is a gutter if nothing sits only in it and it was narrow, or nothing covers it
  const keep = []; const gutterBefore = [];
  let pendingGutter = false;
  for (let t = 0; t < n; t++) {
    const size = ks[t + 1] ? ks[t + 1].c - ks[t].c : 0;
    const gutter = !covered[t] || (!single[t] && size < 3 * GAP + 2 * TOL);
    if (gutter) { pendingGutter = true; continue; }
    keep.push(t); gutterBefore.push(keep.length > 1 && pendingGutter); pendingGutter = false;
  }
  const map = new Map(keep.map((t, i) => [t, i]));
  const mapStart = (s) => { for (let t = s; t < n; t++) if (map.has(t)) return map.get(t); return keep.length - 1; };
  const mapEnd = (e) => { for (let t = e - 1; t >= 0; t--) if (map.has(t)) return map.get(t) + 1; return 1; };
  for (const it of items) { it.k0 = mapStart(it.s0); it.k1 = Math.max(it.k0 + 1, mapEnd(it.s1)); }
  const size = new Array(keep.length).fill(0);
  // gutters between plain text cells only (list rows inside a card) are tight
  const looseAt = keep.map(() => false);
  for (const it of items) if (!it.text) { looseAt[it.k0] = true; if (it.k1 < keep.length) looseAt[it.k1] = true; }
  const gapAt = (i) => (gutterBefore[i] ? (looseAt[i] ? GAP : TGAP) : 0);
  const spanGaps = (a, b) => { let g = 0; for (let i = a + 1; i < b; i++) g += gapAt(i); return g; };
  for (const it of [...items].sort((a, b) => (a.k1 - a.k0) - (b.k1 - b.k0))) {
    const cur = size.slice(it.k0, it.k1).reduce((a, b) => a + b, 0) + spanGaps(it.k0, it.k1);
    const want = need(it);
    if (want > cur) { const add = (want - cur) / (it.k1 - it.k0); for (let i = it.k0; i < it.k1; i++) size[i] += add; }
  }
  // tracks holding the same kinds of shapes (same styles) get the same size: equal columns/rows
  const sig = keep.map(() => new Set());
  for (const it of items) if (it.k1 - it.k0 === 1 && !it.fixed) sig[it.k0].add(it.c.style);
  const groups = new Map();
  sig.forEach((st, i) => { if (!st.size) return; const k = [...st].sort().join('|'); (groups.get(k) || groups.set(k, []).get(k)).push(i); });
  if (equalize) for (const g of groups.values()) if (g.length > 1) { const m = Math.max(...g.map((i) => size[i])); for (const i of g) size[i] = m; }
  const pos = []; let p = 0;
  for (let i = 0; i < size.length; i++) { p += gapAt(i); pos.push(p); p += size[i]; }
  for (const it of items) { it.start = pos[it.k0]; it.size = pos[it.k1 - 1] + size[it.k1 - 1] - pos[it.k0]; }
  return p;
}

// lay out a node's children (x pass, then y pass); child rects are relative to the content origin
function layoutXY(node) {
  const list = node === root ? root.kids : (kids.get(node.id) || []);
  if (!list.length) return null;
  const items = list.map((c) => {
    const sub = layoutXY(c);
    let need; let fixed = false;
    if (sub) {
      const t = measure(c);
      c.title = t ? Math.ceil(t.h + 8) : 0;
      c.subW = sub.w;
      need = { w: Math.max(sub.w, t ? t.w : 0) + 2 * PAD, h: sub.h + c.title + 2 * PAD };
    } else { need = leafSize(c); fixed = !!need.fixed; }
    const r = abs.get(c.id);
    return { c, r: { x: r.x, y: r.y, w: r.w, h: r.h }, need, fixed, text: !sub && !fixed && isPlainText(c) };
  });
  let W = tracks(items, 'x', 'w', (it) => it.need.w, true);
  for (const it of items) { it.nx = it.start; it.nw = it.size; }
  // a row made only of same-style boxes (steps, cards) gets equal widths across its extent
  const bands = [];
  for (const it of [...items].sort((a, b) => a.r.y - b.r.y)) {
    const b = bands.find((bd) => it.r.y < bd.y1 - TOL && it.r.y + it.r.h > bd.y0 + TOL);
    if (b) { b.items.push(it); b.y0 = Math.min(b.y0, it.r.y); b.y1 = Math.max(b.y1, it.r.y + it.r.h); } else bands.push({ y0: it.r.y, y1: it.r.y + it.r.h, items: [it] });
  }
  const W0 = W;
  const fullRows = [];
  for (const b of bands) {
    const row = b.items.sort((a, c) => a.nx - c.nx);
    const spansAll = row[0].nx <= 1 && Math.abs(row[row.length - 1].nx + row[row.length - 1].nw - W0) <= 1;
    if (spansAll) fullRows.push(row);
    if (row.length < 2 || row.some((it) => it.fixed || it.c.style !== row[0].c.style)) continue;
    if (row.some((it, i) => i && it.nx < row[i - 1].nx + row[i - 1].nw - 1)) continue;   // overlapping: not a row
    const gaps = row.slice(1).map((it, i) => it.nx - (row[i].nx + row[i].nw));
    const L = row[0].nx; const R = row[row.length - 1].nx + row[row.length - 1].nw;
    const w = Math.max((R - L - gaps.reduce((a, g) => a + g, 0)) / row.length, ...row.map((it) => it.need.w));
    let x = L;
    row.forEach((it, i) => { if (i) x += gaps[i - 1]; it.nx = x; it.nw = w; x += w; });
    row.equal = gaps;
    W = Math.max(W, x);
  }
  // rows and banners that spanned the whole width keep spanning it after widening
  if (W > W0) for (const row of fullRows) {
    if (row.equal) {
      const w = (W - row.equal.reduce((a, g) => a + g, 0)) / row.length;
      let x = 0; row.forEach((it, i) => { if (i) x += row.equal[i - 1]; it.nx = x; it.nw = w; x += w; });
    } else {
      const last = row[row.length - 1]; last.nw += W - (last.nx + last.nw);
    }
  }
  const H = tracks(items, 'y', 'h', (it) => it.need.h);
  for (const it of items) {
    it.ny = it.start; it.nh = it.size;
    if (it.fixed) { it.nx += (it.nw - it.c.w) / 2; it.ny += (it.nh - it.c.h) / 2; it.nw = it.c.w; it.nh = it.c.h; }
    it.c.rel = { x: it.nx, y: it.ny, w: it.nw, h: it.nh };
  }
  return { w: W, h: H };
}

let origin = root.kids.length ? { x: Math.min(...root.kids.map((c) => abs.get(c.id).x)), y: Math.min(...root.kids.map((c) => abs.get(c.id).y)) } : { x: 0, y: 0 };

// absolute positions: content of a logical parent starts at its rect + PAD (+ title)
let finalAbs = new Map();
function place(list, ox, oy) {
  for (const c of list) {
    const r = { x: ox + c.rel.x, y: oy + c.rel.y, w: c.rel.w, h: c.rel.h };
    finalAbs.set(c.id, r);
    const ks = kids.get(c.id);
    if (!ks) continue;
    // a container widened by its row: its right-most column grows to fill it
    const extra = r.w - 2 * PAD - (c.subW || 0);
    if (extra > 1) widen(ks, c.subW, extra);
    place(ks, r.x + PAD, r.y + PAD + (c.title || 0));
  }
}

// spread extra width over the rows that reach the right edge: a row of same-style boxes
// grows evenly, otherwise its right-most box takes it all (e.g. the text column of a card)
function widen(ks, subW, extra) {
  const bands = [];
  for (const k of [...ks].sort((a, b) => a.rel.y - b.rel.y)) {
    const b = bands.find((bd) => k.rel.y < bd.y1 - 1 && k.rel.y + k.rel.h > bd.y0 + 1);
    if (b) { b.items.push(k); b.y1 = Math.max(b.y1, k.rel.y + k.rel.h); } else bands.push({ y0: k.rel.y, y1: k.rel.y + k.rel.h, items: [k] });
  }
  for (const b of bands) {
    const row = b.items.sort((a, c) => a.rel.x - c.rel.x).filter((k) => kids.get(k.id) || !leafSize(k).fixed);
    if (!row.length) continue;
    const last = row[row.length - 1];
    if (last.rel.x + last.rel.w < subW - 1) continue;
    const even = row.length > 1 && row[0].rel.x <= 1 && row.every((k) => k.style === row[0].style);
    if (even) row.forEach((k, i) => { k.rel.x += extra * i / row.length; k.rel.w += extra / row.length; });
    else last.rel.w += extra;
  }
}

// ---------- fill: grow fonts so text fills the boxes it was given ----------
const FILL = Number(arg('fill', 0.82));      // target share of a box's inner width
const MAXFS = Number(arg('max-font', 24));   // body text never grows past this
const MAXTITLE = Number(arg('max-title', 40));
const MAXSCALE = 1.6;
// width-limited scale for one box: text must fill FILL of its inner width
function boxScale(c, t) {
  const r = finalAbs.get(c.id);
  const px = isPlainText(c) ? 2 : PADX;
  const maxFs = Math.max(...t.sizes);
  const cap = Math.min((maxFs >= 26 ? MAXTITLE : MAXFS) / maxFs, MAXSCALE);
  return { sc: Math.min(FILL * (r.w - 2 * px) / t.w, cap), cap };
}
// a long one-line segment caps the scale: split it in two when that lets the text grow
function splitLongest(c) {
  const html = styleMap(c.style).html === '1';
  const sep = html ? /<br\s*\/?>/i : /\n/;
  const segs = c.value.split(html ? /(<br\s*\/?>)/i : /(\n)/);
  let best = -1; let bw = 0;
  segs.forEach((g, i) => { if (sep.test(g) || /<[^>]+>/.test(g)) return; const w = textWidth(g, 1); if (w > bw && [...g].length >= 8) { bw = w; best = i; } });
  if (best < 0) return null;
  // break after the punctuation mark nearest the middle; never mid-phrase
  const chars = [...segs[best].trim()]; const total = textWidth(chars.join(''), 1);
  let cut = -1; let worst = Infinity; let u = 0;
  chars.forEach((ch, i) => { u += charW(ch); if (i < chars.length - 1 && /[，、；：。,;:）)]/.test(ch) && Math.max(u, total - u) < worst) { worst = Math.max(u, total - u); cut = i + 1; } });
  if (cut < 0 || worst > 0.72 * total) return null;
  const parts = [chars.slice(0, cut).join(''), chars.slice(cut).join('')];
  segs[best] = parts.join(html ? '<br>' : '\n');
  return segs.join('');
}
function fontScales() {
  const groups = new Map();                 // same parent + same style = same scale
  for (const c of verts) {
    if (kids.get(c.id)) continue;
    const st = styleMap(c.style);
    if (st.rhombus || st.ellipse || /rhombus|ellipse/.test(st.shape || '')) continue;
    if (leafSize(c).fixed) continue;
    let t = measure(c); if (!t || !t.w) continue;
    let { sc, cap } = boxScale(c, t);
    if (!c.splitDone && sc < cap && sc < 1.25) {
      c.splitDone = true;
      const v = splitLongest(c);
      if (v) {
        const old = c.value; c.value = v; const t2 = measure(c); const s2 = boxScale(c, t2).sc;
        if (s2 > Math.max(sc, 1) * 1.15) { t = t2; sc = s2; } else c.value = old;
      }
    }
    // plain text in one card (labels + values) scales together, judged per row
    const r = finalAbs.get(c.id);
    const paired = isPlainText(c) && c.lparent !== '__root' && verts.some((d) => d !== c && d.lparent === c.lparent && isPlainText(d) && !kids.get(d.id)
      && finalAbs.has(d.id) && finalAbs.get(d.id).y < r.y + r.h - 1 && finalAbs.get(d.id).y + finalAbs.get(d.id).h > r.y + 1);
    // cards of the same style scale alike: group by the parent's style, not the parent itself
    const ps = c.lparent === '__root' ? '__root' : byId.get(c.lparent).style;
    const key = paired ? `${ps}|text` : `${ps}|${c.style}`;
    (groups.get(key) || groups.set(key, []).get(key)).push({ c, sc, t });
  }
  let n = 0;
  for (const [key, g] of groups) {
    let sc = Math.min(...g.map((x) => x.sc));
    if (key.endsWith('|text')) {
      // rows of label + value: their texts and gutters must fit each card's inner width
      sc = Math.min(...g.map((x) => boxScale(x.c, x.t).cap));
      for (const pid of new Set(g.map((x) => x.c.lparent))) {
        const inner = finalAbs.get(pid).w - 2 * PAD;
        const rows = [];
        for (const x of g.filter((y) => y.c.lparent === pid)) {
          const r = finalAbs.get(x.c.id);
          const row = rows.find((rw) => r.y < rw.y1 - 1 && r.y + r.h > rw.y0 + 1);
          if (row) { row.items.push(x); row.y1 = Math.max(row.y1, r.y + r.h); } else rows.push({ y0: r.y, y1: r.y + r.h, items: [x] });
        }
        for (const rw of rows) {
          const tw = rw.items.reduce((a, x) => a + x.t.w + 4, 0);
          sc = Math.min(sc, FILL * (inner - (rw.items.length - 1) * TGAP) / tw);
        }
      }
    }
    if (process.env.DEBUG_FILL) console.error(key, g.length, sc.toFixed(2));
    if (sc < 1.08) continue;
    for (const { c } of g) {
      const f = (v) => Math.round(v * sc);
      c.value = c.value.replace(/font-size:\s*(\d+(?:\.\d+)?)px/g, (m, v) => `font-size: ${f(Number(v))}px`);
      c.style = /(^|;)fontSize=/.test(c.style) ? c.style.replace(/(^|;)fontSize=(\d+(?:\.\d+)?)/, (m, a, v) => `${a}fontSize=${f(Number(v))}`) : `${c.style.replace(/;?$/, ';')}fontSize=${f(12)};`;
      c.styleChanged = true; n++;
    }
  }
  return n;
}

let total;
for (let pass = 0; pass < 3; pass++) {
  total = layoutXY(root) || { w: 0, h: 0 };
  finalAbs = new Map();
  place(root.kids, origin.x, origin.y);
  if (pass === 0) for (const c of verts) if (!kids.get(c.id) && finalAbs.has(c.id)) c.minW = finalAbs.get(c.id).w;  // later passes never narrow
  if (pass === 2 || !fontScales()) break;
}

// ---------- write back ----------
const fmt = (n) => String(Math.round(n));
let out = src;
const edits = [];
for (const c of cells) {
  let text = c.raw;
  if (c.vertex && finalAbs.has(c.id)) {
    const r = finalAbs.get(c.id);
    const p = byId.get(c.parent);
    const po = p && p.vertex && finalAbs.has(p.id) ? finalAbs.get(p.id) : { x: 0, y: 0 };
    text = text.replace(/<mxGeometry\b[^>]*?(\/?)>/, (g, close) => {
      let s = g;
      for (const [k, v] of [['x', r.x - po.x], ['y', r.y - po.y], ['width', r.w], ['height', r.h]]) {
        s = new RegExp(`\\s${k}="`).test(s) ? s.replace(new RegExp(`\\s${k}="[^"]*"`), ` ${k}="${fmt(v)}"`) : s.replace(/<mxGeometry\b/, `<mxGeometry ${k}="${fmt(v)}"`);
      }
      return s;
    });
    if (c.styleChanged && !kids.get(c.id)) text = text.replace(/(<mxCell\b[^>]*?\sstyle=")[^"]*"/, `$1${c.style}"`);
    if (kids.get(c.id) && c.title) {  // container label sits in its title band
      let st = c.style.replace(/(^|;)verticalAlign=[^;]*/g, '$1').replace(/(^|;)spacingTop=[^;]*/g, '$1');
      st = `${st.replace(/;?$/, ';')}verticalAlign=top;spacingTop=${Math.round(PAD / 2)};`.replace(/;;+/g, ';');
      text = text.replace(/(<mxCell\b[^>]*?\sstyle=")[^"]*"/, `$1${st}"`);
    }
    if (c.value !== decode(attr(text.match(/^<mxCell\b[^>]*?\/?>/)[0], 'value') || '')) {
      text = text.replace(/(<mxCell\b[^>]*?\svalue=")[^"]*"/, `$1${encode(c.value)}"`);
    }
  }
  if (c.edge) text = text.replace(/<Array as="points">[\s\S]*?<\/Array>/, '').replace(/<mxPoint[^>]*as="(?:sourcePoint|targetPoint)"[^>]*\/>/g, '');
  if (text !== c.raw) edits.push([c.index, c.raw.length, text]);
}
for (const [i, len, t] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, i) + t + out.slice(i + len);
out = out.replace(/pageWidth="[^"]*"/, `pageWidth="${fmt(origin.x + total.w + 10)}"`).replace(/pageHeight="[^"]*"/, `pageHeight="${fmt(origin.y + total.h + 10)}"`);
fs.writeFileSync(output, out);

// report fill: how much of each box its text uses
const before = verts.reduce((a, c) => a + c.w * c.h, 0);
const after = verts.reduce((a, c) => a + (finalAbs.get(c.id)?.w ?? c.w) * (finalAbs.get(c.id)?.h ?? c.h), 0);
console.log(JSON.stringify({ output, shapes: verts.length, size: { w: Math.round(total.w), h: Math.round(total.h) }, boxAreaChange: `${Math.round((after / before - 1) * 100)}%` }));
