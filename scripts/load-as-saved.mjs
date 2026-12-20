#!/usr/bin/env node
// Load a .drawio file into the editor's saved state as-is, the way a manual save is stored,
// so the website layout correction does not move or resize anything (used for compact diagrams).
// Usage: node load-as-saved.mjs --project <projectDir> --input <file.drawio> [--output <compacted.drawio>] [--keep-breaks] [--keep-icon-layout] [--keep-page-size]
// Then reload the open editor page; get_diagram_state returns the new revision.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkLayout } from './check-layout.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const projectDir = arg('project');
const input = arg('input');
if (!projectDir || !input) {
  console.error('Usage: node load-as-saved.mjs --project <projectDir> --input <file.drawio>');
  process.exit(2);
}

const output = arg('output');
if (output) {
  if (path.resolve(input) === path.resolve(output)) throw new Error('Use separate draft and compacted files.');
  const script = fileURLToPath(new URL('./compact-layout.mjs', import.meta.url));
  const flags = ['--keep-breaks', '--keep-icon-layout', '--keep-page-size'].filter(flag => process.argv.includes(flag));
  execFileSync(process.execPath, [script, '--input', input, '--output', output, ...flags], { stdio: ['ignore', 2, 2] });
  const validate = fileURLToPath(new URL('./validate-drawio-xml.mjs', import.meta.url));
  execFileSync(process.execPath, [validate, '--input', output, '--quiet']);
}
let xml = fs.readFileSync(output || input, 'utf8').trim();
if (!xml.startsWith('<mxfile')) {
  if (!xml.startsWith('<mxGraphModel')) {
    console.error('Input must be <mxfile> or <mxGraphModel> XML.');
    process.exit(2);
  }
  xml = `<mxfile><diagram name="Page-1" id="page-1">${xml}</diagram></mxfile>`;
}

const report = checkLayout(xml);
if (report.issues.length) console.error(JSON.stringify(report));
if (report.errors) process.exit(1);

const dir = path.join(path.resolve(projectDir), 'diagram');
const stateFile = path.join(dir, 'diagram.json');
fs.mkdirSync(path.join(dir, 'snapshots'), { recursive: true });
const state = fs.existsSync(stateFile)
  ? JSON.parse(fs.readFileSync(stateFile, 'utf8'))
  : { version: 1, revision: 0, scene: null, selection: null, requests: [], operations: [], diagramDraft: null };

const pending = (state.operations || []).filter((op) => op.status === 'pending');
if (pending.length) {
  console.error(`Editor has pending operations (${pending.map((op) => op.id).join(', ')}); wait until they finish.`);
  process.exit(1);
}

state.revision = (state.revision || 0) + 1;
state.scene = { xml, xmlFixes: [] };
state.updatedAt = Date.now();
fs.writeFileSync(path.join(dir, 'snapshots', `${state.revision}.drawio`), xml);
const tmp = `${stateFile}.tmp`;
fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
fs.renameSync(tmp, stateFile);
console.log(JSON.stringify({ revision: state.revision, next: 'Reload the open editor page, then read get_diagram_state.' }));
