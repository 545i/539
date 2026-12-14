import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, DrawDTO, GameKey } from '../../api/client';
import { useGame } from '../../api/useGame';
import {
  BMP_H, BMP_W, CONSEC_LABELS, PRESETS, TOTAL, BallMark, FilterState,
  buildSpace, defaultFilter, matchOne, runFilter, sample, toCsv,
} from './combofilter/engine';

// 組合篩選:39 選 5 全部 575,757 組,用奇偶/大小/和值/跨度/連號/號碼標記縮小範圍。
// 移植自外部「39 選 5 組合空間動態面積分析系統」(2026-12-14),純前端計算。
// 與原站不同處:不寫「命中率提高 N 倍」——改用歷史開獎回測,直接比「範圍佔比」跟「實際落在範圍內的比例」。

const GAMES: { key: GameKey; label: string }[] = [
  { key: 'lotto539', label: '今彩 539' },
  { key: 'fantasy5', label: '天天樂' },
];
type ViewTab = 'area' | 'bitmap' | 'curve';
const pad2 = (n: number) => n.toString().padStart(2, '0');
const fmt = (n: number) => n.toLocaleString('zh-TW');

const LINK = 'text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white hover:underline';
const H = 'text-xs font-semibold text-neutral-800 dark:text-neutral-100';

const Toggle: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button type="button" onClick={onClick}
    className={`px-2 py-1 text-xs border-b-2 transition-colors ${on
      ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white font-semibold'
      : 'border-transparent text-neutral-400 line-through'}`}>
    {children}
  </button>
);

const NumIn: React.FC<{ v: number; min: number; max: number; onChange: (n: number) => void }> = ({ v, min, max, onChange }) => (
  <input type="number" value={v} min={min} max={max}
    onChange={e => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))); }}
    className="w-16 bg-transparent border-b border-neutral-300 dark:border-neutral-600 text-center text-sm font-mono py-0.5 focus:outline-none focus:border-neutral-900 dark:focus:border-white" />
);

const MARK_LABEL: Record<string, string> = { '1': '必含', '2': '任含', '-1': '排除' };

