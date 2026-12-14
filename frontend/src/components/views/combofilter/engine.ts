// 39 選 5 組合篩選引擎(移植自外部「39 選 5 組合空間動態面積分析系統」)。
// 全空間 C(39,5)=575,757 組,開頁時一次算好每組的特徵,之後每次改條件全量掃一遍。
// 純前端計算,不呼叫後端。

export const TOTAL = 575757;
export const BMP_W = 777;
export const BMP_H = 741; // 777 × 741 = 575,757,一點一組

export const CONSEC_LABELS = ['無連號', '一組二連', '兩組二連', '三連以上'];

export type BallMark = 0 | 1 | 2 | -1; // 0=不限 1=必含 2=任含 -1=排除

export interface FilterState {
  oddAllowed: boolean[];    // 長度 6:單數顆數 0..5
  bigAllowed: boolean[];    // 長度 6:大號(20-39)顆數 0..5
  sumMin: number; sumMax: number;   // 15..185
  spanMin: number; spanMax: number; // 4..38
  consecAllowed: boolean[]; // 長度 4,見 CONSEC_LABELS
  marks: BallMark[];        // 長度 40,index = 號碼
  orMinHits: number;        // 任含號碼至少中幾顆
}

export const defaultFilter = (): FilterState => ({
  oddAllowed: [true, true, true, true, true, true],
  bigAllowed: [true, true, true, true, true, true],
  sumMin: 15, sumMax: 185,
  spanMin: 4, spanMax: 38,
  consecAllowed: [true, true, true, true],
  marks: new Array(40).fill(0),
  orMinHits: 1,
});

export interface Space {
  lo: Uint32Array; hi: Uint32Array; // 1..30 / 31..39 的號碼位元
  sum: Uint8Array; span: Uint8Array; odd: Uint8Array; big: Uint8Array; consec: Uint8Array;
  nums: Uint8Array;                 // 每組 5 顆,依字典序
  sumOrder: Uint32Array;            // 依和值排序的索引(點陣圖「依和值」排列用)
  baseSumHist: Int32Array;          // 全空間每個和值的組數
}

export function consecType(t: number[]): number {
  const d = [0, 1, 2, 3].map(i => (t[i + 1] === t[i] + 1 ? 1 : 0));
  const n = d[0] + d[1] + d[2] + d[3];
  if (n === 0) return 0;
  if ((d[0] && d[1]) || (d[1] && d[2]) || (d[2] && d[3])) return 3;
  return n === 2 ? 2 : 1;
}

let cached: Space | null = null;

export function buildSpace(): Space {
  if (cached) return cached;
  const s: Space = {
    lo: new Uint32Array(TOTAL), hi: new Uint32Array(TOTAL),
    sum: new Uint8Array(TOTAL), span: new Uint8Array(TOTAL),
    odd: new Uint8Array(TOTAL), big: new Uint8Array(TOTAL), consec: new Uint8Array(TOTAL),
    nums: new Uint8Array(TOTAL * 5), sumOrder: new Uint32Array(TOTAL),
    baseSumHist: new Int32Array(186),
  };
  const bitLo = (n: number) => (n <= 30 ? (1 << (n - 1)) >>> 0 : 0);
  const bitHi = (n: number) => (n > 30 ? 1 << (n - 31) : 0);
  let i = 0;
  const t = [0, 0, 0, 0, 0];
  for (t[0] = 1; t[0] <= 35; t[0]++)
    for (t[1] = t[0] + 1; t[1] <= 36; t[1]++)
      for (t[2] = t[1] + 1; t[2] <= 37; t[2]++)
        for (t[3] = t[2] + 1; t[3] <= 38; t[3]++)
          for (t[4] = t[3] + 1; t[4] <= 39; t[4]++) {
            let lo = 0, hi = 0, sm = 0, od = 0, bg = 0;
            for (let k = 0; k < 5; k++) {
              const n = t[k];
              lo |= bitLo(n); hi |= bitHi(n); sm += n; od += n & 1; bg += n >= 20 ? 1 : 0;
              s.nums[i * 5 + k] = n;
            }
            s.lo[i] = lo >>> 0; s.hi[i] = hi; s.sum[i] = sm; s.span[i] = t[4] - t[0];
            s.odd[i] = od; s.big[i] = bg; s.consec[i] = consecType(t);
            s.baseSumHist[sm]++;
            i++;
          }
  const off = new Int32Array(186);
  let acc = 0;
  for (let v = 15; v <= 185; v++) { off[v] = acc; acc += s.baseSumHist[v]; }
  for (let k = 0; k < TOTAL; k++) s.sumOrder[off[s.sum[k]]++] = k;
  cached = s;
  return s;
}

