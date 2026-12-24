// Local only. Requires @electric-sql/pglite and esbuild in the test environment.
import { PGlite } from '@electric-sql/pglite';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const events = JSON.parse(execFileSync('python3',['-B','-c',
  'import test_cancellation_mail as t; print(t.json.dumps(t.scan()))'],{cwd:'server',encoding:'utf8'}));
const sql = name => readFileSync('server/'+name,'utf8');
const db = new PGlite();
try {
  await db.exec(sql('test_merge.sql').replace('-- INCLUDE_MIGRATION',()=>sql('merge_subscription_mail.sql')));
  console.log('PASS PostgreSQL scope, permissions, redaction, retries and merge');
  const id='00000000-0000-4000-8000-000000000001';
  await db.query('select public.merge_subscription_mail($1,$2)',[id,JSON.stringify(events)]);
  const {rows:[{payload}]}=await db.query('select payload from public.finance_feed where user_id=$1',[id]);
  assert.equal(Object.keys(payload.subscriptionMail).length,3);
  const bundle = await build({stdin:{contents:
    "export {reconcileSubscriptions} from './src/subscription-sync.js';export {forecastPeriods} from './src/forecast.js';",
    resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
  const {forecastPeriods,reconcileSubscriptions}=await import('data:text/javascript;base64,'+
    Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  const today='2026-12-24';
  const transactions={};
  const add=date=>{
    const id='mf-card:'+date;
    transactions[id]={id,source:'test',date,account:'A',amount:-1500,description:'動画プラン',
      subscriptionLabel:'動画プラン',receivedAt:'2026-12-24T00:00:00Z'};
  };
  add('2026-10-08'); add('2026-11-08');
  const run=subscriptionMail=>{
    const feed={...payload,subscriptionMail,bankSnapshot:{version:1,transactions}};
    const subs=reconcileSubscriptions([],feed,today);
    const result=forecastPeriods({months:['2027-01','2027-02'],subs,today,feed,
      cards:[{name:'A',cutoffDay:31,paymentDay:10}],plans:{lines:{income:{std:250000},variable:{std:80000}}}});
    return Object.values(result).map(v=>v.net);
  };
  assert.deepEqual(run({}),[168500,168500]);
  assert.deepEqual(run(payload.subscriptionMail),[170000,170000]);
  add('2026-12-08');
  assert.deepEqual(run(payload.subscriptionMail),[168500,170000]);
  console.log('PASS mock Gmail -> SQL -> forecasts before cancellation, after cancellation and after rebill');
} finally { await db.close(); }
