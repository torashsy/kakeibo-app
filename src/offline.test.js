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
const auto=(amount,asOf,extra={})=>{
  const row={id:"finance:x",ym:"2026-12",cat:"account",item:"残高",account:"A",amount,asOf,autoKind:"balance",autoStatus:"confirmed",
    autoSourceId:"s:"+asOf,autoLogicalKey:"balance:A:2026-12",autoIssuedAt:asOf+"T09:00:00+09:00"};
  return {...row,autoBase:{ym:row.ym,cat:row.cat,item:row.item,account:"A",amount,date:"",src:"",asOf,autoKind:"balance",autoStatus:"confirmed",autoDueDate:""},...extra};
};
const merged=(...rows)=>JSON.parse(mergeLedger(...rows.map(r=>JSON.stringify(r))));
test('automatic balances take the newer observation and never block other edits',()=>{
  const base=[auto(1,"2026-12-01"),{id:"m",amount:5}], manual={id:"m",amount:6};
  expect(merged(base,[auto(2,"2026-12-10"),manual],[auto(3,"2026-12-20"),{id:"m",amount:5},{id:"n"}])).toEqual([auto(3,"2026-12-20"),manual,{id:"n"}]);
  expect(merged(base,[auto(3,"2026-12-20"),base[1]],[auto(2,"2026-12-10"),base[1]])[0]).toEqual(auto(3,"2026-12-20"));
  // Both devices can create the same row independently.
  expect(merged([],[auto(2,"2026-12-10")],[auto(3,"2026-12-20")])).toEqual([auto(3,"2026-12-20")]);
});
test('a manual edit or deletion wins over an untouched automatic row; two edits stay held',()=>{
  const base=[auto(1,"2026-12-01")], edited=auto(1,"2026-12-01",{amount:99});
  expect(merged(base,[edited],[auto(3,"2026-12-20")])).toEqual([edited]);
  expect(merged(base,[auto(3,"2026-12-20")],[edited])).toEqual([edited]);
  expect(merged(base,[auto(3,"2026-12-20")],[])).toEqual([]);
  expect(()=>merged(base,[],[auto(3,"2026-12-20")])).toThrow();
  expect(()=>merged(base,[edited],[auto(1,"2026-12-01",{amount:98})])).toThrow(/2026-12 A/);
});
