import assert from 'node:assert/strict';
import { parseMechlang } from '../src/parse.js';
import { compile } from '../src/compile.js';
import { render } from '../src/render.js';
import { MoleculeGraph } from '../src/molecule-graph.js';

let passed = 0;
let failed = 0;
function test(name, check) {
  try {
    check();
    passed++;
  } catch (error) {
    failed++;
    console.error(name, error.name, error.message.slice(0, 220));
    process.exitCode = 1;
  }
}

function parse(declarations, tail = '') {
  return parseMechlang(`step {
species:
${declarations}
transform {
form C-OH
break C-Br
}
}
${tail}`);
}

const base = 'n = OH-\ns = CH3-Br';
for (const [occupied, free] of [
  [[], [0, 1]], [[0], [1, 2]], [[1], [0, 2]], [[0, 1], [2, 3]], [[0, 2, 3, 5], [1, 4]]
]) {
  test('generated slots with occupied ' + occupied.join(','), () => {
    const declarations = occupied.map(i => 'inferred_' + i + ' = HCl');
    const ast = parse([base, 'inferred_note = Br-', ...declarations].join('\n'));
    const before = structuredClone(ast);
    const first = compile(ast);
    const [step] = first.steps;
    const authored = before.steps[0].species;
    assert.deepEqual(step.originalSpecies, authored);
    assert.deepEqual(step.species, {
      ...authored,
      ['inferred_' + free[0]]: 'CH3-OH',
      ['inferred_' + free[1]]: 'Br-'
    });
    assert.equal(step.mechanism, 'SN2');
    assert.deepEqual(compile(ast), first);
    assert.deepEqual(ast, before);
  });
}

for (const alias of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
  test('declare and persist ' + alias, () => {
    const ast = parse(alias + ' = OH-\ns = CH3-Br', 'step {\npersist: ' + alias + '\n}');
    for (const { species } of ast.steps) {
      assert.equal(Object.getPrototypeOf(species), Object.prototype);
      assert.deepEqual(Object.getOwnPropertyDescriptor(species, alias), {
        value: 'OH-', writable: true, configurable: true, enumerable: true
      });
    }
    assert.equal(compile(ast).steps[0].arrows[0].from, alias + '.O');
  });
  test('unknown template ' + alias, () => {
    assert.throws(() => MoleculeGraph.fromRegistry(alias), /Unknown registry key/);
  });
}

test('inherited previous key cannot persist', () => {
  const messages = [];
  const saved = console.warn;
  try {
    console.warn = message => messages.push(message);
    const ast = parse(base, 'step {\npersist: constructor\n}');
    assert.deepEqual(ast.steps[1].species, {});
    assert.deepEqual(messages, ['[mechlang] persist alias "constructor" not found in previous step — skipping.']);
  } finally {
    console.warn = saved;
  }
});

test('duplicate template occurrences reach resolution', () => {
  const [step] = compile(parse(base + '\n__proto__ = CH3-Br')).steps;
  assert.deepEqual(step.arrows, []);
  assert.equal(step.mechanism, null);
  assert.deepEqual(step.diagnostics[0].groups, [
    { role: 'substrate', aliases: ['__proto__', 's'], transformIndex: 1 }
  ]);
});

for (const horizontal of [false, true]) {
  function draw(species, originalSpecies, from) {
    const arrows = from ? [{ curved: true, from, to: 's.C' }] : [];
    const step = { species, arrows };
    if (originalSpecies !== undefined) step.originalSpecies = originalSpecies;
    const svg = render({ steps: [step] }, horizontal);
    assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
    assert.match(svg.trim(), /^<svg\b[\s\S]*<\/svg>$/);
    return svg;
  }
  const normal = { n: 'OH-', s: 'CH3-Br' };
  const mode = horizontal ? 'horizontal' : 'vertical';
  test(mode + ' authored prefix and generated membership', () => {
    const authored = { inferred_note: 'OH-', s: 'CH3-Br' };
    const control = draw(normal, normal);
    const product = draw(normal, { s: 'CH3-Br' });
    assert.notEqual(product, control);
    assert.equal(draw(authored, authored), control);
    assert.equal(draw(authored, undefined), product);
    assert.equal(draw(normal, undefined, 'n.O'), draw(normal, normal, 'n.O'));
    for (const suffix of ['0', '1', 'note']) {
      const alias = 'inferred_' + suffix;
      assert.equal(render(compile(parse(base + '\n' + alias + ' = HBr')), horizontal),
        render(compile(parse(base + '\nextra = HBr')), horizontal));
    }
  });
  test(mode + ' special alias positions and arrows', () => {
    const special = { ['__proto__']: 'OH-', s: 'CH3-Br' };
    assert.equal(draw(special, special, '__proto__.O'), draw(normal, normal, 'n.O'));
  });
  test(mode + ' missing aliases skip arrows', () => {
    for (const alias of ['constructor', '__proto__', 'toString', 'absent']) {
      assert.equal(draw(normal, normal, alias + '.O'), draw(normal, normal));
    }
  });
  test(mode + ' unknown atom and bond selectors', () => {
    const reference = draw(normal, normal, 'n.O');
    assert.match(reference, /marker-end=/);
    for (const selector of ['constructor', 'toString', '__proto__', 'O-constructor', 'constructor-O']) {
      assert.equal(draw(normal, normal, 'n.' + selector), reference);
    }
  });
  test(mode + ' escaped literal fallback labels', () => {
    const alias = 'a&b<q> "x" &amp;';
    for (const key of ['constructor', '__proto__', 'toString', 'Mystery']) {
      const input = { [alias]: key };
      assert.ok(draw(input, input).includes('[a&amp;b&lt;q&gt; "x" &amp;amp;?]'));
    }
  });
}
console.log('Authored integrity:', passed, 'passed,', failed, 'failed');
