import {test,expect} from 'vitest';
import {prepareWallet} from '../scripts/prepare-wallet.mjs';
import {walletView,mergeWalletRows} from './wallets';
const checkedAt='2026-12-31T10:20:00+09:00',now=Date.parse(checkedAt),date='2026-12-30';
const charge={id:'c',description:'REVOLUT**1234*',amount:-200,date,account:'A'};
const feed={bankSnapshot:{transactions:{c:charge}}};
const row={date,kind:'TOPUP',label:'Topup',currency:'JPY',amount:200,status:'completed',cardId:'c'};
const data={provider:'Revolut',accountVerified:true,completeDays:true,checkedAt,rows:[row,{...row,status:'pending'}],balances:[{currency:'JPY',asOf:checkedAt,amount:300}]};
test('replay and linked charge appear once',()=>{
 const result=prepareWallet(feed,data,now);
 expect(result.rows).toHaveLength(1);
 expect(prepareWallet({...feed,walletSync:{Revolut:result}},data,now)).toEqual(result);
 expect(walletView([charge],mergeWalletRows(result.rows,result.rows,'Revolut'))).toHaveLength(1);
});
test('reject wrong amount, stale input, unauthenticated and partial',()=>{
 for(const change of [{accountVerified:false},{completeDays:false},{rows:[{...row,amount:202}]},{checkedAt:date}])
 expect(()=>prepareWallet(feed,{...data,...change},now)).toThrow();
});
test('foreign PayPal receipt linked once',()=>{
 const t={...charge,description:'PAYPAL *Shop'};
 const receipts={c:{merchant:'Shop',cardAmount:-200,date,currency:'USD',amount:1.5,match:'merchant-date-amount'}};
 const result=prepareWallet({bankSnapshot:{transactions:{c:t}},walletReceipts:receipts},{...data,provider:'PayPal',balances:[],rows:[{...row,label:'Shop',kind:'payment',amount:-1.5,currency:'USD'}]},now);
 expect(walletView([t],result.rows,receipts)).toHaveLength(1);
});
