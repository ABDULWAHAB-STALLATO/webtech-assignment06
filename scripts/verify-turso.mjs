// Explicit live check only. Creates unique fictional accounts, exercises the
// existing Vercel handler and removes only this run's generated data afterward.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {tursoDatabase} from '../src/turso-db.mjs';
import {createVercelHandler} from '../src/vercel.mjs';
import {q,all,one} from '../src/db.mjs';

export async function verifyDatabase(db,log=()=>{}){
  const schema=await all(db,"SELECT type,name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'");
  for(const name of ['users','sessions','groups','members','expenses','splits','settlements']){
    assert.ok(schema.some(entry=>entry.type==='table'&&entry.name===name),'Missing '+name+' table. Initialize/import the database first.');
  }
  assert.ok(schema.some(entry=>entry.type==='trigger'&&entry.name==='member_limit'),'Missing member-limit trigger.');
  assert.equal((await all(db,'PRAGMA foreign_key_check')).length,0,'Database contains foreign-key violations.');
  log('PASS: schema and foreign keys.');

  const suffix=crypto.randomUUID().replaceAll('-','');
  const emails=['a','b','c'].map(label=>'verify-'+suffix+'-'+label+'@example.invalid');
  const password=crypto.randomUUID()+'Aa1!';
  const origin='https://splitmate-verification.invalid';
  // Track this invocation's generated demo IDs before writes, including when a
  // session fails after the demo batch commits. Cleanup never selects old demos.
  const demoIds=new Set();
  const verificationDb={...db,prepare(sql){
    const statement=db.prepare(sql);
    return {...statement,bind(...args){
      if(sql==='INSERT INTO users VALUES(?,?,?,?,?)'&&/^demo-[a-f0-9]+(?:-\d+)?@example\.invalid$/.test(args[2]))demoIds.add(args[0]);
      return statement.bind(...args);
    }};
  }};
  let handler=createVercelHandler(()=>verificationDb);
  const client=()=>{
    let cookie='';
    return async(path,method='GET',data,status=200,requestOrigin=origin)=>{
      const response=await handler(new Request(origin+'/api'+path,{
        method,headers:{cookie,origin:requestOrigin,'Content-Type':'application/json'},
        ...(data===undefined?{}:{body:JSON.stringify(data)})
      }));
      assert.equal(response.status,status,method+' '+path+' returned an unexpected status.');
      assert.equal(response.headers.get('cache-control'),'no-store','API responses must not be cached.');
      if(response.headers.has('set-cookie')){
        const header=response.headers.get('set-cookie');
        assert.ok(header.includes('; HttpOnly; SameSite=Lax;'),'Session cookie flags are missing.');
        assert.ok(header.endsWith('; Secure'),'HTTPS session cookie must be Secure.');
        cookie=header.split(';')[0];
      }
      return response.json();
    };
  };
  let failure;
  try{
    const a=client(),b=client(),c=client();
    const credentials=i=>({name:'Verification '+['A','B','C'][i],email:emails[i],password});
    await a('/me','GET',undefined,401);
    const {user:alice}=await a('/signup','POST',credentials(0),201);
    const {user:bob}=await b('/signup','POST',credentials(1),201);
    await c('/signup','POST',credentials(2),201);
    await a('/signup','POST',credentials(0),409);
    log('PASS: registration, duplicate-email rejection and HTTPS cookies.');

    const sample=client();
    const demo=await sample('/demo','POST',{},201);
    const demoView=await sample('/groups/'+demo.group_id);
    assert.equal(demoView.total,1200000);assert.equal(demoView.members.length,3);
    assert.equal(demoView.expenses.length,2);assert.equal(demoView.payments.length,2);
    assert.equal(demoView.expenses.flatMap(expense=>expense.splits).length,6);
    const namedBalances=Object.fromEntries(demoView.members.map(member=>[member.name,demoView.balances[member.id]]));
    assert.deepEqual(namedBalances,{'Ali (demo)':500000,'Sara (demo)':-100000,'Usman (demo)':-400000});
    await a('/groups/'+demo.group_id,'GET',undefined,404);
    handler=createVercelHandler(()=>verificationDb);
    assert.equal((await sample('/me')).user.id,demo.user.id);
    assert.equal((await sample('/groups/'+demo.group_id)).total,1200000);
    log('PASS: sample trip, six splits, exact demo balances, persisted session and isolation.');

    const {id:gid}=await a('/groups','POST',{name:'Temporary verification '+suffix},201);
    const path='/groups/'+gid;
    const {group}=await a(path);
    await b(path,'GET',undefined,404);
    await b('/join','POST',{token:group.invite_token});
    await c(path,'GET',undefined,404);
    assert.equal((await b(path)).members.length,2);
    log('PASS: group creation, invitation and membership authorization.');

    const expense={description:'Temporary verification expense',amount:'100.01',date:new Date().toISOString().slice(0,10),category:'Food',payer_id:alice.id,split_mode:'equal',participants:[{user_id:alice.id},{user_id:bob.id}]};
    const {id:equalId}=await a(path+'/expenses','POST',expense,201);
    let view=await b(path);
    assert.equal(view.total,10001);
    assert.equal(view.expenses[0].splits.reduce((sum,split)=>sum+split.amount,0),10001);
    assert.equal(Object.values(view.balances).reduce((sum,amount)=>sum+amount,0),0);
    const custom={...expense,amount:'100',split_mode:'custom',participants:[{user_id:alice.id,amount:'40'},{user_id:bob.id,amount:'60'}]};
    await a(path+'/expenses','POST',{...custom,participants:[custom.participants[0],{user_id:bob.id,amount:'59'}]},400);
    const {id:customId}=await a(path+'/expenses','POST',custom,201);
    assert.equal((await b(path)).total,20001);
    log('PASS: equal/custom splits, integer totals and rejected mismatched shares.');

    await b(path+'/expenses/'+equalId,'DELETE',undefined,403);
    await a(path+'/expenses/'+equalId,'PATCH',{...expense,amount:'90.01'});
    await a(path+'/expenses/'+customId,'DELETE');
    view=await b(path);assert.equal(view.total,9001);assert.equal(view.expenses.length,1);
    const previousBalance=view.balances[bob.id];
    await a(path+'/settlements','POST',{from_id:bob.id,to_id:alice.id,amount:'10',date:expense.date},201);
    view=await b(path);
    assert.equal(view.settlements.length,1);assert.equal(view.balances[bob.id],previousBalance+1000);
    await a(path+'/expenses','POST',expense,403,'https://unrelated.example.invalid');
    log('PASS: expense edit/delete permissions, settlements and origin checks.');

    // New handler instances retain no authentication/ledger state in memory.
    handler=createVercelHandler(()=>verificationDb);
    assert.equal((await a(path)).total,9001);
    await a('/logout','POST');
    await a('/me','GET',undefined,401);
    await a('/login','POST',{...credentials(0),password:'incorrect-password'},401);
    await a('/login','POST',credentials(0));
    view=await a(path);assert.equal(view.total,9001);assert.equal(view.settlements.length,1);
    log('PASS: logout, login rejection/acceptance and persistent sessions/ledger.');
  }catch(error){failure=error;}

  try{
    // Exact random emails identify only accounts created by this run. Never
    // truncate tables or delete an existing account/group by a shared name.
    const ids=[...new Set([...(await all(db,'SELECT id FROM users WHERE email IN (?,?,?)',...emails)).map(user=>user.id),...demoIds])];
    if(ids.length){
      const placeholders=ids.map(()=>'?').join(',');
      const ownedGroups='SELECT id FROM groups WHERE owner_id IN ('+placeholders+')';
      await db.batch([
        q(db,'DELETE FROM settlements WHERE group_id IN ('+ownedGroups+')',...ids),
        q(db,'DELETE FROM expenses WHERE group_id IN ('+ownedGroups+')',...ids),
        q(db,'DELETE FROM groups WHERE owner_id IN ('+placeholders+')',...ids),
        q(db,'DELETE FROM users WHERE id IN ('+placeholders+')',...ids)
      ]);
    }
    assert.equal((await one(db,'SELECT COUNT(*) AS count FROM users WHERE email IN (?,?,?)',...emails)).count,0);
    for(const id of demoIds)assert.equal(await one(db,'SELECT id FROM users WHERE id=?',id),null);
    log('PASS: temporary verification data removed.');
  }catch{
    throw new Error('Verification cleanup could not finish. Check the database for accounts with this run prefix: verify-'+suffix+'.');
  }
  if(failure)throw failure;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    await verifyDatabase(tursoDatabase(),message=>console.log(message));
    console.log('Live database verification passed. No deployment or Git changes were made.');
  }catch(error){
    console.error('Database verification failed: '+error.message);
    if(error.protocolDetail)console.error('Turso server rejection: '+error.protocolDetail);
    if(error.cause?.code)console.error('Network code: '+error.cause.code);
    process.exitCode=1;
  }
}
