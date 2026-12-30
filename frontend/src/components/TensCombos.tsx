import React from 'react';
import {api, ComboTogetherDTO, ComboTogetherIn, GameKey} from '../api/client';
import {useAsync} from '../api/useAsync';

// 1800碰 排列組合:任三個十位段(012/013/023/123;六合彩多 4 頭)連續幾期沒「一起開」。
// 與 Telegram 提醒同一套算法(core.stats.tens_combo_alerts):斷 1 期就列、0 期不列。
// 這裡走既有的 stats/combo-together,固定用十位段,不受使用者自訂區間影響。

const pad2 = (n: number) => n.toString().padStart(2, '0');

const tensBands = (numMax: number): number[][] =>
  Array.from({length: Math.floor(numMax / 10) + 1}, (_, i) => {
    const lo = i === 0 ? 1 : i * 10;
    const hi = Math.min(i * 10 + 9, numMax);
    return Array.from({length: hi - lo + 1}, (_, k) => lo + k);
  });

const bandText = (b: number[]) => `${pad2(b[0])}~${pad2(b[b.length - 1])}`;

const buildCombos = (numMax: number): ComboTogetherIn[] => {
  const b = tensBands(numMax);
  const out: ComboTogetherIn[] = [];
  for (let i = 0; i < b.length; i++)
    for (let j = i + 1; j < b.length; j++)
      for (let k = j + 1; k < b.length; k++)
        out.push({label: `${i}${j}${k}`, groups: [b[i], b[j], b[k]]});
  return out;
};

/** 斷檔中的排列組合(streak>=1),久的在前、同期數依組合碼。gameKey 為 null 時不抓。 */
export const useTensCombos = (gameKey: GameKey | null, numMax: number) => {
  const req = useAsync<ComboTogetherDTO[]>(
    () => (gameKey ? api.comboTogether(gameKey, buildCombos(numMax), 1) : Promise.resolve([])),
    [gameKey, numMax],
  );
  const broken = (req.data ?? [])
    .filter(c => c.streak >= 1)
    .sort((a, b) => b.streak - a.streak || a.label.localeCompare(b.label));
  return {loading: req.loading, error: req.error, broken};
};

export const TensCombos: React.FC<{state: ReturnType<typeof useTensCombos>; numMax: number}> = ({
  state,
  numMax,
}) => {
  const bands = tensBands(numMax);
  return (
    <div className="space-y-1.5">
      <div className="text-[calc(11px*var(--fs))] font-semibold text-neutral-600 dark:text-neutral-300">
        排列組合(幾期沒一起開)
      </div>
      {state.loading && <div className="text-[calc(11px*var(--fs))] text-neutral-400">載入中…</div>}
      {state.error && <div className="text-[calc(11px*var(--fs))] text-rose-500">{state.error}</div>}
      {!state.loading && !state.error && state.broken.length === 0 && (
        <div className="text-[calc(11px*var(--fs))] text-neutral-400">各排列組合上期都一起開。</div>
      )}
      {!state.loading && !state.error && state.broken.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {state.broken.map(c => (
            <span
              key={c.label}
              title={[...c.label].map(i => bandText(bands[Number(i)])).join(' + ')}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[calc(11px*var(--fs))] font-mono bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30"
            >
              <span className="font-bold">{c.label}</span>
              <span className="opacity-60">·</span>
              <span><strong>{c.streak}</strong> 期沒一起開</span>
              <span className="opacity-60">最長 {c.max_gap}</span>
            </span>
          ))}
        </div>
      )}
      <div className="text-[calc(10px*var(--fs))] font-mono text-neutral-400">
        {bands.map((b, i) => `${i}=${bandText(b)}`).join('  ')}
      </div>
    </div>
  );
};
