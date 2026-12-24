import {test,expect} from 'vitest';
import {forecastPeriods} from './forecast';
import {reconcileSubscriptions,subscriptionStatus} from './subscription-sync.js';

const today='2026-12-24', jan='2027-01', feb='2027-02';
const tx=(id,date,account='A',label='動画プラン',amount=1500)=>({
  id:'mf-card:'+id, date, account, subscriptionLabel:label, description:label, amount:-amount,
  source:'fixture', receivedAt:'2026-12-24T00:00:00Z'
});
const monthly=[tx('a','2026-10-08'),tx('b','2026-11-08')];
const complete={account:'A',from:'2026-12-08',through:'2026-12-23',checkedAt:'2026-12-23T15:01:00Z',status:'complete'};
// Same redacted output as server/test_cancellation_mail.py
const event={observedOn:'2026-12-02',status:'canceled',key:'動画プラン|直接',endDate:'2026-12-07'};
const email={['a'.repeat(64)]:event};
function run({rows=monthly, coverage, day=today, mail={}, facts={}, saved=[]}={}) {
  const feed={bankSnapshot:{version:1,checkedAt:complete.checkedAt,coverage:'complete',
    cardCoverage:coverage,transactions:Object.fromEntries(rows.map(r=>[r.id,r]))},
    subscriptionMail:mail,subscriptionContracts:facts};
  const subs=reconcileSubscriptions(saved,feed,day);
  const view=forecastPeriods({months:[jan,feb],subs,feed,today:day,plans:{lines:{}},
    cards:['A','B'].map(name=>({name,cutoffDay:31,paymentDay:10}))});
  return {subs,first:view[jan].fixed,next:view[feb].fixed,status:subs[0] && subscriptionStatus(subs[0],day)};
}

test('15日目までは継続、16日目から同じカードの完全な取得記録を使う',()=>{
  const grace=run({day:'2026-12-23',coverage:[{...complete,checkedAt:'2026-12-23T00:00:00Z'}]});
  expect(grace.status).toBe('継続中');
  expect(grace.first.expected).toBe(1500);
  const result=run({coverage:[complete]});
  expect(result.status).toBe('終了見込み');
  expect(result.first.total).toBe(0);
  expect(result.next.total).toBe(0);
  expect(result.first.review[0].reasons.join()).toContain('終了見込み');
  expect(result.subs[0].subscriptionSync.canceledOn).toBe('');
  const missing=run({saved:result.subs,rows:[]});
  expect(missing.first.atRisk).toBe(1500);
  expect(missing.status).toBe('継続未確認');
});
for(const [label,coverage] of Object.entries({
  '全体の取得成功だけ':undefined,'別カード':[{...complete,account:'B'}],
  '部分取得':[{...complete,status:'partial'}],'失敗':[{...complete,status:'failed'}],
  '開始が遅い':[{...complete,from:'2026-12-09'}],'期間不足':[{...complete,through:'2026-12-22'}],
  '古い':[{...complete,checkedAt:'2026-12-23T01:00:00Z'}],
  '未来':[{...complete,checkedAt:'2026-12-25T00:00:00Z'}],
  '不正日付':[{...complete,from:'2026-02-30'}],'重複':[complete,{...complete,status:'failed'}]
})) test(label+'なら継続未確認を収支に含む',()=>{
  const r=run({coverage});
  expect(r.status).toBe('継続未確認');
  expect([r.first.atRisk,r.next.atRisk]).toEqual([1500,1500]);
});
test('不正な行が混じる場合は取得成功扱いにしない',()=>{
  expect(run({rows:[...monthly,{...tx('bad','2026-12-01'),receivedAt:''}],coverage:[complete]}).first.atRisk).toBe(1500);
});
test('終了見込みに遅着した請求があれば復帰',()=>{
  const saved=run({coverage:[complete]}).subs;
  const v=run({saved,rows:[...monthly,tx('c','2026-12-08')],coverage:[complete]});
  expect(v.status).toBe('継続中');
  expect([v.first.confirmed,v.first.total,v.next.expected]).toEqual([1500,1500,1500]);
});
test('年払いは前年の請求に対しても取得確認し、解約メールがあれば除外',()=>{
  const rows=[tx('y','2025-12-08','A','保存 年額',12000)];
  expect(run({rows}).first.atRisk).toBe(12000);
  expect(run({rows,coverage:[complete]}).first.total).toBe(0);
  expect(run({rows,mail:{['b'.repeat(64)]:{...event,key:'保存 年額|直接'}}}).first.total).toBe(0);
});
test('解約メールだけ再取得しても保存済みの同期キーがあれば判定できる',()=>{
  const saved=run().subs;
  const [s]=reconcileSubscriptions(saved,{subscriptionMail:email},'2026-12-03');
  expect(subscriptionStatus(s,'2026-12-03')).toBe('解約済み・利用期間中');
  expect(s.endDate).toBe('2026-12-07');
  expect(s.renewal).toBe('');
  expect(saved[0].renewal).toBe('2026-12-08');
  expect(run({mail:email}).first.total).toBe(0);
});
test('解約の翌日以降の請求は実額のみで、翌月以降の予定を作らない',()=>{
  const rows=[...monthly,tx('c','2026-12-08')];
  for (const endDate of ['2026-12-07',undefined]) {
    const mail={['a'.repeat(64)]:{...event,endDate}};
    const v=run({rows,mail});
    expect(v.status).toBe('終了後の請求あり');
    expect([v.first.confirmed,v.first.total,v.next.total]).toEqual([1500,1500,0]);
    expect(run({rows,mail,saved:v.subs}).subs).toEqual(v.subs);
    expect(run({rows,saved:v.subs}).next.total).toBe(0);
  }
});
test('新しい再開記録だけが解約を解除',()=>{
  const v=run({mail:email,saved:run({mail:email}).subs,facts:{r:{id:'r',key:event.key,
    channel:'直接',name:'動画プラン',status:'active',observedOn:'2026-12-11',
    evidence:'fixture',renewal:'2027-01-08',cycle:'monthly'}}});
  expect(v.status).toBe('継続中');
  expect(v.next.expected).toBe(1500);
  expect(v.subs[0].endDate).toBe('');
});
test('別経路・手入力・複数契約・未確定メールで誤解除しない',()=>{
  const apple=monthly.map(r=>({...r,description:'APPLE.COM/BILL'}));
  const v=run({rows:apple,mail:email});
  expect(v.first.atRisk).toBe(1500);
  expect(v.first.warning).toContain('照合できない');
  const manual=run({rows:[],mail:email,saved:[{id:'m',name:'動画プラン',cycle:'monthly',amount:3000,renewal:'2027-01-08'}]});
  expect(manual.first.expected).toBe(3000);
  const bundle=run({rows:[...monthly,tx('c','2026-10-08'),tx('d','2026-11-08')],mail:email});
  expect(bundle.first.atRisk).toBe(3000);
  expect(bundle.subs[0].subscriptionSync.mailReview).toBe(true);
  for (const change of [{status:'review'},{plan:'other'},{endDate:'broken'}]) {
    const v=run({mail:{['a'.repeat(64)]:{...event,...change}},coverage:[complete]});
    expect(v.first.atRisk).toBe(1500);
    expect(v.first.review[0].reasons.join()).toContain('メール');
  }
});
test('複数カードの一部欠損は該当する明細範囲だけで判断',()=>{
  const rows=[...monthly,tx('c','2026-10-08','B'),tx('d','2026-11-08','B'),tx('e','2026-12-08')];
  expect(run({rows,coverage:[complete]}).first.total).toBe(3000);
  expect(run({rows,coverage:[{...complete,account:'B'}]}).first.total).toBe(1500);
});

