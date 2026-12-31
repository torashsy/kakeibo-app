import { bankTransactions } from './bank-feed';
import { applySignals, overdue, statementCheck } from './subscription-signals.js';
import { classifyCardRows } from './card-purposes.js';

const iso = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const norm = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const dayNumber = value => Date.parse(value + 'T00:00:00Z') / 86400000;
export const subscriptionToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
const advance = (date, cycle, preferredDay) => {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + (cycle === 'yearly' ? 12 : 1), 1));
  const end = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(preferredDay || d, end));
  return target.toISOString().slice(0, 10);
};

// A platform is part of the identity: a PayPal contract must not replace an App Store contract.
export function subscriptionIdentity(label, description = '') {
  let name = String(label || '').normalize('NFKC').trim(), plan = '';
  const channel = /apple[. ]com[ /]bill/i.test(description) ? 'Apple' : /google/i.test(description) ? 'Google' : /paypal/i.test(description) ? 'PayPal' : '直接';
  if (/^ChatGPT /.test(name)) { plan = name.slice(8); name = 'ChatGPT'; }
  else if (/^Claude /.test(name)) { plan = name.slice(7).replace(/ - Monthly$/, ''); name = 'Claude'; }
  else if (/^iCloud\+ /.test(name)) { plan = name.slice(8); name = 'iCloud+'; }
  else if (/^LINE(?: |学割)/.test(name)) { plan = /学割/.test(name) ? 'デラックスコース（学割）' : name.slice(5); name = 'LINEスタンプ'; }
  else if (/^radiko /.test(name)) { plan = name.slice(7); name = 'radiko'; }
  else if (/^Google AI Pro /.test(name)) { plan = name.slice(14); name = 'Google AI Pro'; }
  else if (/^PikPak /.test(name)) { plan = name.slice(7); name = 'PikPak'; }
  else if (/^YouTube Premium /.test(name)) { plan = name.slice(16); name = 'YouTube Premium'; }
  else if (/^(EPIK|Wink|Meitu) /.test(name)) { const space = name.indexOf(' '); plan = name.slice(space + 1); name = name.slice(0, space); }
  return { key: `${norm(name)}|${channel}`, name, plan, channel };
}

function parts(row) {
  const label = row.subscriptionLabel;
  if (!label || /払戻後|返金|取消|未使用分/.test(label)) return [];
  if (!/[＋]/.test(label)) return [{ label, amount: row.amount }];
  const parsed = label.split(/\s*＋\s*/).map(part => part.match(/^(.+?)\s+([\d,]+)円$/));
  if (parsed.some(part => !part)) return [];
  const amounts = parsed.map(part => Number(part[2].replaceAll(',', '')));
  if (amounts.reduce((a, b) => a + b, 0) !== Math.abs(row.amount)) return [];
  return parsed.map((part, index) => ({ label: part[1], amount: Math.sign(row.amount) * amounts[index] }));
}

function inferCycle(rows) {
  const label = rows.at(-1)?.label || '';
  if (/年間|年額|1年間/.test(label)) return { cycle: 'yearly', basis: '商品名' };
  if (/月額|Monthly/i.test(label)) return { cycle: 'monthly', basis: '商品名' };
  // Published billing rules, not a guess based on an arbitrary low price.
  // support.google.com/youtube/answer/14915707 / nhk-ondemand.jp/share/price/
  if (/^YouTube (?:メンバー|課長クラス)/.test(label) ||
      (label === 'NHKオンデマンド' && rows.at(-1)?.amount === -990)) {
    return { cycle: 'monthly', basis: 'サービスの月額料金' };
  }
  if (label === 'Langmate PREMIUM+Smile' && rows.at(-1)?.amount === -2300
      && /apple[. ]com[ /]bill/i.test(rows.at(-1)?.description))
    return { cycle:'monthly', basis:'App Store・1ヶ月割引プラン' };
  const dates = [...new Set(rows.map(r => r.date))].sort();
  const gaps = dates.slice(1).map((d, i) => dayNumber(d) - dayNumber(dates[i]));
  if (gaps.length >= 2 && gaps.filter(d => d >= 20 && d <= 40).length / gaps.length >= .6) return { cycle: 'monthly', basis: '請求間隔' };
  const samePriceDates = [...new Set(rows.filter(r => r.amount === rows.at(-1)?.amount).map(r => r.date))].sort();
  if (samePriceDates.some((d, i) => i > 0 && dayNumber(d) - dayNumber(samePriceDates[i - 1]) >= 20 && dayNumber(d) - dayNumber(samePriceDates[i - 1]) <= 40)) return { cycle: 'monthly', basis: '同額の請求間隔' };
  if (gaps.length && gaps.every(d => d >= 330 && d <= 400)) return { cycle: 'yearly', basis: '請求間隔' };
  return { cycle: 'monthly', basis: '' };
}

