import {it,expect} from "vitest";
import {povoStatus} from "./povo";
it("separates line history from a current stop notice",()=>{
 const c={name:"povo",kind:"line",status:"review",povoWatch:{kind:"notice",date:"2027-01-02"}};
 expect(povoStatus(c,"2026-12-30")?.detail).toContain("あと3日");
 expect(povoStatus(c,"2027-01-03")?.date).toBe("");
 expect(povoStatus({...c,status:"ended"},"2026-12-30")).toBeNull();
 expect(povoStatus({...c,povoWatch:{kind:"estimate",date:"2027-01-02"}},"2026-12-30")?.label).toBe("確認目安");
});
