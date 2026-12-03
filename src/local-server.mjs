import {createServer} from 'node:http';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {localDatabase} from './local-db.mjs';
import worker from '../dist/server/index.js';
const filename=process.env.DATABASE_PATH||'data/splitmate.sqlite';
if(filename!==':memory:')mkdirSync(dirname(filename),{recursive:true});
const db=localDatabase(filename),port=Number(process.env.PORT||3000);
createServer(async(req,res)=>{
 try{
  const chunks=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>65536){res.writeHead(413);res.end('Request too large');return;}chunks.push(chunk);}
  const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
  const result=await worker.fetch(request,{DB:db});
  res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
 }catch(e){console.error(e);res.writeHead(500);res.end('Internal server error');}
}).listen(port,'0.0.0.0',()=>console.log('SplitMate running on http://localhost:'+port));
