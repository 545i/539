import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { api, DrawDTO, GameKey } from '../../api/client';
import { useGame } from '../../api/useGame';
import {
  BMP_H, BMP_W, CONSEC_LABELS, PRESETS, TOTAL, BallMark, FilterState,
  buildSpace, defaultFilter, matchOne, runFilter, sample, toCsv,
} from './combofilter/engine';

// 組合篩選:39 選 5 全部 575,757 組,用奇偶/大小/和值/跨度/連號/號碼標記縮小範圍。
// 移植自外部「39 選 5 組合空間動態面積分析系統」(2026-12-14),純前端計算。
// 與原站不同處:不寫「命中率提高 N 倍」——改用歷史開獎回測,直接比「範圍佔比」跟「實際落在範圍內的比例」。
// 2026-12-14 使用者要求:操作簡化 + 用容器把區塊分開。
//   - 號碼改「點一下必含、再點排除、再點取消」,不用先選筆;任含(OR)從畫面拿掉(引擎仍支援)
//   - 和值給常用範圍一鍵選;大小/跨度/連號收進「更多條件」

const GAME_LABEL: Record<string, string> = { lotto539: '今彩 539', fantasy5: '天天樂' };
type ViewTab = 'area' | 'bitmap' | 'curve';
const pad2 = (n: number) => n.toString().padStart(2, '0');
const fmt = (n: number) => n.toLocaleString('zh-TW');

const CARD = 'rounded-2xl bg-white dark:bg-[#121212] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5';
const LINK = 'text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:underline';
const LABEL = 'text-xs text-neutral-500 dark:text-neutral-400 mb-1.5';

const CardTitle: React.FC<{ step?: string; title: string; right?: React.ReactNode }> = ({ step, title, right }) => (
  <div className="flex items-baseline justify-between mb-4">
    <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
      {step && <span className="text-neutral-400 mr-1.5">{step}</span>}{title}
    </h3>
    {right}
  </div>
);

