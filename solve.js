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

// The history buffer every call shares: grown on demand, never shrunk. Round
// d's frontier of d + 1 values (diagonals k = -d..d step 2, index j = (k+d)/2)
// sits at S_d + j, S_d = d(d+3)/2, followed by a pad cell kept at NONE so a
// round can read its predecessor's j = 0..d cells unconditionally.
let R = new Int32Array(1 << 22);

/**
 * The edit script of ids a into ids b as a list of { kind, count } runs:
 * Myers's greedy search with the deletion tie-break. Row d is computed from
 * row d - 1 alone: diagonal k's candidates are the adjacent cells j - 1
 * (deletion from k - 1) and j (insertion from k + 1) of the previous row.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  const maxEdit = n + m;
  let Rl = R;

  // d = 0: the snake from the start.
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[x + 1] === b[y + 1]) {
    x++;
    y++;
  }
  Rl[0] = x;
  Rl[1] = NONE;
  let D = 0;
  let K = 0;
  if (x + 1 < n || y + 1 < m) {
    const n1 = n - 1;
    const m1 = m - 1;
    let base = 2;
    let done = false;
    for (let d = 1; d <= maxEdit && !done; d++) {
      if (base + d + 2 > Rl.length) {
        const g = new Int32Array(Rl.length * 2);
        g.set(Rl.subarray(0, base));
        R = Rl = g;
      }
      const pbase = base - (d + 1);
      const pend = pbase + d;
      // One load per step: this step's insertion read is the next step's
      // deletion read. mk tracks m + k. A step's chosen candidate is
      // prev + 1 (deletion wins ties) unless it leaves the old text or the
      // insertion reaches further and stays inside the new text.
      let xDel = NONE;
      let k = -d;
      let mk = m - d;
      let pj = pbase;
      let ri = base;
      // Two cells per turn, both inlined.
      for (; pj <= pend - 1 && !done; pj += 2, ri += 2, k += 4, mk += 4) {
        let xIns = Rl[pj];
        let prev = xDel;
        xDel = xIns;
        let nx = prev + 1;
        if (nx >= n) nx = xIns < mk ? xIns : -2;
        else if (xIns > nx && xIns < mk) nx = xIns;
        if (nx === -2) {
          Rl[ri] = NONE;
        } else {
          let ny = nx - k;
          // The snake: usually the first comparison fails, so it goes first.
          while (a[nx + 1] === b[ny + 1] && nx + 1 < n && ny + 1 < m) {
            nx++;
            ny++;
          }
          Rl[ri] = nx;
          if (nx >= n1 && ny >= m1) {
            D = d;
            K = k;
            done = true;
            break;
          }
        }
        xIns = Rl[pj + 1];
        prev = xDel;
        xDel = xIns;
        nx = prev + 1;
        const mk2 = mk + 2;
        if (nx >= n) nx = xIns < mk2 ? xIns : -2;
        else if (xIns > nx && xIns < mk2) nx = xIns;
        if (nx === -2) {
          Rl[ri + 1] = NONE;
        } else {
          let ny = nx - k - 2;
          while (a[nx + 1] === b[ny + 1] && nx + 1 < n && ny + 1 < m) {
            nx++;
            ny++;
          }
          Rl[ri + 1] = nx;
          if (nx >= n1 && ny >= m1) {
            D = d;
            K = k + 2;
            done = true;
          }
        }
      }
      for (; pj <= pend && !done; pj++, ri++, k += 2, mk += 2) {
        const xIns = Rl[pj];
        const prev = xDel;
        xDel = xIns;
        let nx = prev + 1;
        if (nx >= n) nx = xIns < mk ? xIns : -2;
        else if (xIns > nx && xIns < mk) nx = xIns;
        if (nx === -2) {
          Rl[ri] = NONE;
          continue;
        }
        let ny = nx - k;
        while (a[nx + 1] === b[ny + 1] && nx + 1 < n && ny + 1 < m) {
          nx++;
          ny++;
        }
        Rl[ri] = nx;
        if (nx >= n1 && ny >= m1) {
          D = d;
          K = k;
          done = true;
          break;
        }
      }
      Rl[base + d + 1] = NONE;
      base += d + 2;
    }
  }

  // Walk the recorded frontiers back, recomputing each step's choice the same
  // way the forward pass did; snakes become KEEP runs, single steps DEL/INS.
  // rev holds kind,count pairs, at most two per step plus one.
  const rev = new Int32Array(4 * D + 4);
  let rl = 0;
  const emit = (kind, count) => {
    if (rl > 0 && rev[rl - 2] === kind) rev[rl - 1] += count;
    else {
      rev[rl] = kind;
      rev[rl + 1] = count;
      rl += 2;
    }
  };
  x = Rl[(D * (D + 3)) / 2 + ((K + D) >> 1)];
  let k = K;
  let mk = m + K;
  let base = (D * (D + 3)) / 2;
  for (let d = D; d >= 1; d--) {
    const pbase = base - (d + 1);
    const j = (k + d) >> 1;
    const xDel = Rl[pbase + j - 1];
    const xIns = Rl[pbase + j];
    const canDel = xDel + 1 < n;
    const canIns = xIns < mk;
    const byDel = canDel ? xDel + 1 : -2;
    const byIns = canIns ? xIns : -2;
    const fromX = x;
    let kind;
    if (byDel >= byIns) {
      kind = DEL;
      x = xDel;
      k -= 1;
      mk -= 1;
    } else {
      kind = INS;
      x = xIns;
      k += 1;
      mk += 1;
    }
    const snake = fromX - (kind === DEL ? xDel + 1 : xIns);
    if (snake > 0) emit(KEEP, snake);
    emit(kind, 1);
    base = pbase;
  }
  if (x > -1) emit(KEEP, x + 1);

  return { rev, rl };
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
  // arrives in runs.
  const map = new Map();
  let cid = 0;
  let lastS = null;
  let lastC = 0;
  const ai = new Int32Array(n);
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
  const bi = new Int32Array(m);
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

  const { rev, rl } = editRuns(ai.subarray(prefix, n - suffix), bi.subarray(prefix, m - suffix));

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
