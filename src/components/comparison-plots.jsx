import React,{useState} from "react";
import {yen,addMonth,debtValueTotal,acctRole} from "../utils";
import "./comparison-plots.css";

export function monthSeries(start,n,read){
  return Array.from({length:n},(_,i)=>{
    const month=addMonth(start,i);
    return {month,values:read(month)};
  });
}
export function MonthlyPlot({data,labels,tones,selected,onSelect,title}){
  const [local,pick]=useState("");
  const available=data.filter(d=>d.values!=null);
  if(!available.length)return null;
  const active=available.find(d=>d.month===(onSelect?selected:local||selected))||available.at(-1);
  const amounts=available.flatMap(d=>d.values);
  const hi=Math.max(0,...amounts),lo=Math.min(0,...amounts),range=hi-lo||1;
  const position=n=>100*(n-lo)/range;
  const describe=d=>d.values?labels.map((l,i)=>l+" "+yen(d.values[i])).join("、"):"未登録";
  return <figure className="month-plot" aria-label={title}>
    <figcaption><span>{title}</span><time>{active.month.replace("-","/")}</time></figcaption>
    <div className="mp-values">{labels.map((l,i)=><span key={l} style={{"--tone":tones[i]}}>{l} <b>{yen(active.values[i])}</b></span>)}</div>
    <div className="mp-series" style={{"--origin":position(0)+"%"}}>
      {data.map(d=><button type="button" key={d.month} disabled={!d.values} aria-pressed={d===active}
        aria-label={d.month+" "+describe(d)} onClick={()=>onSelect?onSelect(d.month):pick(d.month)}>
        <span className="mp-chart">{d.values?d.values.map((v,i)=><i key={i} style={{background:tones[i],bottom:position(Math.min(v,0))+"%",height:100*Math.abs(v)/range+"%"}}/>):<small>—</small>}</span>
        <span>{Number(d.month.slice(5))}</span>
      </button>)}
    </div>
  </figure>;
}

export function AnnualFlow({entries,months,summary,ym}){
  const seen=new Set(entries.filter(e=>e.cat==="salary"||e.cat==="card"||e.cat==="account"&&["in","out"].includes(acctRole(e.item))).map(e=>e.ym));
  const data=months.map(month=>({month,values:seen.has(month)?[summary[month].income,summary[month].expense]:null}));
  return <MonthlyPlot title="月別収支" labels={["収入","支出"]} tones={["var(--pulse-in)","var(--pulse-out)"]} data={data} selected={ym}/>;
}
export function paySeries(rows,year){
  return monthSeries(year+"-01",12,month=>{
    const slips=rows.filter(s=>s.date.startsWith(month));
    return slips.length?slips.reduce((pair,s)=>{pair[/賞与|bonus/i.test(s.kind)?1:0]+=s.net;return pair},[0,0]):null;
  });
}
export function installmentSeries(debt,cards,ym){
  const names=[...new Set(cards.map(c=>c.name))];
  return monthSeries(ym,6,month=>{
    const cells=names.map(name=>debt[name]?.[month]).filter(v=>v!=null&&v!=="");
    return cells.length?[cells.reduce((sum,c)=>sum+debtValueTotal(c),0)]:null;
  });
}
export function comparison(value,peak,tone="in",pending=false){
  return {"--length":100*Math.min(1,Math.abs(value)/(peak||1))+"%","--bar":"var(--pulse-"+tone+")","--fill":pending?"repeating-linear-gradient(-45deg,var(--bar) 0 2px,transparent 2px 4px)":"var(--bar)"};
}