test('解約手続き後で利用期間中でも追加請求を警告し、予定は復活させない',()=>{
  const mail={['a'.repeat(64)]:{...event,endDate:'2026-12-31'}};
  const v=run({rows:[...monthly,tx('c','2026-12-08')],mail});
  expect(v.status).toBe('解約手続き後の請求あり');
  expect(v.first.review[0].reasons.join()).toContain('最終精算');
  expect(v.next.total).toBe(0);
});

test('後続の案内メールは確定済みの解約を解除しない',()=>{
  const review={['c'.repeat(64)]:{...event,status:'review',observedOn:'2026-12-04'}};
  for (const mail of [{...email,...review},{...review,...email}])
    expect(run({mail}).first.total).toBe(0);
});

test('取得元が全ページ、件数、分類を照合できた時だけ完全とする',async()=>{
  const {withCardCoverage}=await import('../server/card-coverage.mjs');
  const snapshot={checkedAt:complete.checkedAt,transactions:{}};
  const r={...complete,ok:true,allPages:true,uniqueAccount:true,classificationComplete:true,expectedRowCount:0,rowIds:[]};
  expect(withCardCoverage(snapshot,[r]).cardCoverage).toEqual([complete]);
  for(const change of [{allPages:false},{uniqueAccount:false},{ok:false},{classificationComplete:false},
    {expectedRowCount:1},{expectedRowCount:1,rowIds:['mf-card:bad']},{checkedAt:'2026-12-15T00:00:00Z'}])
    expect(withCardCoverage(snapshot,[{...r,...change}]).cardCoverage[0].status).not.toBe('complete');
  expect(withCardCoverage({...snapshot,cardCoverage:[complete]}).cardCoverage).toEqual([]);
});

test('手入力と同名の明細があっても決済経路の根拠がなければメールだけで除外しない',()=>{
  const saved=[{id:'m',name:'動画プラン',cycle:'monthly',amount:3000,renewal:'2027-01-08'}];
  const v=run({saved,mail:email});
  expect(v.next.total).toBe(3000);
  expect(v.subs[0].subscriptionSync.mailReview).toBe(true);
});
test('同日の利用期限が矛盾するメールは順序に依存せず保留',()=>{
  const other={['b'.repeat(64)]:{...event,endDate:'2026-12-12'}};
  for(const mail of [{...email,...other},{...other,...email}])
    expect(run({mail}).first.atRisk).toBe(1500);
});
test('年払いの更新15日目は支払月だけ予定に含める',()=>{
  const v=run({rows:[tx('y','2025-12-09','A','保存 年額',12000)]});
  expect([v.first.expected,v.first.atRisk,v.next.total]).toEqual([12000,0,0]);
});
