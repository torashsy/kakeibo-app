const clean = v=>String(v??'').normalize('NFKC').trim();
const field = v=>clean(v).toLowerCase().replace(/\s/g,'');
export function linkedWallets(rows, receipts) {
  return rows.flatMap(r=>{
    const description=clean(r.description);
    const paypal=/paypal\s*\*/i.test(description);
    const topup=r.spendingCategory==='Revolutチャージ'||/^(?:revolut\*+\d{4}|r\s*\*\*(?:6007|1079))\*/i.test(description);
    if(!paypal && !topup) return [];
    const merchant=/pikcloudpte/i.test(description)?'PikPak':/kenbusiness/i.test(description)?'Kenビジネススクール':
      /alipay eur/i.test(description)?'AliPay':description.replace(/^paypal\s*\*/i,'').split('(')[0].trim();
    const proof = receipts?.[r.id];
    const receipt = paypal && proof?.date===r.date && proof?.cardAmount===r.amount ? proof : null;
    return [{...r,receipt,provider:paypal?'PayPal':'Revolut',currency:'JPY',label:topup?'チャージ':receipt?.merchant||merchant}];
  });
}
export function parseWallet(rows,provider) {
  const pp=provider==='PayPal';
  const line=rows.findIndex(row=>row.some(v=>['currency','通貨','通貨コード'].includes(field(v))) &&
    row.some(v=>['description','name','説明','名前','内容','詳細','摘要','取引内容'].includes(field(v))));
  if(line<0) throw Error('取引明細の列が見つかりません');
  const header=rows[line].map(field);
  const col=(...names)=>header.findIndex(v=>names.includes(v));
  const date=col('日付','完了日','完了日時','completeddate','date','取引日');
  const label=col('description','name','説明','名前','内容','詳細','摘要','取引内容');
  const amount=col('amount','金額','net','正味','正味金額','合計','gross','総額');
  const currency=col('currency','通貨','通貨コード'),state=col('state','status','ステータス','状態','取引ステータス');
  const type=col('type','種類','タイプ','取引タイプ','取引の種類');
  const product=col('itemtitle','itemname','商品名','商品タイトル');
  const balance=col('balance','残高'),fee=col('fee','手数料');
  if([date,label,amount,currency,state,type].includes(-1)) throw Error('日付・状態・種類・利用先・金額・通貨が必要です');
  const data=[], counts=new Map();
  const number=v=>Number(clean(v).replace(/,/g,''));
  for(const row of rows.slice(line+1)){
    if(!/^(completed|完了|完了済み|決済完了)$/i.test(clean(row[state]))) continue;
    const d=clean(row[date]).replaceAll('/','-').match(/^(\d{4})-(\d\d?)-(\d\d?)(?:[ T]|$)/);
    const unit=clean(row[currency]).toUpperCase(),n=number(row[amount]),kind=clean(row[type]);
    if(!d||!Number.isFinite(n)||!/^[A-Z]{3}$/.test(unit)||!clean(row[amount])) throw Error('完了明細の日付（年/月/日）、金額、通貨を確認してください');
    const day=d[1]+'-'+d[2].padStart(2,'0')+'-'+d[3].padStart(2,'0');
    if(!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day) throw Error('日付が不正です');
    const title=clean(row[label]).slice(0,96)||kind;
    const id=JSON.stringify([provider,day,title,unit,n,kind]);
    const seq=(counts.get(id)||0)+1; counts.set(id,seq);
    const b=number(row[balance]);
    data.push({id:id+seq,date:day,provider,currency:unit,amount:n,label:title,kind,
      ...(pp&&clean(row[product])?{product:clean(row[product]).slice(0,160)}:{}),
      ...(!pp && clean(row[balance]) && Number.isFinite(b)?{balance:b}:{}),
      ...(clean(row[fee])&&Number.isFinite(number(row[fee]))?{fee:number(row[fee])}:{})});
  }
  return data;
}
export function walletView(purchases, imported, receipts) {
  const links=linkedWallets(purchases, receipts);
  const items=imported.slice();
  for(const link of links) {
    const candidates=items.filter(x=>!x.link && link.provider===x.provider && (x.cardId ? x.cardId===link.id : (x.currency==='JPY'
      && Math.abs(Date.parse(x.date)-Date.parse(link.date))<=86400000 &&
      (link.provider==='Revolut' ? /top.?up|チャージ/i.test(x.kind) && x.amount===-link.amount :
        x.amount===link.amount && field(x.label)===field(link.label)))));
    if(candidates.length===1 && (candidates[0].cardId===link.id || links.filter(t=>t.provider===link.provider && t.amount===link.amount &&
      Math.abs(Date.parse(t.date)-Date.parse(candidates[0].date))<=86400000).length===1)){
      const i=items.indexOf(candidates[0]);items[i]={...items[i],receipt:link.receipt,link:link.account};
    } else items.push({...link,link:link.account});
  }
  return items.sort((a,b)=>b.date.localeCompare(a.date));
}
export function receiptItems(r){
  const proof=r.receipt;
  if(!Array.isArray(proof?.items)||!proof.items.length||proof.match!=='merchant-date-amount'||
    !/^[A-Z]{3}$/.test(proof.currency)||!Number.isFinite(proof.amount)||
    !proof.items.every(i=>typeof i?.name==='string'&&i.name.trim()&&Number.isFinite(i.amount))) return [];
  const total=proof.items.reduce((sum,i)=>sum+i.amount,0);
  return Math.abs(total-proof.amount)<0.00001?proof.items:[];
}
export function walletGroup(row){
  if(row.provider==='PayPal') return '決済';
  if(/top[ _-]?up|チャージ/i.test(row.kind)||row.label==='チャージ'&&row.link) return 'チャージ';
  if(/card[ _-]?payment|カード決済|カード支払|カード払い/i.test(row.kind)) return '利用';
  return 'その他の取引';
}

export function mergeWalletRows(saved,remote,provider){
  const result=saved.slice(), known=new Set(saved.map(r=>r.id));
  if(!Array.isArray(remote))return result;
  for(const row of remote){
    if(row?.provider!==provider||!row.id||!Number.isFinite(row.amount)||!row.label||
      !/^[A-Z]{3}$/.test(row.currency)||known.has(row.id))continue;
    known.add(row.id);
    result.push(row);
  }
  return result;
}
