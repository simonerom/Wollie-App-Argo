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

const day = '2026-12-17';
const slot = {connection_id:'school',class_id:'1B',date:day,period:2};
const switchInput = {...slot,kind:'switch_lesson',lesson_id:'old',subject_id:'civ'};
const ids = {numAnno:2026,prgClasse:5,prgScuola:1};
const baseRow = {...ids,datGiorno:day,numOra:2,pk:'old',pkClasse:'1B',prgAnagrafe:3,
    previstaDaOrario:true,registroBloccato:false,lezioneDocente:true,flgPresente:'S',objMateria:{pk:'cs'},
    materia:'Informatica',flgOnline:'N',desArgomento:null,desArgomentoProf:null,desCompiti:null,desCompitiProf:null,
    desCompiti2:null,desCompiti3:null,datCompiti:null,datCompiti2:null,datCompiti3:null,desUrl:'',attivitaPersonalizzate:[]};
const added = {...baseRow,pk:'new',objMateria:{pk:'civ'},materia:'Educazione civica',previstaDaOrario:false};
const peer = {...baseRow,pk:'peer',prgAnagrafe:7,lezioneDocente:false,nominativoDocente:'Colleague',
    desArgomento:'Networking',desArgomentoProf:'PRIVATE',desCompitiProf:'PRIVATE'};

async function register(t) {
    const {db,now} = fixture(t);
    await db.execAsync(`CREATE TABLE pending_confirmation(token TEXT,owner_id INTEGER,tool TEXT,action_kind TEXT,state TEXT,resolution TEXT,payload TEXT);
      INSERT INTO argo_connection VALUES ('school',1,'AB','School',2026,'teacher','connected','now','now');`);
    const rows = structuredClone([baseRow, peer]), sent = [];
    const student = {...ids,pk:'student',pkclasse:'1B',pkMateria:'cs',prgAlunno:8,prgScheda:4,nome:'A',cognome:'B'};
    const exam = {...ids,pk:'exam',prgMateria:9,datGiorno:day,provaDelDocente:false,desProva:'Lab',nominativoDocente:'Colleague',codVotoPratico:'P'};
    const oral = {codTipo:'V',codCodice:'7',datGiorno:day,valutazioneDocente:false,nominativoDocente:'Colleague',desCommento:'PRIVATE'};
    const fake = {rows,sent,exam,oral,attendance:null};
    const response = body=>({status:200,body:JSON.stringify({success:true,...body})});
    const reader = {async request({url,method,body}){
        engine.assertReadWire(url,method,body);
        const op=url.split('/').pop();
        switch(op) {
        case 'login': return response({codcli:'AB',annoScolastico:2026,uid:'session'});
        case 'loaddati':return response({data:{classi:[{...ids,pk:'1B',desDenominazione:'1',desSezione:'B'}]}});
        case 'giornalediclasse':return response({data:{giornale:rows}});
        case 'datifirmalibera':
            assert.deepEqual(JSON.parse(body),{ora:2,data:day,pkclasse:'1B'});
            return response({data:[{materieDocente:[{pk:'cs',desDescrizione:'Informatica'}],
                docentiClasse:[{materie:[{pk:'civ',desDescrizione:'Educazione civica'}]}],
                listaRigheRegistro:rows.length ? rows.map(r=>({...r,materia:r.objMateria}))
                    : [{...ids,pk:null,datGiorno:day,numOra:2,prgAnagrafe:-1}]}]});
        case 'alunni':return response({data:[student]});
        case 'appelloclassimiste':return response({data:fake.noRoll ? [] : [{pk:'student',numOra:2,listaOreClasse:[],assenzeOrarie:[],assenzeGiorno:fake.attendance}]});
        case 'materiedocente':return response({data:[{...ids,pk:'cs',desDescrizione:'Informatica',prgMateria:9}]});
        case 'listaprove':return response({data:{prove:[exam]}});
        case 'datiprova':return response({data:{alunniValutazioni:[{...student,materiaAlunno:true,voto:fake.grade ?? null}]}});
        case 'classimistenew':return response({mediaPesata:false,valutazioni:[{pkAlunno:'student',pkclasse:'1B',
            valutazioni:[oral,{codTipo:'N',desCommento:'PRIVATE'}]}]});
        default:throw Error(op);
        }
    }};
    const writer = {async request({url,method,body}) {
        engine.assertWriteWire(url,method,body);
        const v=JSON.parse(body);
        sent.push({url,body:v});
        if(fake.stop===sent.length)throw Error('interrupted');
        if(url.endsWith('/firmalibera')) {
            if (!fake.noAdd) rows.push(structuredClone(added));
            fake.onAdd?.();
        } else {
            assert.equal(v.pk,'old');
            rows[0].flgPresente=v.flgPresente;
        }
        if(fake.lost===sent.length)throw Error('response lost');
        return response({});
    }};
    const host=engine.createConnectionHost(db,1,async()=> 'test',reader,writer);
    const store=engine.createChangesStore({db,ownerId:1,now});
    const changes=engine.createArgoChanges({store,host,newId:()=> 'plan',now});
    const service=engine.createArgoService({host,now});
    const approve=async()=>db.runAsync("INSERT INTO pending_confirmation VALUES ('ok',1,'argo','register_change','resolving','confirm',?)",
        [JSON.stringify({owner_id:1,operation_id:'plan'})]);
    return Object.assign(fake,{db,changes,store,service,approve,execute:()=>changes.execute('plan','ok')});
}

