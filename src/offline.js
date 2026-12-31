import { isUnmodifiedFinanceEntry } from "./finance";
// IndexedDB is separate from the public app shell. Only a matching session may use a snapshot.
async function access(mode, action) {
  const db = await new Promise((ok, fail) => {
    const req = indexedDB.open("yield-finance",1);
    req.onupgradeneeded = () => req.result.createObjectStore("snapshots");
    req.onerror = () => fail(req.error);
    req.onsuccess = () => ok(req.result);
  });
  try {
    return await new Promise((ok,fail)=>{
      const tx=db.transaction("snapshots",mode);
      const request=action(tx.objectStore("snapshots"));
      tx.oncomplete=()=>ok(request.result);
      tx.onabort=()=>fail(tx.error);
    });
  } finally { db.close(); }
}
export const readSnapshot = id => access("readonly",s=>s.get(id)).catch(()=>null);
export const writeSnapshot = (id,value) => access("readwrite",s=>s.put(value,id)).catch(()=>null);
export const clearSnapshots = () => access("readwrite",s=>s.clear()).catch(()=>null);

const issuedTime = row => Date.parse(row.autoIssuedAt || row.autoReceivedAt || "") || 0;
const describeRow = row => row ? "（"+[row.ym,row.account||row.item].filter(Boolean).join(" ")+"）" : "";

// Rows generated from the finance feed hold no user input until someone edits them, so they may
// never block the ledger. Two untouched versions: the later balance date/notice wins.
// One untouched version: the edited or deleted side wins. Two edited versions: still a conflict.
function settleAutomatic(local, remote) {
  const localAuto=!!local && isUnmodifiedFinanceEntry(local), remoteAuto=!!remote && isUnmodifiedFinanceEntry(remote);
  if(!localAuto) return local && remoteAuto ? {row:local} : null;
  if(!remoteAuto) return {row:remote || null};
  if(local.autoLogicalKey!==remote.autoLogicalKey) return null;
  const byDate=String(local.asOf||"").localeCompare(String(remote.asOf||""));
  return {row:(byDate || issuedTime(local)-issuedTime(remote))>0 ? local : remote};
}

// Merge unrelated edits by stable id. A conflict in the same row leaves both versions intact.
export function mergeLedger(base, local, remote) {
  const map = text => {
    const rows=JSON.parse(text || "[]");
    if(!Array.isArray(rows) || rows.some(r=>!r?.id)) throw Error("記録のIDを確認してください");
    const result = new Map(rows.map(r=>[r.id,r]));
    if(result.size!==rows.length) throw Error("重複した記録があります");
    return result;
  };
  const a=map(base), b=map(local), c=map(remote);
  const same=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  for(const id of new Set([...a.keys(),...b.keys()])) {
    if(same(a.get(id),b.get(id)) || same(b.get(id),c.get(id))) continue;
    if(!same(a.get(id),c.get(id))) {
      const settled=settleAutomatic(b.get(id),c.get(id));
      if(!settled) throw Error("同じ記録が別の端末でも変更されたため送信を保留しました"+describeRow(b.get(id)||c.get(id)));
      if(settled.row) c.set(id,settled.row);
      continue;
    }
    if(b.has(id)) c.set(id,b.get(id)); else c.delete(id);
  }
  return JSON.stringify([...c.values()]);
}
