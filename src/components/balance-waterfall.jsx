import React from "react";
import {yen} from "../utils";

const md=date=>date.slice(5).replace("-","/");

export function balanceSteps(points){
  if(points.length<2)return [];
  const start=points[0].amount, end=points.at(-1).amount;
  const steps=[{label:"現在",from:0,to:start,tone:"alt"}];
  points.slice(1).forEach(({date,amount,rows},i)=>{
    const from=points[i].amount;
    const mixed=rows.some(r=>r.change>0)&&rows.some(r=>r.change<0);
    steps.push({label:md(date),from,to:amount,mixed,tone:amount>from?"in":amount<from?"out":"flat"});
  });
  steps.push({label:"見込み",from:0,to:end,tone:end<0?"out":"net"});
  return steps;
}

export function BalanceWaterfall({points,compact=false}){
  const steps=balanceSteps(points);
  if(!steps.length)return null;
  const amounts=points.map(p=>p.amount);
  const low=Math.min(0,...amounts), high=Math.max(0,...amounts);
  const pos=n=>100*(n-low)/(high-low||1);
  const floor=amounts.indexOf(Math.min(...amounts));
  return <figure className="balance-bridge" aria-label="残高の滝図">
    {steps.map(({label,from,to,tone,mixed},i)=>{
      const change=to-from,delta=i>0&&i<steps.length-1;
      return <div className={"bridge-row flux-"+tone} key={i}>
        <span>{label}{mixed&&<small> 差引</small>}</span>
        <div className="bridge-axis" aria-hidden="true">
          <i className="bridge-zero" style={{left:pos(0)+"%"}}/>
          <i className="bridge-bar" style={{left:pos(Math.min(from,to))+"%",width:Math.abs(pos(to)-pos(from))+"%"}}/>
          {i<steps.length-1&&<i className="bridge-link" style={{left:pos(to)+"%"}}/>}
        </div>
        <b>{delta&&change>0?"+":""}{yen(change)}</b>
      </div>;
    })}
    {compact&&floor>0&&floor<amounts.length-1&&amounts[floor]<amounts.at(-1)&&
      <figcaption className="pulse-low">{md(points[floor].date)} 最低残高 <b>{yen(amounts[floor])}</b></figcaption>}
  </figure>
}
