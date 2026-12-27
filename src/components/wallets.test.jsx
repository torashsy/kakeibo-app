import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {WalletDetails} from './wallets';
import {walletView,parseWallet} from '../wallets';
const pay=items=>renderToStaticMarkup(<WalletDetails provider="PayPal" rows={walletView([{id:'a',description:'PAYPAL *STORE',amount:-300,date:'2026-01-01'}],[],{a:{date:'2026-01-01',cardAmount:-300,amount:300,currency:'JPY',merchant:'Store',match:'merchant-date-amount',items}})}/>);
it('only displays reconciled receipt lines, expanding multiple purchases inline',()=>{
 const items=[{name:'USB cable',amount:120},{name:'case',amount:180}];
 expect(pay(items)).toContain('USB cable');
 expect(pay(items)).toContain('<details');
 expect(pay(items.slice(0,1))).not.toContain('USB cable');
 expect(pay([{name:'USB cable',amount:300}])).not.toContain('<details');
});
it('distinguishes actual card purchases from funding and shows fees and statement balance',()=>{
 const rows=parseWallet([['Type','Completed Date','Description','Amount','Currency','State','Balance','Fee'],['TOPUP','2026-01-01','Funding',100,'EUR','COMPLETED',100,0],['CARD_PAYMENT','2026-01-02','Cafe',-3,'EUR','COMPLETED',96,1]],'Revolut');
 const render=r=>renderToStaticMarkup(<WalletDetails provider="Revolut" rows={r}/>);
 expect(render(rows.slice(0,1))).toContain('未取得');
 const html=render(rows);
 expect(html.indexOf('Cafe')).toBeLessThan(html.indexOf('Funding'));
 expect(html).toContain('手数料');
 expect(html).toContain('残高');
 expect(html).not.toContain('未取得');
});
