// drop-in for makefun-diff 1.0.0, rewritten for CPU speed.
// run(input) returns the same patch string makefun-diff 1.0.0's diffPatch
// returns, for every input { old, new }.
//
// The rule (from the bounty's spec): a text is cut after every "\n", a last
// line with no "\n" is a line too; equality is exact code units, newline
// included. Common prefix, then common suffix, then Myers's greedy search
// from the first lines: furthest old-text progress per diagonal, deletion
// wins the tie, no edge pruning, snakes follow every run of equal lines; the
// first path reaching both ends is the script. Patch: a "makefun-diff/1 ..."
// header, then hunks with 3 kept lines of context around each run of changes,
// runs at most 6 kept lines apart merged, deletions listed before insertions,
// a bare last line written with a newline and a "%" line after it.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = 0;
const DEL = 1;
const INS = 2;
// "no path" sentinel: larger than any real old position, so bound checks
// alone reject it (NONE + 1 < n and NONE < m + k are both false).
const NONE = 0x3fffffff;

// The history buffer and the edit-script search live in a small wasm module
// (assembled at build time; the bytes ship here). Memory layout, byte offsets:
// a (n i32) | b (m i32) | rev (4*(n+m)+5 i32) | R history (grows with memory).
// R holds every round's frontier: round d's d + 1 values (diagonals
// k = -d..d step 2, index j = (k+d)/2) sit at S_d + j, S_d = d(d+3)/2,
// followed by a pad cell kept at NONE so a round can read its predecessor's
// j = 0..d cells unconditionally. The winner can only sit on diagonal
// k = n - m, so each round checks just that one cell after its row is done.
const _bin = Uint8Array.from(atob('AGFzbQEAAAABEwJgBH9/f38Bf2AGf39/f39/AX8DAwIAAQUDAQBABw8CA21lbQIABXNvbHZlAAEKvwgCYgAgAUEASgRAIAAgAUECa0ECdGooAgAgAkYEQCAAIAFBAWtBAnRqIAAgAUEBa0ECdGooAgAgA2o2AgAgAQ8LCyAAIAFBAnRqIAI2AgAgACABQQFqQQJ0aiADNgIAIAFBAmoL2QcBHX9BfyEGQX8hBwJAA0AgBkEBaiABTg0BIAdBAWogA04NASAAIAZBAWpBAnRqKAIAIAIgB0EBakECdGooAgBHDQEgBkEBaiEGIAdBAWohBwwACwsgBUEEa0H/////AzYCACAFIAY2AgAgBUEEakH/////AzYCAEEAIQlBACEKIAFBAWshGCAGIBhIIAcgA0EBa0hyBEAgASADayEWIAEgA2ohIEECIQs/AEGAgARsIAVrQQJ2IRpBASEIAkADQCAIICBKDQEgCyAIakECaiEhICEgGkoEQCAFICFBBGxqPwBBgIAEbGtB//8DakEQdiEiICJBAUgEQEEBISILICJAABo/AEGAgARsIAVrQQJ2IRogISAaSgRAAAsLIAsgCEEBamshDCAMIAhqIQ1B/////wMhDkEAIAhrIRAgAyAIayERIAwhEiALIRMCQANAIBIgDUoNASAFIBJBAnRqKAIAIQ8gDkEBaiEUIA8hDiAUIAFOBEAgD0F+IA8gEUgbIRQFIA8gFEogDyARSHEEQCAPIRQLCyAUQX5GBEAgBSATQQJ0akH/////AzYCAAUgFCAQayEVAkADQCAUQQFqIAFODQEgFUEBaiADTg0BIAAgFEEBakECdGooAgAgAiAVQQFqQQJ0aigCAEcNASAUQQFqIRQgFUEBaiEVDAALCyAFIBNBAnRqIBQ2AgALIBJBAWohEiATQQFqIRMgEEECaiEQIBFBAmohEQwACwsgBSALIAhqQQFqQQJ0akH/////AzYCACAWIAhqIRcgF0EATiAXIAggCGpMcSAXQQFxRXEEQCAFIAsgF0EBdWpBAnRqKAIAIBhGBEAgCCEJIBYhCgwDCwsgCyAIakECaiELIAhBAWohCAwACwsLQQAhGSAJIAlBA2psQQJtIQsgBSALIAogCWpBAXVqQQJ0aigCACEGIAohECADIApqIREgCSEIAkADQCAIQQFIDQEgCyAIQQFqayEMIBAgCGpBAXUhGyAFIAwgG2pBAWtBAnRqKAIAIQ4gBSAMIBtqQQJ0aigCACEPIA5BAWpBfiAOQQFqIAFIGyEdIA9BfiAPIBFIGyEeIAYhHCAdIB5OBEAgHCAdayEfIB1BAWshBiAQQQFrIRAgEUEBayERIB9BAEoEQCAEIBlBACAfEAAhGQsgBCAZQQFBARAAIRkFIBwgHmshHyAeIQYgEEEBaiEQIBFBAWohESAfQQBKBEAgBCAZQQAgHxAAIRkLIAQgGUECQQEQACEZCyAMIQsgCEEBayEIDAALCyAGQX9KBEAgBCAZQQAgBkEBahAAIRkLIBkL'), (c) => c.charCodeAt(0));
const _wasm = new WebAssembly.Instance(new WebAssembly.Module(_bin));
const _mem = _wasm.exports.mem;
const _solve = _wasm.exports.solve;
let _mi = new Int32Array(_mem.buffer);

