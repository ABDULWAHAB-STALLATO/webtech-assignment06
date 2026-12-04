import {q,all,one,run} from './db.mjs';
import {parseMoney,equalSplit,exactSplit,balances,minimumPayments} from './money.mjs';
import {randomHex,sha256,passwordHash,safeEqual,sessionCookie,getToken,currentUser,newSession} from './auth.mjs';

const CATEGORIES=['Food','Groceries','Rent','Transport','Utilities','Travel','Entertainment','Other'];
class HttpError extends Error {constructor(status,message){super(message);this.status=status;}}
function requireThat(condition,message,status=400){if(!condition)throw new HttpError(status,message);}
function str(value,max,label){requireThat(typeof value==='string'&&value.trim().length>0&&value.trim().length<=max,'Enter a valid '+label+'.');return value.trim();}
function dateOnly(value){requireThat(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value),'Choose a valid date.');const dt=new Date(value+'T00:00:00Z');requireThat(Number.isFinite(dt.getTime())&&dt.toISOString().slice(0,10)===value,'Choose a valid date.');return value;}
function money(value){try{return parseMoney(value);}catch(e){throw new HttpError(400,e.message);}}
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}});
async function body(req){
  requireThat((req.headers.get('content-type')||'').includes('application/json'),'JSON body required.',415);
  const raw=await req.text();
  requireThat(raw.length<=32768,'Request is too large.',413);
  try {const data=JSON.parse(raw);requireThat(data && typeof data==='object'&&!Array.isArray(data),'Invalid request.');return data;}catch(e){throw new HttpError(400,'Invalid JSON object.');}
}
async function groupFor(db,groupId,userId){
  const group=await one(db,'SELECT g.* FROM groups g JOIN members m ON g.id=m.group_id WHERE g.id=? AND m.user_id=?',groupId,userId);
  requireThat(group,'Group not found or you are not a member.',404);return group;
}
async function memberList(db,gid){
  return all(db,'SELECT u.id,u.name,u.email,m.joined_at FROM members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY m.joined_at,u.id',gid);
}
async function ledger(db,gid){
  const members=await memberList(db,gid);
  const expenses=await all(db,'SELECT * FROM expenses WHERE group_id=? ORDER BY date DESC,id DESC',gid);
  const splits=await all(db,'SELECT s.* FROM splits s JOIN expenses e ON s.expense_id=e.id WHERE e.group_id=? ORDER BY s.user_id',gid);
  const settlements=await all(db,'SELECT * FROM settlements WHERE group_id=? ORDER BY date DESC,id DESC',gid);
  const byExpense=new Map();
  for (const split of splits){if(!byExpense.has(split.expense_id))byExpense.set(split.expense_id,[]);byExpense.get(split.expense_id).push({user_id:split.user_id,amount:split.amount});}
  for(const expense of expenses)expense.splits=byExpense.get(expense.id)||[];
  return {members,expenses,settlements};
}
async function createGroup(db,userId,name){
  const gid=crypto.randomUUID(), token=randomHex(24);
  await db.batch([q(db,'INSERT INTO groups(id,name,owner_id,invite_token) VALUES(?,?,?,?)',gid,name,userId,token),q(db,'INSERT INTO members VALUES(?,?,?)',gid,userId,Date.now())]);
  return gid;
}
async function validExpense(db,gid,data){
  const amount=money(data.amount),description=str(data.description,120,'description'),date=dateOnly(data.date);
  requireThat(CATEGORIES.includes(data.category),'Choose a category.');
  requireThat(['equal','custom'].includes(data.split_mode),'Choose a split method.');
  const ids=new Set((await memberList(db,gid)).map(m=>m.id));
  requireThat(ids.has(data.payer_id),'Payer must be a member.');
  requireThat(Array.isArray(data.participants)&&data.participants.length>0&&data.participants.length<=12,'Select participants.');
  requireThat(data.participants.every(p=>p&&ids.has(p.user_id)),'All participants must be members.');
  let splits;
  try{splits=data.split_mode==='equal'?equalSplit(amount,data.participants.map(p=>p.user_id)):exactSplit(amount,data.participants);}
  catch(e){throw new HttpError(400,e.message);}
  return {amount,description,date,category:data.category,payer_id:data.payer_id,split_mode:data.split_mode,splits};
}
async function insertExpense(db,gid,uid,exp,id=crypto.randomUUID(),update=false){
  const fields=[exp.payer_id,exp.amount,exp.description,exp.date,exp.category,exp.split_mode];
  const queries=update?[q(db,'UPDATE expenses SET payer_id=?,amount=?,description=?,date=?,category=?,split_mode=? WHERE id=? AND group_id=?',...fields,id,gid),q(db,'DELETE FROM splits WHERE expense_id=?',id)]:[q(db,'INSERT INTO expenses(id,group_id,creator_id,payer_id,amount,description,date,category,split_mode) VALUES(?,?,?,?,?,?,?,?,?)',id,gid,uid,...fields)];
  for(const s of exp.splits)queries.push(q(db,'INSERT INTO splits VALUES(?,?,?)',id,s.user_id,s.amount));
  await db.batch(queries);return id;
}
async function demo(req,db){
  const id=crypto.randomUUID(), suffix=randomHex(8), salt=randomHex(16);
  const users=[{id,name:'Ali (demo)'},{id:crypto.randomUUID(),name:'Sara (demo)'},{id:crypto.randomUUID(),name:'Usman (demo)'}];
  const email='demo-'+suffix+'@example.invalid';
  const gid=crypto.randomUUID(), token=randomHex(24), today=new Date().toISOString().slice(0,10);
  const statements=users.map((u,i)=>q(db,'INSERT INTO users VALUES(?,?,?,?,?)',u.id,u.name,i===0?email:'demo-'+suffix+'-'+i+'@example.invalid',salt,randomHex()));
  statements.push(q(db,'INSERT INTO groups VALUES(?,?,?,?)',gid,'Murree Trip',id,token));
  for(const u of users)statements.push(q(db,'INSERT INTO members VALUES(?,?,?)',gid,u.id,Date.now()));
  for(const [i,amount,description,category] of [[0,900000,'Hotel','Travel'],[1,300000,'Fuel','Transport']]){
    const expId=crypto.randomUUID();statements.push(q(db,'INSERT INTO expenses VALUES(?,?,?,?,?,?,?,?,?)',expId,gid,users[i].id,id,amount,description,today,category,'equal'));
    for(const s of equalSplit(amount,users.map(u=>u.id)))statements.push(q(db,'INSERT INTO splits VALUES(?,?,?)',expId,s.user_id,s.amount));
  }
  await db.batch(statements);
  return json({user:{id,name:users[0].name,email},group_id:gid},201,{'Set-Cookie':await newSession(req,db,id)});
}
export async function handleApi(req,db){
  try {
    const url=new URL(req.url), path=url.pathname, method=req.method;
    if(!['GET','HEAD'].includes(method)){
      requireThat((req.headers.get('content-type')||'').includes('application/json'),'JSON content type required.',415);
      const origin=req.headers.get('origin');
      requireThat(!origin||origin===url.origin,'Cross-origin write denied.',403);
    }
    if(path==='/api/signup'&&method==='POST'){
      const data=await body(req);
      const name=str(data.name,60,'name'), email=str(data.email,160,'email').toLowerCase();
      requireThat(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email address.');
      requireThat(typeof data.password==='string'&&data.password.length>=8&&data.password.length<=128,'Password must be 8–128 characters.');
      requireThat(!await one(db,'SELECT id FROM users WHERE email=?',email),'An account already exists.',409);
      const id=crypto.randomUUID(),salt=randomHex(16),hash=await passwordHash(data.password,salt);
      try{await run(db,'INSERT INTO users VALUES(?,?,?,?,?)',id,name,email,salt,hash);}catch(e){if(String(e).includes('UNIQUE'))throw new HttpError(409,'An account already exists.');throw e;}
      return json({user:{id,name,email}},201,{'Set-Cookie':await newSession(req,db,id)});
    }
    if(path==='/api/login'&&method==='POST'){
      const data=await body(req);const email=str(data.email,160,'email').toLowerCase();
      requireThat(typeof data.password==='string'&&data.password.length<=128,'Invalid credentials.',401);
      const user=await one(db,'SELECT * FROM users WHERE email=?',email);
      const calculated=await passwordHash(data.password,user?.salt||'dummy-salt-for-missing-user');
      requireThat(user&&safeEqual(calculated,user.password_hash),'Incorrect email or password.',401);
      return json({user:{id:user.id,name:user.name,email:user.email}},200,{'Set-Cookie':await newSession(req,db,user.id)});
    }
    if(path==='/api/demo'&&method==='POST')return await demo(req,db);
    if(path==='/api/logout'&&method==='POST'){
      const token=getToken(req);if(token)await run(db,'DELETE FROM sessions WHERE token_hash=?',await sha256(token));
      return json({ok:true},200,{'Set-Cookie':sessionCookie(req)});
    }
    const user=await currentUser(req,db);
    requireThat(user,'Log in first.',401);
    if(path==='/api/me'&&method==='GET')return json({user});
    if(path==='/api/groups'&&method==='GET'){
      return json({groups:await all(db,'SELECT g.id,g.name,g.owner_id,(SELECT COUNT(*) FROM members WHERE group_id=g.id) AS member_count FROM groups g JOIN members m ON g.id=m.group_id WHERE m.user_id=? ORDER BY g.name',user.id)});
    }
    if(path==='/api/groups'&&method==='POST'){
      const data=await body(req);return json({id:await createGroup(db,user.id,str(data.name,80,'group name'))},201);
    }
    if(path==='/api/join'&&method==='POST'){
      const data=await body(req);requireThat(typeof data.token==='string'&&/^[a-f0-9]{48}$/.test(data.token),'Invalid invitation.');
      const group=await one(db,'SELECT id FROM groups WHERE invite_token=?',data.token);requireThat(group,'Invitation not found.',404);
      try{await run(db,'INSERT OR IGNORE INTO members VALUES(?,?,?)',group.id,user.id,Date.now());}catch(e){if(String(e).includes('member limit'))throw new HttpError(409,'This group already has 12 members.');throw e;}
      return json({id:group.id});
    }
    const match=path.match(/^\/api\/groups\/([^/]+)(?:\/(expenses|settlements)(?:\/([^/]+))?)?$/);
    requireThat(match,'Route not found.',404);
    const [,gid,resource,eid]=match,group=await groupFor(db,gid,user.id);
    if(!resource&&method==='GET'){
      const data=await ledger(db,gid),net=balances(data.members,data.expenses,data.settlements);
      return json({group,...data,balances:net,payments:minimumPayments(net),total:data.expenses.reduce((sum,e)=>sum+e.amount,0),categories:CATEGORIES});
    }
    if(resource==='expenses'){
      if(method==='POST'&&!eid){
        const exp=await validExpense(db,gid,await body(req));return json({id:await insertExpense(db,gid,user.id,exp)},201);
      }
      if(eid&&['PATCH','DELETE'].includes(method)){
        const exp=await one(db,'SELECT * FROM expenses WHERE id=? AND group_id=?',eid,gid);
        requireThat(exp,'Expense not found.',404);
        requireThat(exp.creator_id===user.id||group.owner_id===user.id,'Only the expense creator or group owner can edit or delete.',403);
        if(method==='DELETE'){
          await run(db,'DELETE FROM expenses WHERE id=? AND group_id=?',eid,gid);return json({ok:true});
        }
        const updated=await validExpense(db,gid,await body(req));await insertExpense(db,gid,user.id,updated,eid,true);return json({id:eid});
      }
    }
    if(resource==='settlements'&&!eid&&method==='POST'){
      const data=await body(req), amount=money(data.amount),date=dateOnly(data.date);
      const ids=new Set((await memberList(db,gid)).map(m=>m.id));
      requireThat(ids.has(data.from_id)&&ids.has(data.to_id)&&data.from_id!==data.to_id,'Choose two different group members.');
      const id=crypto.randomUUID();
      await run(db,'INSERT INTO settlements VALUES(?,?,?,?,?,?,?)',id,gid,data.from_id,data.to_id,user.id,amount,date);
      return json({id},201);
    }
    throw new HttpError(404,'Route not found.');
  } catch(e) {
    if(e instanceof HttpError)return json({error:e.message},e.status);
    console.error(e);return json({error:'Unexpected server error. Please retry.'},500);
  }
}
