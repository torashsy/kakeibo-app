import {addMonth,balancesAsOf,cycleStartDate,cycleYm,debtValueTotal,isBankHoliday} from "./utils";

const day=(date,n)=>new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10);
const sum=rows=>rows.reduce((s,r)=>s+r.amount,0);
function payday(month){
  let date=month+"-24";
  while(isBankHoliday(date))date=day(date,-1);
  return date;
}
export function payoffModel({entries,debt,cutoff,today,forecasts,feed,other=false,invest=true,quote=null}){
  const end="2027-03-31",first=cycleYm(today,cutoff),last=cycleYm(end,cutoff);
  if(today>end||today<"2026-12-30")return null;
  const accounts=Object.entries(balancesAsOf(entries,first)).map(([name,row])=>({name,...row}));
  if(!accounts.length)return null;
  const start=sum(accounts),events=[],remaining=[];
  function add(date,label,amount,kind){
    if(amount && date>today && date<=end)events.push({date,label,amount,kind});
  }
  // Only installments after March. Fiscal carry and its monthly detail must never be added together.
  for(const [card,cells] of Object.entries(debt||{})){
    const annual=debtValueTotal(cells["FY:2027"]);
    const detail=Object.entries(cells).filter(([key])=>key>="2027-04"&&key<="2028-03"&&/^\d{4}-\d{2}$/.test(key)).reduce((a,[,v])=>a+debtValueTotal(v),0);
    const amount=Math.max(annual,detail);
    if(amount>0)remaining.push({card,amount});
  }
  if(!remaining.length)return null;
  const slips=Object.values(feed?.paySlips||{});
  let after=0;
  for(let mo=first;mo<=last;mo=addMonth(mo,1)){
    const f=forecasts[mo];
    if(!f)return null;
    const begin=cycleStartDate(mo,cutoff);
    const reserve=begin>today?begin:day(today,1);
    const salaryDate=payday(mo);
    const salary=slips.find(s=>s.date.startsWith(mo)&&!(/賞与|bonus/i.test(s.kind)));
    if(!f.salaryRecorded||salary?.date>today)add(salary?.date||salaryDate,salary?"給与":"給与見込み",salary?.net??f.salaryIncome,"salary");
    if(other&&!f.otherRecorded)add(mo+"-"+new Date(Date.UTC(+mo.slice(0,4),+mo.slice(5),0)).getUTCDate(),"その他入金",f.otherIncome,"other");
    if(invest&&!f.investRecorded)add(salaryDate,"投資振替",f.invest,"invest");
    for(const b of f.pendingBills){
      if(b.date>end)after+=b.amount;
      add(b.date,b.label,-b.amount,"bill");
    }
    for(const part of f.fixed?.outstanding||[]){
      if(part.due>end)after+=part.amount;
      add(part.due||reserve,"固定費残り",-part.amount,"fixed");
    }
    // Treat undated budget as reserved up front, including the last partial cycle.
    add(reserve,"変動費などの予算残",-f.budgetRemainder,"budget");
  }
  const estimate=sum(remaining);
  add(end,"繰上返済",-(quote??estimate),"payoff");
  events.sort((a,b)=>a.date.localeCompare(b.date));
  let balance=start;
  const dates=[...new Set(events.map(e=>e.date))];
  const days=dates.map(date=>{
    const rows=events.filter(e=>e.date===date);
    balance+=sum(rows);
    return {date,rows,amount:balance};
  });
  const months=[];
  for(let mo=today.slice(0,7);mo<="2027-03";mo=addMonth(mo,1)){
    const rows=events.filter(e=>e.date.startsWith(mo));
    if(!rows.length)continue;
    months.push({mo,rows,amount:days.filter(d=>d.date.startsWith(mo)).at(-1).amount});
  }
  const minimum=days.reduce((a,b)=>b.amount<a.amount?b:a,{date:today,amount:start});
  const totals=Object.fromEntries(["salary","other","invest","bill","fixed","budget","payoff"].map(k=>[k,sum(events.filter(e=>e.kind===k))]));
  return {accounts,start,remaining,estimate,months,minimum,totals,balance,after};
}
