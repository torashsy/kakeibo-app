import React,{useId,useState} from "react";
import {yen} from "../utils";


export function cashSteps(income,expense,net,actualSpend,cashOut){
  const parts=actualSpend>0 && actualSpend<expense
    ? [["支出実績",actualSpend],["支出予定",expense-actualSpend]]
    : cashOut>0 && cashOut<expense
      ? [["カード",expense-cashOut],["口座支出",cashOut]]
      : [[actualSpend===0 && expense>0?"支出予定":"支出",expense]];
  let balance=income;
  return [
    {label:"収入",from:0,to:income,value:income,tone:"in"},
    ...parts.map(([label,value])=>{
      const from=balance;
      balance-=value;
      return {label,from,to:balance,value:-value,tone:label==="支出予定"?"due":value<0?"in":"out"};
    }),
    {label:"収支",from:0,to:net,value:net,tone:net<0?"out":"net"}
  ];
}

export function CashComparison({title,income,expense,net,actualIncome,actualSpend,cashOut,incomeDetails}){
  const [open,setOpen]=useState(false);
  const detailId=useId();
  const steps=cashSteps(income,expense,net,actualSpend,cashOut);
  const high=Math.max(0,...steps.map(s=>s.to));
  const low=Math.min(0,...steps.map(s=>s.to));
  const y=value=>5+90*(high-value)/(high-low||1);
  const status=actualIncome==null||income===0?"":actualIncome===income?"実績":actualIncome===0?"予定":"実績＋予定";
  return <figure className="cash-comparison flux">
    <figcaption className="amount-hero"><span>{title}</span><strong data-deficit={net<0}>{net>0?"+":""}{yen(net)}</strong></figcaption>
    <div className="flux-grid" style={{"--cols":steps.length,"--zero":y(0)+"%"}} role="img"
      aria-label={steps.map(s=>s.label+" "+yen(s.value)).join("、")}>
      {steps.map(({label,from,to,tone,value},i)=><div className={"flux-col flux-"+tone} key={label}>
        <div className="flux-rail">
          {i<steps.length-1&&<i className="flux-link" style={{top:y(to)+"%"}}/>}
          <i className="flux-block" style={{top:y(Math.max(from,to))+"%",height:Math.abs(y(to)-y(from))+"%"}}/>
        </div>
        <span>{label}</span>
        <b style={{"--chars":Math.max(8,yen(value).length+(label==="収支"&&value>0?1:0))}}>{label==="収支"&&value>0?"+":""}{yen(value)}</b>
      </div>)}
    </div>
    <div className="flux-foot">
      {incomeDetails&&<button type="button" aria-label="収入の内訳" aria-expanded={open} aria-controls={detailId} onClick={()=>setOpen(!open)}>収入内訳 <span className="reading-arrow" aria-hidden="true">›</span></button>}
      {status&&<small>{status}</small>}
      {steps.length===4&&<span>支出計 <b>{yen(expense)}</b></span>}
    </div>
    {incomeDetails&&<div className="cash-detail" id={detailId} hidden={!open}>{open&&incomeDetails}</div>}
  </figure>
}
