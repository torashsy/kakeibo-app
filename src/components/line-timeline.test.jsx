// @vitest-environment happy-dom
import React,{act} from "react";
import {createRoot} from "react-dom/client";
import {test,expect} from "vitest";
import {LineTimeline} from "./line-timeline";

test("calendar splits at day 180 and can swipe through earlier and later periods",async()=>{
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const container=document.body.appendChild(document.createElement("div"));
  const root=createRoot(container);
  const contracts=["2026-04-01","2026-12-01"].map((startDate,i)=>({name:"test",kind:"line",startDate,id:String(i)}));
  try {
    await act(async()=>root.render(<LineTimeline contracts={contracts} today="2026-12-31"/>));
    const [past,future]=container.querySelectorAll(".lt-line");
    expect(past.textContent).toContain("✓ 180日経過");
    expect(past.querySelector(".lt-before")).toBeNull();
    expect(past.querySelector(".lt-after")).toBeTruthy();
    expect(future.querySelector(".lt-before")).toBeTruthy();
    expect(future.querySelector(".lt-after")).toBeTruthy();
    expect(future.textContent).toContain("あと150日");
    const swipe=async(dx,dy)=>act(async()=>{
      for(const type of ["touchstart","touchmove","touchend"]){
        const e=new Event(type,{bubbles:true,cancelable:true});
        const pt={identifier:1,clientX:type==="touchstart"?160:160+dx,clientY:type==="touchstart"?100:100+dy};
        Object.assign(e,{touches:type==="touchend"?[]:[pt],changedTouches:[pt]});
        future.dispatchEvent(e);
      }
    });
    await swipe(5,80);
    expect(container.textContent).toContain("2026/10");
    await swipe(90,4);
    expect(container.textContent).toContain("2026/08");
    expect(past.querySelector(".lt-before")).toBeTruthy();
    await swipe(-90,4);
    expect(container.textContent).toContain("2026/10");
    expect(container.querySelectorAll(".lt-now")).toHaveLength(1);
    expect(container.querySelector(".lt-detail")).toBeNull();
  } finally {await act(async()=>root.unmount());container.remove()}
});

test("planned moves overlay the contract without changing the actual line",async()=>{
  globalThis.IS_REACT_ACT_ENVIRONMENT=true;
  const container=document.body.appendChild(document.createElement("div"));
  const root=createRoot(container);
  const contracts=[{id:"a",kind:"line",carrier:"LINEMO",startDate:"2026-01-01",phone:"1234"}];
  const simulation={base:{lines:[{id:"a",type:"main"}]},params:{jal:"2027-01"}};
  try{
    await act(async()=>root.render(<LineTimeline contracts={contracts} today="2026-12-31" simulation={simulation}/>));
    expect(container.querySelector(".lt-plan-label").textContent).toContain("JAL ahamo");
    await act(async()=>container.querySelector(".lt-plan-tools button").click());
    expect(container.querySelector(".lt-proposal")).toBeNull();
    expect(container.querySelector(".lt-bar")).toBeTruthy();
  }finally{await act(async()=>root.unmount());container.remove()}
});
