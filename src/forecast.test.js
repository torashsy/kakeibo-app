import { test, expect } from 'vitest';
import { forecastPeriods } from './forecast.js';
import { reconcileSubscriptions } from './subscription-sync.js';
import { cardBreakdown, annualOutlook, balanceAfterForecast, planMonths } from './utils';

const today='2026-12-24', jan='2027-01';
const cards=['A','B'].map(name=>({name,cutoffDay:31,paymentDay:10}));
const plans={lines:{income:{std:250000},variable:{std:80000}}};
const tx=(id,date,amount,label='動画 月額')=>({id:'mf-card:'+id, account:'A', description:label, subscriptionLabel:label,
  date,amount:-amount,source:'test',receivedAt:'2026-12-24T00:00:00Z'});
const missed=[tx('a','2026-11-08',1500)];
const bill=(card='A',amount=100000)=>({card,amount,confirmed:true,date:'2027-01-12'});
function inputs({rows=missed,entries=[],scheduled=[],extra=[],facts=[],months=[jan],...options}={}){
  const feed={bankSnapshot:{version:1,transactions:Object.fromEntries(rows.map(r=>[r.id,r])),upcomingCardDebits:scheduled},
    subscriptionContracts:Object.fromEntries(facts.map(f=>[f.id,f]))};
  return {today,plans,months,cards,entries,feed,subs:reconcileSubscriptions(extra,feed,today),...options};
}
const run=(args)=>forecastPeriods(inputs(args))[jan];
test('以前の支出予算で消えた額を毎月の見通しに含め、実績や契約を更新しない',()=>{
  const input=inputs(), before=structuredClone(input);
  const result=forecastPeriods(input)[jan];
  expect(result).toMatchObject({income:250000,spending:81500,net:168500,remainingFixed:1500,fixed:{atRisk:1500}});
  expect(input).toEqual(before);
  expect(forecastPeriods(input)[jan]).toEqual(result);
});
test('別カードの確定額が予算を超えても未確認の固定費が消えない',()=>{
  expect(run({scheduled:[bill('B')]}).spending).toBe(101500);
});
test('同じカードで確定済みの総額を優先し、未確認分は別途加算しない',()=>{
  const v=run({scheduled:[bill()]});
  expect(v.spending).toBe(100000);
  expect(v.fixed.atRisk).toBe(0);
  expect(v.fixed.blocked).toHaveLength(1);
});
test('カードの請求通知、支払済み記録、同じカードの引落予定は重複しない',()=>{
  for(const detail of [{autoKind:'card_bill',autoStatus:'confirmed'},{date:'2027-01-12'}]){
    const entries=[{ym:jan,cat:'card',item:'A',amount:-100000,...detail}];
    const v=run({entries,scheduled:[bill()]});
    expect(v.pendingBills).toHaveLength(0);
    expect(v.spending).toBe(100000);
    expect(v.fixed.total).toBe(0);
  }
});
test('遅れて届いた明細は通常のカード利用総額と重複せず、未確認から確認に移る',()=>{
  const rows=[...missed,tx('b','2026-12-08',1500),tx('other','2026-12-11',100000,'')];
  const v=run({rows});
  expect(v.spending).toBe(101500);
  expect(v.fixed).toMatchObject({confirmed:1500,atRisk:0,remainder:0});
});
test('同じカードの他の利用明細だけが届いても未確認分を確保する',()=>{
  const v=run({rows:[...missed,tx('other','2026-12-11',100000,'')]});
  expect(v.spending).toBe(101500);
});
test('年払いは月割額を支出に足さず、支払月に一度だけ反映',()=>{
  const spec=inputs({rows:[tx('year','2025-12-08',12000,'保管 年額')],months:['2026-12',jan,'2027-02']});
  const v=forecastPeriods(spec);
  expect(Object.values(v).map(row=>row.spending)).toEqual([80000,92000,80000]);
  expect(v[jan].fixed.annual).toEqual([{name:'保管 年額',period:jan,amount:12000}]);
});
test('更新日不明の年払いの月割りを支出に混ぜない',()=>{
  const v=run({rows:[],extra:[{id:'y',cycle:'yearly',amount:12000,name:'保管'}]});
  expect(v.spending).toBe(80000);
  expect(v.fixed.unpriced).toBe(1);
  expect(v.fixed.annual[0].period).toBe('');
});
test('前払いは毎月計上せず、解約後の請求は一度だけ計上する',()=>{
  const facts=[{id:'c',name:'動画 月額',key:'動画 月額|直接',channel:'直接',observedOn:'2026-11-30',
    evidence:'test',status:'canceled',endDate:'2026-11-30'}];
  const spec=inputs({rows:[...missed,tx('b','2026-12-08',980)],facts,months:[jan,'2027-02'],
    extra:[{id:'t',name:'会費',plan:'6か月前払い',amount:11980,cycle:'monthly'}]});
  const v=forecastPeriods(spec);
  expect(v[jan].spending).toBe(80980);
  expect(v['2027-02'].spending).toBe(80000);
});
test('収入は実績優先。締め済みは見込みを混ぜない',()=>{
  const entries=[{ym:jan,cat:'salary',item:'給与',amount:300000},{ym:jan,cat:'card',item:'B',amount:3000}];
  expect(run({entries}).net).toBe(218500);
  const v=run({entries,closedMonths:[jan]});
  expect(v.net).toBe(297000);
  expect(v.fixed).toBeUndefined();
});
test('年度を通した合計と各月の見通しが一致する',()=>{
  const input=inputs({months:planMonths(2026)});
  const all=forecastPeriods(input);
  const annual=annualOutlook(plans,input.subs,[],[],jan,{},cards,0,all);
  expect(annual.netForecast).toBe(Object.values(all).reduce((n,v)=>n+v.net,0));
  expect(annual.balEnd).toBe(all['2026-12'].net + 3*168500);
});
test('月途中の残高から未引落分を引き、月末残高があればそれを優先する',()=>{
  const balance={ym:jan,cat:'account',item:'残高',amount:500000};
  for(const [asOf,result] of [['2027-01-04',668500],['2027-01-31',500000]]){
    const entries=[{...balance,asOf}];
    const f=run({entries});
    expect(balanceAfterForecast(0,entries,jan,cards,0,f)).toBe(result);
  }
});
test('同じカードの分割残債で未確認の定期費を相殺しない',()=>{
  const v=run({debt:{A:{[jan]:2000}},scheduled:[bill('B')]});
  expect(v.spending).toBe(103500);
});
test('半年ごとに自動更新する前払いを毎月の更新として繰り返さない',()=>{
  const v=run({rows:[],extra:[{id:'p',name:'会費',plan:'6か月自動更新',amount:11980,cycle:'monthly'}]});
  expect(v.spending).toBe(80000);
});
test('明細・未確認分・他の支出を足しても、支出内訳と総額は必ず一致',()=>{
  for(const scheduled of [[],[bill('A')],[bill('B')],[bill('A',1000),bill('B',90000)]]){
    const entries=[{ym:jan,cat:'account',item:'出金',amount:5000}];
    const v=run({scheduled,entries,extra:[{name:'家賃',amount:68000,id:'rent',cycle:'monthly'}]});
    const pending=v.pendingBills.reduce((n,b)=>n+b.amount,0);
    expect(v.spending).toBe(5000+pending+v.remainingFixed+v.budgetRemainder);
    expect(v.net).toBe(v.income-v.spending);
    expect(v.fixed.total).toBe(v.fixed.confirmed+v.fixed.expected+v.fixed.atRisk);
  }
});

