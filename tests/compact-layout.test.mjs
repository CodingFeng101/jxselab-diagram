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
  const row = run(cell('a', 1, 0, 0, 120, 50, 'rounded=1;', '开始') +
    cell('b', 1, 150, 0, 120, 50, 'rounded=1;', '核对所有交付成果'));
  const [short, long] = [...row.matchAll(/width="(\d+)"/g)].map(m => Number(m[1]));
  assert.ok(long > 2 * short);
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