// Multiple bills are not automatically duplicates or an unknown subscription.
// Two consecutive months with the same charges and billing days establish an
// aggregate monthly estimate; they do not identify individual accounts.
function repeatsMonthlyBundle(charges, latest) {
  if (latest.length < 2) return false;
  const ym = latest[0].date.slice(0, 7);
  const d = new Date(ym + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - 1);
  const previous = charges.filter(r => r.date.slice(0, 7) === d.toISOString().slice(0, 7));
  const sorted = rows => [...rows].sort((a, b) => a.amount - b.amount || a.date.localeCompare(b.date));
  const before = sorted(previous), after = sorted(latest);
  return before.length === after.length && before.every((r, i) => r.amount === after[i].amount && Math.abs(Number(r.date.slice(8)) - Number(after[i].date.slice(8))) <= 3);
}

const editable = ['name', 'amount', 'cycle', 'category', 'card', 'renewal', 'renewalDay', 'autoRenew', 'startDate', 'endDate', 'plan'];
const copyFields = row => Object.fromEntries(editable.map(k => [k, row[k] ?? '']));

/** A pure view over confirmed card records and verified contract facts.
 * Does not create expenses, write the ledger, or turn missing charges into a cancellation.
 * Facts: id, key, name, channel, observedOn, evidence, cycle?, plan?, status?,
 * canceledOn?, endDate? (last service day), renewal?, amount?, startDate?.
 */
export function reconcileSubscriptions(saved = [], feed, today = subscriptionToday()) {
  return applySignals(reconcileWindow(saved, feed, today, 1), feed, today, saved);
}

// 計画の要確認用のみ。通常の同期、保存内容、契約状態には混ぜない。
// 元の取得結果に前年分が残っている場合に限り、年払い候補を再評価する。
export function planningEvidence(feed, today = subscriptionToday()) {
  const refunds = new Map(), inferredAnnual = new Map(), annualWatch = [];
  if (feed?.bankSnapshot?.transactions) {
    const cutoff = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
    for (const s of applySignals(reconcileWindow([], feed, today, 2, refunds), feed, today)) {
      const x = s.subscriptionSync;
      if (s.cycle !== 'yearly' || !x.cycleKnown || !iso(x.lastChargedOn)
          || !iso(s.renewal) || x.status === 'canceled' || x.conflict || s.endDate || x.evidence.length) continue;
      if (x.lastChargedOn < cutoff) annualWatch.push(s);
      else if (x.cycleBasis === '請求間隔' && x.history.length >= 2
          && x.history.every(b => b.card === s.card && b.amount === s.amount)) {
        inferredAnnual.set(x.key, s);
      }
    }
  }
  return { annualWatch, inferredAnnual, refunds, statementComplete:statementCheck(feed?.bankSnapshot,today) };
}

