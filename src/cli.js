import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { parseMechlang } from './parse.js';
import { compile } from './compile.js';
import { render, RenderGeometryError } from './render.js';

const args = process.argv.slice(2);
const mechFile = args.find(a => !a.startsWith('--'));
const layoutHorizontal = args.includes('--layout=horizontal');

if (!mechFile) {
  console.error('Usage: node src/cli.js <file.mech> [--layout=horizontal]');
  process.exit(1);
}

const source = readFileSync(mechFile, 'utf8');
const ast = parseMechlang(source);
const mechanism = compile(ast);

for (const [index, step] of mechanism.steps.entries()) {
  for (const diagnostic of step.diagnostics) {
    if (diagnostic.type === 'ambiguous-transform') {
      console.warn(`[mechlang] Step ${index + 1}: ${diagnostic.message}`);
    }
  }
}

const baseName = path.basename(mechFile, '.mech');
const suffix = layoutHorizontal ? '.horizontal.svg' : '.svg';
const out = `out/${baseName}${suffix}`;

let svg;
try {
  svg = render(mechanism, layoutHorizontal);
} catch (error) {
  if (!(error instanceof RenderGeometryError)) throw error;
  console.error(error.message + ' — output ' + JSON.stringify(out) + ' was not updated');
  process.exitCode = 1;
}

if (svg !== undefined) {
  mkdirSync('out', { recursive: true });
  writeFileSync(out, svg);
  console.log('Rendered → ' + out);
}
