import React,{useEffect,useState} from 'react';
import {parseCsvRows} from '../utils';
import {walletView,parseWallet} from '../wallets';
const money=r=>new Intl.NumberFormat('ja-JP',{style:'currency',currency:r.currency}).format(r.amount);
export function Wallets({purchases,receipts}) {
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
  const rows=walletView(purchases,saved,receipts).filter(r=>r.provider===provider);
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
      const known=new Set(saved.map(r=>r.id));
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
    <div className="wallet-head"><strong>{preview?'新規 '+preview.length+'件':rows.length+'件'}</strong>
      {!preview&&<label>＋ 明細を追加<input disabled={!ready} type="file" accept=".xlsx,.csv" onChange={e=>{open(e.target.files[0]);e.target.value=''}}/></label>}
    </div>
    <small>{provider==='Revolut'?'チャージと利用 · Excel / CSV':'カード決済と領収書 · CSV'}　収支への追加なし</small>
    {message&&<p role="status">{message}</p>}
    {preview&&<div className="wallet-head"><button onClick={()=>setPreview(null)}>戻る</button><button onClick={save}>保存</button></div>}
    {(preview||rows).map(r=><div className="wallet-row" key={r.id}>
      <div>{r.label}<small>{[r.date,r.kind,r.link].filter(Boolean).join(' · ')}</small>{r.receipt && <small>{r.receipt.match==='merchant-date' ? money(r.receipt)+' · 利用先と日付が一致' : '領収書と一致'}</small>}</div>
      <div>{money(r)}{r.balance!=null&&<small>残高 {money({...r,amount:r.balance})}</small>}</div>
    </div>)}
  </section>;
}
