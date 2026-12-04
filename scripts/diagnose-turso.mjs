// Read-only protocol probes. Never print request headers, credentials or rows.
// All SQL is SELECT/PRAGMA/transaction control; no application records change.
const token=process.env.TURSO_AUTH_TOKEN?.trim();
const databaseUrl=process.env.TURSO_DATABASE_URL?.trim();
if(!token||!databaseUrl){console.error('Missing local Turso configuration.');process.exit(1);}
let origin;
try{
  origin=new URL(databaseUrl.replace(/^libsql:\/\//,'https://'));
  if(origin.protocol!=='https:'||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=='/')throw new Error();
}catch{console.error('Invalid Turso database origin.');process.exit(1);}
function sanitized(text){
  return text.replaceAll(token,'[redacted]').replaceAll(databaseUrl,'[database]')
    .replaceAll(origin.hostname,'[database]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[redacted]')
    .replace(/[A-Za-z0-9_-]{48,}/g,'[redacted]').replace(/[\r\n\t]+/g,' ').slice(0,600);
}
function transaction(explicit){
  const stmt=sql=>explicit?{sql,args:[],named_args:[],want_rows:false}:{sql};
  const steps=[{stmt:{sql:'PRAGMA foreign_keys = ON',args:[],want_rows:false}},{stmt:stmt('BEGIN IMMEDIATE'),condition:{type:'ok',step:0}}];
  for(let i=0;i<15;i++)steps.push({stmt:{sql:'SELECT 1',args:[],want_rows:true},condition:{type:'ok',step:steps.length-1}});
  const commit=steps.length;
  steps.push({stmt:stmt('COMMIT'),condition:{type:'ok',step:commit-1}});
  steps.push({stmt:stmt('ROLLBACK'),condition:{type:'and',conds:[{type:'ok',step:1},{type:'not',cond:{type:'ok',step:commit}}]}});
  return {type:'batch',batch:{steps}};
}
for(const version of ['v2','v3']){
  const probes=[
    ['execute',{type:'execute',stmt:{sql:'SELECT 1',args:[],want_rows:true}}],
    ['batch-select',{type:'batch',batch:{steps:[{stmt:{sql:'SELECT 1',args:[],want_rows:true}}]}}],
    ['current-demo-batch-shape',transaction(false)],
    ['explicit-control-fields',transaction(true)]
  ];
  for(const [probe,operation] of probes){
    try{
      const response=await fetch(new URL('/'+version+'/pipeline',origin),{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({requests:[operation,{type:'close'}]})
      });
      const text=await response.text();
      let detail;
      if(!response.ok)detail=sanitized(text);
      else{
        const data=JSON.parse(text);
        const failures=[];
        for(const entry of data.results??[]){
          if(entry.type==='error')failures.push(entry.error);
          for(const error of entry.response?.result?.step_errors??[])if(error)failures.push(error);
        }
        detail=failures.length?failures.map(error=>sanitized(error.code+': '+error.message)).join('; '):'accepted';
      }
      console.log(JSON.stringify({version,probe,status:response.status,detail}));
    }catch(error){
      console.error(JSON.stringify({version,probe,error:sanitized(error.message),networkCode:error.cause?.code??null}));
      process.exitCode=1;break;
    }
  }
  if(process.exitCode)break;
}
