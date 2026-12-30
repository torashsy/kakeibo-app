import {test,expect} from "vitest";
import {cashSteps} from "./cash-comparison";
test.each([[100,80,20,30],[50,120,-70,60],[0,0,0],[0,90,-90,0],[85,70,15,undefined,22],[100,-10,110]])("cash bridge reconciles %s to %s",(income,expense,net,actual,cash)=>{
 const parts=cashSteps(income,expense,net,actual,cash);
 expect(parts.at(-1).to).toBe(net);
 expect(parts.at(-2).to).toBe(net);
 expect(parts.slice(0,-1).reduce((v,s)=>v+s.value,0)).toBe(net);
 expect(parts.every(s=>Number.isFinite(s.from)&&Number.isFinite(s.to))).toBe(true);
});
test("isolates outstanding spending and avoids adding it twice",()=>{
 expect(cashSteps(100,80,20,30).map(s=>s.value)).toEqual([100,-30,-50,20]);
 expect(cashSteps(100,80,20,undefined,15).map(s=>s.value)).toEqual([100,-65,-15,20]);
});
