import React,{useState} from "react";
import {addMonth} from "../utils";
import {timelineData} from "../line-timeline";
import "./line-timeline.css";

const keys={days:"180日",check:"確認",plan:"プラン",return:"返却開始",price:"料金",end:"終了"};
const diff=(a,b)=>12*(+a.slice(0,4)- +b.slice(0,4))+(+a.slice(5,7)- +b.slice(5,7));
const fmt=d=>d?.replaceAll("-","/");
export function LineTimeline({contracts,today,open}) {
  const all=timelineData(contracts,today);
  const [filter,show]=useState("all");
  const counts=k=>all.filter(r=>r.age?.key===k).length;
  const rows=all.filter(r=>filter==="all"||r.age?.key===filter);
  const [span,zoom]=useState(12),[offset,move]=useState(0),[focus,select]=useState("");
  const anchor=today.slice(0,7);
  const from=addMonth(anchor,offset),to=addMonth(from,span-1);
  const pos=d=>100*(diff(d,from)+(d.length===10?(Number(d.slice(8))-1)/new Date(+d.slice(0,4),+d.slice(5,7),0).getDate():0.5))/span;
  const clamp=p=>Math.max(0,Math.min(100,p));
  const agenda=rows.flatMap(r=>r.list.map(e=>({...e,r}))).filter(e=>e.date.slice(0,7)>=from&&e.date.slice(0,7)<=to).sort((a,b)=>a.date.localeCompare(b.date));
  const dot=e=><i className={"lt-"+e.type} aria-hidden="true"/>;
  return <div className="line-time">
    <div className="lt-tools"><button aria-label="前の期間" onClick={()=>move(offset-span)}>‹</button>
      <button aria-label="今月から表示" onClick={()=>move(0)}>{fmt(from)} – {fmt(to)}</button>
      <button aria-label="次の期間" onClick={()=>move(offset+span)}>›</button>
    </div>
    <div className="lt-tools">{[6,12,36].map(n=><button key={n} aria-pressed={span===n} onClick={()=>zoom(n)}>{n}か月</button>)}<button onClick={()=>move(0)}>今月</button></div>
    <div className="lt-status" role="group" aria-label="今日時点の契約期間">
      {[["all","すべて"],["passed","180日経過"],["waiting","180日未満"]].map(([k,title])=><button key={k} aria-pressed={filter===k} onClick={()=>show(k)}>{title}{k!=="all"&&<b> {counts(k)}</b>}</button>)}
    </div>
    <div className="lt-key">{Object.entries(keys).map(([type,name])=><span key={type}>{dot({type})}{name}</span>)}</div>
    <div className="lt-head"><span>契約 / 月額</span><div>{Array.from({length:6},(_,i)=>addMonth(from,i*span/6)).map(d=><span key={d}>{span===36?d.slice(2).replace("-","/"):+d.slice(5)+"月"}</span>)}</div></div>
    {rows.map(r=>{
      const begin=r.start?clamp(pos(r.start)):0;
      const stop=r.returned?0:r.end?clamp((diff(r.end,from)+1)*100/span):100;
      const todayPos=pos(today);
      const events=r.list.filter(e=>pos(e.date)>=0&&pos(e.date)<100);
      return <React.Fragment key={r.id}>
        <button className="lt-line" aria-expanded={focus===r.id} onClick={()=>select(focus===r.id?"":r.id)}>
          <span>{r.title}<small>{r.tag||r.fee} {r.tag&&!r.returned?"· "+r.fee:""}</small></span>
          <span className="lt-track">
            {r.age&&<span className={"lt-age "+r.age.key}>{r.age.label}</span>}
            {stop>begin&&<span className="lt-bar" style={{left:begin+"%",width:stop-begin+"%"}}/>}
            {r.higher&&pos(r.higher)<stop&&<span className="lt-bar lt-high" style={{left:clamp(diff(r.higher,from)*100/span)+"%",right:(100-stop)+"%"}}/>}
            {todayPos>=0&&todayPos<=100&&<span className="lt-now" style={{left:todayPos+"%"}}/>}
            {events.map((e,i)=><span className="lt-mark" key={i} title={fmt(e.date)+" "+e.text} style={{left:pos(e.date)+"%",top:events.some((x,j)=>j!==i&&Math.abs(pos(x.date)-pos(e.date))<6)?(i%2? "68%":"32%"):"50%"}}>{dot(e)}</span>)}
            {r.returned&&<small>精算額は試算外</small>}
          </span>
          {events.length>0&&<span className="lt-captions">{events.map((e,i)=><span key={i}>{dot(e)}{e.date.slice(2).replaceAll("-","/")} {e.text.replace("Perplexity Pro for SoftBank","Perplexity").replace("契約から180日","180日").replace("povo ","")}</span>)}</span>}
        </button>
        {focus===r.id&&<div className="lt-detail">{r.list.map((e,i)=><div key={i}>{dot(e)}<time>{fmt(e.date)}</time><span>{e.text}</span></div>)}<button onClick={()=>open(r.id)}>契約の詳細 ›</button></div>}
      </React.Fragment>
    })}
    <h3>期間内の予定・履歴</h3>
    {agenda.map((e,i)=><button className="lt-due" key={i} onClick={()=>open(e.r.id)}>{dot(e)}<time>{fmt(e.date)}</time><span>{e.text}<small>{e.r.title}</small></span>›</button>)}
    {!agenda.length&&<small>この期間に登録された予定はありません</small>}
    <small>180日は契約日からの目安。povoの停止予告とは別です。</small>
  </div>
}
