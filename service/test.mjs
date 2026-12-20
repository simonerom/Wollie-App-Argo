import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import * as engine from './index.js';
import { readFileSync } from 'node:fs';

const contract = JSON.parse(readFileSync('contract.json','utf8'));
test('versioned service identity and permission surface', () => {
  assert.equal(engine.serviceId,contract.name);
  assert.equal(engine.serviceApi,1);
  assert.ok(contract.chat_reads.every(route=>Object.hasOwn(contract.reads,route)));
  assert.ok(Object.keys(contract.writes).every(op=>!Object.hasOwn(contract.reads,op)));
});

function fixture(t) {
  const driver = new DatabaseSync(':memory:');
  t.after(()=>driver.close());
  driver.exec(engine.SCHEMA);
  const db = {
    async execAsync(sql){ driver.exec(sql); },
    async runAsync(sql,args=[]){return driver.prepare(sql).run(...args);},
    async getFirstAsync(sql,args=[]){return driver.prepare(sql).get(...args) ?? null;},
    async getAllAsync(sql,args=[]){return driver.prepare(sql).all(...args);},
    async transaction(fn) {
      driver.exec('BEGIN IMMEDIATE');
      try {const value=await fn(db);driver.exec('COMMIT');return value;}
      catch(error){driver.exec('ROLLBACK');throw error;}
    },
  };
  return {db,now:()=> '2026-12-19T10:00:00.000Z',schemaManaged:false};
}
import {capture} from './src/argo/archive.js';
test('archive isolation across teachers and schools, including a restart', async t=>{
  const deps=fixture(t);
  const open=ownerId=>engine.createArgoStore({...deps,ownerId});
  for (const id of ['one','two']){
    const school={connectionId:id, schoolName:'Example', schoolYear:2026,schoolCode:id};
    const copy=capture({school,kind:'classes',scope:{date:'2026-12-19'},data:[{pk:id}],capturedAt:deps.now()});
    await open(1).save(copy);
    await open(1).save(copy);
    assert.deepEqual((await open(1).copies(school)).map(x=>x.digest),[copy.digest]);
  }
  assert.equal((await open(1).copies()).length,2);
  assert.equal((await open(2).copies()).length,0);
  assert.throws(()=>engine.importArchive('invalid'));
});
test('refuse operations outside the approved transport', ()=>{
  assert.throws(()=>engine.assertReadWire('https://example.invalid/','GET'));
  assert.throws(()=>engine.assertWriteWire('https://example.invalid/','DELETE'));
});
test('the engine registers only scoped routes and enforces the acting profile', async () => {
  const runtime=engine.createRuntime({
    managed:()=>true,connected:()=>false,createCoinMarket:()=>({}),coinList:()=>[],
  });
  assert.equal(runtime.module.name,contract.name);
  assert.equal(runtime.module.schema,engine.SCHEMA);
  const routes=Object.entries(runtime.routes);
  assert.ok(routes.length>0);
  for (const [path,route] of routes){
    assert.ok(path.startsWith('/modules/'+contract.name+'/') || path.startsWith('/maintenance/'+contract.name+'/'));
    const status=path.startsWith('/maintenance/')?400:403;
    await assert.rejects(route({body:{},who:()=>({uid:1,caps:new Set()}),
      HttpError:class extends Error{constructor(status){super();this.status=status;}}
    }),error=>error.status===status);
  }
});

test('cloud operation policy is enforced independently of the page', () => {
  const make=connected=>engine.createRuntime({
    managed:()=>true,connected:()=>connected,createCoinMarket:()=>({}),coinList:()=>[],
  });
  const path='/modules/argo/act';
  assert.equal(make(false).permitsCloud(path,{}),false);
  assert.equal(make(true).permitsCloud(path,{}),true);
  assert.equal(make(true).permitsCloud(path,{action:'prepare_reception'}),false);
  assert.equal(make(true).permitsCloud(path,{schedule:{}}),false);
  assert.equal(make(true).permitsCloud('/modules/argo/write',{}),false);
});

test('school discovery and reconnection preserve profile isolation', async t => {
  const {db}=fixture(t);
  for (const owner of [1,2]) {
    await db.runAsync("INSERT INTO argo_connection VALUES (?,?, 'AB','School',2026,'identity','connected','now','now')",
                      ['school-'+owner,owner]);
  }
  const host=engine.createConnectionHost(db,1,assert.fail);
  assert.deepEqual((await host.connections()).map(row=>row.connectionId),['school-1']);
  await host.authenticationFailed('school-2');
  await host.authenticationFailed('school-1');
  const other=engine.createConnectionHost(db,2,assert.fail);
  assert.equal((await other.connections())[0].state,'connected');
  assert.equal((await host.connections())[0].state,'reconnect');
});
