import {test,expect} from "vitest";
import {payoffModel} from "./payoff";
function fixture(){
  const months=["2026-12","2027-01","2027-02","2027-03"];
  const forecasts=Object.fromEntries(months.map(m=>[m,{salaryIncome:100,otherIncome:10,invest:-20,pendingBills:[],fixed:{outstanding:[]},budgetRemainder:5}]));
  forecasts["2026-12"].pendingBills.push({label:"A",date:"2027-01-12",amount:60});
  forecasts["2027-03"].fixed.outstanding.push({due:"2027-04-12",amount:40});
  return {today:"2026-12-31",cutoff:10,entries:[{cat:"account",item:"残高",ym:"2026-12",account:"bank",amount:500}],forecasts,debt:{A:{"2026-12":55,"FY:2027":300,"2027-04":30}}};
}
test("a card payment includes its installment, April stays outside March",()=>{
 const r=payoffModel(fixture());
 expect(r.estimate).toBe(300);
 expect(r.totals.bill).toBe(-60);
 expect(r.after).toBe(40);
 expect(r.balance).toBe(360);
 expect(r.months.flatMap(m=>m.rows).filter(e=>e.kind==="salary").map(e=>e.date)).toEqual(["2027-01-22","2027-02-24","2027-03-24"]);
});
test("alternative inputs do not edit the original forecast",()=>{
 const opts=fixture(),before=JSON.stringify(opts);
 expect(payoffModel({...opts,invest:false,other:true,quote:250}).balance).toBe(500);
 expect(JSON.stringify(opts)).toBe(before);
 expect(payoffModel({...opts,entries:[]})).toBeNull();
});
