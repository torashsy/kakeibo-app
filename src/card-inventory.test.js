import {it,expect} from 'vitest';
import {cardInventory,auditedCardInventory} from './card-inventory';
it('keeps registration counts separate from issuer labels and does not manufacture fees or cards',()=>{
 const cards=[{name:'Issuer',annualFee:11000},{name:'Unknown'}];
 const transactions={a:{id:'mf-card:a',account:'Issuer A',date:'2026-11-01'},b:{id:'mf-card:b',account:'Issuer B',date:'2026-11-02'},c:{id:'mf-card:c',account:'Issuer A',date:'2026-11-10'},d:{id:'bank:d',account:'Bank',date:'2026-11-20'}};
 const before=JSON.stringify({cards,transactions});const view=cardInventory(cards,transactions);
 expect(view.registered).toBe(2);expect(view.annualFees).toBe(11000);expect(view.feeMonthsMissing).toBe(1);
 expect(view.sources).toEqual([{name:'Issuer A',lastUsed:'2026-11-10'},{name:'Issuer B',lastUsed:'2026-11-02'}]);
 expect(JSON.stringify({cards,transactions})).toBe(before);
});
it('counts contract evidence separately, keeps closed cards closed, and never changes the ledger',()=>{
 const audit={cards:[{id:'a',name:'Card A',status:'issued',sourceNames:['A']},{id:'b',name:'Old card',status:'closed',sourceNames:['B']},{id:'c',name:'Unknown card',status:'registered'},{id:'a',name:'duplicate',status:'issued'}]};
 const tx={a:{id:'mf-card:a',account:'A',date:'2026-11-20'},b:{id:'mf-card:b',account:'B',date:'2026-11-21'},bank:{id:'bank:c',account:'A',date:'2026-11-22'}};
 const before=JSON.stringify({audit,tx});const result=auditedCardInventory(audit,tx);
 expect(result.records).toHaveLength(3);expect(result.used.map(c=>c.name)).toEqual(['Card A']);expect(result.used[0].lastActivity).toBe('2026-11-20');
 expect(result.pending.map(c=>c.id)).toEqual(['c']);expect(result.closed.map(c=>c.id)).toEqual(['b']);
 expect(JSON.stringify({audit,tx})).toBe(before);
});
it('does not turn aggregate issuer labels into independent contract ownership',()=>{
 const result=auditedCardInventory({cards:[{id:'gold',name:'Gold',status:'issued'},{id:'olive',name:'Olive',status:'issued'}]},{a:{id:'mf-card:a',account:'Common issuer',date:'2026-11-22'}});
 expect(result.used).toHaveLength(0);expect(result.pending).toHaveLength(2);expect(auditedCardInventory(null).records).toEqual([]);
});
it('preserves live issuer verification, excludes closed linked IDs and keeps shared bills separate',()=>{
 const audit={cards:[{id:'gold',name:'Gold',status:'verified',evidenceDate:'2026-11-23',sourceNames:['VIEW']},{id:'jre',name:'JRE',status:'verified',evidenceDate:'2026-11-23'},{id:'closed',name:'Closed but still linked',status:'closed',verifiedAt:'2026-11-23',sourceNames:['VIEW']},{id:'unknown',name:'Unknown',status:'issued'}]};
 const tx={a:{id:'mf-card:a',account:'VIEW',date:'2026-11-24'}};const before=JSON.stringify({audit,tx});
 const result=auditedCardInventory(audit,tx);
 expect(result.verified.map(c=>c.id)).toEqual(['gold','jre']);expect(result.used).toHaveLength(2);expect(result.pending).toHaveLength(1);expect(result.closed).toHaveLength(1);
 expect(result.verified[0].lastActivity).toBe('2026-11-24');expect(result.verified[1].lastActivity).toBeUndefined();expect(JSON.stringify({audit,tx})).toBe(before);
});
it('separates actual card annual fees from merchant memberships and excludes bank records',()=>{
 const r=cardInventory([],{ 'mf-card:a':{account:'VIEW',date:'2026-10-31',amount:-11000,description:'カード年会費'},'mf-card:b':{account:'JAL',date:'2026-07-13',amount:-500,description:'TOHO-ONE 年会費'},'bank:c':{account:'Bank',date:'2026-11-01',amount:-100,description:'カード年会費'}});
 expect(r.feeCharges).toEqual([{id:'mf-card:a',name:'VIEW',date:'2026-10-31',amount:11000}]);expect(r.annualFees).toBe(0);
});
it('preserves owner status through activity and separates cancellation requests from closed contracts',()=>{
 const audit={cards:[{id:'a',name:'A',status:'owner_active',sourceNames:['A']},{id:'b',name:'B',status:'cancellation_requested',sourceNames:['B']}]};
 const result=auditedCardInventory(audit,{'mf-card:a':{account:'A',date:'2026-12-27'},'mf-card:b':{account:'B',date:'2026-12-27'}});
 expect(result.confirmed.map(c=>c.id)).toEqual(['a']);
 expect(result.cancelling.map(c=>c.id)).toEqual(['b']);
 expect(result.verified.length+result.pending.length+result.closed.length).toBe(0);
 expect(result.used).toHaveLength(1);
});
