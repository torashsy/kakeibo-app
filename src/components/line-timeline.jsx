import React,{useState} from "react";
import {useHorizontalSwipe} from "../use-horizontal-swipe";
import {addMonth} from "../utils";
import {plannedMoves} from "../mobile-scenario";
import {timelineData} from "../line-timeline";
import "./line-timeline.css";

const keys={days:"180日",check:"確認",plan:"プラン",return:"返却開始",price:"料金",end:"終了"};
const diff=(a,b)=>12*(+a.slice(0,4)- +b.slice(0,4))+(+a.slice(5,7)- +b.slice(5,7));
const fmt=d=>d?.replaceAll("-","/");
export function LineTimeline({contracts,today,open,simulation,editPlan}) {
  const all=timelineData(contracts,today);
  const [filter,show]=useState("all");
  const counts=k=>all.filter(r=>r.age?.key===k).length;
  const [overlay,toggle]=useState(true);
  const moves=plannedMoves(contracts,simulation);
  const rows=all.filter(r=>filter==="all"||r.age?.key===filter).map(r=>({...r,move:overlay&&moves.find(m=>m.id===r.id)}));
  const undecided=moves.find(m=>m.unassigned);
  if(overlay&&filter==="all"&&undecided){
    const i=rows.findIndex(r=>/^povo/i.test(r.title));
    rows.splice(i<0?rows.length:i,0,{id:"pending-povo",title:"povo",tag:"転出元未定",list:[],move:undecided});
  }
  const [span,zoom]=useState(12),[offset,move]=useState(0),[focus,select]=useState("");
  const anchor=addMonth(today.slice(0,7),-Math.floor(span/6));
  const swipe=useHorizontalSwipe(direction=>move(n=>n+direction*Math.max(1,span/6)));
  const from=addMonth(anchor,offset),to=addMonth(from,span-1);
  const pos=d=>100*(diff(d,from)+(d.length===10?(Number(d.slice(8))-1)/new Date(+d.slice(0,4),+d.slice(5,7),0).getDate():0.5))/span;
  const clamp=p=>Math.max(0,Math.min(100,p));
  const now=pos(today);
  const visible=now>=0&&now<100;
  const agenda=rows.flatMap(r=>(r.move?[...r.list,r.move]:r.list).map(e=>({...e,r}))).filter(e=>e.date.slice(0,7)>=from&&e.date.slice(0,7)<=to).sort((a,b)=>a.date.localeCompare(b.date));
  const dot=e=><i className={"lt-"+e.type} aria-hidden="true"/>;
  return <div className="line-time">
    <div className="lt-tools"><button aria-label="前の期間" onClick={()=>move(offset-span)}>‹</button>
      <button aria-label="今日の位置に戻る" aria-live="polite" onClick={()=>move(0)}>{fmt(from)} – {fmt(to)}</button>
      <button aria-label="次の期間" onClick={()=>move(offset+span)}>›</button>
    </div>
    <div className="lt-tools">{[6,12,36].map(n=><button key={n} aria-pressed={span===n} onClick={()=>zoom(n)}>{n}か月</button>)}<button onClick={()=>move(0)}>今月</button></div>
    <div className="lt-status" role="group" aria-label="今日時点の契約期間">
      {[["all","すべて"],["passed","180日経過"],["waiting","180日未満"]].map(([k,title])=><button key={k} aria-pressed={filter===k} onClick={()=>show(k)}>{title}{k!=="all"&&<b> {counts(k)}</b>}</button>)}
    </div>
    <div className="lt-key">{Object.entries(keys).map(([type,name])=><span key={type}>{dot({type})}{name}</span>)}</div>
    {!!moves.length&&<div className="lt-plan-tools">
      <button aria-pressed={overlay} onClick={()=>toggle(!overlay)}><span aria-hidden="true"/>乗り換え・解約案 {overlay?"表示中":"非表示"}</button>
      <button onClick={editPlan}>試算で変更 ›</button>
    </div>}
    <div className="lt-board" {...swipe}>
    <div className="lt-head"><span>契約 / 月額</span><div>{Array.from({length:6},(_,i)=>addMonth(from,i*span/6)).map(d=><span key={d}>{span===36?d.slice(2).replace("-","/"):+d.slice(5)+"月"}</span>)}</div></div>
    <div className="lt-body">
    {visible&&<div className="lt-axis" aria-hidden="true"><div className="lt-now" style={{left:now+"%"}}><span>今日</span></div></div>}
    {rows.map(r=>{
      const plan=r.move;
      const point=plan?pos(plan.date):-1;
      const mnp=plan?.type==="mnp";
      const draw=plan&&point<100&&(point>=0||mnp);
      const mark=clamp(point);
      const begin=plan?.unassigned?100:r.start?clamp(pos(r.start)):0;
      const stop=r.returned?0:r.end?clamp(r.end.length===10?pos(r.end)+100/span/new Date(+r.end.slice(0,4),+r.end.slice(5,7),0).getDate():(diff(r.end,from)+1)*100/span):100;
      const milestone=r.list.find(e=>e.type==="days")?.date;
      const split=milestone?Math.max(begin,Math.min(stop,pos(milestone))):stop;
      const bar=(left,right,kind)=>right>left&&<span className={"lt-bar "+kind} style={{left:left+"%",width:right-left+"%"}}/>;
      const events=r.list.filter(e=>pos(e.date)>=0&&pos(e.date)<100);
      return <React.Fragment key={r.id}>
        <button className={"lt-line"+(draw?" lt-planned":"")} aria-expanded={plan?.unassigned?undefined:focus===r.id} onClick={()=>plan?.unassigned?editPlan?.():select(focus===r.id?"":r.id)}>
          <span>{r.title}<small>{r.fee&&!r.returned?r.fee:""} {r.tag&&r.tag!=="要確認"?r.tag:""}</small></span>
          <span className="lt-track">
            {r.age&&<span className={"lt-age "+r.age.key}>{r.age.key==="passed"?"✓ 180日経過":r.age.label}</span>}
            {bar(begin,split,r.device?"lt-device":milestone?"lt-before":"lt-unknown")}
            {bar(split,stop,"lt-after")}
            {r.higher&&bar(Math.max(begin,clamp(diff(r.higher,from)*100/span)),stop,"lt-high")}
            {events.map((e,i)=><span className="lt-mark" key={i} title={fmt(e.date)+" "+e.text} style={{left:"clamp(4px, "+(e.type==="price"&&e.date.length===7?diff(e.date,from)*100/span:pos(e.date))+"%, 100% - 4px)",top:events.some((x,j)=>j!==i&&Math.abs(pos(x.date)-pos(e.date))<6)?(i%2? "68%":"32%"):"50%"}}>{dot(e)}</span>)}
            {draw&&<span className={"lt-proposal lt-"+plan.type}>
              <span className="lt-dash" style={mnp?{left:mark+"%",right:0}:{left:Math.min(mark,Math.max(0,mark-100*3/span))+"%",right:(100-mark)+"%"}}/>
              {point>=0&&<b style={{left:"clamp(5px, "+mark+"%, 100% - 5px)"}}>{mnp?"→":"×"}</b>}
            </span>}
            {r.returned&&<small>精算額は試算外</small>}
          </span>
          {draw&&<span className={"lt-plan-label lt-"+plan.type}>{fmt(plan.date)}　{plan.text}{plan.date.slice(0,7)<today.slice(0,7)?" · 要確認":""}</span>}
        </button>
        {focus===r.id&&<div className="lt-detail">{r.age&&<strong>{r.age.label}</strong>}{r.list.map((e,i)=><div key={i}>{dot(e)}<time>{fmt(e.date)}</time><span>{e.text}</span></div>)}<button onClick={()=>open(r.id)}>契約の詳細 ›</button></div>}
      </React.Fragment>
    })}
    </div></div>
    <h3>期間内の予定・履歴</h3>
    {agenda.map((e,i)=><button className="lt-due" key={i} onClick={()=>e.target||e.type==="cancel"?editPlan?.():open(e.r.id)}>{dot(e)}<time>{fmt(e.date)}</time><span>{e.text}<small>{e.r.title}{e.unassigned?" · 転出元未定":""}{e.type==="mnp"||e.type==="cancel"?" · 計画":""}</small></span>›</button>)}
    {!agenda.length&&<small>この期間に登録された予定はありません</small>}
    <small>180日は契約開始からの日数です。povoの停止予告とは別です。</small>
  </div>
}
