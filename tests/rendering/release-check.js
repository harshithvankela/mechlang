import { cases } from './fixtures/canonical.js';
import { observe } from './run-live.js';
import { inspect } from './inspect.js';

let failed = 0;
for (const test of cases) {
  try {
    const svg = observe(test);
    if (svg !== observe(test)) throw Error('nondeterministic SVG');
    const result = inspect(svg, test);
    const { issues, witnesses } = result;
    console.log(JSON.stringify({ file: test.file, issues, witnesses }));
    if (issues.length || witnesses.length) failed++;
  } catch (error) {
    console.error(test.file, 'observation error', error);
    failed++;
  }
}
console.log('Strict live geometry failures', failed, 'of', cases.length);
if (failed) process.exitCode = 1;
