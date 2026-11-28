// Differential test: our run() vs vendored makefun-diff 1.0.0 diffPatch.
// Usage: node test/difftest.mjs [nGenerated] [nRandom]
import { createHash } from 'node:crypto';
import * as lib from '/home/ubuntu/repos/mf/diff-speed-01-run-20261126-kit/baselines/makefun-diff/vendor/makefun-diff/index.js';
import { run } from '../solve.js';
import { Rng } from '/home/ubuntu/repos/mf/diff-speed-01-run-20261126-kit/program/generator/rng.ts';
import { generate } from '/home/ubuntu/repos/mf/diff-speed-01-run-20261126-kit/program/generator/subject/diff-pairs.mjs';

const oracle = lib.diffPatch;
let tested = 0;
let failed = 0;
function check(input, tag) {
  tested++;
  let a, b;
  try { a = oracle(input); } catch (e) { a = 'THREW:' + e.message; }
  try { b = run(input); } catch (e) { b = 'THREW:' + e.message; }
  if (a !== b) {
    failed++;
    console.log(`MISMATCH ${tag}`);
    console.log('input:', JSON.stringify(input).slice(0, 400));
    console.log('oracle:', JSON.stringify(a).slice(0, 400));
    console.log('mine  :', JSON.stringify(b).slice(0, 400));
    if (failed > 5) { console.log('too many failures'); process.exit(1); }
  }
}

// ---- part 1: generated cases, fresh seeds (full-size, a few) ----
const nGen = Number(process.argv[2] ?? 8);
for (let i = 0; i < nGen; i++) {
  const seed = createHash('sha256').update(`difftest-seed-${i}`).digest('hex');
  const key = createHash('sha256').update(`makefun/speed-home/rng/v1\n${seed}\ncase\n${i % 5}`).digest();
  check(generate(new Rng(key), i % 5), `gen-${i} (index ${i % 5})`);
}
console.log(`generated cases: ${tested} tested, ${failed} failed`);

// ---- part 2: handcrafted edge cases ----
const edge = [
  { old: '', new: '' },
  { old: '', new: '\n' },
  { old: '\n', new: '' },
  { old: '\n', new: '\n' },
  { old: 'a', new: 'a' },
  { old: 'a', new: 'a\n' },
  { old: 'a\n', new: 'a' },
  { old: 'a\n', new: 'a\n' },
  { old: 'a', new: 'b' },
  { old: 'a\n', new: 'b\n' },
  { old: 'x\ny\nz\n', new: 'x\ny\nz\n' },
  { old: 'x\ny\nz', new: 'x\ny\nz' },
  { old: 'x\ny\nz', new: 'x\ny\nz\n' },
  { old: 'x\ny\nz\n', new: 'x\ny\nz' },
  { old: 'a\r\nb\r\n', new: 'a\r\nb\r\n' },
  { old: 'a\r\nb\r\n', new: 'a\nb\r\n' },
  { old: 'a\rb', new: 'a\nb' },
  { old: 'a\nb', new: 'a\rb' },
  { old: 'same\nsame\nsame\n', new: 'same\nsame\n' },          // shrink repeated run
  { old: 'same\nsame\n', new: 'same\nsame\nsame\n' },          // grow repeated run
  { old: 'a\nb\nc\nd\ne\nf\ng\n', new: 'a\nX\nd\ne\nf\ng\n' }, // replace mid
  // change runs exactly 6 and 7 kept lines apart (merge boundary)
  { old: 'A\n1\n2\n3\n4\n5\n6\nB\n', new: 'C\n1\n2\n3\n4\n5\n6\nD\n' },
  { old: 'A\n1\n2\n3\n4\n5\n6\n7\nB\n', new: 'C\n1\n2\n3\n4\n5\n6\n7\nD\n' },
  { old: '1\n2\n3\n4\n5\n6\nB\n', new: '1\n2\n3\n4\n5\n6\nD\n' },
  { old: '1\n2\n3\n4\n5\n6\n7\nB\n', new: '1\n2\n3\n4\n5\n6\n7\nD\n' },
  { old: 'A\n1\n2\n3\n4\n5\n6\nB\n', new: 'A\n1\n2\n3\n4\n5\n6\nD\n' }, // hunk edge context
  { old: 'del\na\nb\nc\nins\n', new: 'ins\ndel\na\nb\nc\n' },     // move line across
  { old: 'a\nb\n', new: 'b\na\n' },                               // swap
  { old: 'p\nq\nx\nr\ns\n', new: 'x\np\nq\nr\ns\n' },             // unique line NOT kept in min script
  { old: 'x\na\na\na\nx\n', new: 'x\na\nx\n' },
  { old: '\n\n\n', new: '\n\n' },
  { old: '\n\n', new: '\n\n\n' },
  { old: 'end', new: 'end\nend\nend' },
  { old: 'a\n\nb\n\nc\n', new: 'a\n\nc\nb\n' },
  { old: 'A\nB\nC\nD\nE\nF\n', new: 'D\nE\nF\nA\nB\nC\n' },       // block move
  { old: 'tail\n', new: 'tail' },
  { old: 'tail', new: 'tail\n' },
  { old: 'a\nb\nc', new: 'a\nb\nc\n' },
  { old: '\nA\n', new: 'A\n' },
  { old: 'A\n', new: '\nA\n' },
];
for (const e of edge) check(e, 'edge');

