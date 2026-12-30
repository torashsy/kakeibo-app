export function povoStatus(c: {kind:string;name:string;status:string;povoWatch?:unknown}, today:string) {
  if(c.kind!=="line" || c.status==="ended" || !/povo/i.test(c.name)) return null;
  const w=(c.povoWatch??{}) as Record<string,unknown>;
  const date=typeof w.date==="string" && /^\d{4}-\d\d-\d\d$/.test(w.date) && Number.isFinite(Date.parse(w.date)) ? w.date : "";
  const days=Math.round((Date.parse(date)-Date.parse(today))/86400000);
  const official=w.kind==="notice";
  const detail=typeof w.detail==="string"?w.detail:"最新の購入履歴を確認中";
  if(!date || days<0) return {label:"期限要確認",date:"",detail};
  return {label:official?"停止予告":"確認目安",date,detail:(days===0?"本日":"あと"+days+"日")+" · "+detail};
}
