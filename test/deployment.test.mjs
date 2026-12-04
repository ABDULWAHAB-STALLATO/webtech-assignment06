import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {tursoDatabase} from '../src/turso-db.mjs';
import {migrate} from '../src/migrate.mjs';
import {createVercelHandler} from '../src/vercel.mjs';
import vercel from '../api/index.mjs';
import {q,one,all,run} from '../src/db.mjs';
import {tursoFixture,fixtureEnv} from './support/turso-fixture.mjs';
import {verifyDatabase} from '../scripts/verify-turso.mjs';

test('migration is repeatable and preserves rows, indexes and member-limit trigger',async()=>{
  const fixture=tursoFixture(),db=tursoDatabase(fixtureEnv,fixture.fetch);
  try{
    assert.equal(await migrate(db),true);
    await run(db,'INSERT INTO users VALUES(?,?,?,?,?)','owner','Owner','owner@example.test','salt','hash');
    assert.equal(await migrate(db),false);
    assert.equal((await one(db,'SELECT COUNT(*) AS count FROM users')).count,1);
    const schema=await all(db,"SELECT name FROM sqlite_master WHERE type IN ('trigger','index')");
    for(const name of ['member_limit','idx_expenses_group','idx_settlements_group','idx_members_user'])assert.ok(schema.some(row=>row.name===name));
    await run(db,'INSERT INTO groups VALUES(?,?,?,?)','group','Trip','owner','invite');
    for(let i=0;i<12;i++){
      await run(db,'INSERT INTO users VALUES(?,?,?,?,?)','user'+i,'Member','member'+i+'@example.test','salt','hash');
      await run(db,'INSERT INTO members VALUES(?,?,?)','group','user'+i,Date.now());
    }
    await run(db,'INSERT OR IGNORE INTO members VALUES(?,?,?)','group','user0',Date.now());
    await assert.rejects(run(db,'INSERT INTO members VALUES(?,?,?)','group','owner',Date.now()),/member limit/);
    await run(db,'DELETE FROM splitmate_migrations');
    await assert.rejects(migrate(db),/Existing schema detected/);
    assert.equal((await one(db,'SELECT COUNT(*) AS count FROM users')).count,13);
  }finally{fixture.close();}
});

test('failed batches roll back writes and DDL; foreign keys cascade on each fresh stream',async()=>{
  const fixture=tursoFixture(),db=tursoDatabase(fixtureEnv,fixture.fetch);
  try{
    await migrate(db);
    await assert.rejects(db.batch([
      q(db,'INSERT INTO users VALUES(?,?,?,?,?)','user','User','user@example.test','salt','hash'),
      q(db,'INSERT INTO sessions VALUES(?,?,?)','bad','missing-user',123)
    ]),/SQL operation failed/);
    assert.equal((await one(db,'SELECT COUNT(*) AS count FROM users')).count,0);
    await assert.rejects(db.batch([q(db,'CREATE TABLE rollback_probe (id INTEGER PRIMARY KEY)'),q(db,'INSERT INTO missing_table VALUES(1)')]),/SQL operation failed/);
    assert.equal(await one(db,"SELECT name FROM sqlite_master WHERE name='rollback_probe'"),null);
    await run(db,'INSERT INTO users VALUES(?,?,?,?,?)','user','User','user@example.test','salt','hash');
    await run(db,'INSERT INTO sessions VALUES(?,?,?)','session','user',123);
    await run(db,'DELETE FROM users WHERE id=?','user');
    assert.equal((await one(db,'SELECT COUNT(*) AS count FROM sessions')).count,0);
  }finally{fixture.close();}
});

