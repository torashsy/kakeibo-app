// @vitest-environment happy-dom
import React,{act} from "react";
import {createRoot} from "react-dom/client";
import {test,expect} from "vitest";
import {paySeries,installmentSeries,MonthlyPlot} from "./comparison-plots";

test("payslips by month separate salary and bonuses without filling gaps",()=>{
 const data=paySeries([{date:"2026-06-10",kind:"賞与",net:55},{date:"2026-06-24",kind:"給与",net:44},{date:"2025-06-10",kind:"給与",net:100}],"2026");
 expect(data[5].values).toEqual([44,55]);
 expect(data[4].values).toBeNull();
});
test("registered installments cross year, avoid duplicate cards and retain explicit zero",()=>{
 const data=installmentSeries({A:{"2026-12":0,"2027-01":{items:[{amount:80}]}},B:{"2027-01":5}},[{name:"A"},{name:"B"},{name:"A"}],"2026-12");
 expect(data.map(d=>d.values)).toEqual([[0],[85],null,null,null,null]);
});
test("plot selection updates amounts and unknown months are disabled",async()=>{
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 const div=document.createElement("div"),root=createRoot(div);
 try{
  await act(async()=>root.render(<MonthlyPlot title="年度" data={installmentSeries({A:{"2027-01":300,"2027-03":100}},[{name:"A"}],"2027-01")} labels={["登録額"]} tones={["red"]}/>));
  const buttons=div.querySelectorAll("button");
  expect(buttons[1].disabled).toBe(true);
  expect(div.querySelector("b").textContent).toBe("¥100");
  await act(async()=>buttons[0].click());
  expect(div.querySelector("b").textContent).toBe("¥300");
 }finally{await act(async()=>root.unmount())}
});
