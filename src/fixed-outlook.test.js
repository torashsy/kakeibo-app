import {test} from 'vitest';
import assert from 'node:assert/strict';
import {fixedMonthly, fixedForMonth, plannedNet, plannedSpending, monthForecast,
  plannedFixedItemsForCard, cardPaymentDate} from './utils';
import {planningEvidence, subscriptionStatus} from './subscription-sync.js';
import {forecastPeriods} from './forecast';
import {fixedOutlook} from './fixed-outlook';
import {reconcileSubscriptions} from './subscription-sync.js';

const annualReviewCandidates = (feed, day) => planningEvidence(feed, day).annualWatch;
function bill(id, date, yen, label='Service', card='Card') {
  return {id:'mf-card:'+id, date, amount:-yen, subscriptionLabel:label, description:label, account:card};
}
const fact = { id:'fact', key:'service|直接', channel:'直接', name:'Service',
  observedOn:'2026-11-01', evidence:'fixture', status:'canceled', canceledOn:'2026-11-01', endDate:'2026-11-30', cycle:'monthly' };
const prepaid = { id:'term', key:'term|直接', channel:'直接', name:'Term', observedOn:'2026-08-01',
  evidence:'fixture', plan:'6か月', amount:11980, startDate:'2026-08-01', endDate:'2027-01-31' };
const monthly = [bill('a','2026-10-08',1500), bill('b','2026-11-08',1500)];
const yearly = [bill('y','2025-12-08',12000,'Service 年額')];
const post = [bill('c','2026-12-08',980)];
const source = (rows=[], facts=[]) => ({
  bankSnapshot:{transactions:Object.fromEntries(rows.map(r=>[r.id,r]))},
  subscriptionContracts:Object.fromEntries(facts.map(f=>[f.id,f]))
});
const sync = (rows, facts=[], today='2026-12-24', saved=[]) =>
  reconcileSubscriptions(saved, source(rows,facts), today);
const cards = [{id:'test',name:'Card',cutoffDay:31,paymentDay:10}];
const plan = {lines:{income:{std:250000,over:{}},variable:{std:80000,over:{}}}};

const today = '2026-12-24', jan = '2027-01', feb ='2027-02';
const view = (subs, ym=jan, opts={}) => fixedOutlook(subs, ym, {today, cards, ...opts});
const money = o => [o.confirmed, o.expected, o.atRisk, o.base, o.ifContinued];
const empty = [0,0,0,0,0];
const stale = sync(monthly);
const manual = {id:'m', name:'M', renewal:'2026-12-08', cycle:'monthly', amount:1200};
const prior = sync(monthly,[], '2026-12-23');

