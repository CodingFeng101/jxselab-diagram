import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkLayout } from '../scripts/check-layout.mjs';

test('an overhanging icon survives compaction and optional line joining', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jxse-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'draft.drawio');
  const output = path.join(dir, 'compact.drawio');
  const script = fileURLToPath(new URL('../scripts/compact-layout.mjs', import.meta.url));
  const draft = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
    <mxCell id="card" vertex="1" parent="1" style="container=1;"><mxGeometry x="0" y="0" width="300" height="200" as="geometry"/></mxCell>
    <mxCell id="bg" vertex="1" parent="card" style="container=1;"><mxGeometry x="0" y="30" width="300" height="170" as="geometry"/></mxCell>
    <mxCell id="badge" vertex="1" parent="card" style="ellipse;"><mxGeometry x="126" y="0" width="48" height="48" as="geometry"/></mxCell>
    <mxCell id="label" vertex="1" parent="card" style="text;html=1;fontSize=16;" value="提炼知识，&lt;br&gt;组织流程。"><mxGeometry x="20" y="90" width="260" height="80" as="geometry"/></mxCell>
  </root></mxGraphModel>`;
  fs.writeFileSync(input, draft);
  assert.ok(checkLayout(draft).issues.some(i => i.rule === 'avoidable-break'));
  for (const keep of [false, true]) {
    const result = execFileSync(process.execPath, [script, '--input', input, '--output', output, ...(keep ? ['--keep-breaks'] : [])]);
    const xml = fs.readFileSync(output, 'utf8');
    assert.ok(JSON.parse(result).size.h < 200);
    assert.match(xml, /x="126" y="0" width="48" height="48"/);
    assert.equal(xml.includes('&lt;br&gt;'), keep);
    assert.equal(checkLayout(xml).errors, 0);
  }
});

test('stacked icon rows align with matching columns and honour explicit orientation', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jxse-grid-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'draft.drawio');
  const output = path.join(dir, 'out.drawio');
  const script = fileURLToPath(new URL('../scripts/compact-layout.mjs', import.meta.url));
  const cell = (id, parent, x, y, w, h, style, value = '') =>
    `<mxCell id="${id}" vertex="1" parent="${parent}" style="${style}" value="${value}"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;
  let cards = '';
  for (const x of [0, 220]) {
    const id = 'card' + x;
    cards += cell(id, 1, x + 20, 0, 160, 110, 'container=1;') +
      cell(id + 'icon', id, 60, 10, 40, 40, 'shape=image;') +
      cell(id + 'text', id, 10, 60, 140, 35, 'text;fontSize=16;', '提炼知识') +
      cell(id + 'peer', 1, x, 140, 200, 90, 'container=1;') +
      cell(id + 'body', id + 'peer', 10, 20, 180, 40, 'text;', '内容');
  }
  const run = (body, ...flags) => {
    fs.writeFileSync(input, `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${body}</root></mxGraphModel>`);
    execFileSync(process.execPath, [script, '--input', input, '--output', output, ...flags]);
    return fs.readFileSync(output, 'utf8');
  };
  const horizontal = run(cards);
  const vertical = run(cards, '--keep-icon-layout');
  assert.match(horizontal, /id="card0"[^>]*><mxGeometry x="0" y="0" width="200"/);
  assert.ok(checkLayout(vertical).issues.some(i => i.rule === 'low-text-fill'));
  assert.equal(checkLayout(horizontal).issues.length, 0);
  const column = run(cell('a', 1, 0, 0, 200, 70, 'rounded=1;', '收集资料') +
    cell('b', 1, 0, 100, 200, 70, 'rounded=1;', '核验效果'));
  const [top, bottom] = [...column.matchAll(/y="(\d+)" width="\d+" height="(\d+)"/g)];
  assert.equal(Number(bottom[1]) - Number(top[1]) - Number(top[2]), 5);
  const row = run(cell('a', 1, 0, 0, 120, 50, 'rounded=1;', '开始') +
    cell('b', 1, 150, 0, 120, 50, 'rounded=1;', '核对所有交付成果'));
  const [short, long] = [...row.matchAll(/width="(\d+)"/g)].map(m => Number(m[1]));
  assert.ok(long > 2 * short);
  // The two column maxima occur in different rows. Neither may inflate the rectangle.
  const grid = run(cell('a', 1, 0, 0, 150, 40, 'rounded=1;', '流程') +
    cell('b', 1, 170, 0, 150, 40, 'rounded=1;', '整理业务资料') +
    cell('c', 1, 0, 60, 150, 40, 'rounded=1;', '核对业务') +
    cell('d', 1, 170, 60, 150, 40, 'rounded=1;', '结果') +
    cell('e', 1, 0, 120, 320, 40, 'rounded=1;', '结束'));
  const widths = [...grid.matchAll(/width="(\d+)"/g)].map(m => Number(m[1]));
  assert.deepEqual(widths.slice(0, 2), [44, 92]);
  assert.equal(widths[2] + 8 + widths[3], 144);
  assert.equal(widths[4], 144);
  const table = run(cell('h1', 1, 90, 0, 180, 35, 'rounded=1;', '策展') +
    cell('h2', 1, 280, 0, 180, 35, 'rounded=1;', '设计') +
    [45, 180].map((y, i) => cell('phase' + i, 1, 0, y, 80, 120, 'rounded=1;', '阶段') +
      [90, 280].map((x, j) => {
        const id = 'card' + i + j;
        const value = i === j ? '清点每一件展品' : '核验';
        return cell(id, 1, x, y, 180, 120, 'container=1;') +
          cell(id + 't', id, 5, 5, 170, 35, 'rounded=1;', value) +
          cell(id + 'b', id, 5, 50, 170, 60, 'html=1;', i === j ? '入库&lt;br&gt;复核' : '签收');
      }).join('')).join(''));
  const box = id => table.match(new RegExp('id="' + id + '"[^>]*><mxGeometry x="(\\d+)" y="\\d+" width="(\\d+)" height="(\\d+)"')).slice(1).map(Number);
  for (const row of [0, 1]) for (const col of [0, 1]) {
    assert.deepEqual(box('card' + row + col).slice(0, 2), box('h' + (col + 1)).slice(0, 2));
  }
  assert.equal(box('card00')[2], box('card01')[2]);
  assert.ok(box('card00b')[2] > box('card01b')[2]);
  const stack = cell('a', 1, 0, 0, 120, 50, 'rounded=1;', '开始') +
    cell('b', 1, 0, 110, 120, 50, 'rounded=1;', '结束');
  for (const [label, expected] of [['', 20], ['通过', 32]]) {
    const result = run(stack + `<mxCell id="edge" edge="1" source="a" target="b" parent="1" value="${label}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
    const [first, second] = [...result.matchAll(/y="(\d+)" width="\d+" height="(\d+)"/g)];
    assert.equal(Number(second[1]) - Number(first[1]) - Number(first[2]), expected);
  }
});

test('a full-height margin does not block local packing beside a dense column', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jxse-local-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'draft.drawio');
  const output = path.join(dir, 'compact.drawio');
  const script = fileURLToPath(new URL('../scripts/compact-layout.mjs', import.meta.url));
  const draft = `<mxGraphModel pageWidth='500' pageHeight='400'><root><mxCell id="0"/><mxCell id="1" parent="0"/>
    <mxCell id="side" vertex="1" parent="1" style="locked=1;fillColor=#ffffff;strokeColor=none;"><mxGeometry x="0" y="0" width="18" height="400" as="geometry"/></mxCell>
    <mxCell id="left" vertex="1" parent="1" style="container=1;"><mxGeometry x="30" y="0" width="200" height="320" as="geometry"/></mxCell>
    <mxCell id="first" vertex="1" parent="left" style="text;fontSize=16;" value="标题"><mxGeometry x="10" y="10" width="180" height="28" as="geometry"/></mxCell>
    <mxCell id="last" vertex="1" parent="left" style="text;fontSize=16;" value="说明"><mxGeometry x="10" y="270" width="180" height="28" as="geometry"/></mxCell>
    <mxCell id="image" vertex="1" parent="1" style="shape=image;"><mxGeometry x="250" y="0" width="250" height="320" as="geometry"/></mxCell>
    <mxCell id="footer" vertex="1" parent="1" style="text;" value="总结"><mxGeometry x="20" y="375" width="480" height="25" as="geometry"/></mxCell>
  </root></mxGraphModel>`;
  fs.writeFileSync(input, draft);
  for (const fixed of [true, false]) {
    execFileSync(process.execPath, [script, '--input', input, '--output', output, ...(fixed ? ['--keep-page-size'] : [])]);
    const xml = fs.readFileSync(output, 'utf8');
    const geometry = id => xml.match(new RegExp('id="' + id + '"[^>]*><mxGeometry x=".*?" y="(\\d+)" width=".*?" height="(\\d+)"')).slice(1).map(Number);
    assert.ok(geometry('last')[0] < 70);
    assert.ok(geometry('left')[1] < 120);
    assert.equal(geometry('image')[1], 320);
    assert.ok(geometry('side')[1] < 400);
    assert.equal(xml.includes("pageHeight='400'"), fixed);
    assert.equal(checkLayout(xml).errors, 0);
  }
});

test('long prose and an empty band do not stretch a stack of short labels', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jxse-width-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'draft.drawio');
  const output = path.join(dir, 'out.drawio');
  const script = fileURLToPath(new URL('../scripts/compact-layout.mjs', import.meta.url));
  const row = (id, y, value) =>
    `<mxCell id="${id}" vertex="1" parent="card" style="whiteSpace=wrap;html=1;fontSize=16;" value="${value}"><mxGeometry x="8" y="${y}" width="784" height="40" as="geometry"/></mxCell>`;
  const heading = '&lt;b&gt;技术路线&lt;/b&gt;&lt;br&gt;工作说明';
  const body = '根据用户提供的业务资料组织处理流程并核验应用效果';
  const labels = [heading, body, '收集资料', '整理资料', '核验效果', '输出结果', ''];
  fs.writeFileSync(input, `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
    <mxCell id="card" vertex="1" parent="1" style="container=1;"><mxGeometry x="0" y="0" width="800" height="400" as="geometry"/></mxCell>
    ${labels.map((value, i) => row('r' + i, 10 + i * 50, value)).join('')}
  </root></mxGraphModel>`);
  const run = (...flags) => JSON.parse(execFileSync(process.execPath,
    [script, '--input', input, '--output', output, ...flags])).size;
  const original = run('--keep-breaks');
  const compact = run();
  const xml = fs.readFileSync(output, 'utf8');
  assert.ok(original.w >= body.length * 16);
  assert.ok(compact.w * compact.h < original.w * original.h);
  assert.ok(xml.includes(heading) && xml.includes(body));
  assert.equal(checkLayout(xml).errors, 0);
  assert.match(xml, new RegExp('id="r6"[^>]*><mxGeometry [^>]*width="' + (compact.w - 16) + '" height="40"'));
});

test('the local viewer catches a title crossing and a short last line before fitting', t => {
  const viewer = path.join(process.env.LOCALAPPDATA || '', 'Programs/CanvasAnvil/resources/app/dist/drawio/js/viewer-static.min.js');
  if (!fs.existsSync(viewer)) return t.skip('Local CanvasAnvil viewer unavailable');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jxse-render-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = path.join(dir, 'draft.drawio');
  const output = path.join(dir, 'fit.drawio');
  const script = name => fileURLToPath(new URL('../scripts/' + name, import.meta.url));
  const draft = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
    '<mxCell id="s" vertex="1" parent="1" value="交付成果" style="html=1;whiteSpace=wrap;fontSize=16;"><mxGeometry x="0" y="0" width="400" height="40" as="geometry"/></mxCell>' +
    '<mxCell id="p" vertex="1" parent="1" value="交付能力" style="container=1;align=left;verticalAlign=top;html=1;fontSize=24;"><mxGeometry x="0" y="60" width="400" height="240" as="geometry"/></mxCell>' +
    '<mxCell id="a" vertex="1" parent="p" value="约定业务目标与验收要求。" style="html=1;whiteSpace=wrap;fontSize=16;"><mxGeometry x="8" y="50" width="170" height="175" as="geometry"/></mxCell>' +
    '<mxCell id="b" vertex="1" parent="p" value="核验效果" style="html=1;whiteSpace=wrap;fontSize=16;"><mxGeometry x="190" y="50" width="170" height="175" as="geometry"/></mxCell>' +
    '<mxCell id="e" edge="1" source="s" target="a" parent="1" style="exitX=0.18;exitY=1;entryX=0.38;entryY=0;"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel>';
  fs.writeFileSync(input, draft);
  execFileSync(process.execPath, [script('compact-layout.mjs'), '--input', input, '--output', output]);
  const fit = fs.readFileSync(output, 'utf8');
  // The left target is narrower than the title. A straight port shift cannot clear it.
  fs.writeFileSync(input, draft.replace('交付能力', '按商品状态分流').replace('约定业务目标与验收要求。', '完好')
    .replace('核验效果', '留存影像并转交售后检测'));
  execFileSync(process.execPath, [script('compact-layout.mjs'), '--input', input, '--output', output]);
  const routed = fs.readFileSync(output, 'utf8');
  assert.match(routed, /<Array as="points"><mxPoint .*?<mxPoint /);
  assert.equal(checkLayout(routed).errors, 0);
  const [before, after, bypass] = JSON.parse(execFileSync('python', ['-X', 'utf8', script('measure-layout.py'), viewer],
    { input: JSON.stringify([draft, fit, routed]) + '\n' }));
  assert.deepEqual(bypass.crossings, []);
  const childY = Number(fit.match(/id="a"[^>]*><mxGeometry [^>]*y="(\d+)"/)[1]);
  assert.ok(childY >= after.heights.p + 8 && childY <= after.heights.p + 12);
  assert.deepEqual(before.crossings, [['e', 'p']]);
  assert.equal(before.orphans[0][0], 'a');
  assert.deepEqual([after.crossings, after.clipped, after.orphans], [[], [], []]);
  assert.ok(Number(fit.match(/id="a"[^>]*><mxGeometry [^>]*height="(\d+)"/)[1]) < 175);
});

test('a smaller subtitle uses its own font size without hiding genuine overflow', () => {
  const issues = height => checkLayout(`<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
    <mxCell id="title" vertex="1" parent="1" style="html=1;whiteSpace=wrap;fontSize=34;"
      value="&lt;span style=&quot;font-size:20px&quot;&gt;副标题&lt;/span&gt;&lt;br&gt;主标题"><mxGeometry x="0" y="0" width="600" height="${height}" as="geometry"/></mxCell>
    </root></mxGraphModel>`).issues.filter(i => i.rule === 'text-overflow');
  assert.equal(issues(73).length, 0);
  assert.equal(issues(50).length, 1);
});