test('one reviewed switch adds first, rechecks both teachers and never deletes the scheduled period',async t=>{
    const f=await register(t);
    const plan=await f.changes.prepare(switchInput);
    const copy=engine.publicChange(plan,'it');
    for (const word of ['Informatica','Educazione civica','1B',day,'Ora 2'])assert.ok(copy.summary.includes(word));
    assert.ok(!JSON.stringify(plan).includes('PRIVATE'));
    await assert.rejects(f.execute());
    assert.equal(f.sent.length,0);
    await f.approve();
    await Promise.all([f.execute(),f.execute()]);
    assert.equal((await f.changes.status('plan')).state,'applied');
    assert.deepEqual(f.sent.map(x=>x.url.split('/').pop()),['firmalibera','firma']);
    const [add,remove]=f.sent;
    assert.equal(add.body.pkmateria,'civ');
    assert.equal(add.body.sostituzione,false);
    assert.deepEqual([remove.body.pk,remove.body.azione,remove.body.flgPresente],['old','I','N']);
    assert.deepEqual(f.rows[1],peer);
    for(const delta of [{azione:'D'},{classi:['1B','1C']},{desArgomento:'Overwrite'},{pin:'bad'}])
        assert.throws(()=>engine.assertWriteWire(remove.url,'POST',JSON.stringify({...remove.body,...delta})));
    for(const delta of [{sostituzione:true},{numOra:0},{pkmateria:null},{prgAnagrafeSostituto:3}])
        assert.throws(()=>engine.assertWriteWire(add.url,'POST',JSON.stringify({...add.body,...delta})));
    assert.throws(()=>engine.assertReadWire(add.url,'POST',JSON.stringify(add.body)));
});

for(const kind of ['sign_lesson','unsign_lesson','add_signed_lesson'])test(kind+' requires confirmation and verifies the exact row',async t=>{
    const f=await register(t);
    if(kind==='add_signed_lesson')f.rows.length=0;
    if(kind==='sign_lesson')f.rows[0].flgPresente='N';
    await f.changes.prepare({...slot,kind,...(kind==='add_signed_lesson'?{subject_id:'civ'}:{lesson_id:'old'})});
    await assert.rejects(f.execute());
    await f.approve();
    assert.equal((await f.execute()).state,'applied');
    assert.equal(f.sent.length,1);
    assert.equal(f.rows[0].flgPresente,kind==='unsign_lesson'?'N':'S');
});

