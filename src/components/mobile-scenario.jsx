import React, {useState} from "react";
import {addMonth,yen} from "../utils";
import {mobileBase,mobileDefaults,mobileScenario,mobileCsv} from "../mobile-scenario";
import "./mobile-scenario.css";

const label = ym => ym.replace("-","/");
const signed = n => (n>0?"+":"")+yen(n);
const sum = (rows,k) => rows.reduce((s,r)=>s+r[k],0);

export function MobileScenario({contracts, saved, onSave, start, editMoves}) {
  const options=React.useRef(null);
  React.useEffect(()=>{if(editMoves)options.current?.scrollIntoView?.({block:"start"})},[editMoves]);
  const [base,changeBase]=useState(()=>saved?.base || mobileBase(contracts));
  const [p,set]=useState(()=>saved?.params || mobileDefaults(base,start));
  const [index,pick]=useState(0);
  const [dirty,mark]=useState(!saved);
  const [span,zoom]=useState(12);
  const all=mobileScenario(base,p), rows=all.slice(0,span), step=360/span;
  const end=rows[span-1], current=rows[index];
  const peak=Math.max(1,...rows.flatMap(r=>[r.total,r.reference]));
  const points=rows.map((r,i)=>((i+.5)*step)+","+(125-120*r.reference/peak)).join(" ");
  const setField=(k,v)=>{set(old=>({...old,[k]:v,...(k==="buy"&&v&&old.retire&&old.retire<=v?{retire:all.find(r=>r.ym>v)?.ym||""}:{})}));mark(true)};
  const amount=(k,name)=><label>{name}<input type="number" min="0" max="999999" inputMode="numeric" value={p[k]} onChange={e=>setField(k,e.target.value===""?"":Math.min(999999,Math.max(0,Math.round(+e.target.value))))}/></label>;
  const month=(k,name)=><label>{name}<select value={p[k]} onChange={e=>setField(k,e.target.value)}>
    <option value="">変更なし</option>{all.filter(r=>k!=="retire"||r.ym>p.buy).map(r=><option key={r.ym} value={r.ym}>{label(r.ym)}</option>)}</select></label>;
  const toggle=(k,name)=><label>{name}<input type="checkbox" checked={p[k]} onChange={e=>setField(k,e.target.checked)}/></label>;
  const has=t=>base.lines.some(l=>l.type===t);
  const group=(name,items,total)=>items.length>0&&<div className="ms-group"><h4>{name}<b>{yen(total)}</b></h4>{items.map((x,i)=><div key={i}><span>{x.label}</span><b>{yen(x.fee)}</b></div>)}</div>;
  const download=()=>{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([mobileCsv(rows)],{type:"text/csv;charset=utf-8"}));
    a.download="Yield-mobile-"+p.start+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  return <section className="mobile-sim">
    <div className="ms-row"><span>{label(p.start)} – {label(end.ym)}</span><button onClick={download}>CSV ↓</button></div>
    <div className="view-switch" role="group" aria-label="試算期間">{[6,12,36].map(n=><button key={n} aria-pressed={n===span} onClick={()=>{zoom(n);pick(Math.min(index,n-1))}}>{n}か月</button>)}</div>
    <small>{span}か月総額 · 端末込み</small>
    <div className="ms-total">{yen(end.cumulative)}</div>
    <div className="ms-row"><span>現状維持 {yen(end.normal)}</span><strong>{signed(end.delta)}</strong></div>
    <div className="ms-chart">
      <div className="ms-legend"><span>通信・LYP</span><span>端末</span><span>一時費用</span><span>現状維持</span></div>
      <svg viewBox="0 0 360 130" aria-hidden="true" width="100%">
        {[5,65,125].map(y=><path key={y} d={'M0 '+y+' H360'} stroke="var(--line)"/>)}
        {rows.map((r,i)=>{let y=125;return <g key={r.ym} opacity={i===index?1:.72}>
          {i===index&&<rect x={i*step} width={step} height="130" fill="var(--ink)" opacity=".13"/>}
          {[r.monthly,r.devices,r.once].map((v,j)=>{const h=120*v/peak;y-=h;return <rect key={j} x={i*step+1} y={y} width={step-2} height={h} fill={'var(--ms'+j+')'}/>})}
        </g>})}
        <polyline points={points} fill="none" stroke="var(--ink)" strokeDasharray="4 3" strokeWidth="1.5"/>
      </svg>
      <input aria-label="表示月" aria-valuetext={label(current.ym)} type="range" min="0" max={span-1} value={index} onChange={e=>pick(+e.target.value)}/>
    </div>
    {span===36?<div className="ms-years">{[0,12,24].map(i=><button key={i} aria-pressed={index>=i&&index<i+12} onClick={()=>pick(i)}>{i/12+1}年目<b>{yen(sum(rows.slice(i,i+12),"total"))}</b></button>)}</div>:<div className="ms-years">{[0,span/2-1,span-1].map(i=><button key={i} aria-pressed={index===i} onClick={()=>pick(i)}>{label(rows[i].ym)}</button>)}</div>}
    <div className="ms-month"><button aria-label="前月" disabled={!index} onClick={()=>pick(index-1)}>‹</button><strong>{label(current.ym)} · {current.lines}回線</strong><button aria-label="翌月" disabled={index===span-1} onClick={()=>pick(index+1)}>›</button></div>
    <div className="ms-row"><strong>{yen(current.total)}</strong><span>現状比 {signed(current.total-current.reference)}</span></div>
    {current.events.map(e=><p key={e}>{e}</p>)}
    {group("通信・LYP",current.service,current.monthly)}
    {group("端末",current.hardware,current.devices)}
    {group("一時費用",current.fees,current.once)}
    <h3>変更予定 · 仮定</h3>
    {rows.map((r,i)=>r.events.length>0&&<button className="ms-event" key={r.ym} onClick={e=>{pick(i);e.currentTarget.closest("section").querySelector(".ms-month").scrollIntoView({block:"center"})}}><span>{label(r.ym)}</span><span>{r.events.join(" / ")}</span>›</button>)}
    <details ref={options} open={editMoves||undefined} style={{scrollMarginTop:90}}><summary>試算条件を変更</summary>
      <label>開始月<input type="month" value={p.start} onChange={e=>{
        const next=e.target.value;if(!next)return;
        const n=12*(+next.slice(0,4)- +p.start.slice(0,4))+(+next.slice(5)- +p.start.slice(5));
        const shift=x=>x?addMonth(x,n):"";
        set({...p,start:next,buy:shift(p.buy),jal:shift(p.jal),sb:shift(p.sb),retire:shift(p.retire)});mark(true);
      }}/></label>
      {has("sb")&&<>{month("sb","SoftBank 請求なしの初月")}{p.sb&&amount("lyp","LYP 月額")}</>}
      {has("main")&&<>{month("jal","JAL ahamo 開始月")}{p.jal&&amount("ahamo","ahamo 月額")}</>}
      {has("povo")&&<>{amount("povo","povo 1回線の月平均")}{month("buy","楽天MNP・iPhone 17")}</>}
      {has("povo")&&p.buy&&<>
        <label>転出候補<select value={p.source} onChange={e=>setField("source",e.target.value)}><option value="">未定</option>{base.lines.filter(x=>x.type==="povo").map(l=><option key={l.suffix} value={l.suffix}>povo · {l.suffix}</option>)}</select></label>
        {amount("rakuten","新しい楽天 月額")}
        {has("rakuten")&&month("retire","旧楽天の請求なし初月")}
        {amount("fee","楽天 契約手数料")}
        {amount("early","1年以内の解約費／回線")}
        {amount("first","iPhone 17 月額① 1〜24回")}
        {toggle("returnPhone","25か月目に返却")}
        {p.returnPhone?amount("returnFee","返却手数料"):amount("later","月額② 25回目から")}
      </>}
      {has("benefit")&&toggle("renew","期限後も株主優待を継続")}
      {amount("extra","初月の追加費用")}
      <p>金額は円。移行月は新料金で試算。旧楽天は購入月末まで維持。ポイント・マイル、日割り、従量課金、返却後の代替端末は含みません。</p>
    </details>
    <button type="button" onClick={()=>{const latest=mobileBase(contracts);changeBase(latest);set(mobileDefaults(latest,start));mark(true);pick(0)}}>最新の台帳で再試算</button>
    <small>利用月ベースの試算。回線の契約・解約や収支の変更はありません。</small>
    {onSave&&<button className="ms-save" disabled={!dirty} onClick={()=>{onSave({base,params:p});mark(false)}}>{dirty?"保存して時系列に反映":"保存済み"}</button>}
  </section>
}
