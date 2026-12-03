// Explicitly seeds a fictional test account using the public API. Never use these
// example credentials for a real account. Run once against a fresh deployment.
const base=(process.argv[2]||'http://localhost:3000').replace(/\/$/,'');
const testPassword='SplitMateDemo26!';
function client(){
 let cookie='';
 return async(path,method='GET',data)=>{
  const r=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',cookie},...(data===undefined?{}:{body:JSON.stringify(data)})});
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  const body=await r.json();
  if(!r.ok){const e=new Error(body.error||'HTTP '+r.status);e.status=r.status;throw e;}
  return body;
 };
}
async function account(name,email){
 const api=client(),credentials={name,email,password:testPassword};
 let data;
 try{data=await api('/signup','POST',credentials);}
 catch(e){if(e.status!==409)throw e;data=await api('/login','POST',credentials);}
 return {api,user:data.user};
}
const a=await account('Instructor test','instructor@splitmate.example');
const b=await account('Sara test','sara@splitmate.example');
const c=await account('Usman test','usman@splitmate.example');
const existing=(await a.api('/groups')).groups.find(g=>g.name==='Instructor trip');
if(!existing){
 const {id}=await a.api('/groups','POST',{name:'Instructor trip'}),path='/groups/'+id;
 const {group}=await a.api(path);
 for(const member of [b,c])await member.api('/join','POST',{token:group.invite_token});
 const participants=[a,b,c].map(m=>({user_id:m.user.id})),date=new Date().toISOString().slice(0,10);
 for(const [payer,amount,description,category] of [[a,'9000','Hotel','Travel'],[b,'3000','Fuel','Transport']])
   await a.api(path+'/expenses','POST',{payer_id:payer.user.id,amount,description,category,date,split_mode:'equal',participants});
}
console.log('Fictional test account ready at '+base);
console.log('Email: instructor@splitmate.example | Password: '+testPassword);
