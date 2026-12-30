import { addMonth } from "./utils";

const num = x => Math.max(0, Math.round(Number(x) || 0));
const cost = c => num(c.monthlyAmount) + num(c.optionAmount);
export function mobileBase(contracts) {
  const lines = contracts.filter(c => c.kind === "line" && c.status !== "ended");
  const devices = contracts.filter(c => c.kind === "device" && c.status === "active");
  const sb = lines.find(c => c.carrier === "ソフトバンク" && /データ通信専用3GB/.test(c.plan));
  const main = lines.filter(c => c.carrier === "LINEMO").sort((a,b)=>cost(b)-cost(a))[0];
  const rakuten = lines.filter(c => c.carrier === "楽天モバイル" && !/株主/.test(c.plan));
  const povo = lines.filter(c => /povo/i.test(c.carrier));
  return {
    lines: lines.map(c=>({id:c.id,carrier:c.carrier,name:c.name || c.carrier, suffix:c.phone?.slice(-4), fee:cost(c),
      type:c===sb?"sb":c===main?"main":rakuten.includes(c)?"rakuten":povo.includes(c)?"povo":/株主/.test(c.plan)?"benefit":"other",
      end:c.verification?.benefitExpectedEnd?.slice(0,7),start:c.startDate?.slice(0,7), review:c.status==="review"})),
    devices:devices.filter(c=>c.startDate && c.installments).map(c=>({
      name:c.name || c.device, first:c.verification?.finalBillingMonth ? addMonth(c.verification.finalBillingMonth,1-c.installments) : addMonth(c.startDate.slice(0,7),1),
      term:c.installments, fee:num(c.monthlyAmount), later:num(c.monthlyAmountLater??c.monthlyAmount)
    }))
  };
}

export function mobileDefaults(base,start) {
  const first=type=>base.lines.find(c=>c.type===type);
  return {start, sb:first("sb")?start:"", lyp:508, jal:first("main")?start:"", ahamo:3135,
    buy:first("povo")?start:"", retire:addMonth(start,1), source:"",
    rakuten:1078, fee:0, early:1078, returnPhone:true, first:999, later:6367, returnFee:3300,
    povo:0, extra:0, renew:false};
}

function schedule(base,p) {
  const source=base.lines.find(c=>c.type==="povo" && (!p.source||c.suffix===p.source));
  const buy=source?p.buy:"";
  const old=base.lines.filter(c=>c.type==="rakuten");
  const retire=buy && p.retire && old.length ? (p.retire>buy?p.retire:addMonth(buy,1)):"";
  return {source,buy,old,retire};
}

// A fee stops in the first full month after cancellation. MNP only has month precision.
function lastDayBefore(ym) {
  const [year,month]=ym.split("-").map(Number);
  return addMonth(ym,-1)+"-"+new Date(year,month-1,0).getDate();
}

export function plannedMoves(contracts, saved) {
  if(!saved?.base?.lines || !saved.params) return [];
  const {base,params:p}=saved;
  const {buy,retire,source}=schedule(base,p);
  const current=mobileBase(contracts).lines;
  const moves=[];
  for(const line of base.lines) {
    const matches=current.filter(c=>(line.id ? line.id===c.id : line.suffix && c.suffix===line.suffix)
      && (c.type===line.type || (line.type==="main" && c.carrier==="LINEMO"))
      && (!line.suffix || line.suffix===c.suffix));
    if(matches.length!==1) continue;
    const id=matches[0].id;
    if(line.type==="main" && p.jal) moves.push({id,date:p.jal,target:"JAL ahamo"});
    if(line.type==="sb" && p.sb) moves.push({id,date:lastDayBefore(p.sb)});
    if(line===source && buy && p.source) moves.push({id,date:buy,target:"楽天モバイル"});
    if(line.type==="rakuten" && retire) moves.push({id,date:lastDayBefore(retire),conditional:true});
  }
  if(buy&&!p.source&&current.some(c=>c.type==="povo")) moves.push({date:buy,target:"楽天モバイル",unassigned:true});
  return moves.map(m=>({...m,type:m.target?"mnp":"cancel",text:m.target?"MNP → "+m.target:m.conditional?"解約 · 新回線開通後":"解約"}));
}