test('persisted accounts, sessions and expense data survive new Vercel handlers and connections',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'splitmate-persistence-'));
  let fixture=tursoFixture(join(directory,'test.sqlite'));
  let handler=createVercelHandler(()=>tursoDatabase(fixtureEnv,fixture.fetch));
  const origin='https://splitmate.example.test';let cookie='';
  async function call(path,method='GET',data){
    const response=await handler(new Request(origin+'/api'+path,{method,headers:{cookie,origin,'Content-Type':'application/json'},...(data===undefined?{}:{body:JSON.stringify(data)})}));
    if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
    return {status:response.status,...await response.json()};
  }
  try{
    await migrate(tursoDatabase(fixtureEnv,fixture.fetch));
    const credentials={name:'Persistent user',email:'persistent@example.test',password:'ExamplePassword12!'};
    const signup=await call('/signup','POST',credentials);assert.equal(signup.status,201);
    const {id:gid}=await call('/groups','POST',{name:'Persistent group'});
    assert.equal((await call('/groups/'+gid+'/expenses','POST',{description:'Saved expense',amount:'100.01',date:'2026-12-04',category:'Food',payer_id:signup.user.id,split_mode:'equal',participants:[{user_id:signup.user.id}]})).status,201);
    const stored=fixture.connection.prepare('SELECT * FROM users').get();
    assert.notEqual(stored.password_hash,credentials.password);assert.equal(stored.password_hash.length,64);
    const tokenHash=fixture.connection.prepare('SELECT token_hash FROM sessions').get().token_hash;
    assert.notEqual(tokenHash,cookie.slice(4));
    fixture.close();
    fixture=tursoFixture(join(directory,'test.sqlite'));
    handler=createVercelHandler(()=>tursoDatabase(fixtureEnv,fixture.fetch));
    assert.equal((await call('/me')).user.id,signup.user.id);
    const view=await call('/groups/'+gid);assert.equal(view.total,10001);assert.equal(view.expenses[0].description,'Saved expense');
    const oldCookie=cookie;
    assert.equal((await call('/logout','POST')).status,200);
    cookie=oldCookie;assert.equal((await call('/me')).status,401);
    assert.equal((await call('/login','POST',credentials)).status,200);
    assert.equal((await call('/groups/'+gid)).total,10001);
    fixture.connection.prepare('UPDATE sessions SET expires=0').run();
    assert.equal((await call('/me')).status,401);
  }finally{fixture.close();rmSync(directory,{recursive:true,force:true});}
});

test('invalid or missing cloud configuration fails closed without disclosing credentials',async t=>{
  for(const env of [{},{TURSO_DATABASE_URL:fixtureEnv.TURSO_DATABASE_URL},{...fixtureEnv,TURSO_DATABASE_URL:'file:local.db'},{...fixtureEnv,TURSO_DATABASE_URL:'http://insecure.example.test'},{...fixtureEnv,TURSO_DATABASE_URL:'https://user:password@example.test'},{...fixtureEnv,TURSO_DATABASE_URL:'https://example.test/?token=secret'}]){
    assert.throws(()=>tursoDatabase(env));
    const handler=createVercelHandler(()=>tursoDatabase(env));
    t.mock.method(console,'error',()=>{});
    const response=await handler(new Request('https://splitmate.example.test/api/me'));
    assert.equal(response.status,503);assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal((await response.json()).error,'Database unavailable. Please contact the site owner.');
    t.mock.restoreAll();
  }
  assert.equal(typeof vercel.fetch,'function');
});

test('database HTTP, protocol and SQL errors are rejected; batches cannot mix databases',async()=>{
  const unavailable=tursoDatabase(fixtureEnv,async()=>new Response('secret must never be exposed',{status:401}));
  await assert.rejects(unavailable.prepare('SELECT 1').all(),error=>error.message==='Turso HTTP request failed (401).');
  const rejected=tursoDatabase(fixtureEnv,async()=>new Response('Rejected '+fixtureEnv.TURSO_AUTH_TOKEN+' at splitmate.example.test for private-bound-value',{status:400}));
  await assert.rejects(rejected.prepare('SELECT ?').bind('private-bound-value').all(),error=>{
    assert.equal(error.status,400);assert.equal(error.operation,'execute');
    assert.ok(!error.protocolDetail.includes(fixtureEnv.TURSO_AUTH_TOKEN));
    assert.ok(!error.protocolDetail.includes('splitmate.example.test'));
    assert.ok(!error.protocolDetail.includes('private-bound-value'));
    assert.ok(error.protocolDetail.includes('[redacted]'));return true;
  });
  const broken=tursoDatabase(fixtureEnv,async()=>Response.json({}));
  await assert.rejects(broken.prepare('SELECT 1').all(),/Invalid Turso response/);
  const invalidJson=tursoDatabase(fixtureEnv,async()=>new Response('secret response body'));
  await assert.rejects(invalidJson.prepare('SELECT 1').all(),error=>error.message==='Invalid Turso JSON response.');
  const duplicate=tursoDatabase(fixtureEnv,async()=>Response.json({results:[{type:'error',error:{code:'SQLITE_CONSTRAINT_UNIQUE',message:'secret'}},{type:'ok',response:{type:'execute'}},{type:'ok',response:{type:'close'}}]}));
  await assert.rejects(duplicate.prepare('SELECT 1').all(),/UNIQUE/);
  const db=tursoDatabase(fixtureEnv,async()=>{throw new Error('Transport should not be called.');});
  await assert.rejects(db.batch([broken.prepare('SELECT 1')]),/belong to this database/);
  assert.throws(()=>db.prepare('SELECT ?').bind(Number.MAX_SAFE_INTEGER+1),/safe integers/);
  assert.deepEqual(await db.batch([]),[]);
});

