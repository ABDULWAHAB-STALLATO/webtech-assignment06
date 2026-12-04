import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localDatabase} from '../src/local-db.mjs';
import {handleApi} from '../src/api.mjs';
import {tursoDatabase} from '../src/turso-db.mjs';
import {migrate} from '../src/migrate.mjs';
import {createVercelHandler} from '../src/vercel.mjs';
import {tursoFixture,fixtureEnv} from './support/turso-fixture.mjs';

for(const backend of ['local SQLite','Vercel/Turso protocol fixture']){
test('full user/group/expense/settle workflow with access controls: '+backend,async()=>{
  const fixture=backend==='local SQLite'?null:tursoFixture();
  const db=fixture?tursoDatabase(fixtureEnv,fixture.fetch):localDatabase();
  if(fixture)await migrate(db);
  const handler=fixture?createVercelHandler(()=>db):request=>handleApi(request,db);
  const origin=fixture?'https://splitmate.example.test':'http://localhost';
  const makeClient=()=>{
    let cookie='';
    return async(path,method='GET',data,requestOrigin=origin)=>{
      const r=await handler(new Request(origin+path,{method,headers:{cookie,'content-type':'application/json',origin:requestOrigin},...(data===undefined?{}:{body:JSON.stringify(data)})}));
      if(r.headers.has('set-cookie')){
        const header=r.headers.get('set-cookie');
        assert.match(header,/HttpOnly; SameSite=Lax/);
        if(fixture)assert.match(header,/; Secure$/);
        cookie=header.split(';')[0];
      }
      return {status:r.status,...await r.json()};
    };
  };
  try {
    const a=makeClient(),b=makeClient(),c=makeClient();
    const account=(name)=>({name,email:name+'@example.test',password:'ExamplePass12!'});
    assert.equal((await a('/api/groups')).status,401);
    const {user:ali}=await a('/api/signup','POST',account('Ali'));
    const {user:sara}=await b('/api/signup','POST',account('Sara'));
    const {user:usman}=await c('/api/signup','POST',account('Usman'));
    assert.equal((await a('/api/signup','POST',account('Ali'))).status,409);
    const {id:gid}=await a('/api/groups','POST',{name:'Murree Trip'});
    const path='/api/groups/'+gid;
    const {group}=await a(path);
    assert.equal((await b(path)).status,404);
    assert.equal((await b('/api/join','POST',{token:group.invite_token})).id,gid);
    await c('/api/join','POST',{token:group.invite_token});
    const participants=[ali,sara,usman].map(u=>({user_id:u.id}));
    const expense={description:'Hotel',amount:'9000',date:'2026-12-03',category:'Travel',payer_id:ali.id,split_mode:'equal',participants};
    assert.equal((await c(path)).members.length,3);
    assert.equal((await b('/api/join','POST',{token:group.invite_token})).status,200);
    assert.equal((await c(path)).members.length,3);
    assert.equal((await a(path+'/expenses','POST',{...expense,participants:[{user_id:'fake'}]})).status,400);
    assert.equal((await a(path+'/expenses','POST',{...expense,split_mode:'custom',participants:participants.map(p=>({...p,amount:'1'}))})).status,400);
    assert.equal((await a(path+'/expenses','POST',{...expense,date:'2026-02-30'})).status,400);
    const custom={...expense,amount:'100',split_mode:'custom',participants:[{user_id:ali.id,amount:'33.34'},{user_id:sara.id,amount:'33.33'},{user_id:usman.id,amount:'33.33'}]};
    const {id:customId}=await a(path+'/expenses','POST',custom);
    assert.equal((await a(path)).total,10000);
    assert.equal((await a(path+'/expenses/'+customId,'DELETE')).status,200);
    const {id:e1}=await a(path+'/expenses','POST',expense);
    const {id:e2}=await b(path+'/expenses','POST',{...expense,description:'Fuel',category:'Transport',amount:'3000',payer_id:sara.id});
    let view=await c(path);
    assert.equal(view.total,1200000);
    assert.equal(view.balances[ali.id],500000);assert.equal(view.balances[sara.id],-100000);assert.equal(view.balances[usman.id],-400000);assert.equal(view.payments.length,2);
    assert.equal((await c(path+'/expenses/'+e1,'DELETE')).status,403);
    assert.equal((await a(path+'/settlements','POST',{from_id:usman.id,to_id:ali.id,amount:'2500',date:'2026-12-03'})).status,201);
    view=await a(path);assert.equal(view.balances[ali.id],250000);assert.equal(view.balances[usman.id],-150000);
    assert.equal(view.settlements.length,1);
    assert.equal((await a(path+'/settlements','POST',{from_id:ali.id,to_id:ali.id,amount:'1',date:'2026-12-03'})).status,400);
    assert.equal((await a(path+'/expenses/'+e1,'PATCH',{...expense,amount:'6000'})).status,200);
    view=await a(path);assert.equal(view.total,900000);
    assert.equal((await a(path+'/expenses/'+e2,'DELETE')).status,200);
    view=await a(path);assert.equal(view.expenses.length,1);assert.equal(view.total,600000);
    assert.equal((await a(path+'/expenses','POST',expense,'https://evil.example')).status,403);
    assert.equal((await a('/api/logout','POST')).status,200);
    assert.equal((await a(path)).status,401);
    assert.equal((await a('/api/login','POST',{email:account('Ali').email,password:'bad'})).status,401);
    assert.equal((await a('/api/login','POST',account('Ali'))).status,200);
    assert.equal((await a(path)).total,600000);
    const demo=makeClient();
    const {group_id}=await demo('/api/demo','POST',{});
    assert.equal((await demo('/api/groups/'+group_id)).payments.length,2);
    assert.equal((await a('/api/groups/'+group_id)).status,404);
  } finally {if(fixture)fixture.close();else db.close();}
});
}
