import React from 'react';
import { yen, ymLabel } from '../utils';
import './fixed-breakdown.css';

const groups = [['confirmed','明細確認済み'],['expected','支払予定'],['atRisk','継続未確認']];

export function FixedBreakdown({ fixed, onOpenRecurring, home = false }) {
  if (!fixed) return null;
  const showAmount = fixed.lines.length > 0;
  return <section className="fixed-detail" aria-label="固定費の内訳">
    <details>
      <summary>
        <span>うち固定費</span>
        <strong>{showAmount ? yen(fixed.total) : '—'}</strong>
      </summary>
      <div className="fixed-body">
        {!showAmount && <p>この月に割り当てられる固定費はありません。</p>}
        {groups.map(([kind,label]) => {
          const rows = fixed.lines.filter(line => line.kind === kind);
          if (!rows.length) return null;
          return <div key={kind} className="fixed-group">
            <h4><span>{label}</span><b>{yen(fixed[kind])}</b></h4>
            {rows.map((r,i) => <div className="fixed-line" key={i}>
              <span>{r.name}{r.annual && '（年払い）'}
                <small>{r.chargeDate.slice(5).replace('-','/')} {r.reason}
                  {r.card && ' · ' + r.card}{r.approximatePeriod && '（翌月概算）'}</small>
              </span><span>{yen(r.amount)}</span>
            </div>)}
          </div>;
        })}
        {fixed.budgets?.map(b => <div key={b.subId} className="fixed-group">
          <h4>通信費 · 予算と比較</h4>
          <div className="fixed-line"><span>予算<small>カード請求を優先・加算なし</small></span><span>{yen(b.amount)}</span></div>
          {b.actual !== null && <div className="fixed-line">
            <span>利用明細<small>{b.shared ? '三井住友カード合計・参考' : b.card}</small></span>
            <span>{yen(b.actual)}</span>
          </div>}
        </div>)}
        {fixed.annual.length > 0 && <div className="fixed-group">
          <h4>年払いの月換算</h4>
          <p>年額を支払月にだけ計上します。</p>
          {fixed.annual.map((a,i) => <div className="fixed-line" key={i}>
            <span>{a.name}<small>{a.period ? ymLabel(a.period) + '度' : '支払月未確認'} · {yen(a.amount)}</small></span>
            <span>約{yen(a.amount / 12)} / 月</span>
          </div>)}
        </div>}
        {!!fixed.review.length && <div className="fixed-group">
          <h4>要確認 {fixed.review.length}件</h4>
          {fixed.review.map(row => <div className="fixed-line" key={row.id}>
            <span>{row.name}<small>{row.reasons.join(' ／ ')}</small></span>
          </div>)}
        </div>}
        {!!fixed.blocked.length && <p>同じカードの記録・確定請求を優先したため、照合待ちの固定費は別途加算していません。</p>}
        <p>明細確認済みは利用額です。口座からの引落日はカードの設定に基づく見込みです。</p>
        {!home && <>
          {fixed.atRisk > 0 && <p className="fixed-caution">継続未確認の <b>{yen(fixed.atRisk)}</b> を支出に含めています。</p>}
          {fixed.unpriced > 0 && <p className="fixed-warning">次回分を試算できない契約が{fixed.unpriced}件あります。</p>}
          {fixed.blocked.length > 0 && <p className="fixed-warning">カード請求との照合待ちが{fixed.blocked.length}件あります。</p>}
          {fixed.warning && <p className="fixed-warning">{fixed.warning}</p>}
        </>}
        {onOpenRecurring && <button type="button" onClick={() => onOpenRecurring('subs')}>定期費を確認する <span aria-hidden="true">›</span></button>}
      </div>
    </details>
  </section>;
}
