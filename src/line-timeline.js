import {contractMilestones} from "./contracts";
import {addMonth,yen} from "./utils";
import {povoStatus} from "./povo";

const short = s => String(s||"").slice(-4);
export function age180(date,today){
  const days=Math.round((Date.parse(today)-Date.parse(date))/86400000);
  if(!Number.isFinite(days)) return {key:"unknown",label:"開始日未確認"};
  if(days<0) return {key:"waiting",label:"180日まであと"+(-days)+"日"};
  return {key:"passed",label:days===0?"本日180日":"✓ 180日経過 · 契約"+(days+180)+"日"};
}

export function timelineRow(c,today) {
  const v=c.verification||{}, list=[];
  const device=c.kind==="device";
  const add=(date,type,text)=>{
    if(typeof date==="string"&&/^\d{4}-\d\d(-\d\d)?$/.test(date)) list.push({date,type,text});
  };
  const start=c.startDate;
  const history=(Array.isArray(c.history)?c.history:[]).filter(h=>h.startDate&&h.startDate<start).sort((a,b)=>a.startDate.localeCompare(b.startDate));
  for(const h of history) add(h.startDate,"plan",[h.carrier,h.plan].filter(Boolean).join(" "));
  add(start,"plan",device?"購入":(history.length?"変更 · ":"開始 · ")+(c.plan||c.carrier||"契約"));
  const pv=povoStatus(c,today);
  let end=c.endDate||v.benefitExpectedEnd||v.finalBillingMonth;
  const higher=v.higherPaymentFrom||v.reinstallmentFrom;
  const returned=device&&c.status==="review"&&!!v.reinstallmentFrom;
  if(device){
    add(v.earlyReturnOptionFrom,"return","早期返却 受付開始");
    add(v.benefitBFrom,"return","特典B 返却受付開始");
    if(!returned){
      if(higher&&c.monthlyAmountLater!=null) add(higher,"price",yen(c.monthlyAmount)+" → "+yen(c.monthlyAmountLater));
      add(v.finalBillingMonth,"end","最終請求");
    } else end=null;
  } else {
    add(contractMilestones(c).day180,"days","契約から180日");
    if(pv?.date) add(pv.date,"check","povo "+pv.label);
    add(v.benefitExpectedEnd,"end","優待終了予定");
    if(v.discountFrom&&v.discountMonths&&v.monthlyDiscount) add(addMonth(v.discountFrom.slice(0,7),Number(v.discountMonths)),"price","割引終了見込み · +"+yen(v.monthlyDiscount));
    if(c.rewardStatus!=="received") add(c.rewardDate,"check","ポイント付与予定");
  }
  for(const x of Array.isArray(c.optionChanges)?c.optionChanges:[]) add(x.effectiveOn,"plan",x.name+(x.status==="cancellation_requested"?" 解除予定":" 変更予定"));
  add(c.endDate,"end","契約終了");
  list.sort((a,b)=>a.date.localeCompare(b.date));
  const fee=c.monthlyAmount==null?"金額未登録":yen(Number(c.monthlyAmount)+Number(c.optionAmount||0));
  return {id:c.id,device,age:device?null:age180(contractMilestones(c).day180,today),title:device?c.name:(c.carrier||c.name)+" "+short(c.phone),
    start,end,higher:returned?null:higher,returned,list,fee,tag:returned?"返却精算 要確認":pv&&!pv.date?"期限要確認":c.status==="review"?"要確認":""};
}
export function timelineData(contracts,today){
  const rows=contracts.filter(c=>c.status!=="ended").map(c=>timelineRow(c,today));
  return rows.sort((a,b)=>Number(b.device)-Number(a.device)||a.title.localeCompare(b.title,"ja"));
}
