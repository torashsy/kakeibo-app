import React from 'react';
import { collectionHealth } from '../collection-health';

const STATUS = { login: 'ログインが必要', failed: '取得できていません', paused: '提供元が休止中' };
const day = x => { const t = Date.parse(x || ''); return Number.isFinite(t) ? new Date(t).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric' }) : ''; };

export function CollectionHealth({ feed, accounts, now }) {
  const issues = collectionHealth(feed, accounts, now);
  if (!issues.length) return null;
  const action = issues.filter(i => i.status !== 'paused').length;
  return <details className="collection-health">
    <summary><span>{action ? `取得できていないもの ${action}件` : `提供元が休止中 ${issues.length}件`}</span><small>{action && issues.length > action ? `ほか休止中 ${issues.length - action}件` : ''}</small><i aria-hidden="true">›</i></summary>
    <ul>{issues.map(i => <li key={i.id}>
      <b>{i.label}</b><span>{STATUS[i.status]}</span>
      <small>{[i.lastSuccessAt ? `最後の取得 ${day(i.lastSuccessAt)}` : 'まだ一度も取得していません', i.status === 'paused' && i.until ? `${day(i.until)}ごろ再開予定` : '', i.reason].filter(Boolean).join(' · ')}</small>
    </li>)}</ul>
  </details>;
}
