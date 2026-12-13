import {describe,it,expect} from 'vitest';
import {summarizePayrollTax} from './payroll-tax';
const slip=(extra={})=>({date:'2026-12-24',kind:'給与',gross:350000,net:290000,deductions:60000,earnings:{基本給:350000},withholdings:{所得税:10000,健康保険:20000,厚生年金保険:30000},...extra});
const run=(slips,report={},today='2026-12-31')=>summarizePayrollTax(slips,'2026',report,today);
describe('年間給与と年末調整',()=>{
 it('銀行入金・予定・別年・不正な額を混ぜず支給日で集計',()=>{
   const r=run({a:slip(),b:slip({date:'2027-01-24'}),c:slip({date:'2026-12-31'}),bad:slip({gross:null})},{},'2026-12-24');
   expect(r.rows).toHaveLength(1);expect(r.totals.gross).toBe(350000);expect(r.settlement).toBeNull();expect(r.complete).toBe(false);
 });
 it('同日の賞与を残し、通勤手当から課税支給や所得を推定しない',()=>{
   const r=run({a:slip({earnings:{基本給:300000,通勤手当:50000}}),b:slip({kind:'賞与'})});
   expect(r.rows).toHaveLength(2);expect(r.taxablePay).toBeNull();expect(r.comparison.payment.difference).toBeNull();
 });
 it('負の控除として記載された還付を再加算せず、所得税の精算を表示',()=>{
   const s=slip({net:310000,deductions:40000,withholdings:{所得税:10000,社会保険:50000,年末調整:-20000}}),original=JSON.stringify(s),r=run({s});
   expect(r.settlement.refund).toBe(20000);expect(r.netIncomeTax).toBe(-10000);expect(r.totals.net).toBe(310000);expect(JSON.stringify(s)).toBe(original);
 });
 it('支給欄の還付と追加徴収を区別し、社保調整や支給額調整を年調にしない',()=>{
   const r=run({a:slip({earnings:{基本給:350000,所得税還付:12000,支給額調整:5000},withholdings:{所得税:10000,社保調整:3000,年調追徴:2000}})});
   expect(r.settlement.refund).toBe(12000);expect(r.settlement.additional).toBe(2000);expect(r.totals.socialInsurance).toBe(3000);
 });
 it('前年分と1月の年調は対象年確認まで保留',()=>{
   const r=run({a:slip({date:'2026-01-24',withholdings:{年末調整:-1000}}),b:slip({withholdings:{前年年調還付:-2000}})});
   expect(r.settlement).toBeNull();expect(r.ambiguous).toHaveLength(2);
 });
 it('翌年1月の精算は明記された税年へ紐付け、給与自体は支給年のまま',()=>{
   const slips={a:slip(),b:slip({date:'2027-01-24',adjustmentTaxYear:2026,withholdings:{所得税:10000,年末調整:-20000}})};
   const r=run(slips,{},'2027-01-25');expect(r.totals.gross).toBe(350000);expect(r.settlement.refund).toBe(20000);
   const next=summarizePayrollTax(slips,'2027',{},'2027-01-25');expect(next.totals.gross).toBe(350000);expect(next.settlement).toBeNull();
 });
 it('確認済み精算0円と未確認を区別し、同じ精算資料を二重加算しない',()=>{
   const r=run({a:slip({withholdings:{年末調整:-1000}})},{yearEndAdjustment:{confirmed:true,refund:1000,additional:0,evidence:'明細'}});
   expect(r.settlement.refund).toBe(1000);expect(run({a:slip()},{yearEndAdjustment:{confirmed:true,refund:0,additional:0,evidence:'明細'}}).settlement.refund).toBe(0);
 });
 it('源泉票の未知の値を0にしない。通年同範囲の確認がある時だけ差を出す',()=>{
   const certificate={source:'源泉徴収票',checkedAt:'2027-01-10',payment:350000,incomeTax:10000,socialInsurance:50000};
   expect(run({a:slip()},{certificate}).comparison.incomeTax.difference).toBeNull();
   const r=run({a:slip({taxablePay:350000})},{certificate,payrollComplete:true});
   expect(r.comparison.payment.difference).toBe(0);expect(r.comparison.incomeTax.difference).toBe(0);
   expect(run({a:slip()},{certificate:{...certificate,incomeTax:null},payrollComplete:true}).comparison.incomeTax.official).toBeNull();
 });
});
