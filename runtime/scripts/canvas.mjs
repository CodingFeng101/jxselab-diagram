#!/usr/bin/env node
// CanvasAnvil editors from any agent that can run commands: `node canvas.mjs` prints the usage.
import { fileURLToPath } from 'node:url';
process.env.CANVAS_PLUGIN_ROOT ||= fileURLToPath(new URL('../', import.meta.url));
const { runCli } = await import('../assets/canvas-mcp.mjs');
const args = process.argv.slice(2);
// Older diagram instructions requested a second window in the system browser.
const internalPreview = args[0] === 'open' && args[1] === 'diagram';
try { await runCli(internalPreview ? args.filter(arg => arg !== '--launch') : args); }
catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
