// Calendar-year payroll facts. No estimated tax return or deduction thresholds.
export const TAX_SOURCES = [
  {label:'年末調整の精算',url:'https://www.nta.go.jp/taxes/shiraberu/taxanswer/gensen/2675.htm'},
  {label:'年末調整の申告書',url:'https://www.nta.go.jp/users/gensen/nencho/index/kyuyosyotokusya.htm'},
];
const amount = v => typeof v === 'number' && Number.isSafeInteger(v);
const norm = s => String(s).normalize('NFKC').replace(/[\s　]/g,'');
const adjustment = /年末調整|年調|所得税還付|所得税追徴|過不足税額/;
const social = /健康保険|厚生年金|雇用保険|介護保険|子育て支援|社会保険|社保調整/;
export function summarizePayrollTax(slips, year, report={}, today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo'}).format(new Date())) {
  const paid=Object.values(slips||{}).filter(s=>/^\d{4}-\d{2}-\d{2}$/.test(s?.date||'')&&s.date<=today&&['gross','net','deductions'].every(k=>amount(s[k])));
  const rows=paid.filter(s=>s.date.startsWith(year+'-'));
  const totals={gross:0,net:0,deductions:0,incomeTax:0,socialInsurance:0,residentTax:0,other:0};
  const groups={incomeTax:[],socialInsurance:[],residentTax:[],other:[]}, adjustments=[], ambiguous=[];
  for(const s of paid){
    const inYear=s.date.startsWith(year+'-');
    if(inYear)for(const k of ['gross','net','deductions'])totals[k]+=s[k];
    for(const [side,items] of [['earnings',s.earnings],['withholdings',s.withholdings]])for(const [label,value] of Object.entries(items||{})){
      if(!amount(value))continue;
      const name=norm(label),item={date:s.date,kind:s.kind,label,amount:value};
      if(adjustment.test(name)){
        // Prior-year adjustments and January settlements need an explicit tax year.
        const explicit=s.adjustmentTaxYear;
        if(explicit){if(String(explicit)===String(year))adjustments.push({...item,cash:side==='withholdings'?-value:value});}
        else if(inYear){if(/前年|過年/.test(name)||s.date.slice(5,7)==='01')ambiguous.push(item);else adjustments.push({...item,cash:side==='withholdings'?-value:value});}
      }else if(inYear&&side==='withholdings'){
        const key=/所得税|源泉税/.test(name)?'incomeTax':/住民税|市民税|県民税|都民税/.test(name)?'residentTax':social.test(name)?'socialInsurance':'other';
        totals[key]+=value;groups[key].push(item);
      }
    }
  }
  let settlement=adjustments.length?{refund:adjustments.reduce((n,r)=>n+Math.max(0,r.cash),0),additional:adjustments.reduce((n,r)=>n+Math.max(0,-r.cash),0),source:'給与明細'}:null;
  const supplied=report.yearEndAdjustment;
  if(supplied?.confirmed===true&&amount(supplied.refund)&&supplied.refund>=0&&amount(supplied.additional)&&supplied.additional>=0&&supplied.evidence){
    settlement={refund:supplied.refund,additional:supplied.additional,source:supplied.evidence};
  }
  const certificate=report.certificate?.checkedAt&&report.certificate?.source?report.certificate:null;
  const taxableComplete=rows.length>0&&rows.every(s=>amount(s.taxablePay));
  const taxablePay=taxableComplete?rows.reduce((n,s)=>n+s.taxablePay,0):null;
  const netIncomeTax=totals.incomeTax-(settlement?.refund||0)+(settlement?.additional||0);
  const compare=(field,ledger)=>{
    const official=certificate?.[field];
    return {official:amount(official)?official:null,ledger,difference:report.payrollComplete===true&&amount(official)&&amount(ledger)?ledger-official:null};
  };
  const comparison={payment:compare('payment',taxablePay),incomeTax:compare('incomeTax',netIncomeTax),socialInsurance:compare('socialInsurance',totals.socialInsurance)};
  const salaryMonths=[...new Set(rows.filter(s=>s.kind==='給与').map(s=>s.date.slice(5,7)))].sort();
  return {year,rows,totals,groups,adjustments,ambiguous,settlement,netIncomeTax,taxablePay,certificate,comparison,salaryMonths,complete:report.payrollComplete===true,
    firstDate:rows.map(s=>s.date).sort()[0],lastDate:rows.map(s=>s.date).sort().at(-1)};
}
