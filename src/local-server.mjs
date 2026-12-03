import {createServer} from 'node:http';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {localDatabase} from './local-db.mjs';
import worker from '../dist/server/index.js';
const filename=process.env.DATABASE_PATH||'data/splitmate.sqlite';
if(filename!==':memory:')mkdirSync(dirname(filename),{recursive:true});
const option=(name,fallback)=>{const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:fallback;};
const db=localDatabase(filename),port=Number(option('--port',process.env.PORT||3000)),host=option('--host','0.0.0.0');
createServer(async(req,res)=>{
 try{
  const chunks=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>65536){res.writeHead(413);res.end('Request too large');return;}chunks.push(chunk);}
  const request=new Request('http://'+req.headers.host+req.url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
  const result=await worker.fetch(request,{DB:db});
  res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
 }catch(e){console.error(e);res.writeHead(500);res.end('Internal server error');}
}).listen(port,host,()=>console.log('SplitMate running on http://localhost:'+port));
