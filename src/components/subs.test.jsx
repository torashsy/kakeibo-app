import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { Subs } from './subs.jsx';
import { reconcileSubscriptions } from '../subscription-sync.js';

describe('subscription period display', () => {
  it('separates estimated expiry from cancellation and shows a prepaid term as six months', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T12:00:00Z'));
    try {
      const input = {bankSnapshot:{version:1,cardCoverage:[{from:'2026-07-01',through:'2026-12-13',account:'Card',status:'complete',checkedAt:'2026-12-14T00:00:00Z'}],transactions:{'mf-card:a':{account:'Card',source:'fixture',receivedAt:'2026-12-13T00:00:00Z',id:'mf-card:a',date:'2026-07-02',amount:-700,description:'APPLE.COM/BILL',subscriptionLabel:'YouTube 課長クラス'}}},subscriptionContracts:{
        term:{id:'term',key:'term|直接',name:'Six month plan',channel:'直接',observedOn:'2026-12-01',evidence:'contract',plan:'6か月',amount:11980,endDate:'2027-02-18'},
        cancel:{id:'cancel',key:'cancel|直接',name:'Canceled plan',channel:'直接',observedOn:'2026-12-13',evidence:'cancellation',status:'canceled',endDate:'2027-01-02'},
      }};
      const original = JSON.stringify(input);
      const subs = reconcileSubscriptions([],input,'2026-12-14');
      const html = renderToStaticMarkup(<Subs subs={subs} onSave={()=>{}} cards={[]} ym="2026-12" />);
      expect(html).toContain('終了見込み');
      expect(html).toContain('前回分の期限目安');
      expect(html).toContain('2026-08-01');
      expect(html).toContain('6か月分');
      expect(html).toContain('2027-02-18');
      expect(html).toContain('解約済み・利用期間中');
      expect(html).not.toContain('周期未確認');
      expect(JSON.stringify(input)).toBe(original);
    } finally { vi.useRealTimers(); }
  });
});
