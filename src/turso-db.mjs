// D1-shaped adapter for Turso/libSQL's documented SQL-over-HTTP protocol.
// Each call owns and closes its stream; no local files or shared transactions.
// https://docs.turso.tech/sdk/http/reference
// https://github.com/tursodatabase/libsql/blob/main/docs/HRANA_3_SPEC.md
function argument(value){
  if(value===null)return {type:'null'};
  if(typeof value==='string')return {type:'text',value};
  if(Number.isSafeInteger(value))return {type:'integer',value:String(value)};
  throw new TypeError('SQL parameters must be strings, safe integers or null.');
}
function value(cell){
  if(cell.type==='null')return null;
  if(cell.type==='text')return cell.value;
  if(cell.type==='integer'){
    const number=Number(cell.value);
    if(Number.isSafeInteger(number))return number;
    throw new Error('Database integer exceeds the safe range.');
  }
  if(cell.type==='float'&&Number.isFinite(cell.value))return cell.value;
  throw new Error('Unsupported database value.');
}
function result(data){
  return {
    results:data.rows.map(row=>Object.fromEntries(data.cols.map((col,i)=>[col.name,value(row[i])]))),
    success:true,meta:{changes:data.affected_row_count}
  };
}
function sqlError(error){
  // Keep remote response bodies/credentials out of logs, while preserving the
  // constraint names the existing API uses for duplicate signup/member limits.
  if(error.code?.includes('UNIQUE')||/UNIQUE constraint/i.test(error.message||''))return new Error('UNIQUE constraint failed.');
  if(/member limit/i.test(error.message||''))return new Error('Group member limit reached.');
  return new Error('Turso SQL operation failed.');
}
export function tursoDatabase(env=process.env,fetchImpl=fetch){
  const databaseUrl=env.TURSO_DATABASE_URL?.trim(),token=env.TURSO_AUTH_TOKEN?.trim();
  if(!databaseUrl||!token)throw new Error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
  let url;
  try{url=new URL(databaseUrl.replace(/^libsql:\/\//,'https://'));}catch{throw new Error('Invalid TURSO_DATABASE_URL.');}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'){
    throw new Error('TURSO_DATABASE_URL must be a libsql:// or https:// database origin.');
  }
  const endpoint=new URL('/v2/pipeline',url);
  async function pipeline(operation){
    const response=await fetchImpl(endpoint,{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({requests:[...operation,{type:'close'}]}),
      signal:AbortSignal.timeout(15000),redirect:'error'
    });
    if(!response.ok){
      const error=new Error('Turso HTTP request failed ('+response.status+').');
      // Keep the protocol rejection useful in server logs without exposing
      // credentials, request headers, database hostnames or bound SQL values.
      let detail;
      try{detail=await response.text();}catch{detail='Response body unavailable.';}
      const sensitive=[token,databaseUrl,url.hostname];
      for(const request of operation){
        const statements=request.batch?.steps.map(step=>step.stmt)??[request.stmt];
        for(const statement of statements)for(const arg of statement?.args??[])if(arg.value!=null)sensitive.push(String(arg.value));
      }
      for(const value of sensitive.filter(Boolean).sort((a,b)=>b.length-a.length))detail=detail.replaceAll(value,'[redacted]');
      error.protocolDetail=detail.replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[redacted]')
        .replace(/[A-Za-z0-9_-]{48,}/g,'[redacted]').replace(/[\r\n\t]+/g,' ').slice(0,600);
      error.status=response.status;
      error.operation=operation.some(request=>request.type==='batch')?'batch':'execute';
      throw error;
    }
    let data;
    try{data=await response.json();}catch{throw new Error('Invalid Turso JSON response.');}
    if(!Array.isArray(data.results)||data.results.length!==operation.length+1)throw new Error('Invalid Turso response.');
    for(const entry of data.results){if(entry.type==='error')throw sqlError(entry.error);}
    return data.results.map(entry=>entry.response);
  }
  const foreignKeys={sql:'PRAGMA foreign_keys = ON',args:[],want_rows:false};
  // Statements are opaque to callers, so only this database can batch them.
  const statements=new WeakMap();
  function prepare(sql,args=[]){
    const stmt={sql,args:args.map(argument),want_rows:true};
    async function execute(){
      const responses=await pipeline([{type:'execute',stmt:foreignKeys},{type:'execute',stmt}]);
      if(responses[1]?.type!=='execute')throw new Error('Invalid Turso statement response.');
      return result(responses[1].result);
    }
    const prepared={
      bind(...values){return prepare(sql,values);},
      all:execute,
      async first(){return (await execute()).results[0]??null;},
      run:execute
    };
    statements.set(prepared,stmt);return prepared;
  }
  return {
    prepare,
    async batch(prepared){
      if(!prepared.length)return [];
      const sqlStatements=prepared.map(statement=>{
        const stmt=statements.get(statement);
        if(!stmt)throw new TypeError('Batch statements must belong to this database.');
        return stmt;
      });
      const steps=[{stmt:foreignKeys},{stmt:{sql:'BEGIN IMMEDIATE'},condition:{type:'ok',step:0}}];
      for(const stmt of sqlStatements)steps.push({stmt,condition:{type:'ok',step:steps.length-1}});
      const commit=steps.length;
      steps.push({stmt:{sql:'COMMIT'},condition:{type:'ok',step:commit-1}});
      steps.push({stmt:{sql:'ROLLBACK'},condition:{type:'and',conds:[{type:'ok',step:1},{type:'not',cond:{type:'ok',step:commit}}]}});
      const [response]=await pipeline([{type:'batch',batch:{steps}}]);
      if(response?.type!=='batch')throw new Error('Invalid Turso batch response.');
      const {step_results:results,step_errors:errors}=response.result;
      if(!Array.isArray(results)||!Array.isArray(errors))throw new Error('Invalid Turso batch result.');
      const error=errors.find(Boolean);if(error)throw sqlError(error);
      if(!results[commit])throw new Error('Turso transaction did not commit.');
      return results.slice(2,commit).map(result);
    }
  };
}
