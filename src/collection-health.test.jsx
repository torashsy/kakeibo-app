import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { collectionHealth, oldestBalance } from './collection-health';
import { CollectionHealth } from './components/collection-health';

const now = Date.parse('2026-12-31T15:00:00+09:00');
const bal = (account, at) => ({ id: account, kind: 'balance', account, amount: 1, currency: 'JPY', status: 'confirmed', issuedAt: at, receivedAt: at, asOf: at.slice(0, 10) });
const feed = (sources, checkedAt = '2026-12-31T08:20:00+09:00') => ({ version: 1, observations: { a: bal('A', '2026-12-13T03:00:00+09:00'), b: bal('B', '2026-12-29T09:00:00+09:00') }, collectionStatus: { checkedAt, sources } });
it('reports stale banks unless a known outage already explains them', () => {
  expect(collectionHealth(feed({}), ['A', 'B'], now).map(i => i.id)).toEqual(['bank:A']);
  const paused = { label: '連携A', status: 'paused', until: '2027-01-31T23:59:00+09:00', covers: ['A'] };
  expect(collectionHealth(feed({ x: paused, ok: { label: 'ok', status: 'ok' } }), ['A', 'B'], now).map(i => [i.id, i.status])).toEqual([['x', 'paused']]);
  expect(collectionHealth(feed({ x: paused }), ['A'], Date.parse('2027-02-02T00:00:00+09:00')).find(i => i.id === 'x').status).toBe('failed');
});
it('notices when the routine itself has stopped, and stays silent without a feed', () => {
  expect(collectionHealth(feed({}, '2026-12-30T08:00:00+09:00'), [], now)[0].id).toBe('routine');
  expect(collectionHealth(null, ['A'], now)).toEqual([]);
});
it('puts what needs the user first and never shows a paused service as a failure', () => {
  const html = renderToStaticMarkup(<CollectionHealth now={now} accounts={[]} feed={feed({ m: { label: 'MF', status: 'paused', until: '2027-01-04T06:00:00+09:00', lastSuccessAt: '2026-12-30T21:11:00+09:00' }, g: { label: 'Gmail', status: 'login' } })} />);
  expect(html).toContain('取得できていないもの 1件'); expect(html).toContain('ほか休止中 1件');
  expect(html.indexOf('Gmail')).toBeLessThan(html.indexOf('MF')); expect(html).toContain('1/4ごろ再開予定');
});
it('names the oldest balance only when dates differ', () => {
  expect(oldestBalance({ A: { asOf: '2026-12-13' }, B: { asOf: '2026-12-29' } })).toEqual({ account: 'A', asOf: '2026-12-13' });
  expect(oldestBalance({ A: { asOf: '2026-12-29' }, B: { asOf: '2026-12-29' } })).toBeNull();
  expect(oldestBalance({})).toBeNull();
});
