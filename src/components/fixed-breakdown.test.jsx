import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { PlanView } from './plan.jsx';
import { FixedBreakdown } from './fixed-breakdown.jsx';
import { forecastPeriods } from '../forecast';
import { Summary } from './summary.jsx';
import { computeSummary } from '../utils';
import { reconcileSubscriptions } from '../subscription-sync.js';

const today = '2026-12-24';
const props = {
  today, ym:'2027-01', cards:[{name:'Card', cutoffDay:31, paymentDay:10}],
  plans:{lines:{income:{std:250000},variable:{std:80000}}}, entries:[], closedMonths:[], config:{},
};
const bill = (date,amount=-1500,label='音声 月額') => ({
  id:'mf-card:'+date, date, amount, description:label, subscriptionLabel:label, account:'Card'
});
function sample(...rows) {
  const subscriptionFeed={bankSnapshot:{transactions:Object.fromEntries(rows.map(b=>[b.id,b]))}};
  return { ...props, subscriptionFeed, subs:reconcileSubscriptions([],subscriptionFeed,today) };
}
const forecasts = v=>forecastPeriods({...v,months:[v.ym],feed:v.subscriptionFeed});
const detail = v=>renderToStaticMarkup(<FixedBreakdown fixed={forecasts(v)[v.ym].fixed}/>);
const render = values=>renderToStaticMarkup(<PlanView {...values}/>);
test('計画画面は未確認を含んだ収支だけを表示し入力を変更しない',()=>{
  const values=sample(bill('2026-11-08'));
  const before=structuredClone(values);
  const html=render(values);
  expect(html).not.toContain('固定費と予算収支');
  expect(html).not.toContain('¥170,000');
  expect(html).toContain('¥168,500');
  expect(html).toContain('継続未確認');
  expect(html).toContain('音声 月額');
  expect(values).toEqual(before);
});
test('年払いの取得期間外の候補も計画画面で試算する',()=>{
  const values=sample(bill('2025-12-08',-12000,'保存 年額'));
  expect(values.subs).toHaveLength(0);
  const html=render(values);
  expect(html).toContain('¥158,000');
  expect(html).toContain('保存 年額');
});
test('締め済み、過去には見込みを表示しない',()=>{
  const values=sample(bill('2026-11-08'));
  for (const change of [{closedMonths:['2027-01']},{ym:'2026-11'}])
    expect(render({...values,...change})).not.toContain('うち固定費');
});
test('未取得の空欄を支出ゼロと表示しない',()=>{
  const html=detail({...props,subs:[]});
  expect(html).toContain('連携明細を取得できていません');
  expect(html).not.toContain('¥0');
});
test('更新分を取得した後は継続未確認が消える',()=>{
  const html=render(sample(bill('2026-11-08'),bill('2026-12-08')));
  expect(html).toContain('明細確認済み');
  expect(html).not.toContain('継続未確認');
});
test('連携内容が空のときは確認日時が新しくても注意を出す',()=>{
  const values=sample();
  values.subscriptionFeed.checkedAt=new Date().toISOString();
  expect(render(values)).toContain('連携先の明細は0件です');
});
test('試算不能な契約があれば内訳を開く前にも表示する',()=>{
  const values=sample(bill('2026-12-02',-1000,'単発か不明'));
  expect(render(values)).toContain('次回分を試算できない契約が1件');
});
test('保存後に返金された請求は内訳の確認額に残さない',()=>{
  const saved=sample(bill('2026-12-02',-980));
  const data=sample(bill('2026-12-02',-980),bill('2026-12-07',980));
  const out=detail({...data,subs:saved.subs});
  expect(out).not.toContain('¥980');
  expect(out).toContain('全額返金済み');
});
test('ホームと計画の収支は同じ。年払いは支払月だけ一括し、換算は参考表示',()=>{
  const v=sample(bill('2025-12-08',-12000,'保存 年額'),bill('2026-11-08'));
  const f=forecasts(v);
  const html=renderToStaticMarkup(<Summary {...v} section="month" monthEntries={[]} forecasts={f} summary={computeSummary([])}/>);
  for(const page of [html,render({...v,forecasts:f})]){
    expect(page).toContain('¥156,500');
    expect(page).toContain('¥13,500');
    expect(page).toContain('約¥1,000 / 月');
    expect(page).not.toContain('通常想定');
  }
});
test('予算を超える月は実際の給与とカード請求が同じ収支に反映される',()=>{
  const v=sample(bill('2026-11-08'));
  v.entries=[{ym:v.ym,cat:'salary',item:'給与',amount:230000},{ym:v.ym,cat:'card',item:'別カード',amount:100000}];
  expect(render(v)).toContain('¥128,500');
});
test('支払月以外は年額を月割りで支出に入れない',()=>{
  const v=sample(bill('2026-03-12',-12000,'保存 年額'));
  expect(forecasts(v)[v.ym].spending).toBe(80000);
  expect(detail(v)).toContain('約¥1,000 / 月');
  expect(detail(v)).toContain('2027年4月');
});

test('ホームは固定費の合計だけを常時表示し、警告は計画の詳細に限定する',()=>{
  const v=sample(bill('2026-11-08'));
  const fixed=forecasts(v)[v.ym].fixed;
  const html=renderToStaticMarkup(<FixedBreakdown home fixed={fixed}/>);
  expect(html).toContain('<details><summary>');
  expect(html).not.toMatch(/fixed-warning|fixed-caution/);
  expect(detail(v)).toContain('fixed-caution');
});
test('ポイントと従量料金は円の定額に含めず、同額のApple明細は推定のまま一度だけ表示',()=>{
  const r=bill('2026-11-08');
  const v=sample({...r,description:'APPLE.COM/BILL'}, {...bill('2026-12-09'),description:'APPLE.COM/BILL',subscriptionLabel:''});
  const contracts=['points','mobile'].map(id=>({id,key:id+'|直接',channel:'直接',name:id,observedOn:today,
    status:'active',cycle:'monthly',evidence:'notice',cashAmountConfirmed:false,
    ...(id==='points'?{paymentMethod:'points',pointsCost:100}:{priceRange:'変動'})}));
  v.subscriptionFeed.subscriptionContracts=contracts;
  v.subs=reconcileSubscriptions([],v.subscriptionFeed,today);
  expect(v.subs.find(s=>s.name==='points').subscriptionSync.pointsCost).toBe(100);
  expect(v.subs.some(s=>s.subscriptionSync.possibleCharge)).toBe(true);
  expect(forecasts(v)[v.ym].fixed.unpriced).toBe(0);
});
