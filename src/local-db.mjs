import { DatabaseSync } from 'node:sqlite';
import {readFileSync} from 'node:fs';
export function localDatabase(filename=':memory:'){
  const connection=new DatabaseSync(filename);
  connection.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  if(!connection.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get()){
    connection.exec(readFileSync(new URL('../drizzle/0000_initial.sql',import.meta.url),'utf8'));
  }
  function prepare(sql, args=[]){
    return {
      bind(...values){return prepare(sql,values);},
      async all(){return {results:connection.prepare(sql).all(...args)};},
      async first(){return connection.prepare(sql).get(...args)??null;},
      async run(){return exec();},
      _exec:exec
    };
    function exec(){const result=connection.prepare(sql).run(...args);return {success:true,meta:{changes:Number(result.changes)}};}
  }
  return {
    prepare,
    async batch(statements){
      connection.exec('BEGIN');
      try{const results=statements.map(s=>s._exec());connection.exec('COMMIT');return results;}
      catch(err){connection.exec('ROLLBACK');throw err;}
    },
    close(){connection.close();}
  };
}
