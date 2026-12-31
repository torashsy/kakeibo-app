import { latestBalances } from './latest-balances';

const DAY = 86400000;
const time = x => { const t = Date.parse(x || ''); return Number.isFinite(t) ? t : null; };

/**
 * What the ledger currently cannot refresh. Reads feed.collectionStatus, written by the sync routine:
 * { checkedAt, sources: { [id]: { label, status:'ok'|'paused'|'failed'|'login', lastSuccessAt?, until?, reason?, covers?: [account] } } }
 * The routine itself can stop, so its own check time and the bank dates are judged here as well.
 */
export function collectionHealth(feed, accounts = [], now = Date.now()) {
  if (!feed) return [];
  const status = feed.collectionStatus;
  const sources = Object.entries(status?.sources || {});
  const issues = [];
  const checked = time(status?.checkedAt);
  if (checked !== null && now - checked > 26 * 3600000)
    issues.push({ id: 'routine', label: '自動更新', status: 'failed', lastSuccessAt: status.checkedAt, reason: '定期の更新が動いていません' });
  const covered = new Set();
  for (const [id, s] of sources) {
    if (!s || !['paused', 'failed', 'login'].includes(s.status)) continue;
    const until = time(s.until);
    const overdue = s.status === 'paused' && until !== null && now > until;
    issues.push({ id, label: s.label || id, status: overdue ? 'failed' : s.status, lastSuccessAt: s.lastSuccessAt || '', until: s.until || '',
      reason: overdue ? '再開予定を過ぎても取得できていません' : s.reason || '' });
    for (const account of s.covers || []) covered.add(account);
  }
  for (const { account, observation } of latestBalances(feed, accounts, now)) {
    const at = time(observation?.issuedAt || observation?.receivedAt);
    if (at !== null && now - at > 3 * DAY && !covered.has(account))
      issues.push({ id: 'bank:' + account, label: account, status: 'failed', lastSuccessAt: observation.issuedAt || observation.receivedAt, reason: '残高が3日以上更新されていません' });
  }
  const rank = { login: 0, failed: 1, paused: 2 };
  return issues.sort((a, b) => rank[a.status] - rank[b.status]);
}

/** The oldest dated balance, only when the total mixes different days. */
export function oldestBalance(shown) {
  const dated = Object.entries(shown || {}).filter(([, row]) => /^\d{4}-\d{2}-\d{2}$/.test(row.asOf || '')).sort((a, b) => a[1].asOf.localeCompare(b[1].asOf));
  return dated.length > 1 && dated[0][1].asOf !== dated.at(-1)[1].asOf ? { account: dated[0][0], asOf: dated[0][1].asOf } : null;
}
