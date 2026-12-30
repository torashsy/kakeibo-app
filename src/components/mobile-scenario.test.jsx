import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {test,expect} from "vitest";
import {LineTimeline} from "./line-timeline";
import {MobileScenario} from "./mobile-scenario";

test("calendar and simulation use distinct dates and hide phone prefixes",()=>{
 const contracts=[{kind:"line",id:"x",name:"povo",carrier:"povo",phone:"09000001234",startDate:"2026-12-01",status:"active"}];
 const a=renderToStaticMarkup(<LineTimeline contracts={contracts} today="2026-12-31"/>);
 expect(a).toContain("180日");expect(a).toContain("2029/12");expect(a).not.toContain("0900000");
 const b=renderToStaticMarkup(<MobileScenario contracts={contracts} start="2027-01"/>);
 expect(b).toContain("転出元未定");expect(b).not.toContain("0900000");
});
