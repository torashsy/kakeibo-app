import {test,expect} from "vitest";
import {mobileScenario,mobileDefaults,mobileBase,mobileCsv} from "./mobile-scenario";
import {timelineRow} from "./line-timeline";
const today="2026-12-31";
const ipad={id:"pad",kind:"device",name:"iPad",status:"active",startDate:"2026-03-04",monthlyAmount:160,monthlyAmountLater:2420,installments:48,verification:{earlyReturnOptionFrom:"2027-03-01",benefitBFrom:"2028-03-01",higherPaymentFrom:"2028-04",finalBillingMonth:"2030-03"}};
const lines=[{kind:"line",carrier:"povo",phone:"0000",name:"povo",povoWatch:{kind:"estimate",date:"2027-02-10"},startDate:"2026-12-01"},
 {kind:"line",carrier:"楽天モバイル",monthlyAmount:1078,startDate:"2026-04-30"},ipad];
test("timeline separates actual dates, review and return windows",()=>{
 const r=timelineRow(ipad,today);
 expect(r.list.map(e=>e.date)).toEqual(["2026-03-04","2027-03-01","2028-03-01","2028-04","2030-03"]);
 const p=timelineRow(lines[0],today);
 expect(p.list.map(e=>e.type)).toEqual(["plan","check","days"]);
 expect(p.list[2].date).toBe("2027-05-30");
 expect(p.list[1].text).not.toContain("停止予告");
});
test("36 months, overlapping lines, fees once, keep vs return",()=>{
 const base=mobileBase(lines),p=mobileDefaults(base,"2027-01");
 const a=mobileScenario(base,p),b=mobileScenario(base,{...p,returnPhone:false});
 expect(a).toHaveLength(36);
 expect(a[0].lines).toBe(2);expect(a[1].lines).toBe(1);
 expect(a[0].once).toBe(1078);
 expect(a[14].devices).toBe(1159);expect(a[15].devices).toBe(3419);
 expect(a[24].once).toBe(3300);expect(a[25].once).toBe(0);
 expect(b[35].cumulative-a[35].cumulative).toBe(6367*12-3300);
 expect(mobileCsv(a).split("\n")).toHaveLength(37);
 expect(mobileScenario(base,{...p,buy:""})[35].delta).toBe(0);
});
test("recorded final billing month overrides inferred date",()=>{
 const base=mobileBase([{...ipad,installments:36,startDate:"2024-03-31",verification:{finalBillingMonth:"2027-04"}}]);
 const a=mobileScenario(base,mobileDefaults(base,"2027-01"));
 expect(a[3].devices).toBe(2420);expect(a[4].devices).toBe(0)
});
test("180 days remains visible independent of the chart window",()=>{
 const c=lines[0];
 expect(timelineRow(c,"2027-05-29").age.label).toBe("180日まであと1日");
 expect(timelineRow(c,"2027-05-30").age.label).toBe("本日180日");
 expect(timelineRow(c,"2027-05-31").age.key).toBe("passed");
 expect(timelineRow({...c,startDate:undefined},today).age.key).toBe("unknown");
 expect(timelineRow(ipad,today).age).toBeNull();
});
