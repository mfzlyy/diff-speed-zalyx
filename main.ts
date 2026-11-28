// The program the harness runs: node /bot/main.ts. Reads every case from
// /input/cases.json, answers each one alone with run() from solve.js, and
// writes /output/answers.json: a JSON array of the answers, one per case in
// the cases' order. Outside a container MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /input and /output.

import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// V8 flags are set before solve.js is imported so all of its work runs under
// them (the rules allow an entry to tune V8's flags like the baseline does).
setFlagsFromString('--no-incremental-marking --no-liftoff');

const { run, runAll } = (await import(new URL('./solve.js', import.meta.url).href)) as {
  run: (input: unknown) => unknown;
  runAll: (raw: Buffer | number) => Buffer | null;
};

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const inPath = join(INPUT_DIR, 'cases.json');
// Fast path: parse cases.json inside wasm and emit answers.json bytes with
// zero JS string work. Passing the fd lets runAll read straight into wasm
// memory (no intermediate Buffer, one page-touch). null on schema deviation.
const fd = openSync(inPath, 'r');
const answers = runAll(fd);
closeSync(fd);
if (answers !== null) {
  writeFileSync(join(OUTPUT_DIR, 'answers.json'), answers);
} else {
  const raw = readFileSync(inPath);
  const cases = JSON.parse(raw.toString('utf8')) as { input: unknown }[];
  writeFileSync(join(OUTPUT_DIR, 'answers.json'), JSON.stringify(cases.map((c) => run(c.input))));
}