test('Turso row decoding preserves SQL types, missing rows and money-sized integers',async()=>{
  const fixture=tursoFixture(),db=tursoDatabase(fixtureEnv,fixture.fetch);
  try{
    assert.deepEqual(await db.prepare('SELECT ? AS text, ? AS amount, ? AS optional, 1.5 AS fraction').bind('Ali',99999999999,null).first(),{text:'Ali',amount:99999999999,optional:null,fraction:1.5});
    assert.equal(await db.prepare('SELECT 1 WHERE 0').first(),null);
    await assert.rejects(db.prepare('SELECT 9223372036854775807').first(),/safe range/);
  }finally{fixture.close();}
});

test('opt-in live verification runner exercises the workflow and preserves pre-existing data',async()=>{
  const fixture=tursoFixture(),db=tursoDatabase(fixtureEnv,fixture.fetch);
  try{
    await migrate(db);
    await run(db,'INSERT INTO users VALUES(?,?,?,?,?)','existing','Existing user','existing@example.test','salt','hash');
    await run(db,'INSERT INTO users VALUES(?,?,?,?,?)','old-demo','Ali (demo)','demo-0000000000000000@example.invalid','salt','hash');
    await run(db,'INSERT INTO groups VALUES(?,?,?,?)','original-group','Original group','existing','original-invite');
    await run(db,'INSERT INTO members VALUES(?,?,?)','original-group','existing',123);
    await run(db,'INSERT INTO expenses VALUES(?,?,?,?,?,?,?,?,?)','original-expense','original-group','existing','existing',100,'Original expense','2026-12-04','Food','equal');
    await run(db,'INSERT INTO splits VALUES(?,?,?)','original-expense','existing',100);
    await verifyDatabase(db);
    assert.deepEqual((await all(db,'SELECT id FROM users ORDER BY id')).map(user=>user.id),['existing','old-demo']);
    assert.equal((await one(db,'SELECT description FROM expenses WHERE id=?','original-expense')).description,'Original expense');
    for(const table of ['groups','members','expenses','splits']){
      assert.equal((await one(db,'SELECT COUNT(*) AS count FROM '+table)).count,1);
    }
    for(const table of ['settlements','sessions']){
      assert.equal((await one(db,'SELECT COUNT(*) AS count FROM '+table)).count,0);
    }
  }finally{fixture.close();}
});

test('live verification cleans its demo even if session creation fails after the demo batch commits',async t=>{
  const fixture=tursoFixture(),db=tursoDatabase(fixtureEnv,fixture.fetch),demoIds=new Set();
  const failingDb={...db,prepare(sql){
    const statement=db.prepare(sql);
    return {...statement,bind(...args){
      if(sql==='INSERT INTO users VALUES(?,?,?,?,?)'&&args[2].startsWith('demo-'))demoIds.add(args[0]);
      const bound=statement.bind(...args);
      if(sql.startsWith('INSERT INTO sessions(')&&demoIds.has(args[1]))return {...bound,async run(){throw new Error('Injected demo session failure.');}};
      return bound;
    }};
  }};
  t.mock.method(console,'error',()=>{});
  try{
    await migrate(db);
    await run(db,'INSERT INTO users VALUES(?,?,?,?,?)','existing','Existing user','existing@example.test','salt','hash');
    await assert.rejects(verifyDatabase(failingDb),/POST \/demo returned an unexpected status/);
    assert.equal(demoIds.size,3);
    assert.deepEqual((await all(db,'SELECT id FROM users')).map(user=>user.id),['existing']);
    for(const table of ['groups','members','expenses','splits','settlements','sessions'])assert.equal((await one(db,'SELECT COUNT(*) AS count FROM '+table)).count,0);
  }finally{fixture.close();}
});
