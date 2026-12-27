import { unmatchedMail } from './subscription-signals.js';
import { bankTransactions } from './bank-feed';
import { financeFreshness } from './finance-freshness';
import { fixedOutlook, reconcileFixedCosts } from './fixed-outlook';
import { planningEvidence, subscriptionToday } from './subscription-sync.js';
import { cardForPurchase, cardPaymentDate, computeSummary, cycleStartDate, cycleYm,
  isMonthClosed, monthForecast, upcomingDebits } from './utils';

function collectionWarning(feed) {
  const snapshot = feed?.bankSnapshot;
  if (!snapshot?.transactions) return '連携明細を取得できていません。保存分だけで見込んでいます。';
  if (!Object.keys(snapshot.transactions).length) return '連携先の明細は0件です。取得範囲を確認してください。';
  const freshness = financeFreshness(snapshot.checkedAt || feed.checkedAt);
  if (freshness === 'stale') return '最終確認から24時間以上経過。未取得の請求がある可能性があります。';
  return freshness === 'recent' ? '' : '連携の最終確認日時が不明です。';
}

// 月画面・残高・年度表で同じ入力と同じ支払月の判定を使う。
export function forecastPeriods({ months, plans, subs = [], entries = [], cards = [], debt,
  cutoff = 0, closedMonths = [], feed, today = subscriptionToday() }) {
  if (!months.length) return {};
  const snapshot = feed?.bankSnapshot;
  const evidence = planningEvidence(feed, today);
  const missing = unmatchedMail(feed,today,[...subs,...evidence.annualWatch]);
  const warning = [collectionWarning(feed), missing ? '契約と照合できない解約通知候補が' + missing + '件あります。' : ''].filter(Boolean).join(' ');
  const names = new Map([...evidence.annualWatch, ...subs].map(s => [s.id,s.name]));
  const purchases = bankTransactions(snapshot).filter(row => row.id.startsWith('mf-card:') && row.date <= today);
  const purchaseTotals = new Set();
  for (const p of purchases) {
    const card = cardForPurchase(p.account, cards);
    if (card) purchaseTotals.add(card.name + '|' + cardPaymentDate(p.date,card));
  }
  const current = cycleYm(today, cutoff);
  return Object.fromEntries(months.map(ym => {
    const rows = entries.filter(e => e.ym === ym);
    const closed = isMonthClosed(closedMonths,ym) || ym < current;
    if (closed) return [ym, monthForecast(plans,subs,rows,ym,true,debt,cards,cutoff)];
    // カード予定のフォールバックに旧固定費を含めると、返金や前払いが復活する。
    const bills = upcomingDebits(rows,cards,debt,[],cutoff,ym,cycleStartDate(ym,cutoff),30,
      snapshot?.upcomingCardDebits,purchases);
    const raw = fixedOutlook(subs,ym,{today,cards,cutoffDay:cutoff,...evidence});
    // 同じ締日・支払日のカードだけをまとめ、共通名の明細は個別カードに割り振らない。
    const telecom = new Map();
    for (const p of purchases) {
      if (!/^(ソフトバンクM|ドコモご利用料金|povoご利用料金)/i.test(p.description)) continue;
      const shared = p.account === '三井住友カード';
      const eligible = shared ? cards.filter(c=>/^SMCC\b/i.test(c.name)) : [cardForPurchase(p.account,cards)];
      const dates = new Set(eligible.map(c=>cardPaymentDate(p.date,c)));
      const [due] = dates;
      if (!due || dates.size !== 1 || cycleYm(due,cutoff) !== ym) continue;
      const key = p.account+'|'+due;
      const row = telecom.get(key) || {key,account:p.account,due,actual:0,eligible,shared};
      row.actual -= p.amount;
      telecom.set(key,row);
    }
    // 予算は明細が届くまでの代替。確定したカード総額には再加算しない。
    const actuals = [...telecom.values()];
    raw.lines = raw.lines.filter(line => !line.budgetOnly || !actuals.some(t =>
      t.due === line.paymentDate && t.eligible.some(c=>c?.name === line.card)));
    const fixed = reconcileFixedCosts(raw,rows,bills,computeSummary(rows).cashOut,purchaseTotals);
    fixed.telecom = actuals;
    const review = fixed.review.map(row => ({...row,name:names.get(row.id)}));
    const result = monthForecast(plans,subs,rows,ym,false,debt,cards,cutoff,bills,{...fixed,review,warning});
    return [ym,result];
  }));
}
