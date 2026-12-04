// Bundle small ES modules and browser assets without third-party dependencies.
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
mkdirSync(new URL('../dist/server/',import.meta.url),{recursive:true});
mkdirSync(new URL('../dist/.openai/',import.meta.url),{recursive:true});
mkdirSync(new URL('../dist/client/',import.meta.url),{recursive:true});
for(const name of ['index.html','style.css','app.js']){
  copyFileSync(new URL('../public/'+name,import.meta.url),new URL('../dist/client/'+name,import.meta.url));
}
const modules=['src/db.mjs','src/money.mjs','src/auth.mjs','src/api.mjs'].map(path=>read(path).replace(/^import[^\n]*\n/gm,'').replace(/^export /gm,'')).join('\n');
const assets=Object.fromEntries([['/','index.html','text/html;charset=utf-8'],['/style.css','style.css','text/css;charset=utf-8'],['/app.js','app.js','text/javascript;charset=utf-8']].map(([route,name,type])=>[route,{data:read('public/'+name),type}]));
const worker=modules+'\nconst assets='+JSON.stringify(assets)+';\n'+`
export default {
 async fetch(request,env){
   const url=new URL(request.url);
   if(url.pathname.startsWith('/api/'))return handleApi(request,env.DB);
   const entry=assets[url.pathname];
   if(!entry||request.method!=='GET')return new Response('Not found',{status:404});
   return new Response(entry.data,{headers:{'Content-Type':entry.type,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
 }
};`;
writeFileSync(new URL('../dist/server/index.js',import.meta.url),worker);
copyFileSync(new URL('../.openai/hosting.json',import.meta.url),new URL('../dist/.openai/hosting.json',import.meta.url));
console.log('Built unchanged static assets for Vercel and the ES module Worker.');
