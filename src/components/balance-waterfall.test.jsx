import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {test,expect} from "vitest";
import {balanceSteps,BalanceWaterfall} from "./balance-waterfall";

const rows=(...values)=>values.map((amount,i)=>({date:"2027-01-0"+(i+1),amount,rows:i?[{change:amount-values[i-1]}]:[]}));
test.each([[500,0,-100,200],[-150,-300,-50,0],[0,0,0,0],[500,720,410,100]])("balance movements and final total from %s",(a,b,c,d)=>{
 const points=rows(a,b,c,d);
 const steps=balanceSteps(points);
 expect(steps.map(s=>s.to-s.from)).toEqual([a,b-a,c-b,d-c,d]);
 expect(renderToStaticMarkup(<BalanceWaterfall compact points={points}/>)).not.toMatch(/NaN|Infinity/);
});
test("same day uses net change and labels the interim low",()=>{
 const points=rows(500,200,300);
 points[1].rows=[{change:100},{change:-400}];
 const s=renderToStaticMarkup(<BalanceWaterfall compact points={points}/>);
 expect(s).toContain("差引");
 expect(s).toContain("-¥300");
 expect(s).toContain("最低残高");
 expect(s).toContain("+¥100");
});
test("no fabricated forecast without activity",()=>{
 expect(renderToStaticMarkup(<BalanceWaterfall points={rows(500)}/>)).toBe("");
});
