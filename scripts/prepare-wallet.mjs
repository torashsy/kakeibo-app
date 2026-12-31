import {parseWallet,linkedWallets} from '../src/wallets.js';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export function prepareWallet(feed,input,now=Date.now()){
  const {provider,checkedAt,rows=[],balances=[]}=input;
  const time=Date.parse(checkedAt);
  assert(['PayPal','Revolut'].includes(provider)&&input.accountVerified===true&&input.completeDays===true);
  assert(/(Z|[+-]\d\d:\d\d)$/.test(checkedAt)&&time<=now&&now-time<=7200000);
  const previous=feed.walletSync?.[provider]||{};
  assert(!previous.checkedAt||time>=Date.parse(previous.checkedAt));
  const records=new Map((previous.rows||[]).map(r=>[r.id,r]));
  const links=linkedWallets(Object.values(feed.bankSnapshot.transactions),feed.walletReceipts);
  const used=new Map([...records.values()].filter(r=>r.cardId).map(r=>[r.cardId,r.id]));
  const done=rows.filter(r=>r.status==='completed');
  const parsed=parseWallet([['date','description','currency','amount','type','state','fee','balance','itemtitle'],
    ...done.map(r=>{
      assert(Number.isFinite(r.amount)&&r.label?.trim()&&r.kind?.trim()&&/^\d{4}-\d\d-\d\d$/.test(r.date)&&r.date<=new Date(time+32400000).toISOString().slice(0,10));
      return [r.date,r.label,r.currency,r.amount,r.kind,r.status,r.fee,r.balance,r.product];
    })],provider);
  assert.equal(parsed.length,done.length);
  parsed.forEach((r,i)=>{
    const key=done[i].cardId;
    if(key){
      const link=links.find(x=>x.id===key&&x.provider===provider);
      assert(link&&Math.abs(Date.parse(link.date)-Date.parse(r.date))<=86400000);
      assert(!used.has(key)||used.get(key)===r.id);
      if(provider==='Revolut')assert(/top.?up|チャージ/i.test(r.kind)&&r.currency==='JPY'&&link.amount===-r.amount);
      else assert((r.currency==='JPY'&&r.amount===link.amount&&link.label===r.label)||
        (link.receipt?.match==='merchant-date-amount'&&link.receipt.currency===r.currency&&link.receipt.merchant===r.label&&-link.receipt.amount===r.amount));
      used.set(key,r.id);r.cardId=key;
    }
    const old=records.get(r.id);
    assert(!old?.cardId||!key||old.cardId===key);
    records.set(r.id,{...old,...r});
  });
  const amounts=new Map((previous.balances||[]).map(b=>[b.currency,b]));
  for(const {currency,amount,asOf} of balances){
    assert(/^[A-Z]{3}$/.test(currency)&&Number.isFinite(amount)&&/(Z|[+-]\d\d:\d\d)$/.test(asOf)&&Date.parse(asOf)<=time);
    const old=amounts.get(currency);
    if(old&&Date.parse(old.asOf)>Date.parse(asOf))continue;
    assert(!old||Date.parse(old.asOf)!==Date.parse(asOf)||old.amount===amount);
    amounts.set(currency,{currency,amount,asOf});
  }
  assert(done.length||balances.length);
  const result={...previous,rows:[...records.values()],balances:[...amounts.values()]};
  if(JSON.stringify(result)!==JSON.stringify(previous))result.checkedAt=checkedAt;
  return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const read=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''));
  const [base,source,target]=process.argv.slice(2),env=read(base),input=read(source);
  const result=prepareWallet(env.payload,input);
  writeFileSync(target,JSON.stringify({expectedUpdatedAt:env.updated_at,provider:input.provider,result}),{flag:'wx'});
}