test('refuse ambiguity, hidden changes, other teachers, future dates, locks and existing material',async t=>{
    const f=await register(t);
    for(const extra of [{lesson_id:'peer'},{period:4},{period:0},{confirmed:true},{subject_id:'wrong'},
        {subject_id:'cs'},{date:'2027-01-01'},{class_id:'1C'},{kind:'unsign_lesson'}])
        await assert.rejects(f.changes.prepare({...switchInput,...extra}));
    for(const change of [{registroBloccato:true},{richiestaPin:true},{richiestaPin:'S'},
        {flgOnline:'S'},{prgMateriaSostituto:4},{numOra:'2'},{desArgomento:'Topic'},{desCompiti2:'Homework'},
        {desArgomentoProf:'Notes'},{desCompitiProf:'Notes'},{attivitaPersonalizzate:[{}]},{datCompiti:day},{desUrl:'url'}]) {
        f.rows[0]={...baseRow,...change};
        await assert.rejects(f.changes.prepare(switchInput));
    }
    assert.equal(f.sent.length,0);
});

test('an incomplete roll call and duplicate personal signatures stop before sending',async t=>{
    const f=await register(t);
    f.noRoll=true;
    await assert.rejects(f.changes.prepare(switchInput));
    f.noRoll=false;
    f.rows[0].flgPresente='N';
    f.rows.push(structuredClone(added));
    await assert.rejects(f.changes.prepare({...slot,kind:'sign_lesson',lesson_id:'old'}));
    assert.equal(f.sent.length,0);
});

for (const mode of ['noAdd','lost','stop','changed','attendance','reconnected','afterFirst','lateRead']) {
    test('switch safety and recovery without replay: '+mode,async t=>{
        const f=await register(t);
        await f.changes.prepare(switchInput);
        await f.approve();
        if(mode==='changed')f.rows[0].desArgomentoProf='Later note';
        if(mode==='attendance')f.attendance={listaAssenze:[{pk:'entry',codEvento:'I'}]};
        if(mode==='reconnected')await f.db.runAsync("UPDATE argo_connection SET updated_at='later'");
        if(mode==='noAdd')f.noAdd=true;
        if(mode==='lost')f.lost=1;
        if(mode==='afterFirst')f.onAdd=()=>{f.rows[1].flgPresente='N'};
        if(mode==='stop'||mode==='lateRead')f.stop=2;
        const result=await f.execute();
        const count=['changed','attendance','reconnected'].includes(mode)?0:['stop','lateRead'].includes(mode)?2:1;
        assert.equal(f.sent.length,count);
        assert.equal(f.rows[0].flgPresente,'S');
        assert.notEqual(result.state,'applied');
        if(mode==='lost')assert.equal(result.result.reason,'both_signed');
        if(mode==='lateRead')f.rows[0].flgPresente='N';
        const recovered=await f.changes.status('plan');
        assert.equal(recovered.state==='applied',mode==='lateRead');
        await f.execute();
        assert.equal(f.sent.length,count);
    });
}

test('colleague journal and shared grades stay live, scoped, read-only and separate from personal results',async t=>{
    const f=await register(t);
    const s=f.service;
    const args=['school','1B',day];
    const journal=await s.colleagueJournal(...args);
    assert.equal(journal.data.length,1);
    assert.equal(journal.data[0].desArgomento,'Networking');
    assert.equal(journal.data[0].flgPresente,'S');
    assert.equal(journal.data[0].pk,undefined);
    assert.equal((await s.colleagueJournal('school','1C',day)).source,'unavailable');
    const list=await s.sharedAssessments(...args);
    assert.equal(list.data[0].teacher,'Colleague');
    assert.equal((await s.assessments(...args)).data.length,0);
    const testArgs=[...args,'cs','exam'];
    assert.equal((await s.assessmentGrades(...testArgs)).source,'unavailable');
    assert.equal((await s.sharedGrades(...testArgs)).data.students[0].grade_status,'not_returned');
    f.grade={...ids,prgMateria:9,prgAlunno:8,prgScheda:4,datGiorno:day,codCodice:'8',codTipo:'V',desCommento:'PRIVATE'};
    const grades=await s.sharedGrades(...testArgs);
    assert.equal(grades.data.students[0].grade.code,'8');
    const oral=await s.oralMarks(...args);
    assert.equal(oral.data.length,1);
    assert.equal(oral.data[0].own,false);
    assert.equal(oral.data[0].code,'7');
    assert.ok(!JSON.stringify([journal,grades,oral]).includes('PRIVATE'));
    f.exam.provaDelDocente=true;
    assert.equal((await s.sharedGrades(...testArgs)).source,'unavailable');
    assert.equal(f.sent.length,0);
});