function popcount32(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

interface Masks { andLo: number; andHi: number; orLo: number; orHi: number; notLo: number; notHi: number; orCount: number }

function masksOf(f: FilterState): Masks {
  const m: Masks = { andLo: 0, andHi: 0, orLo: 0, orHi: 0, notLo: 0, notHi: 0, orCount: 0 };
  for (let n = 1; n <= 39; n++) {
    const st = f.marks[n];
    if (!st) continue;
    const lo = n <= 30;
    const bit = lo ? (1 << (n - 1)) >>> 0 : 1 << (n - 31);
    if (st === 1) { if (lo) m.andLo |= bit; else m.andHi |= bit; }
    else if (st === 2) { if (lo) m.orLo |= bit; else m.orHi |= bit; m.orCount++; }
    else if (st === -1) { if (lo) m.notLo |= bit; else m.notHi |= bit; }
  }
  m.andLo >>>= 0; m.orLo >>>= 0; m.notLo >>>= 0;
  return m;
}

/** 單一組號碼(已排序 5 顆)是否符合條件——給歷史開獎回測用。 */
export function matchOne(f: FilterState, t: number[]): boolean {
  if (t.length !== 5) return false;
  const a = [...t].sort((x, y) => x - y);
  let lo = 0, hi = 0, sm = 0, od = 0, bg = 0;
  for (const n of a) {
    if (n < 1 || n > 39) return false;
    if (n <= 30) lo |= 1 << (n - 1); else hi |= 1 << (n - 31);
    sm += n; od += n & 1; bg += n >= 20 ? 1 : 0;
  }
  return check(f, masksOf(f), lo >>> 0, hi, sm, a[4] - a[0], od, bg, consecType(a));
}

function check(f: FilterState, m: Masks, lo: number, hi: number, sm: number, sp: number,
  od: number, bg: number, ct: number): boolean {
  if (!f.oddAllowed[od] || !f.bigAllowed[bg]) return false;
  if (sm < f.sumMin || sm > f.sumMax || sp < f.spanMin || sp > f.spanMax) return false;
  if (!f.consecAllowed[ct]) return false;
  if (((lo & m.andLo) >>> 0) !== m.andLo || (hi & m.andHi) !== m.andHi) return false;
  if ((lo & m.notLo) !== 0 || (hi & m.notHi) !== 0) return false;
  if (m.orCount > 0 && popcount32(lo & m.orLo) + popcount32(hi & m.orHi) < f.orMinHits) return false;
  return true;
}

export interface FilterResult {
  flags: Uint8Array;      // 每組 1=符合
  matched: number;
  sumHist: Int32Array;    // 符合者每個和值的組數
  oddHist: Int32Array;    // 符合者依單數顆數
  ms: number;
}

export function runFilter(s: Space, f: FilterState, flags?: Uint8Array): FilterResult {
  const t0 = performance.now();
  const out = flags ?? new Uint8Array(TOTAL);
  const sumHist = new Int32Array(186);
  const oddHist = new Int32Array(6);
  const m = masksOf(f);
  let matched = 0;
  if (m.orCount > 0 && f.orMinHits > m.orCount) {
    out.fill(0);
  } else {
    for (let i = 0; i < TOTAL; i++) {
      const ok = check(f, m, s.lo[i], s.hi[i], s.sum[i], s.span[i], s.odd[i], s.big[i], s.consec[i]);
      out[i] = ok ? 1 : 0;
      if (ok) { matched++; sumHist[s.sum[i]]++; oddHist[s.odd[i]]++; }
    }
  }
  return { flags: out, matched, sumHist, oddHist, ms: performance.now() - t0 };
}

/** 從符合者隨機抽 k 組(不重複)。 */
export function sample(s: Space, r: FilterResult, k: number): number[][] {
  const pick: number[] = [];
  if (r.matched === 0) return [];
  if (r.matched > 5000) {
    const seen = new Set<number>();
    let tries = 0;
    while (pick.length < k && tries < 200000) {
      const i = Math.floor(Math.random() * TOTAL);
      tries++;
      if (r.flags[i] && !seen.has(i)) { seen.add(i); pick.push(i); }
    }
  } else {
    const all: number[] = [];
    for (let i = 0; i < TOTAL; i++) if (r.flags[i]) all.push(i);
    for (let j = all.length - 1; j > 0; j--) {
      const x = Math.floor(Math.random() * (j + 1));
      [all[j], all[x]] = [all[x], all[j]];
    }
    pick.push(...all.slice(0, k));
  }
  return pick.map(i => Array.from(s.nums.subarray(i * 5, i * 5 + 5)));
}

/** 匯出全部符合組合成 CSV 文字。 */
export function toCsv(s: Space, r: FilterResult): string {
  const lines = ['n1,n2,n3,n4,n5,和值,跨度,單數,大號,連號'];
  for (let i = 0; i < TOTAL; i++) {
    if (!r.flags[i]) continue;
    const n = s.nums.subarray(i * 5, i * 5 + 5);
    lines.push(`${n[0]},${n[1]},${n[2]},${n[3]},${n[4]},${s.sum[i]},${s.span[i]},${s.odd[i]},${s.big[i]},${CONSEC_LABELS[s.consec[i]]}`);
  }
  return lines.join('\n');
}

export const PRESETS: { id: string; label: string; desc: string; apply: (f: FilterState) => FilterState }[] = [
  { id: 'reset', label: '全部重置', desc: '回到 575,757 組', apply: () => defaultFilter() },
  { id: 'core', label: '核心平衡', desc: '2–3 單、和值 75–125',
    apply: f => ({ ...f, oddAllowed: [false, false, true, true, false, false], sumMin: 75, sumMax: 125 }) },
  { id: 'golden', label: '黃金交集', desc: '奇偶與大小都平衡、和值 80–120',
    apply: f => ({ ...f, oddAllowed: [false, false, true, true, false, false], bigAllowed: [false, false, true, true, false, false], sumMin: 80, sumMax: 120 }) },
  { id: 'dense', label: '高密度連號', desc: '兩組二連或三連以上',
    apply: f => ({ ...f, consecAllowed: [false, false, true, true] }) },
];