function reconcileWindow(saved, feed, today, years, refunds) {
  if (!feed?.bankSnapshot?.transactions && !feed?.subscriptionContracts) return saved;
  const cutoff = `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
  const groups = new Map();
  const inputRows = feed.bankSnapshot?.version === 1 ? bankTransactions(feed.bankSnapshot)
    : Object.values(feed.bankSnapshot?.transactions || {}).filter(r => r && typeof r.description === 'string');
  const contracts = new Set(Object.values(feed.subscriptionContracts || {})
    .filter(f => f?.evidence && iso(f.observedOn) && f.observedOn <= today).map(f => f.key));
  const aliases = new Map([['インターネットイニシアティブ','IIJ'],['東京海上日動火災保険株式会社','東京海上日動']]);
  const premiumAccounts = new Set(inputRows.filter(r => r.subscriptionLabel === 'X Premium'
    && /X CORP\. PAID FEATURES/i.test(r.description) && r.date <= today).map(r => r.account));
  for (const row of classifyCardRows(inputRows)) {
    if (!row.id?.startsWith('mf-card:') || !iso(row.date) || row.date < cutoff || row.date > today || !Number.isSafeInteger(row.amount)) continue;
    const alias = aliases.get(row.description);
    const knownMerchant = alias && contracts.has(norm(alias)+'|直接') ? alias
      : /^X CORP\. PAID FEATURES(?: \d+)?$/i.test(row.description) && premiumAccounts.has(row.account) ? 'X Premium'
      : /^ヤンマガCLUB$/i.test(row.description) ? 'ヤンマガCLUB' : /^ココデデジタル$/.test(row.description) ? 'FLASH Prime' : /^y\.u mobile サ[ー-]ビス利用料$/i.test(row.description) ? 'y.u mobile' : '';
    for (const part of parts(knownMerchant ? { ...row, subscriptionLabel: knownMerchant } : row)) {
      const identity = subscriptionIdentity(part.label, row.description);
      if (!groups.has(identity.key)) groups.set(identity.key, { ...identity, rows: [], facts: [] });
      groups.get(identity.key).rows.push({ ...row, ...part, plan: identity.plan });
    }
  }
  for (const fact of Object.values(feed.subscriptionContracts || {})) {
    if (!fact?.id || !fact.key || !fact.name || !iso(fact.observedOn) || fact.observedOn > today || !fact.evidence || !['Apple', 'Google', 'PayPal', '直接'].includes(fact.channel)) continue;
    if (!groups.has(fact.key)) groups.set(fact.key, { key: fact.key, name: fact.name, channel: fact.channel, rows: [], facts: [] });
    groups.get(fact.key).facts.push(fact);
  }
  const candidates = [];
  for (const group of groups.values()) {
    group.rows.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    group.facts.sort((a, b) => a.observedOn.localeCompare(b.observedOn) || a.id.localeCompare(b.id));
    // Only unambiguous full refunds cancel a charge; a refund is never a contract cancellation.
    const refunded = new Set();
    for (const refund of group.rows.filter(r => r.amount > 0)) {
      const matches = group.rows.filter(r => r.amount === -refund.amount && r.account === refund.account && r.date <= refund.date && dayNumber(refund.date) - dayNumber(r.date) <= 45 && !refunded.has(r.id));
      if (matches.length === 1) refunded.add(matches[0].id);
    }
    // 候補自体が消えても、比較欄で保存済みの古い明細を打ち消せるようにする。
    if (refunds && refunded.size) refunds.set(group.key,
      group.rows.filter(r => r.amount < 0 && refunded.has(r.id))
        .map(r => ({ id:r.id, date:r.date, amount:-r.amount, card:r.account || '' })));
    const charges = group.rows.filter(r => r.amount < 0 && !refunded.has(r.id));
    const last = charges.at(-1);
    const fact = {};
    for (const f of group.facts) {
      if (f.status === 'active' || f.status === 'canceled') {
        Object.assign(fact, { canceledOn:f.status === 'canceled' ? f.observedOn : '', endDate:'', renewal:'' });
      }
      Object.assign(fact,f);
    }
    if (!last && !group.facts.length) continue;
    const inference = inferCycle(charges);
    const cycle = ['monthly', 'yearly'].includes(fact.cycle) ? fact.cycle : inference.cycle;
    const cycleKnown = !!fact.cycle || !!inference.basis;
    const latestMonth = last?.date.slice(0, 7);
    const latestCharges = charges.filter(r => r.date.slice(0, 7) === latestMonth);
    const multiple = latestCharges.length > 1;
    const recurringBundle = cycle === 'monthly' && repeatsMonthlyBundle(charges, latestCharges);
    const lastMonthAmount = latestCharges.reduce((a, r) => a - r.amount, 0);
    const amount = Number.isSafeInteger(fact.amount) && fact.amount >= 0 && (!last || fact.observedOn >= last.date) ? fact.amount : last ? (multiple ? lastMonthAmount : -last.amount) : '';
    const monthEnd = charges.length >= 3 && charges.slice(-3).every(r =>
      new Date(Date.parse(r.date) + 86400000).getUTCDate() === 1);
    const preferredDay = monthEnd ? 31 : last ? Number(last.date.slice(8)) : undefined;
    let renewal = iso(fact.renewal) && (!last || fact.renewal > last.date) ? fact.renewal : last && cycleKnown && (!multiple || recurringBundle) ? advance(last.date, cycle, preferredDay) : '';
    const canceled = fact.status === 'canceled';
    if (canceled) renewal = '';
    const stale = overdue(renewal,today);

    const status = canceled ? 'canceled' : cycleKnown && !stale && (!multiple || recurringBundle) ? 'observed' : 'unconfirmed';
    const plan = fact.plan && (!last || fact.observedOn >= last.date) ? fact.plan : last?.plan || fact.plan || '';
    const row = {
      id: `subscription:${group.key}`, name: fact.name || group.name, amount, cycle, category: 'サブスク',
      card: last?.account || '', renewal, renewalDay: preferredDay, autoRenew: false,
      startDate: fact.startDate || charges[0]?.date || '', endDate: fact.endDate || '', plan,
      subscriptionSync: {
        key: group.key, channel: group.channel, status, cycleKnown,
        cycleBasis: fact.cycle ? '契約情報' : inference.basis, renewalEstimated: !!renewal && (renewal !== fact.renewal || fact.renewalDateEstimated === true),
        pointsCost: fact.paymentMethod === 'points' ? fact.pointsCost : undefined,
        variablePrice: fact.cashAmountConfirmed === false && fact.paymentMethod !== 'points' && fact.priceRange || '',
        lastChargedOn: last?.date || '', lastAmount: last ? -last.amount : null,
        canceledOn: fact.canceledOn || '', evidence: group.facts.map(f => f.id), activeOn:group.facts.filter(f=>f.status === 'active').at(-1)?.observedOn || '',
        includeInForecast: status === 'observed' && (!multiple || recurringBundle) && (!iso(fact.endDate) || today <= fact.endDate),
        periodEndEstimate: last && cycleKnown && (!multiple || recurringBundle) ? new Date(Date.parse(advance(last.date, cycle, preferredDay) + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10) : '',
        recurringChargeCount: recurringBundle ? latestCharges.length : 1,
        history: charges.map(r => ({ id: r.id, date: r.date, amount: -r.amount, plan: r.plan || '', card: r.account || '' })).slice(-24),
      },
    };
    row.subscriptionSync.base = copyFields(row);
    candidates.push(row);
  }
  // 推定の照合は契約・明細の確定情報に書き戻さない。
  const apple = inputRows.filter(r => r.id?.startsWith('mf-card:') && iso(r.date) && r.date <= today
    && !r.subscriptionLabel && /^apple[. ]com[ /]bill$/i.test(r.description.trim()));
  const possible = new Map();
  for (const s of candidates) {
    const x = s.subscriptionSync;
    if (s.cycle !== 'monthly' || !x.cycleKnown || !x.renewalEstimated || !s.card || s.endDate
      || !x.lastChargedOn || x.recurringChargeCount !== 1 || !s.amount || x.status === 'canceled') continue;
    if (x.channel === 'Apple') {
      const hits = apple.filter(r => r.account === s.card && r.amount === -s.amount
        && Math.abs(dayNumber(r.date) - dayNumber(s.renewal)) <= 3);
      if (hits.length === 1) {
        const id = hits[0].id;
        possible.set(id, [...(possible.get(id) || []), {x, bill:hits[0]}]);
        continue;
      }
    }
    // 当該カードに次の2周期以降の利用がある場合も、解約とは断定しない。
    if (x.evidence.length || x.status !== 'unconfirmed') continue;
    const second = advance(s.renewal,'monthly',s.renewalDay);
    if (dayNumber(today) - dayNumber(second) < 15) continue;
    const later = inputRows.filter(r => r.id?.startsWith('mf-card:') && r.account === s.card
      && iso(r.date) && r.date >= s.renewal && r.date <= today && r.amount < 0);
    if (new Set(later.map(r => r.date.slice(0,7))).size >= 2 && later.some(r => r.date >= second)
        && !later.some(r => r.amount === -s.amount && /^apple[. ]com[ /]bill$/i.test(r.description.trim())))
      x.billingGap = true;
  }
  for (const hits of possible.values()) if (hits.length === 1) {
    const [{x,bill}] = hits;
    x.possibleCharge = {id:bill.id,date:bill.date,amount:-bill.amount,card:bill.account};
  }
  const result = [...saved];
  for (const candidate of candidates) {
    const sameKey = result.findIndex(s => s.subscriptionSync?.key === candidate.subscriptionSync.key);
    const names = result.map((s, i) => !s.subscriptionSync && norm(s.name) === norm(candidate.name) ? i : -1).filter(i => i >= 0);
    const sameNameCandidates = candidates.filter(c => norm(c.name) === norm(candidate.name));
    const index = sameKey >= 0 ? sameKey : names.length === 1 && sameNameCandidates.length === 1 ? names[0] : -1;
    if (index < 0) { result.push(candidate); continue; }
    const old = result[index], base = old.subscriptionSync?.base;
    const merged = { ...old, subscriptionSync: candidate.subscriptionSync };
    // A saved name-only match does not verify a payment channel for mail.
    if (sameKey < 0 || old.subscriptionSync?.manualMatch) merged.subscriptionSync.manualMatch = true;
    for (const field of editable) {
      if (base ? (old[field] ?? '') === (base[field] ?? '') : !old[field]) merged[field] = candidate[field];
    }
    // Confirmed contract termination takes precedence over a pre-sync manual schedule.
    if (!base && candidate.subscriptionSync.status === 'canceled') {
      merged.autoRenew = false; merged.renewal = ''; merged.endDate = candidate.endDate;
    }
    // Existing manual schedules remain forecasts unless a confirmed cancellation says otherwise.
    if (!base && candidate.subscriptionSync.status !== 'canceled') merged.subscriptionSync.includeInForecast = true;
    if (old.cycle && (old.cycle !== (base?.cycle ?? candidate.cycle) || (!base && !candidate.subscriptionSync.cycleKnown) || old.subscriptionSync?.manualCycle)) {
      merged.subscriptionSync.cycleKnown = true;
      merged.subscriptionSync.cycleBasis = '手入力';
      merged.subscriptionSync.manualCycle = true;
    }
    if (merged.subscriptionSync.manualMatch || editable.some(k => merged[k] !== candidate[k])) {
      delete merged.subscriptionSync.billingGap;
      delete merged.subscriptionSync.possibleCharge;
    }
    if (old.renewal && merged.renewal === old.renewal && (!base || old.renewal !== base.renewal)) merged.subscriptionSync.renewalEstimated = false;
    result[index] = merged;
  }
  return result;
}

export function subscriptionStatus(sub, today = subscriptionToday()) {
  const sync = sub.subscriptionSync;
  if (sync?.conflict && sub.endDate && sync.lastChargedOn <= sub.endDate) return '解約手続き後の請求あり';
  if (sync?.conflict) return '終了後の請求あり';
  if (sync?.status === 'canceled') return sub.endDate && sub.endDate >= today ? '解約済み・利用期間中' : '解約済み';
  if (sub.endDate && sub.endDate < today) return '終了';
  if (sub.endDate && sub.endDate >= today && (!sub.startDate || sub.startDate <= today)) return '利用期間中';
  if (sync?.likelyEnded && overdue(sub.renewal,today)) return '終了見込み';
  if (sync?.status === 'unconfirmed') return '継続未確認';
  return sync ? '継続中' : '手入力';
}

export function subscriptionGroup(sub, today = subscriptionToday()) {
  const status = subscriptionStatus(sub, today);
  if (status === '継続未確認' && sub.subscriptionSync?.billingGap) return '請求が途絶えたもの';
  if (status === '解約手続き後の請求あり' || status === '終了後の請求あり' || status === '継続未確認' || status === '手入力') return '要確認';
  if (status === '終了見込み') return '終了見込み';
  if (status.startsWith('解約済み') || status === '終了') return '解約・終了';
  return '継続・利用期間中';
}
