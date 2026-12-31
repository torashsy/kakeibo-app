import React,{useEffect,useState} from 'react';
import {parseCsvRows} from '../utils';
import {mergeWalletRows,walletView,parseWallet,receiptItems,walletGroup} from '../wallets';
const money=r=>new Intl.NumberFormat('ja-JP',{style:'currency',currency:r.currency}).format(r.amount);
export function Wallets({purchases,receipts,sync}) {
  const [saved,setSaved]=useState([]),[preview,setPreview]=useState(null),[message,setMessage]=useState('');
  const [provider,select]=useState('PayPal'),[ready,setReady]=useState(false);
  useEffect(()=>{
    const refresh=()=>window.storage.get('walletRows').then(x=>{
      const rows=JSON.parse(x?.value||'[]');
      if(!Array.isArray(rows)) throw Error();
      setSaved(rows);setReady(true);
    }).catch(()=>setMessage('保存済み明細を読み取れません'));
    refresh();
    window.addEventListener('kakeibo:remote-update',refresh);
    return ()=>window.removeEventListener('kakeibo:remote-update',refresh);
  },[]);
  const combined=mergeWalletRows(saved,sync?.[provider]?.rows,provider);
  const rows=walletView(purchases,combined,receipts).filter(r=>r.provider===provider);
  async function open(file) {
    if(!file) return;
    setMessage('');setPreview(null);
    try {
      if(file.size>10000000) throw Error('10 MB以下のファイルを選択してください');
      const bytes=new Uint8Array(await file.arrayBuffer());
      let raw;
      if(/\.xlsx$/i.test(file.name)){
        const {decodeContractWorkbook}=await import('../contract-workbook');
        const sheets=Object.values(decodeContractWorkbook(bytes));
        raw=sheets.find(sheet=>sheet.some(r=>r.some(c=>/^(通貨|通貨コード|currency)$/i.test(String(c).trim()))));
      }else{
        let text=new TextDecoder().decode(bytes);
        if(text.includes('�')) text=new TextDecoder('shift_jis').decode(bytes);
        raw=parseCsvRows(text);
      }
      const parsed=parseWallet(raw||[],provider);
      const known=new Set(combined.map(r=>r.id));
      const fresh=parsed.filter(r=>!known.has(r.id));
      if(!fresh.length) setMessage(parsed.length?'取り込み済みです':'完了した取引がありません');
      else setPreview(fresh);
    }catch(e){setMessage(e.message);}
  }
  async function save(){
    const next=[...new Map([...preview,...saved].map(r=>[r.id,r])).values()];
    if(!await window.storage.set('walletRows',JSON.stringify(next))) return setMessage('保存できませんでした');
    setSaved(next);setPreview(null);setMessage('明細を保存しました');
  }
  return <section className="k-group wallet-list">
    <div className="funds-switch">{['PayPal','Revolut'].map(p=><button key={p} aria-pressed={p===provider} onClick={()=>{select(p);setMessage('');setPreview(null)}}>{p}</button>)}</div>
    {(sync?.[provider]?.balances||[]).filter(b=>Number.isFinite(b?.amount)&&/^[A-Z]{3}$/.test(b.currency)&&Number.isFinite(Date.parse(b.asOf))).map(b=>
      <div className="wallet-row" key={b.currency}><div>{b.currency} 残高<small>{new Date(b.asOf).toLocaleString('ja-JP')}</small></div><div>{money(b)}</div></div>)}
    <div className="wallet-head"><strong>{preview?'新規 '+preview.length+'件':rows.length+'件'}</strong>
      {!preview&&<label>＋ 明細を追加<input disabled={!ready} type="file" accept=".xlsx,.csv" onChange={e=>{open(e.target.files[0]);e.target.value=''}}/></label>}
    </div>
    {message&&<p role="status">{message}</p>}
    {preview&&<div className="wallet-head"><button onClick={()=>setPreview(null)}>戻る</button><button onClick={save}>保存</button></div>}
    <WalletDetails rows={preview||rows} provider={provider}/>
  </section>;
}

export function WalletDetails({rows,provider}){
  const rev=provider==='Revolut';
  return (rev?['利用','その他の取引','チャージ']:['決済']).map(group=>{
    const data=rows.filter(r=>walletGroup(r)===group);
    if(!data.length&&group!=='利用')return null;
    return <section key={group}>
      {rev&&<h3 className="wallet-caption">{group}{data.length?'  ·  '+data.length+'件':''}</h3>}
      {!data.length&&<small>利用明細は未取得です。</small>}
      {data.map(r=>{
        const items=receiptItems(r),multiple=items.length>1;
        const title=multiple?r.label+'  ·  '+items.length+'点':items[0]?.name||r.product||r.label;
        const detail=[r.date.replaceAll('-','/'),(items.length||r.product)&&!multiple?r.label:null,r.link,r.kind].filter(Boolean).join(' · ');
        const line=<div className="wallet-row">
          <div>{title}<small>{detail}</small></div>
          <div>{money(r)}
            {r.receipt&&r.currency!==r.receipt.currency&&<small>{money(r.receipt)}</small>}
            {r.receipt?.match==='merchant-date'&&<small>金額未照合</small>}
            {r.fee!=null&&r.fee!==0&&<small>手数料 {money({...r,amount:r.fee})}</small>}
            {r.balance!=null&&<small>残高 {money({...r,amount:r.balance})}</small>}
          </div>
        </div>;
        return multiple?<details key={r.id} className="wallet-items">
          <summary>{line}</summary>
          {items.map((i,n)=><div key={n} className="wallet-row"><div>{i.name}</div><div>{money({...i,currency:r.receipt.currency})}</div></div>)}
        </details>:<React.Fragment key={r.id}>{line}</React.Fragment>;
      })}
    </section>;
  });
}
