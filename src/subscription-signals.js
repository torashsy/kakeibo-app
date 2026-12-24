import { bankTransactions } from './bank-feed';

const day = 86400000;
const iso = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
  && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0,10) === d;
const jst = t => new Date(t + 9 * 3600000).toISOString().slice(0,10);
export const overdue = (renewal, today) => iso(renewal) && Date.parse(today) - Date.parse(renewal) > 15 * day;

// Coverage refers to all settled rows, all pages and successful classification
// for this exact account in THIS snapshot. A recent global sync is insufficient.
export function statementCheck(snapshot, today) {
  const none = () => false;
  if (!Array.isArray(snapshot?.cardCoverage) || !iso(today) || !snapshot.transactions
    || Array.isArray(snapshot.transactions) || typeof snapshot.transactions !== 'object'
    || bankTransactions(snapshot).length !== Object.keys(snapshot.transactions).length) return none;
  const yesterday = new Date(Date.parse(today) - day).toISOString().slice(0,10);
  const ranges = new Map();
  for (const r of snapshot.cardCoverage) {
    if (typeof r?.account !== 'string' || !r.account.trim()) continue;
    const time = Date.parse(r.checkedAt);
    const complete = !ranges.has(r.account) && r.status === 'complete'
      && iso(r.from) && iso(r.through) && r.through >= yesterday && r.through <= today
      && typeof r.checkedAt === 'string' && iso(r.checkedAt.slice(0,10))
      && /T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(r.checkedAt)
      && Number.isFinite(time) && jst(time) === today
      && (!snapshot.checkedAt || Date.parse(snapshot.checkedAt) === time);
    ranges.set(r.account, complete ? r.from : null);
  }
  return (account, renewal) => overdue(renewal,today) && !!ranges.get(account) && ranges.get(account) <= renewal;
}

function latestEvents(feed, today) {
  const groups = new Map();
  for (const [id,e] of Object.entries(feed?.subscriptionMail || {})) {
    if (!/^[a-f0-9]{64}$/.test(id) || typeof e?.key !== 'string' || !iso(e.observedOn)
        || e.observedOn > today || !['review','canceled'].includes(e.status)) continue;
    if (!groups.has(e.key)) groups.set(e.key,[]);
    groups.get(e.key).push({...e,id});
  }
  const events = new Map();
  for (const [key,group] of groups) {
    // A later guide or pending request cannot undo a verified cancellation.
    group.sort((a,b) => a.status.localeCompare(b.status)
      || b.observedOn.localeCompare(a.observedOn) || a.id.localeCompare(b.id));
    const first = group[0];
    const ambiguous = (first.endDate !== undefined && !iso(first.endDate))
      || group.some(e => e.status === 'canceled' && e.observedOn === first.observedOn
          && (first.endDate !== e.endDate || first.plan !== e.plan));
    events.set(key, ambiguous ? {...first,status:'review'} : first);
  }
  return events;
}

// Use immutable, already matched keys only. A service name alone is never
// sufficient to cancel a manual row or all accounts sharing one platform.
export function applySignals(rows, feed, today, saved = []) {
  const check = statementCheck(feed?.bankSnapshot, today);
  const events = latestEvents(feed,today);
  return rows.map(s => {
    const x = s.subscriptionSync;
    if (!x) return s;
    const old = saved.find(r => r.subscriptionSync?.key === x.key)?.subscriptionSync;
    const event = events.get(x.key);
    const known = [x,old].filter(a=>a?.status === 'canceled' && iso(a.canceledOn))
      .sort((a,b)=>b.canceledOn.localeCompare(a.canceledOn))[0];
    const active = [x.activeOn,old?.activeOn].filter(iso).sort().at(-1) || '';
    const history = Array.isArray(x.history) ? x.history : [];
    const months = history.filter(r=>iso(r?.date) && (!event || r.date <= event.observedOn)).map(r=>r.date.slice(0,7));
    const ambiguous = x.manualMatch || rows.filter(r => r.subscriptionSync?.key === x.key).length !== 1
      || months.length !== new Set(months).size || (x.recurringChargeCount > 1 && x.lastChargedOn <= event?.observedOn)
      || (event?.plan && event.plan !== s.plan);
    const relevant = event && event.observedOn >= active && event.observedOn >= (known?.canceledOn || '');
    const review = !!relevant && (event.status !== 'canceled' || ambiguous || active === event.observedOn);
    const mail = relevant && !review && event.status === 'canceled';
    const retained = known && known.canceledOn > active;
    const sync = { ...x, activeOn:active, mailReview:review, likelyEnded:false };
    if (mail || retained || x.status === 'canceled') {
      const canceledOn = mail ? event.observedOn : retained ? known.canceledOn : x.canceledOn;
      const endDate = mail ? event.endDate || (known?.canceledOn === canceledOn ? known.base?.endDate : '')
        : retained ? known.base?.endDate : s.endDate;
      const boundary = [endDate,canceledOn].filter(iso).sort()[0];
      const mailId = mail ? event.id : retained ? known.mailId : undefined;
      const base = { ...x.base, renewal:'', endDate:endDate || '', autoRenew:false };
      return { ...s, renewal:'', endDate:endDate || '', autoRenew:false,
        subscriptionSync:{...sync, base, status:'canceled', canceledOn, mailId,
          renewalEstimated:false, includeInForecast:false,
          conflict:!!(boundary && x.lastChargedOn > boundary) } };
    }
    if (x.cycleKnown && !x.manualCycle && overdue(s.renewal,today)) {
      sync.status = 'unconfirmed';
      sync.includeInForecast = false;
      sync.likelyEnded = !review && x.renewalEstimated && !s.endDate
        && !x.evidence?.length && x.recurringChargeCount === 1
        && s.card === x.base?.card && check(s.card,s.renewal);
    }
    return { ...s, subscriptionSync:sync };
  });
}

export function unmatchedMail(feed, today, rows) {
  const keys = new Set(rows.map(s => s.subscriptionSync?.key));
  return [...latestEvents(feed,today).keys()].filter(k => !keys.has(k)).length;
}
