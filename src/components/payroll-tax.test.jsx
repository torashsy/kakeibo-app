// @vitest-environment happy-dom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect} from 'vitest';
import {PayrollReport} from './payroll-report';
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
it('年末調整へその場で切替え、年度と明細更新を反映し月表示へ戻れる',async()=>{
 const host=document.createElement('div'),root=createRoot(host),row={date:'2026-12-10',kind:'賞与',gross:600000,net:500000,deductions:100000,earnings:{賞与:600000},withholdings:{所得税:20000,社会保険:80000}};
 try{
  await act(()=>root.render(<PayrollReport slips={{a:row}} ym="2026-12"/>));
  await act(()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='年間・年末調整').click());
  expect(host.querySelector('[aria-label="2026年の税金と年末調整"]')).not.toBeNull();expect(host.textContent).toContain('未確認');expect(host.textContent).toContain('未取得');expect(host.textContent).toContain('¥500,000');
  await act(()=>root.render(<PayrollReport slips={{a:row,b:{...row,date:'2026-12-11',kind:'給与'}}} ym="2026-12"/>));
  expect(host.textContent).toContain('¥1,000,000');
  await act(()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='給与').click());
  expect(host.querySelector('[aria-label="集計期間"]').value).toBe('2026-12');
 }finally{await act(()=>root.unmount());}
});
