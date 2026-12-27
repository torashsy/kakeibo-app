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
    if(!same(a.get(id),c.get(id))) throw Error("同じ記録が別の端末でも変更されたため送信を保留しました");
    if(b.has(id)) c.set(id,b.get(id)); else c.delete(id);
  }
  return JSON.stringify([...c.values()]);
}