test('通信費はカード別の請求が未確定でも明細を優先し、手入力なしでも同じ金額を表示',()=>{
  const extra=[{id:'budget',name:'通信費',category:'通信',amount:4500,cycle:'monthly',card:'A'}];
  const rows=[{...tx('mobile','2026-12-01',1800),description:'povoご利用料金',subscriptionLabel:''}];
  const actual=run({rows});
  expect(actual.fixed.telecom[0].actual).toBe(1800);
  expect(run({rows,extra}).spending).toBe(actual.spending);
  expect(run({rows,extra}).fixed.lines.some(r=>r.subId==='budget')).toBe(false);
  expect(run({rows:[],extra}).fixed.expected).toBe(4500);
});

test('銀行引落の総額とカード積立を分け、実績・見込みの両方で積立を消費から除外',()=>{
  const entries=[{ym:jan,cat:'card',item:'A',amount:2000,date:'2027-01-12',
    cardInvestment:{sourceId:'mf-invest:fund',amount:500,paid:2000}}];
  for (const closedMonths of [[],[jan]]) {
    const v=run({rows:[],entries,closedMonths,scheduled:[bill('A',2000)],plans:{lines:{}}});
    expect(v.spending).toBe(1500);
    expect(v.pendingBills).toHaveLength(0);
    expect(balanceAfterForecast(4000,entries,jan,cards,0,v)).toBe(2000);
  }
});

test('登録一覧にない引落先も請求内訳と合計に含む',()=>{
  const rows=cardBreakdown(cards,{},[],[{cat:'card',item:'Other',amount:123,ym:jan}],jan);
  expect(rows.map(r=>[r.name,r.total])).toEqual([['Other',123]]);
  expect(cards).toHaveLength(2);
});