export function mobileScenario(base,p) {
  const active=(ym,date)=>!!date && ym>=date;
  const {source,buy,old,retire}=schedule(base,p);
  const months=Array.from({length:36},(_,i)=>addMonth(p.start,i));
  let cumulative=0, normal=0;
  return months.map(ym=>{
    const events=[];
    const bought=active(ym,buy);
    const reduced=active(ym,retire);
    const returned=bought && p.returnPhone && ym>=addMonth(buy,24);
    const service=[], hardware=[], fees=[];
    let reference=0;
    for(const line of base.lines){
      if(line.type==="benefit"&&!p.renew&&line.end){
        if(ym===line.end) events.push("株主優待 終了予定");
        if(ym>line.end) continue;
      }
      const label=[line.name,line.suffix].filter(Boolean).join(" · ");
      const price=line.type==="povo"?num(p.povo):line.fee;
      reference+=price;
      if(line.type==="sb"&&active(ym,p.sb)){
        if(ym===p.sb) events.push("SoftBank料金終了");
        if(num(p.lyp)) service.push({label:"LYPプレミアム",fee:num(p.lyp),option:true});
      } else if(line.type==="main"&&active(ym,p.jal)){
        if(ym===p.jal) events.push("LINEMO → JAL ahamo");
        service.push({label:"JAL ahamo · "+line.suffix,fee:num(p.ahamo)});
      } else if(line===source&&bought){
        if(ym===buy) events.push("povo → 楽天・iPhone 17購入");
        service.push({label:"楽天モバイル · "+(p.source||"転出元未定"),fee:num(p.rakuten)});
      } else if(line.type==="rakuten"&&reduced){
        if(ym===retire && line===old[0]) events.push("旧楽天 "+old.length+"回線の料金終了");
      } else service.push({label:line.type==="povo" && bought && !p.source?"povo":label,fee:price});
    }
    for(const d of base.devices){
      if(ym===addMonth(d.first,d.term-1)) events.push(d.name+" 最終請求");
      if(ym<d.first||ym>=addMonth(d.first,d.term)) continue;
      const fee=ym<addMonth(d.first,24)?d.fee:d.later;
      reference+=fee;
      hardware.push({label:d.name,fee});
      if(ym===addMonth(d.first,24)&&d.fee!==d.later) events.push(d.name+" 支払額変更");
    }
    if(bought&&!returned) hardware.push({label:"iPhone 17",fee:num(ym<addMonth(buy,24)?p.first:p.later)});
    if(buy&&ym===addMonth(buy,24)){
      events.push(returned?"iPhone 17 返却":"iPhone 17 後半払い");
      if(returned) fees.push({label:"返却手数料",fee:num(p.returnFee)});
    }
    if(buy&&ym===addMonth(buy,2)&&num(p.fee)) fees.push({label:"楽天 契約事務手数料",fee:num(p.fee)});
    if(retire&&ym===addMonth(retire,-1)){
      const n=old.filter(c=>c.start && ym<=addMonth(c.start,12)).length;
      if(n&&num(p.early)) fees.push({label:"楽天 解約費上限 × "+n,fee:n*num(p.early)});
    }
    if(ym===p.start&&num(p.extra))fees.push({label:"乗り換え調整額",fee:num(p.extra)});
    const sum=a=>a.reduce((s,c)=>s+c.fee,0);
    const total=sum(service)+sum(hardware)+sum(fees);
    cumulative+=total; normal+=reference;
    return {ym,total,reference,cumulative,normal,delta:cumulative-normal,service,hardware,fees,
      lines:service.filter(x=>!x.option).length,monthly:sum(service),devices:sum(hardware),once:sum(fees),events};
  });
}

export function mobileCsv(rows){
  return "\uFEFF"+["年月,回線数,通信・LYP,端末,一時費用,月額合計,現状維持,累計,累計差額,予定",
    ...rows.map(r=>[r.ym,r.lines,r.monthly,r.devices,r.once,r.total,r.reference,r.cumulative,r.delta,
      '"'+r.events.join(" / ").replaceAll('"','""')+'"'].join(","))].join("\r\n");
}
