import {one,run} from './db.mjs';
const enc = new TextEncoder();
export const randomHex = (bytes=32) => [...crypto.getRandomValues(new Uint8Array(bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
export const hex = bytes => [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');
export async function sha256(str){return hex(await crypto.subtle.digest('SHA-256',enc.encode(str)));}
export async function passwordHash(password,salt) {
  const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-256'},key,256));
}
export const safeEqual = (a,b) => {
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;
  let diff=0; for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
};
export function sessionCookie(req, token='', maxAge=0) {
  return 'sid='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(new URL(req.url).protocol==='https:'?'; Secure':'');
}
export function getToken(req){return (req.headers.get('cookie')||'').match(/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/)?.[1];}
export async function currentUser(req,db) {
  const token=getToken(req); if(!token)return null;
  return one(db,'SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?',await sha256(token),Date.now());
}
export async function newSession(req,db,userId) {
  const token=randomHex(), seconds=7*24*3600;
  await run(db,'INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)',await sha256(token),userId,Date.now()+seconds*1000);
  return sessionCookie(req,token,seconds);
}
