import React from 'react';
import {yen} from '../utils';
import {summarizePayrollTax,TAX_SOURCES} from '../payroll-tax';

const labels={incomeTax:'所得税',socialInsurance:'社会保険',residentTax:'住民税',other:'その他控除'};
const fields=[['payment','支払金額'],['employmentIncome','給与所得控除後'],['incomeDeductions','所得控除の合計'],['incomeTax','源泉徴収税額'],['socialInsurance','社会保険料等'],['lifeInsuranceDeduction','生命保険料控除'],['earthquakeInsuranceDeduction','地震保険料控除'],['housingTaxCredit','住宅ローン控除']];
export function PayrollTax({slips,year,report}){
  const s=summarizePayrollTax(slips,year,report),a=s.settlement;
  return <div className="pay-tax" aria-label={`${year}年の税金と年末調整`}>
    <section className="pay-tax-settlement">
      <div className="pay-tax-heading"><h3>年末調整</h3><span>{a?'明細確認済み':'未確認'}</span></div>
      {a?<div className="pay-tax-result"><div><span>還付</span><strong>＋{yen(a.refund)}</strong></div><div><span>追加徴収</span><strong>−{yen(a.additional)}</strong></div></div>:<p className="pay-tax-pending">精算明細が届くと反映</p>}
      {s.ambiguous.length>0&&<p className="pay-tax-pending">対象年の確認待ち {s.ambiguous.length}件</p>}
    </section>
    <section className="pay-tax-section"><div className="pay-tax-heading"><h3>年間の集計</h3><span>{s.complete?'通年確認済み':'取得済み分'}</span></div>
      <div className="pay-tax-totals"><div><span>額面</span><b>{yen(s.totals.gross)}</b></div><div><span>手取り</span><b>{yen(s.totals.net)}</b></div></div>
      <p className="pay-tax-coverage">{s.firstDate?.slice(5).replace('-','/')}〜{s.lastDate?.slice(5).replace('-','/')} · 給与{s.salaryMonths.length}か月 / 賞与{s.rows.filter(r=>r.kind==='賞与').length}回</p>
      {Object.entries(labels).map(([key,label])=><details className="pay-tax-group" key={key}><summary><span>{label}</span><b>{s.groups[key].length?yen(s.totals[key]):'記載なし'}</b></summary>
        <div className="pay-tax-items">{s.groups[key].map((r,i)=><div key={i}><time>{r.date.slice(5).replace('-','/')}</time><span>{r.label}<small>{r.kind}</small></span><b>{yen(r.amount)}</b></div>)}</div>
      </details>)}
      {a&&<div className="pay-tax-line"><span>精算後の所得税累計</span><b>{yen(s.netIncomeTax)}</b></div>}
    </section>
    <section className="pay-tax-section"><div className="pay-tax-heading"><h3>源泉徴収票</h3><span>{s.certificate?'取得済み':'未取得'}</span></div>
      {s.certificate?<><dl className="pay-tax-certificate">{fields.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{Number.isSafeInteger(s.certificate[key])?yen(s.certificate[key]):'未記載'}</dd></div>)}</dl>
        <div className="pay-tax-checks">{Object.entries(s.comparison).map(([key,c])=><div className="pay-tax-line" key={key}><span>{fields.find(f=>f[0]===key)?.[1]}の照合</span><b>{c.difference===null?'資料待ち':c.difference===0?'一致':`差 ${yen(c.difference)}`}</b></div>)}</div>
      </>:<p className="pay-tax-pending">取得後に、所得・控除・年税額を照合</p>}
    </section>
    <details className="pay-tax-basis"><summary>集計の範囲</summary><p>支給日の暦年で集計。通勤手当の非課税額や所得控除は推測せず、明細・源泉徴収票の記載を使います。年末調整は支給・控除に含まれる精算額の再表示です。</p><p>生命保険料・地震保険料・扶養・住宅ローンなどの申告や、確定申告の送信はこの画面からは行いません。</p>{TAX_SOURCES.map(s=><a key={s.url} href={s.url} target="_blank" rel="noreferrer">国税庁：{s.label}</a>)}</details>
  </div>;
}
