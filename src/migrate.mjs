import {readFileSync} from 'node:fs';
import {q,one,run} from './db.mjs';

// Explicit setup only: never called by a request handler or deployment build.
export async function migrate(db){
  await run(db,'CREATE TABLE IF NOT EXISTS splitmate_migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const id='0000_initial';
  if(await one(db,'SELECT id FROM splitmate_migrations WHERE id=?',id))return false;
  if(await one(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='users'")){
    throw new Error('Existing schema detected. For an imported SplitMate database, skip initial migration; see docs/05-vercel-deployment.md.');
  }
  const statements=readFileSync(new URL('../drizzle/0000_initial.sql',import.meta.url),'utf8')
    .split('--> statement-breakpoint').map(sql=>q(db,sql.trim()));
  await db.batch([...statements,q(db,'INSERT INTO splitmate_migrations VALUES(?,?)',id,Date.now())]);
  return true;
}