/**
 * The edit script of the ids at aOff..aOff+n into the ids at bOff..bOff+m as
 * flat kind,count pairs in reverse order, returned as { rev, rl }.
 */
function editRuns(aOff, n, bOff, m) {
  // rev and R must sit past the interned ids: b ends at index bOff + m.
  const revOff = (bOff + m) * 4;
  const rl = _solve(aOff * 4, n, bOff * 4, m, revOff, revOff + (4 * (n + m) + 5) * 4);
  if (_mi.buffer !== _mem.buffer) _mi = new Int32Array(_mem.buffer);
  return { rev: _mi.subarray(revOff / 4, revOff / 4 + rl), rl };
}

/** make.fun's patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const pa = input.old.split('\n');
  const pb = input.new.split('\n');
  const la = pa.length - 1;
  const lb = pb.length - 1;
  const bareA = pa[la] !== '';
  const bareB = pb[lb] !== '';
  const n = la + (bareA ? 1 : 0);
  const m = lb + (bareB ? 1 : 0);

  // Intern every line: one id per distinct content, twice, plus the flag that
  // says the line kept its "\n" (every line but a bare last one did). A line
  // matching its predecessor skips the table lookup — repeated boilerplate
  // arrives in runs. The ids go straight into the wasm memory: a at 0, b at n.
  if (_mi.buffer !== _mem.buffer) _mi = new Int32Array(_mem.buffer);
  const map = new Map();
  let cid = 0;
  let lastS = null;
  let lastC = 0;
  const ai = _mi.subarray(0, n);
  for (let i = 0; i < n; i++) {
    const s = pa[i];
    if (s !== lastS) {
      let c = map.get(s);
      if (c === undefined) {
        c = cid++;
        map.set(s, c);
      }
      lastS = s;
      lastC = c;
    }
    ai[i] = lastC * 2 + (i < la ? 1 : 0);
  }
  const bi = _mi.subarray(n, n + m);
  for (let i = 0; i < m; i++) {
    const s = pb[i];
    if (s !== lastS) {
      let c = map.get(s);
      if (c === undefined) {
        c = cid++;
        map.set(s, c);
      }
      lastS = s;
      lastC = c;
    }
    bi[i] = lastC * 2 + (i < lb ? 1 : 0);
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && ai[prefix] === bi[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && ai[n - 1 - suffix] === bi[m - 1 - suffix]) suffix++;

  const { rev, rl } = editRuns(prefix, n - prefix - suffix, n + prefix, m - prefix - suffix);

  // The change runs: a stretch of deletions and insertions between two kept
  // lines, at old line o and new line p (positions in the full texts).
  // rev's pairs sit in reverse order, last first.
  const changes = [];
  let o = prefix;
  let p = prefix;
  let deleted = 0;
  let inserted = 0;
  for (let i = rl - 2; i >= 0; i -= 2) {
    const kind = rev[i];
    const count = rev[i + 1];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes.length ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length ? hunks[hunks.length - 1] : undefined;
    const prev = h ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  let out = `${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`;
  const lastA = n - 1;
  const lastB = m - 1;
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out += `@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`;
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        out += '=';
        out += pa[at];
        out += at === lastA && bareA ? '\n%\n' : '\n';
      }
      for (let i = 0; i < c.dels; i++) {
        const at2 = c.o + i;
        out += '-';
        out += pa[at2];
        out += at2 === lastA && bareA ? '\n%\n' : '\n';
      }
      for (let i = 0; i < c.ins; i++) {
        const at2 = c.p + i;
        out += '+';
        out += pb[at2];
        out += at2 === lastB && bareB ? '\n%\n' : '\n';
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      out += '=';
      out += pa[at];
      out += at === lastA && bareA ? '\n%\n' : '\n';
    }
  }
  return out;
}
