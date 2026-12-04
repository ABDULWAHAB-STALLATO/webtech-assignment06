import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tursoDatabase} from '../src/turso-db.mjs';
import {createVercelHandler} from '../src/vercel.mjs';
import {tursoFixture,fixtureEnv} from './support/turso-fixture.mjs';

const origin='https://splitmate.example.test';
const demoRequest=()=>new Request(origin+'/api/demo',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:'{}'});
function fixtureWithSchema(){
  const fixture=tursoFixture();
  fixture.connection.exec(readFileSync(new URL('../drizzle/0000_initial.sql',import.meta.url),'utf8'));
  fixture.connection.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run('existing','Existing user','existing@example.test','salt','hash');
  return fixture;
}
test('sample trip through the Turso adapter persists the exact demo ledger and session',async()=>{
  const fixture=fixtureWithSchema(),db=tursoDatabase(fixtureEnv,fixture.fetch);
  try{
    const response=await createVercelHandler(()=>db)(demoRequest());
    assert.equal(response.status,201);assert.equal(response.headers.get('cache-control'),'no-store');
    const cookieHeader=response.headers.get('set-cookie');
    assert.ok(cookieHeader.includes('; HttpOnly; SameSite=Lax;'));assert.ok(cookieHeader.endsWith('; Secure'));
    const {user,group_id}=await response.json();
    const cookie=cookieHeader.split(';')[0];
    const freshHandler=createVercelHandler(()=>db);
    const me=await freshHandler(new Request(origin+'/api/me',{headers:{cookie}}));
    assert.equal(me.status,200);assert.equal((await me.json()).user.id,user.id);
    const ledger=await freshHandler(new Request(origin+'/api/groups/'+group_id,{headers:{cookie}}));
    assert.equal(ledger.status,200);
    const view=await ledger.json();
    assert.equal(view.group.name,'Murree Trip');assert.equal(view.total,1200000);
    assert.equal(view.members.length,3);assert.equal(view.expenses.length,2);assert.equal(view.payments.length,2);
    const byName=Object.fromEntries(view.members.map(member=>[member.name,view.balances[member.id]]));
    assert.deepEqual(byName,{'Ali (demo)':500000,'Sara (demo)':-100000,'Usman (demo)':-400000});
    assert.equal(view.expenses.flatMap(expense=>expense.splits).length,6);
    const second=await createVercelHandler(()=>db)(demoRequest());
    assert.equal(second.status,201);assert.notEqual((await second.json()).group_id,group_id);
    assert.equal(fixture.connection.prepare('SELECT COUNT(*) AS count FROM users').get().count,7);
    assert.equal(fixture.connection.prepare('SELECT name FROM users WHERE id=?').get('existing').name,'Existing user');
  }finally{fixture.close();}
});

test('sample-trip HTTP protocol rejection returns JSON 500 without leaking remote content',async t=>{
  const fixture=fixtureWithSchema();
  const db=tursoDatabase(fixtureEnv,async(url,options)=>{
    if(JSON.parse(options.body).requests.some(request=>request.type==='batch'))return new Response('private remote response must stay hidden',{status:400});
    return fixture.fetch(url,options);
  });
  t.mock.method(console,'error',()=>{});
  try{
    const response=await createVercelHandler(()=>db)(demoRequest());
    assert.equal(response.status,500);
    assert.match(response.headers.get('content-type'),/application\/json/);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.deepEqual(await response.json(),{error:'Unexpected server error. Please retry.'});
    assert.equal(fixture.connection.prepare('SELECT COUNT(*) AS count FROM users').get().count,1);
  }finally{fixture.close();}
});

test('sample-trip SQL failure rolls back users, memberships, expenses and splits',async t=>{
  const fixture=fixtureWithSchema();
  const db=tursoDatabase(fixtureEnv,async(url,options)=>{
    const pipeline=JSON.parse(options.body);
    for(const request of pipeline.requests){
      const split=request.batch?.steps.find(step=>step.stmt.sql==='INSERT INTO splits VALUES(?,?,?)');
      if(split)split.stmt.args[0]={type:'text',value:'nonexistent-expense'};
    }
    return fixture.fetch(url,{...options,body:JSON.stringify(pipeline)});
  });
  t.mock.method(console,'error',()=>{});
  try{
    const response=await createVercelHandler(()=>db)(demoRequest());
    assert.equal(response.status,500);
    assert.equal(fixture.connection.prepare('SELECT COUNT(*) AS count FROM users').get().count,1);
    for(const table of ['sessions','groups','members','expenses','splits','settlements']){
      assert.equal(fixture.connection.prepare('SELECT COUNT(*) AS count FROM '+table).get().count,0);
    }
  }finally{fixture.close();}
});
