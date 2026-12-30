import React,{useState} from "react";
import {yen} from "../utils";
import {payoffModel} from "../payoff";
import "./payoff.css";

const signed=n=>(n>0?"+":"")+yen(n);
const md=d=>d.slice(5).replace("-","/");
export function Payoff(props){
  const [other,income]=useState(false),[invest,transfer]=useState(true),[quote,setQuote]=useState("");
  const model=payoffModel({...props,other,invest,quote:quote===""?null:Number(quote)});
  if(!model)return null;
  const {start,balance,months,totals:t,remaining,estimate,accounts,minimum,after}=model;
  const scale=Math.max(1,Math.abs(start),...months.map(m=>Math.abs(m.amount)),Math.abs(balance-t.payoff));
  const points=[["現在",start],...months.slice(0,-1).map(m=>[+m.mo.slice(5)+"月末",m.amount]),["3月返済前",balance-t.payoff],["3/31 完済後",balance]];
  const line=(label,value,key=label)=><div className="po-line" key={key}><span>{label}</span><b>{signed(value)}</b></div>;
  return <section className="payoff" aria-label="3月末のカード完済試算">
    <header><h3>3/31 完済後の残高</h3><span>2027 · 試算</span></header>
    <strong data-negative={balance<0}>{yen(balance)}</strong>
    <div className="po-toggles">
      <button aria-pressed={invest} onClick={()=>transfer(!invest)}>投資 {invest?"継続":"休止"}</button>
      <button aria-pressed={other} onClick={()=>income(!other)}>その他入金 {other?"あり":"なし"}</button>
    </div>
    <div className="po-chart">{points.map(([label,n])=><div key={label}><span>{label}</span><i style={{width:Math.abs(n)/scale*100+"%",background:n<0?"var(--pulse-out)":label==="現在"?"var(--ink)":"var(--pulse-in)"}}/><b>{yen(n)}</b></div>)}</div>
    <div className="po-line"><span>4月引落分も確保後</span><b>{yen(balance-after)}</b></div>
    {minimum.date!=="2027-03-31"&&<div className="po-line"><span>最低 {md(minimum.date)}</span><b>{yen(minimum.amount)}</b></div>}
    <p className="po-dates">{accounts.map(a=>a.name+" "+(a.asOf?md(a.asOf):"日付不明")).join(" · ")}</p>
    <details><summary>返済額と入出金 <b>{yen(-t.payoff)} ›</b></summary>
      {remaining.map(r=><div className="po-line" key={r.card}><span>{r.card} · 4月以降</span><b>{yen(r.amount)}</b></div>)}
      <label className="po-line">一括精算額（円）<input aria-label="一括精算額（円）" inputMode="numeric" value={quote} placeholder={String(estimate)} onChange={e=>{if(/^\d{0,9}$/.test(e.target.value))setQuote(e.target.value)}}/></label>
      <p>登録済みの4月以降分を使用。手数料の精算・未取得の請求で変動します。</p>
      {line("手取り",t.salary)}{other&&line("その他入金",t.other)}
      {line("カード引落（分割含む）",t.bill)}{line("固定費残り",t.fixed)}{line("変動費などの予算残",t.budget)}
      {invest&&line("投資振替",t.invest)}{line("繰上返済",t.payoff)}
      <p>日付未定の予算は月度の初めに確保。投資は給与日、その他入金は月末の想定です。</p>
      {months.map(m=><details key={m.mo}><summary>{Number(m.mo.slice(5))}月の入出金 ›</summary>
        {m.rows.map((r,i)=>line(md(r.date)+" "+r.label,r.amount,i))}
      </details>)}
    </details>
  </section>;
}