export const ComboFilterView: React.FC = () => {
  const space = useMemo(() => buildSpace(), []);
  const [f, setF] = useState<FilterState>(defaultFilter);
  const [brush, setBrush] = useState<BallMark>(2);
  const [tab, setTab] = useState<ViewTab>('area');
  const [bmpSort, setBmpSort] = useState<'lex' | 'sum'>('lex');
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
    const recent = valid.slice(-100);
    const hitRecent = recent.filter(d => matchOne(f, d.nums)).length;
    return { n: valid.length, hit, nRecent: recent.length, hitRecent, last: valid[valid.length - 1] };
  }, [draws, f]);

  const pct = (result.matched / TOTAL) * 100;
  const set = (patch: Partial<FilterState>) => setF(p => ({ ...p, ...patch }));
  const flip = (arr: boolean[], i: number) => arr.map((b, j) => (j === i ? !b : b));
  const markBall = (n: number) => setF(p => {
    const marks = [...p.marks];
    marks[n] = marks[n] === brush ? 0 : brush;
    return { ...p, marks };
  });
  const orCount = f.marks.filter(m => m === 2).length;

  const exportCsv = () => {
    const blob = new Blob(['﻿' + toCsv(space, result)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `539組合篩選_${result.matched}組.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-200 max-w-5xl">
      <header className="space-y-1">
        <h2 className="text-lg font-bold text-neutral-900 dark:text-white">組合篩選 · 39 選 5</h2>
        <p className="text-xs text-neutral-500 leading-relaxed">
          539 一共有 575,757 種開法。加條件可以把「不想買的」刪掉,看剩多少組。
          <span className="text-neutral-400">篩選只是縮小你要買的範圍,不會讓開獎號碼更容易落在裡面——下方「歷史回測」可以直接驗證。</span>
        </p>
      </header>

      {/* 數字列 */}
      <section className="flex flex-wrap gap-x-10 gap-y-4 border-b border-black/[0.06] dark:border-white/[0.06] pb-5">
        <div>
          <div className="text-[11px] text-neutral-400">剩下組數</div>
          <div className="font-mono text-2xl font-bold text-neutral-900 dark:text-white">{fmt(result.matched)}</div>
          <div className="text-[11px] text-neutral-400">/ {fmt(TOTAL)}</div>
        </div>
        <div>
          <div className="text-[11px] text-neutral-400">範圍佔比</div>
          <div className="font-mono text-2xl font-bold text-neutral-900 dark:text-white">{pct.toFixed(2)}%</div>
          <div className="text-[11px] text-neutral-400">刪掉 {fmt(TOTAL - result.matched)} 組</div>
        </div>
        <div>
          <div className="text-[11px] text-neutral-400">歷史回測({GAMES.find(g => g.key === game)?.label} 全部 {fmt(back.n)} 期)</div>
          <div className="font-mono text-2xl font-bold text-neutral-900 dark:text-white">
            {back.n ? ((back.hit / back.n) * 100).toFixed(2) : '—'}%
          </div>
          <div className="text-[11px] text-neutral-400">
            {fmt(back.hit)} 期落在範圍內 · 近 {back.nRecent} 期 {back.hitRecent} 期
          </div>
        </div>
        <div>
          <div className="text-[11px] text-neutral-400">全部買完要幾注</div>
          <div className="font-mono text-2xl font-bold text-neutral-900 dark:text-white">{fmt(result.matched)}</div>
          <div className="text-[11px] text-neutral-400">計算 {result.ms.toFixed(0)} ms</div>
        </div>
      </section>
      <p className="text-[11px] text-neutral-400 leading-relaxed -mt-5">
        怎麼看:「範圍佔比」跟「歷史回測」差不多 = 這組條件沒有偏好,只是少買。回測明顯高於佔比才代表條件抓到了什麼(樂透通常不會)。
        回測遊戲跟著上方的遊戲切換(六合彩不是 39 選 5,以今彩 539 回測)。
        {back.last && <span className="ml-3">最新一期 {back.last.nums.map(pad2).join(' ')} {matchOne(f, back.last.nums) ? '在範圍內' : '不在範圍內'}</span>}
      </p>

      <div className="grid gap-10 lg:grid-cols-[320px_1fr]">
        {/* 左:條件 */}
        <div className="space-y-5 divide-y divide-black/[0.06] dark:divide-white/[0.06]">
          <section className="space-y-1.5">
            <h3 className={H}>快速組合</h3>
            <div className="flex flex-col gap-1">
              {PRESETS.map(p => (
                <button key={p.id} type="button" onClick={() => setF(p.apply(defaultFilter()))} className="text-left group">
                  <span className="text-sm text-neutral-800 dark:text-neutral-200 group-hover:underline">{p.label}</span>
                  <span className="text-[11px] text-neutral-400 ml-2">{p.desc}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="pt-4 space-y-1">
            <h3 className={H}>單數顆數(奇偶比)</h3>
            <div className="flex flex-wrap">
              {f.oddAllowed.map((on, i) => (
                <Toggle key={i} on={on} onClick={() => set({ oddAllowed: flip(f.oddAllowed, i) })}>{i}單{5 - i}雙</Toggle>
              ))}
            </div>
          </section>

          <section className="pt-4 space-y-1">
            <h3 className={H}>大號顆數(20–39 算大)</h3>
            <div className="flex flex-wrap">
              {f.bigAllowed.map((on, i) => (
                <Toggle key={i} on={on} onClick={() => set({ bigAllowed: flip(f.bigAllowed, i) })}>{i}大{5 - i}小</Toggle>
              ))}
            </div>
          </section>

          <section className="pt-4 space-y-2">
            <h3 className={H}>號碼總和(15–185)</h3>
            <div className="flex items-center gap-2 text-sm">
              <NumIn v={f.sumMin} min={15} max={f.sumMax} onChange={n => set({ sumMin: n })} />
              <span className="text-neutral-400">到</span>
              <NumIn v={f.sumMax} min={f.sumMin} max={185} onChange={n => set({ sumMax: n })} />
            </div>
          </section>

          <section className="pt-4 space-y-2">
            <h3 className={H}>跨度(最大號減最小號,4–38)</h3>
            <div className="flex items-center gap-2 text-sm">
              <NumIn v={f.spanMin} min={4} max={f.spanMax} onChange={n => set({ spanMin: n })} />
              <span className="text-neutral-400">到</span>
              <NumIn v={f.spanMax} min={f.spanMin} max={38} onChange={n => set({ spanMax: n })} />
            </div>
          </section>

          <section className="pt-4 space-y-1">
            <h3 className={H}>連號</h3>
            <div className="flex flex-wrap">
              {f.consecAllowed.map((on, i) => (
                <Toggle key={i} on={on} onClick={() => set({ consecAllowed: flip(f.consecAllowed, i) })}>{CONSEC_LABELS[i]}</Toggle>
              ))}
            </div>
          </section>

          <section className="pt-4 space-y-2">
            <div className="flex items-baseline justify-between">
              <h3 className={H}>號碼標記</h3>
              <button type="button" className={LINK} onClick={() => set({ marks: new Array(40).fill(0) })}>清除標記</button>
            </div>
            <div className="flex gap-3 text-xs">
              {([1, 2, -1] as BallMark[]).map(b => (
                <button key={b} type="button" onClick={() => setBrush(b)}
                  className={`pb-0.5 border-b-2 ${brush === b ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white font-semibold' : 'border-transparent text-neutral-400'}`}>
                  {MARK_LABEL[String(b)]}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              先選上面的筆,再點號碼。必含=每組都要有;任含=這些號碼至少要有幾顆;排除=都不能有。再點一次取消。
            </p>
            <div className="grid grid-cols-8 gap-1">
              {Array.from({ length: 39 }, (_, k) => k + 1).map(n => {
                const m = f.marks[n];
                const cls = m === 1 ? 'bg-neutral-900 text-white dark:bg-white dark:text-black'
                  : m === 2 ? 'ring-1 ring-neutral-900 dark:ring-white text-neutral-900 dark:text-white font-semibold'
                  : m === -1 ? 'text-neutral-300 dark:text-neutral-600 line-through'
                  : 'text-neutral-600 dark:text-neutral-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]';
                return (
                  <button key={n} type="button" onClick={() => markBall(n)}
                    className={`h-8 text-xs font-mono rounded-full ${cls}`}>{pad2(n)}</button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-x-4 text-[11px] text-neutral-500">
              <span>必含 {f.marks.filter(m => m === 1).length}</span>
              <span>任含 {orCount}</span>
              <span>排除 {f.marks.filter(m => m === -1).length}</span>
            </div>
            {orCount > 0 && (
              <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                任含至少中 <NumIn v={f.orMinHits} min={1} max={5} onChange={n => set({ orMinHits: n })} /> 顆
                {f.orMinHits > orCount && <span className="text-neutral-400">(任含號碼不夠,結果為 0)</span>}
              </div>
            )}
          </section>
        </div>

        {/* 右:圖 */}
        <div className="space-y-8 min-w-0">
          <section className="space-y-4">
            <div className="flex gap-5 border-b border-black/[0.06] dark:border-white/[0.06] text-sm">
              {([['area', '面積'], ['bitmap', '點陣圖'], ['curve', '和值分布']] as [ViewTab, string][]).map(([id, label]) => (
                <button key={id} type="button" onClick={() => setTab(id)}
                  className={`pb-2 -mb-px border-b-2 ${tab === id ? 'border-neutral-900 dark:border-white text-neutral-900 dark:text-white font-semibold' : 'border-transparent text-neutral-400'}`}>
                  {label}
                </button>
              ))}
            </div>
            {tab === 'area' && <AreaView oddHist={result.oddHist} matched={result.matched} />}
            {tab === 'bitmap' && (
              <BitmapView flags={result.flags} order={bmpSort === 'sum' ? space.sumOrder : null}
                nums={space.nums} sort={bmpSort} onSort={setBmpSort} />
            )}
            {tab === 'curve' && <CurveView base={space.baseSumHist} curr={result.sumHist} f={f} />}
          </section>

          <section className="space-y-3">
            <div className="flex items-baseline justify-between">
              <h3 className={H}>隨機抽 10 組</h3>
              <div className="flex gap-4">
                <button type="button" className={LINK} onClick={() => setSeed(s => s + 1)}>重抽</button>
                <button type="button" className={LINK} onClick={exportCsv} disabled={!result.matched}>匯出全部 CSV</button>
              </div>
            </div>
            {result.matched === 0 ? (
              <p className="text-xs text-neutral-400 py-4">目前條件交集為 0 組,請放寬條件。</p>
            ) : (
              <ul className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                {samples.map((t, i) => (
                  <li key={i} className="py-1.5 flex items-baseline gap-4">
                    <span className="font-mono text-sm text-neutral-900 dark:text-white tracking-wider">{t.map(pad2).join('  ')}</span>
                    <span className="text-[11px] text-neutral-400">和 {t.reduce((a, b) => a + b, 0)} · 跨 {t[4] - t[0]}</span>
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
