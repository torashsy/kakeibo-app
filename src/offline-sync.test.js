// @vitest-environment happy-dom
import {test,expect,vi} from "vitest";
const api=vi.hoisted(()=>({rows:[],writes:[]}));
vi.mock("@supabase/supabase-js",()=>({createClient:()=>({
  auth:{getSession:async()=>({data:{session:{user:{id:"test",email:"test@example.invalid"}}}}),onAuthStateChange:()=>{}},
  from:()=>({
    select(){if(this.patch){api.writes.push(this.patch);return Promise.resolve({data:[{key:"entries"}]});}return {eq:async()=>({data:api.rows})};},
    update(data){ this.patch=data;return this; },
    eq(){return this;},
  })
})}));
test("saved entries start offline, survive restart, and reconcile on reconnect",async()=>{
  const original=[{id:"a",amount:1}];
  localStorage.clear();
  localStorage.setItem("kakeibo:entries",JSON.stringify(original));
  localStorage.setItem("kakeibo-sync:owner",JSON.stringify("test"));
  localStorage.setItem("kakeibo-sync:config",JSON.stringify({url:"https://example.invalid",anonKey:"mock"}));
  Object.defineProperty(navigator,"onLine",{value:false,configurable:true});
  const storage=await import("./storage");
  await window.storage.get("entries");
  await window.storage.set("entries",JSON.stringify([...original,{id:"b",amount:2}]));
  expect(storage.pendingCount()).toBe(1);
  api.rows=[{key:"entries",value:JSON.stringify([...original,{id:"c",amount:3}]),updated_at:"2026-12-28T00:00:00Z"}];
  Object.defineProperty(navigator,"onLine",{value:true,configurable:true});
  window.dispatchEvent(new Event("online"));
  await vi.waitFor(()=>expect(storage.pendingCount()).toBe(0));
  expect(JSON.parse(api.writes[0].value).map(r=>r.id)).toEqual(["a","c","b"]);
  expect(api.writes[0].value).toBe(localStorage.getItem("kakeibo:entries"));
});