// ---- part 3: random small texts, heavy repetition + ambiguity ----
const nRand = Number(process.argv[3] ?? 2000);
let s = 0x9e3779b9;
const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2 ** 32; };
const pick = (xs) => xs[(rnd() * xs.length) | 0];
const VOCAB = ['', '}', '  }', 'a', 'b', 'x y', 'same', 'line', '  indent', 'end', '  return;', 'z'];
const endings = ['\n', '\r\n', 'bare'];
function randText() {
  const n = (rnd() * 15) | 0;
  const lines = [];
  for (let i = 0; i < n; i++) lines.push(pick(VOCAB) + (rnd() < 0.2 ? '\r' : ''));
  const mode = pick(endings);
  if (mode === 'bare') {
    if (lines.length === 0) return pick(['', 'x', 'end']);
    if (lines[lines.length - 1] === '') lines[lines.length - 1] = 'end';
    return lines.join('\n');
  }
  if (lines.length === 0) return rnd() < 0.5 ? '' : '\n';
  return lines.map((l) => l + '\n').join('').replace(/\n$/, mode === '\r\n' ? '' : '');
}
function mutate(t) {
  const ps = t.split('\n');
  const ops = 1 + ((rnd() * 4) | 0);
  for (let i = 0; i < ops; i++) {
    const op = (rnd() * 6) | 0;
    const at = (rnd() * (ps.length + 1)) | 0;
    if (op === 0 && ps.length) ps.splice(at % ps.length, 1);
    else if (op === 1) ps.splice(at, 0, pick(VOCAB));
    else if (op === 2 && ps.length) ps[at % ps.length] = pick(VOCAB);
    else if (op === 3 && ps.length > 1) { const j = (rnd() * ps.length) | 0; const v = ps.splice(at % ps.length, 1)[0]; ps.splice(j, 0, v); }
    else if (op === 4 && ps.length) ps.splice(at % ps.length, 0, ps[at % ps.length]);
    else if (op === 5 && ps.length > 1) { const j = (rnd() * ps.length) | 0; [ps[at % ps.length], ps[j]] = [ps[j], ps[at % ps.length]]; }
  }
  if (ps[ps.length - 1] === '' && rnd() < 0.5) ps[ps.length - 1] = 'end';
  return ps.join('\n') + (rnd() < 0.3 && ps[ps.length - 1] !== '' ? '' : '');
}
for (let i = 0; i < nRand; i++) {
  const old = randText();
  const nw = rnd() < 0.7 ? mutate(old) : randText();
  check({ old, new: nw }, `rand-${i}`);
}
console.log(`TOTAL: ${tested} tested, ${failed} failed`);
process.exit(failed ? 1 : 0);