test('現行の猶予は15日まで。16日目から固定費とカード内訳が消える',()=>{
  assert.equal(subscriptionStatus(prior[0],'2026-12-23'),'継続中');
  assert.equal(subscriptionStatus(stale[0],today),'継続未確認');
  assert.equal(stale[0].endDate,'');
  assert.deepEqual([fixedMonthly(prior),fixedMonthly(stale)],[1500,0]);
  assert.deepEqual([prior,stale].map(v=>fixedForMonth(v,jan,cards)),[1500,0]);
  assert.deepEqual(plannedFixedItemsForCard(stale,cards,'Card',jan,0),[]);
  assert.deepEqual([prior,stale].map(v=>plannedSpending(plan,v,jan,{},cards)),[81500,80000]);
  assert.deepEqual([prior,stale].map(v=>plannedNet(plan,v,jan,{},cards)),[168500,170000]);
});
test('現行の月見通しは既知支出が大きければ下がらない。締めた月は実績のみ',()=>{
  const bills=[{kind:'card',label:'Card',amount:90000}];
  for(const v of [prior,stale]){
    assert.equal(monthForecast(plan,v,[],jan,false,{},cards,0,bills).spending,90000);
    assert.equal(monthForecast(plan,v,[],jan,true,{},cards,0,bills).spending,0);
  }
});
test('取得漏れなら通常想定から継続時の追加額へ移動。入力を変更しない',()=>{
  const before=structuredClone(stale);
  assert.deepEqual(money(view(prior,jan,{today:'2026-12-23'})),[0,1500,0,1500,1500]);
  assert.deepEqual(money(view(stale)),[0,0,1500,0,1500]);
  assert.deepEqual(money(view(stale,feb)),[0,0,1500,0,1500]);
  assert.deepEqual(stale,before);
});
test('遅着明細は同じ月の想定を置き換える。再同期しても1件',()=>{
  const rows=[...monthly,bill('c','2026-12-08',1500)];
  const fresh=sync(rows,[],today,stale);
  assert.deepEqual(money(view(fresh)),[1500,0,0,1500,1500]);
  assert.deepEqual(money(view(fresh,feb)),[0,1500,0,1500,1500]);
  assert.deepEqual(view(fresh),view(sync(rows,[],today,fresh)));
});
test('更新日の翌日に前年請求が検索範囲外。年払い候補を別計算して更新分だけ残す',()=>{
  const anniversary=sync(yearly,[],'2026-12-08');
  assert.equal(fixedMonthly(anniversary),1000);
  assert.equal(fixedForMonth(anniversary,jan,cards),12000);
  assert.equal(sync(yearly,[],'2026-12-09').length,0);
  const annualWatch=annualReviewCandidates(source(yearly),today);
  assert.equal(annualWatch.length,1);
  assert.deepEqual(money(view([] ,jan,{annualWatch})),[0,0,12000,0,12000]);
  assert.deepEqual(money(view([],feb,{annualWatch})),empty);
  assert.deepEqual(money(view([], '2026-12',{annualWatch})),empty);
  assert.deepEqual(money(view(anniversary,jan,{annualWatch,today:'2026-12-08'})),[0,12000,0,12000,12000]);
});
test('現行の契約、非表示、返金、解約を年払いの過去候補より優先',()=>{
  const annualWatch=annualReviewCandidates(source(yearly),today);
  const current=sync([...yearly,bill('ny','2026-12-08',12000,'Service 年額')]);
  assert.deepEqual(money(view(current,jan,{annualWatch})),[12000,0,0,12000,12000]);
  assert.deepEqual(money(view([{...current[0],hidden:true}],jan,{annualWatch})),empty);
  const annualCancel={...fact, key:annualWatch[0].subscriptionSync.key, cycle:'yearly'};
  assert.deepEqual(annualReviewCandidates(source(yearly,[annualCancel]),today),[]);
  assert.deepEqual(annualReviewCandidates(source([...yearly,bill('r','2025-12-09',-12000,'Service 年額')]),today),[]);
});
test('年払いで更新日不明。旧仕様の月割額は現金支払として扱わない',()=>{
  const annual={...manual,cycle:'yearly',amount:12000,renewal:''};
  assert.equal(fixedForMonth([annual],jan),1000);
  assert.deepEqual(money(view([annual])),empty);
  assert.equal(view([annual]).review.length,1);
});
test('6か月前払いは継続額ゼロ。利用期限後にも毎月の費用を生成しない',()=>{
  const term=sync([],[prepaid]);
  assert.equal(subscriptionStatus(term[0],today),'利用期間中');
  assert.deepEqual(money(view(term)),empty);
  assert.deepEqual(money(view(term,feb)),empty);
  assert.deepEqual(money(view([manual],jan,{prepaidIds:new Set(['m'])})),empty);
});
test('周期不明は取得分のみ。月額としては繰り返さない',()=>{
  const one=sync([bill('u','2026-12-01',9800)]);
  assert.equal(subscriptionStatus(one[0],today),'継続未確認');
  assert.deepEqual(money(view(one)),[9800,0,0,9800,9800]);
  assert.deepEqual(money(view(one,feb)),empty);
  assert.ok(view(one).review.length);
});
for (const [label,date,conflict] of [['7日','2026-12-07',true],['8日','2026-12-08',true]]) {
  test('終了後'+label+'の再請求。対象額だけを残し自動復活しない',()=>{
    const rows=sync([bill('c',date,980)],[fact]);
    assert.equal(rows[0].subscriptionSync.conflict,conflict);
    assert.equal(fixedForMonth(rows,jan,cards),0);
    assert.deepEqual(money(view(rows)),[980,0,0,980,980]);
    assert.deepEqual(money(view(rows,feb)),empty);
    assert.ok(view(rows).review.length);
  });
}
test('終了日欠落時も解約通知後の明細を確認対象とする',()=>{
  const rows=sync(post,[{...fact,endDate:''}]);
  assert.equal(rows[0].subscriptionSync.conflict,true);
  assert.equal(view(rows).confirmed,980);
  assert.equal(view(rows).review.length,1);
  assert.equal(view(rows,feb).ifContinued,0);
});
test('再開根拠のある場合のみ定期予測に戻る',()=>{
  const restart={...fact,id:'restart',observedOn:'2026-12-09',status:'active',endDate:'',canceledOn:'',renewal:'2027-01-08'};
  const rows=sync(post,[fact,restart]);
  assert.deepEqual(money(view(rows,feb)),[0,980,0,980,980]);
});
test('既知の全額返金は明細額にも将来予定にも加えない',()=>{
  const rows=sync([...post,bill('refund','2026-12-10',-980)],[fact]);
  assert.deepEqual(money(view(rows)),empty);
});
test('金額が異なる複数請求を定期料金の合計とみなさない',()=>{
  const rows=sync([bill('a','2026-12-01',500,'S 月額'),bill('b','2026-12-10',900,'S 月額')]);
  assert.equal(view(rows).confirmed,1400);
  assert.deepEqual(money(view(rows,feb)),empty);
});
test('手入力は想定。開始前、終了後、非表示、無料期間は除外',()=>{
  assert.deepEqual(money(view([manual])),[0,1200,0,1200,1200]);
  for (const change of [{startDate:'2027-02-01'},{endDate:'2027-01-07'},{hidden:true},{trialEndDate:'2027-02-01'}])
    assert.deepEqual(money(view([{...manual,...change}])),empty);
});
test('カード締めを過ぎると翌々月へ。祝日と家計締めも反映',()=>{
  assert.equal(cardPaymentDate('2026-12-08', cards[0]),'2027-01-12');
  const early=[{...cards[0],cutoffDay:5}];
  assert.equal(view(stale,jan,{cards:early}).atRisk,0);
  assert.equal(view(stale,feb,{cards:early}).atRisk,1500);
  const rows=sync(post,[fact]);
  assert.equal(view(rows,'2026-12',{cutoffDay:10}).confirmed,980);
  assert.equal(view(rows,jan,{cutoffDay:10}).confirmed,0);
});
test('カード設定がなければ翌月概算で表示',()=>{
  assert.equal(view(stale,jan,{cards:[]}).lines[0].approximatePeriod,true);
});
test('月末は2月に丸め、3月には31日に戻す',()=>{
  const rows=sync([bill('x','2027-01-31',500,'S 月額')],[],'2027-02-05');
  const dates=['2027-03','2027-04'].map(m=>view(rows,m,{today:'2027-02-05'}).lines[0].chargeDate);
  assert.deepEqual(dates,['2027-02-28','2027-03-31']);
});
test('金額欠落・取得不能・対象期間外を明示',()=>{
  assert.equal(view([{...manual,amount:''}]).review.length,1);
  assert.equal(view([]).collection,'unknown');
  assert.equal(view([],jan,{collection:'partial'}).collection,'partial');
  assert.equal(view(stale,'2026-11').projectionAvailable,false);
});
test('変動費・分割・固定費を一つの予測に1回ずつ反映する',()=>{
  const debt={Card:{[jan]:2000}};
  const v=forecastPeriods({plans:plan,months:[jan],subs:[...stale,manual],cards,today,debt})[jan];
  assert.equal(v.spending,84700);
  assert.equal(v.net,165300);
});
test('同名手入力と過去の年払いが重なれば確認に回す',()=>{
  const annualWatch=annualReviewCandidates(source(yearly),today);
  const v=view([{...manual,name:annualWatch[0].name}],jan,{annualWatch});
  assert.equal(v.ifContinued,1200);
  assert.equal(v.review.length,1);
});
test('保存済みの継続中が残る場合も更新目安+16日で再評価',()=>{
  const retained=sync([],[],today,prior);
  assert.equal(retained[0].subscriptionSync.status,'unconfirmed');
  assert.deepEqual(money(view(retained)),[0,0,1500,0,1500]);
});
test('反復する複数請求はカードの締日前後で支払月を分ける',()=>{
  const rows=['2026-11','2026-12'].flatMap(m=>[
    bill(m+'a',m+'-05',500,'番組 月額'),bill(m+'b',m+'-20',700,'番組 月額')]);
  const items=sync(rows);
  assert.equal(items[0].subscriptionSync.recurringChargeCount,2);
  const opts={cards:[{...cards[0],cutoffDay:15}]};
  assert.deepEqual(money(view(items,feb,opts)),[700,500,0,1200,1200]);
  assert.deepEqual(money(view(items,'2027-03',opts)),[0,1200,0,1200,1200]);
});
test('年払いの更新が対象月でなければ要確認を重ねて出さない',()=>{
  const annualWatch=annualReviewCandidates(source(yearly),today);
  assert.equal(view([],feb,{annualWatch}).review.length,0);
});

