import { expect,test } from 'vitest';
import { mergeLedger } from './offline';
import { parseWallet,walletView } from './wallets';
test('offline additions survive upstream updates without duplicating rows',()=>{
  const old='[{"id":"a"}]', local='[{"id":"a"},{"id":"b"}]', cloud='[{"id":"a","amount":2},{"id":"c"}]';
  const into=mergeLedger(old,local,cloud);
  expect(JSON.parse(into)).toEqual([{id:"a",amount:2},{id:"c"},{id:"b"}]);
  expect(mergeLedger(old,local,into)).toBe(into);
  expect(()=>mergeLedger(old,'[]',cloud)).toThrow();
});
test('completed lines only, preserve currencies and link a unique top-up once',()=>{
  const rows=[['Type','Completed Date','Description','Amount','Currency','State','Balance'],
    ['TOPUP','2026-12-03','Topup',200,'JPY','COMPLETED',210],
    ['CARD_PAYMENT','2026-12-04','shop',-1,'EUR','COMPLETED',12],
    ['CARD_PAYMENT','2026-12-05','shop',-1,'EUR','REVERTED',12]];
  const items=parseWallet(rows,'Revolut');
  const view=walletView([{id:'1',description:'REVOLUT**1234*',account:'A',amount:-200,date:'2026-12-03'}],items);
  expect(view).toHaveLength(2);
  expect(view[0].currency).toBe('EUR');
  expect(view[1].link).toBe('A');
});
test('PayPal proof is bound to the specific charge',()=>{
  const row={id:'one',date:'2026-12-01',description:'PAYPAL *A',amount:-20};
  const receipts={one:{merchant:'store',date:row.date,cardAmount:-20}};
  expect(walletView([row],[],receipts)[0].label).toBe('store');
  expect(walletView([{...row,amount:20}],[],receipts)[0].receipt).toBeNull();
});
