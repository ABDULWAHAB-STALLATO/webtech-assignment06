// Local protocol fixture, not a live Turso service. Executes all SQL in SQLite
// while enforcing Hrana typed values, step conditions and stream closure.
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';

export const fixtureEnv={TURSO_DATABASE_URL:'libsql://splitmate.example.test',TURSO_AUTH_TOKEN:'fictional-test-token'};
export function tursoFixture(filename=':memory:'){
  const connection=new DatabaseSync(filename);
  let closed=false,requests=0;
  function encode(value){
    if(value===null)return {type:'null'};
    if(typeof value==='bigint')return {type:'integer',value:String(value)};
    if(typeof value==='number')return {type:'float',value};
    return {type:'text',value};
  }
  function decode(cell){
    switch(cell.type){
      case 'null':return null;
      case 'integer':assert.equal(typeof cell.value,'string');return BigInt(cell.value);
      case 'text':assert.equal(typeof cell.value,'string');return cell.value;
      default:throw new Error('Unexpected parameter type.');
    }
  }
  function execute({sql,args=[],want_rows=true}){
    const statement=connection.prepare(sql),cols=statement.columns().map(col=>({name:col.name}));
    if(cols.length){
      statement.setReadBigInts(true);statement.setReturnArrays(true);
      const rows=statement.all(...args.map(decode));
      return {cols,rows:want_rows?rows.map(row=>row.map(encode)):[],affected_row_count:0,last_insert_rowid:null};
    }
    const info=statement.run(...args.map(decode));
    return {cols:[],rows:[],affected_row_count:Number(info.changes),last_insert_rowid:String(info.lastInsertRowid)};
  }
  function errorData(error){return {message:error.message,code:error.errstr||'SQLITE_ERROR'};}
  return {
    connection,
    get requests(){return requests;},
    close(){connection.close();closed=true;},
    async fetch(url,options){
      assert.equal(closed,false);requests++;
      assert.equal(String(url),'https://splitmate.example.test/v2/pipeline');
      assert.equal(options.method,'POST');
      assert.equal(options.headers.Authorization,'Bearer fictional-test-token');
      assert.equal(options.headers['Content-Type'],'application/json');
      assert.equal(options.redirect,'error');
      assert.ok(options.signal instanceof AbortSignal);
      const pipeline=JSON.parse(options.body);
      assert.equal(pipeline.requests.at(-1).type,'close');
      // A fresh HTTP pipeline has a fresh connection; require each request to
      // enable foreign keys instead of relying on an earlier connection's PRAGMA.
      connection.exec('PRAGMA foreign_keys = OFF');
      const results=pipeline.requests.map(request=>{
        try{
          if(request.type==='close'){
            if(connection.isTransaction)connection.exec('ROLLBACK');
            return {type:'ok',response:{type:'close'}};
          }
          if(request.type==='execute')return {type:'ok',response:{type:'execute',result:execute(request.stmt)}};
          assert.equal(request.type,'batch');
          const step_results=[],step_errors=[];
          function allowed(condition){
            if(!condition)return true;
            if(condition.type==='ok')return step_results[condition.step]!=null;
            if(condition.type==='error')return step_errors[condition.step]!=null;
            if(condition.type==='not')return !allowed(condition.cond);
            if(condition.type==='and')return condition.conds.every(allowed);
            if(condition.type==='or')return condition.conds.some(allowed);
            throw new Error('Unexpected condition.');
          }
          for(const step of request.batch.steps){
            let result=null,error=null;
            if(allowed(step.condition)){
              try{result=execute(step.stmt);}catch(e){error=errorData(e);}
            }
            step_results.push(result);step_errors.push(error);
          }
          return {type:'ok',response:{type:'batch',result:{step_results,step_errors}}};
        }catch(e){return {type:'error',error:errorData(e)};}
      });
      assert.equal(connection.isTransaction,false,'stream must not retain a transaction');
      return Response.json({baton:null,base_url:null,results});
    }
  };
}