const recurring = ['2026-10','2026-11'].flatMap(m=>[
  bill(m+'a',m+'-05',500,'動画 月額'),bill(m+'b',m+'-20',700,'動画 月額')
]);
const partial = [...recurring,bill('d','2026-12-05',500,'動画 月額')];
const withEvidence = (rows, saved=[], ym=jan, facts=[], options={}) => view(
  sync(rows,facts,today,saved),ym,{...planningEvidence(source(rows,facts),today),...options});
test('反復した複数請求が一部だけ届いたら、不足分のみを継続時に加える',()=>{
  const v=withEvidence(partial);
  assert.deepEqual(money(v),[500,0,700,500,1200]);
  assert.equal(v.review.length,1);
  assert.deepEqual(money(withEvidence(partial,[],feb)),[0,500,700,500,1200]);
});
test('残る明細が届けば不足分の想定を置き換える',()=>{
  const complete=[...partial,bill('e','2026-12-20',700,'動画 月額')];
  assert.deepEqual(money(withEvidence(complete,sync(partial))),[1200,0,0,1200,1200]);
});
test('単月の重複や金額変更では追加額を生成しない',()=>{
  assert.equal(withEvidence(partial.slice(2)).atRisk,0);
  assert.equal(withEvidence([...recurring,bill('f','2026-12-05',510,'動画 月額')]).atRisk,0);
});
test('未取得の一部がカードの締日を超える場合は翌々月の試算へ',()=>{
  const opts={cards:[{...cards[0],cutoffDay:15}]};
  assert.equal(withEvidence(partial,[],jan,[],opts).atRisk,0);
  assert.equal(withEvidence(partial,[],feb,[],opts).atRisk,700);
});
test('保存後に全額返金された請求をキャッシュから再計上しない',()=>{
  const old=sync(post);
  const before=structuredClone(old);
  const rows=[...post,bill('r','2026-12-10',-980)];
  assert.deepEqual(money(withEvidence(rows,old)),empty);
  assert.deepEqual(old,before);
});
test('同額でも別のカードでの返金では相殺しない',()=>{
  const rows=[...post,bill('r','2026-12-10',-980,'Service','Other')];
  assert.equal(withEvidence(rows,sync(post)).confirmed,980);
});
test('1か月自動更新や2か月目以降の月額を前払いと誤判定しない',()=>{
  for(const label of ['1か月自動更新','2か月目以降月額','1ヶ月プラン'])
    assert.equal(view([{...manual,plan:label}]).expected,1200);
  assert.equal(view([{...manual,plan:'６か月分'}]).expected,0);
});
test('年額表記がなくても前年の同カード同額請求を照合し、更新候補にできる',()=>{
  const rows=[bill('x','2025-10-06',12000),bill('y','2026-10-06',12000)];
  assert.deepEqual(money(withEvidence(rows,[],'2027-11')),[0,0,12000,0,12000]);
  assert.equal(withEvidence(rows,[],'2027-10').atRisk,0);
  assert.equal(withEvidence([bill('x','2025-10-06',9500),rows[1]],[],'2027-11').atRisk,0);
  assert.equal(withEvidence(rows,[],'2027-11',[fact]).atRisk,0);
});
test('過去の月額から全額返金済みの利用月を再生成しない。翌月は継続の可能性を残す',()=>{
  const rows=[bill('a','2026-11-01',980,'動画 月額'),bill('b','2026-12-01',980,'動画 月額'),
    bill('r','2026-12-22',-980,'動画 月額')];
  assert.deepEqual(money(withEvidence(rows)),empty);
  assert.equal(withEvidence(rows,[],feb).atRisk,980);
});
test('解約後の請求は当該支払月だけ注意を出し、別月の要確認件数に入れない',()=>{
  assert.equal(withEvidence(post,[],jan,[fact]).review.length,1);
  assert.equal(withEvidence(post,[],feb,[fact]).review.length,0);
});
