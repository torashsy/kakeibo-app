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
    const fixed = reconcileFixedCosts(raw,rows,bills,computeSummary(rows).cashOut,purchaseTotals);
    // 共通の請求名は個別カードへ配賦せず、予算との参考比較にだけ使う。
    fixed.budgets = fixed.budgets.map(line => {
      const card = cards.find(c => c.name === line.card);
      const charges = purchases.filter(p => (p.account === line.card ||
          (/^SMCC\b/i.test(line.card) && p.account === '三井住友カード'))
        && cardPaymentDate(p.date,card) === line.paymentDate
        && /^(ソフトバンクM|ドコモご利用料金|povoご利用料金)/i.test(p.description));
      return {...line, actual:charges.length ? charges.reduce((sum,p)=>sum-p.amount,0) : null,
        shared:charges.some(p=>p.account !== line.card)};
    });
    const review = fixed.review.map(row => ({...row,name:names.get(row.id)}));
    const result = monthForecast(plans,subs,rows,ym,false,debt,cards,cutoff,bills,{...fixed,review,warning});
    return [ym,result];
  }));
}