const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button type="button" onClick={onClick}
    className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${on
      ? 'bg-neutral-900 text-white dark:bg-white dark:text-black font-semibold'
      : 'bg-black/[0.04] dark:bg-white/[0.06] text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'}`}>
    {children}
  </button>
);

const NumIn: React.FC<{ v: number; min: number; max: number; onChange: (n: number) => void }> = ({ v, min, max, onChange }) => (
  <input type="number" inputMode="numeric" value={v} min={min} max={max}
    onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))); }}
    className="w-16 rounded-lg bg-black/[0.04] dark:bg-white/[0.06] text-center text-sm font-mono py-1.5 focus:outline-none focus:ring-1 focus:ring-neutral-400" />
);

const SUM_QUICK: [number, number][] = [[15, 185], [75, 125], [80, 120], [90, 110]];
const sameArr = (a: boolean[], b: boolean[]) => a.every((x, i) => x === b[i]);

export const ComboFilterView: React.FC = () => {
  const space = useMemo(() => buildSpace(), []);
  const [f, setF] = useState<FilterState>(defaultFilter);
  const [tab, setTab] = useState<ViewTab>('area');
  const [bmpSort, setBmpSort] = useState<'lex' | 'sum'>('lex');
  const [more, setMore] = useState(false);
  // 回測遊戲跟著頁首的遊戲切換;六合彩不是 39 選 5,退回 539
  const { gameKey } = useGame();
  const game: GameKey = gameKey === 'fantasy5' ? 'fantasy5' : 'lotto539';
  const [draws, setDraws] = useState<DrawDTO[]>([]);
  const [seed, setSeed] = useState(0);

  const result = useMemo(() => runFilter(space, f), [space, f]);
  const samples = useMemo(() => sample(space, result, 10), [space, result, seed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    api.history(game, 0).then(h => { if (alive) setDraws(h.draws); }).catch(() => { if (alive) setDraws([]); });
    return () => { alive = false; };
  }, [game]);

  // 歷史回測:過去開獎號碼有幾期落在目前範圍內
  const back = useMemo(() => {
    const valid = draws.filter(d => d.nums?.length === 5);
    const hit = valid.filter(d => matchOne(f, d.nums)).length;
    return { n: valid.length, hit, last: valid[valid.length - 1] };
  }, [draws, f]);

  const pct = (result.matched / TOTAL) * 100;
  const backPct = back.n ? (back.hit / back.n) * 100 : null;
  const set = (patch: Partial<FilterState>) => setF(p => ({ ...p, ...patch }));
  const flip = (arr: boolean[], i: number) => arr.map((b, j) => (j === i ? !b : b));
  // 點一下:不限 → 必含 → 排除 → 不限
  const cycleBall = (n: number) => setF(p => {
    const marks = [...p.marks];
    marks[n] = (marks[n] === 0 ? 1 : marks[n] === 1 ? -1 : 0) as BallMark;
    return { ...p, marks };
  });
  const nAnd = f.marks.filter(m => m === 1).length;
  const nNot = f.marks.filter(m => m === -1).length;
  // 快速組合是否選中:比對時不看號碼標記(點號碼不該讓預設失去高亮)
  const noMarks = (x: FilterState) => JSON.stringify({ ...x, marks: [], orMinHits: 0 });
  const presetOn = PRESETS.find(p => noMarks(p.apply(defaultFilter())) === noMarks(f))?.id;
  const moreActive = !sameArr(f.bigAllowed, defaultFilter().bigAllowed) || !sameArr(f.consecAllowed, defaultFilter().consecAllowed)
    || f.spanMin !== 4 || f.spanMax !== 38;

  const exportCsv = () => {
    const blob = new Blob(['﻿' + toCsv(space, result)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `539組合篩選_${result.matched}組.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-200 max-w-6xl">
      {/* 結果 */}
      <section className={CARD}>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div>
            <div className="text-[11px] text-neutral-400">剩下組數(全買要幾注)</div>
            <div className="font-mono text-2xl sm:text-3xl font-bold text-neutral-900 dark:text-white">{fmt(result.matched)}</div>
            <div className="text-[11px] text-neutral-400">全部 {fmt(TOTAL)} 組</div>
          </div>
          <div>
            <div className="text-[11px] text-neutral-400">範圍佔比</div>
            <div className="font-mono text-2xl sm:text-3xl font-bold text-neutral-900 dark:text-white">{pct.toFixed(2)}%</div>
            <div className="text-[11px] text-neutral-400">刪掉 {fmt(TOTAL - result.matched)} 組</div>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <div className="text-[11px] text-neutral-400">歷史回測({GAME_LABEL[game]} {fmt(back.n)} 期)</div>
            <div className="font-mono text-2xl sm:text-3xl font-bold text-neutral-900 dark:text-white">{backPct === null ? '—' : `${backPct.toFixed(2)}%`}</div>
            <div className="text-[11px] text-neutral-400">{fmt(back.hit)} 期開出的號碼在範圍內</div>
          </div>
        </div>
        <p className="mt-4 pt-3 border-t border-black/[0.06] dark:border-white/[0.06] text-xs text-neutral-500 leading-relaxed">
          {backPct === null ? '讀取開獎資料中…'
            : Math.abs(backPct - pct) < 3
              ? `回測 ${backPct.toFixed(1)}% ≈ 佔比 ${pct.toFixed(1)}%:這組條件沒有讓開獎更容易落在範圍內,只是少買。`
              : `回測 ${backPct.toFixed(1)}% 跟佔比 ${pct.toFixed(1)}% 差 ${Math.abs(backPct - pct).toFixed(1)} 個百分點${back.n < 300 ? '(期數少,可能只是巧合)' : ''}。`}
          {back.last && <span className="text-neutral-400"> 最新一期 {back.last.nums.map(pad2).join(' ')} {matchOne(f, back.last.nums) ? '在範圍內' : '不在範圍內'}。</span>}
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-[380px_1fr] items-start">
        {/* ① 選條件 */}
        <section className={CARD}>
          <CardTitle step="①" title="選條件"
            right={<button type="button" className={LINK} onClick={() => setF(defaultFilter())}>全部重置</button>} />
          <div className="space-y-5">
            <div>
              <div className={LABEL}>快速組合</div>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.filter(p => p.id !== 'reset').map(p => (
                  <Chip key={p.id} on={presetOn === p.id} onClick={() => setF(p.apply(defaultFilter()))}>{p.label}</Chip>
                ))}
              </div>
              {presetOn && presetOn !== 'reset' && (
                <div className="text-[11px] text-neutral-400 mt-1.5">{PRESETS.find(p => p.id === presetOn)?.desc}</div>
              )}
            </div>

            <div>
              <div className={LABEL}>單雙(可複選)</div>
              <div className="flex flex-wrap gap-1.5">
                {f.oddAllowed.map((on, i) => (
                  <Chip key={i} on={on} onClick={() => set({ oddAllowed: flip(f.oddAllowed, i) })}>{i}單{5 - i}雙</Chip>
                ))}
              </div>
            </div>

            <div>
              <div className={LABEL}>5 顆加起來的總和</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {SUM_QUICK.map(([a, b]) => (
                  <Chip key={a} on={f.sumMin === a && f.sumMax === b} onClick={() => set({ sumMin: a, sumMax: b })}>
                    {a === 15 ? '不限' : `${a}–${b}`}
                  </Chip>
                ))}
              </div>
              <div className="flex items-center gap-2 mt-2 text-xs text-neutral-400">
                自訂 <NumIn v={f.sumMin} min={15} max={f.sumMax} onChange={n => set({ sumMin: n })} />
                到 <NumIn v={f.sumMax} min={f.sumMin} max={185} onChange={n => set({ sumMax: n })} />
              </div>
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-3">
                <div className={LABEL}>號碼 <span className="text-neutral-400">點1下必含・2下排除・3下取消</span></div>
                {(nAnd > 0 || nNot > 0) && (
                  <button type="button" className={`${LINK} shrink-0`} onClick={() => setF(p => ({ ...p, marks: new Array(40).fill(0) }))}>清除</button>
                )}
              </div>
              <div className="grid grid-cols-8 gap-1">
                {Array.from({ length: 39 }, (_, k) => k + 1).map(n => {
                  const m = f.marks[n];
                  const cls = m === 1 ? 'bg-neutral-900 text-white dark:bg-white dark:text-black font-semibold'
                    : m === -1 ? 'bg-black/[0.03] dark:bg-white/[0.03] text-neutral-300 dark:text-neutral-600 line-through'
                    : m === 2 ? 'ring-1 ring-neutral-500 text-neutral-900 dark:text-white'
                    : 'bg-black/[0.04] dark:bg-white/[0.06] text-neutral-700 dark:text-neutral-300 hover:bg-black/[0.08] dark:hover:bg-white/[0.1]';
                  return (
                    <button key={n} type="button" onClick={() => cycleBall(n)}
                      className={`h-9 text-xs font-mono rounded-lg ${cls}`}>{pad2(n)}</button>
                  );
                })}
              </div>
              <div className="flex gap-4 mt-2 text-[11px] text-neutral-500">
                <span><span className="inline-block w-2.5 h-2.5 rounded-sm bg-neutral-900 dark:bg-white mr-1 align-middle" />必含 {nAnd}</span>
                <span><span className="line-through text-neutral-400 mr-1">00</span>排除 {nNot}</span>
              </div>
            </div>

            <div className="border-t border-black/[0.06] dark:border-white/[0.06] pt-3">
              <button type="button" onClick={() => setMore(v => !v)}
                className="w-full flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-300">
                <span>更多條件(大小 · 跨度 · 連號){moreActive && <span className="ml-1.5 text-neutral-900 dark:text-white font-semibold">· 已設定</span>}</span>
                <ChevronDown className={`w-4 h-4 transition-transform ${more ? 'rotate-180' : ''}`} />
              </button>
              {more && (
                <div className="space-y-5 mt-4">
                  <div>
                    <div className={LABEL}>大號顆數(20–39 算大,可複選)</div>
                    <div className="flex flex-wrap gap-1.5">
                      {f.bigAllowed.map((on, i) => (
                        <Chip key={i} on={on} onClick={() => set({ bigAllowed: flip(f.bigAllowed, i) })}>{i}大{5 - i}小</Chip>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className={LABEL}>跨度(最大號減最小號)</div>
                    <div className="flex items-center gap-2 text-xs text-neutral-400">
                      <NumIn v={f.spanMin} min={4} max={f.spanMax} onChange={n => set({ spanMin: n })} />
                      到 <NumIn v={f.spanMax} min={f.spanMin} max={38} onChange={n => set({ spanMax: n })} />
                    </div>
                  </div>
                  <div>
                    <div className={LABEL}>連號(可複選)</div>
                    <div className="flex flex-wrap gap-1.5">
                      {f.consecAllowed.map((on, i) => (
                        <Chip key={i} on={on} onClick={() => set({ consecAllowed: flip(f.consecAllowed, i) })}>{CONSEC_LABELS[i]}</Chip>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="space-y-4 min-w-0">
          {/* ② 看圖 */}
          <section className={CARD}>
            <CardTitle step="②" title="看範圍" right={
              <div className="flex gap-1">
                {([['area', '面積'], ['bitmap', '點陣'], ['curve', '和值']] as [ViewTab, string][]).map(([id, label]) => (
                  <Chip key={id} on={tab === id} onClick={() => setTab(id)}>{label}</Chip>
                ))}
              </div>
            } />
            {tab === 'area' && <AreaView oddHist={result.oddHist} matched={result.matched} />}
            {tab === 'bitmap' && (
              <BitmapView flags={result.flags} order={bmpSort === 'sum' ? space.sumOrder : null}
                nums={space.nums} sort={bmpSort} onSort={setBmpSort} />
            )}
            {tab === 'curve' && <CurveView base={space.baseSumHist} curr={result.sumHist} f={f} />}
          </section>

          {/* ③ 號碼 */}
          <section className={CARD}>
            <CardTitle step="③" title="隨機抽 10 組" right={
              <div className="flex gap-4">
                <button type="button" className={LINK} onClick={() => setSeed(s => s + 1)}>重抽</button>
                <button type="button" className={LINK} onClick={exportCsv} disabled={!result.matched}>匯出全部 CSV</button>
              </div>
            } />
            {result.matched === 0 ? (
              <p className="text-xs text-neutral-400 py-4">目前條件交集為 0 組,請放寬條件。</p>
            ) : (
              <ul className="grid sm:grid-cols-2 gap-x-6 divide-y sm:divide-y-0 divide-black/[0.06] dark:divide-white/[0.06]">
                {samples.map((t, i) => (
                  <li key={i} className="py-1.5 flex items-baseline gap-3 sm:border-b border-black/[0.06] dark:border-white/[0.06]">
                    <span className="font-mono text-sm text-neutral-900 dark:text-white tracking-wider">{t.map(pad2).join(' ')}</span>
                    <span className="text-[11px] text-neutral-400">和 {t.reduce((a, b) => a + b, 0)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

// 面積:一條長條代表全部 575,757 組,深色=剩下(依單數顆數分段)
const AreaView: React.FC<{ oddHist: Int32Array; matched: number }> = ({ oddHist, matched }) => {
  // 剩下的用實色(依奇偶交錯兩種深淺好分段),刪掉的用淡色;深色模式反過來
  const shades = ['bg-neutral-900 dark:bg-neutral-100', 'bg-neutral-600 dark:bg-neutral-400'];
  return (
    <div className="space-y-3">
      <div className="flex h-12 w-full overflow-hidden bg-neutral-200 dark:bg-neutral-800">
        {Array.from(oddHist).map((c, i) => c > 0 && (
          <div key={i} className={`${shades[i % 2]} h-full`} style={{ width: `${(c / TOTAL) * 100}%` }}
            title={`${i}單${5 - i}雙:${fmt(c)} 組`} />
        ))}
      </div>
      <p className="text-[11px] text-neutral-400">整條 = 575,757 組;實色 = 剩下的 {((matched / TOTAL) * 100).toFixed(2)}%(依奇偶分段),淡色 = 已刪掉。</p>
      <table className="text-xs w-full max-w-md">
        <thead><tr className="text-neutral-400 text-left"><th className="font-normal py-1">奇偶</th><th className="font-normal text-right">剩下組數</th><th className="font-normal text-right">佔全部</th></tr></thead>
        <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
          {Array.from(oddHist).map((c, i) => (
            <tr key={i} className={c ? 'text-neutral-800 dark:text-neutral-200' : 'text-neutral-300 dark:text-neutral-600'}>
              <td className="py-1">{i}單{5 - i}雙</td>
              <td className="text-right font-mono">{fmt(c)}</td>
              <td className="text-right font-mono">{((c / TOTAL) * 100).toFixed(2)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// 點陣圖:777×741 個點,一點一組號碼
const BitmapView: React.FC<{
  flags: Uint8Array; order: Uint32Array | null; nums: Uint8Array;
  sort: 'lex' | 'sum'; onSort: (s: 'lex' | 'sum') => void;
}> = ({ flags, order, nums, sort, onSort }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<string>('');
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const dark = document.documentElement.classList.contains('dark');
    const img = ctx.createImageData(BMP_W, BMP_H);
    const px = new Uint32Array(img.data.buffer);
    // ABGR(little-endian)
    const ON = dark ? 0xfff5f5f5 : 0xff171717;
    const OFF = dark ? 0xff262626 : 0xffe5e5e5;
    for (let p = 0; p < TOTAL; p++) {
      const i = order ? order[p] : p;
      px[p] = flags[i] ? ON : OFF;
    }
    ctx.putImageData(img, 0, 0);
  }, [flags, order]);

  const onMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * BMP_W);
    const y = Math.floor(((e.clientY - r.top) / r.height) * BMP_H);
    if (x < 0 || y < 0 || x >= BMP_W || y >= BMP_H) return;
    const p = y * BMP_W + x;
    const i = order ? order[p] : p;
    const t = Array.from(nums.subarray(i * 5, i * 5 + 5));
    setHover(`${t.map(pad2).join(' ')}(和 ${t.reduce((a, b) => a + b, 0)})${flags[i] ? ' · 符合' : ' · 已刪'}`);
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-4 text-xs">
        <span className="text-neutral-400">排列</span>
        <button type="button" onClick={() => onSort('lex')} className={sort === 'lex' ? 'font-semibold underline text-neutral-900 dark:text-white' : LINK}>依號碼順序</button>
        <button type="button" onClick={() => onSort('sum')} className={sort === 'sum' ? 'font-semibold underline text-neutral-900 dark:text-white' : LINK}>依和值</button>
      </div>
      <canvas ref={ref} width={BMP_W} height={BMP_H} onMouseMove={onMove} onMouseLeave={() => setHover('')}
        className="w-full h-auto" style={{ imageRendering: 'pixelated', aspectRatio: `${BMP_W} / ${BMP_H}` }} />
      <p className="text-[11px] text-neutral-400 font-mono h-4">{hover || '每一點代表一組號碼(共 575,757 點)。滑鼠移上去看是哪組。'}</p>
    </div>
  );
};

// 和值分布:淺線=全部組合,深線=剩下的
const CurveView: React.FC<{ base: Int32Array; curr: Int32Array; f: FilterState }> = ({ base, curr, f }) => {
  const W = 600, Hh = 220, P = 24;
  let max = 0;
  for (let s = 15; s <= 185; s++) max = Math.max(max, base[s]);
  const x = (s: number) => P + ((s - 15) / 170) * (W - 2 * P);
  const y = (v: number) => Hh - P - (v / max) * (Hh - 2 * P);
  const path = (h: Int32Array) => {
    const pts: string[] = [];
    for (let s = 15; s <= 185; s++) pts.push(`${x(s).toFixed(1)},${y(h[s]).toFixed(1)}`);
    return 'M' + pts.join('L');
  };
  const [hs, setHs] = useState<number | null>(null);
  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${W} ${Hh}`} className="w-full h-auto"
        onMouseMove={e => {
          const r = e.currentTarget.getBoundingClientRect();
          const sx = ((e.clientX - r.left) / r.width) * W;
          const s = Math.round(15 + ((sx - P) / (W - 2 * P)) * 170);
          setHs(s >= 15 && s <= 185 ? s : null);
        }}
        onMouseLeave={() => setHs(null)}>
        <rect x={x(f.sumMin)} y={P} width={Math.max(0, x(f.sumMax) - x(f.sumMin))} height={Hh - 2 * P}
          className="fill-black/[0.03] dark:fill-white/[0.04]" />
        <path d={path(base)} fill="none" strokeWidth={1.5} className="stroke-neutral-300 dark:stroke-neutral-600" />
        <path d={path(curr)} fill="none" strokeWidth={2} className="stroke-neutral-900 dark:stroke-white" />
        <line x1={P} x2={W - P} y1={Hh - P} y2={Hh - P} className="stroke-neutral-300 dark:stroke-neutral-700" />
        {[15, 50, 100, 150, 185].map(s => (
          <text key={s} x={x(s)} y={Hh - 6} textAnchor="middle" className="fill-neutral-400 text-[10px]">{s}</text>
        ))}
        {hs !== null && <line x1={x(hs)} x2={x(hs)} y1={P} y2={Hh - P} className="stroke-neutral-400" strokeDasharray="3 3" />}
      </svg>
      <p className="text-[11px] text-neutral-400 font-mono h-4">
        {hs !== null ? `和值 ${hs}:全部 ${fmt(base[hs])} 組,剩下 ${fmt(curr[hs])} 組` : '淺線 = 全部組合,深線 = 剩下的。滑鼠移上去看單一和值。'}
      </p>
    </div>
  );
};
