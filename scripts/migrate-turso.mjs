import {tursoDatabase} from '../src/turso-db.mjs';
import {migrate} from '../src/migrate.mjs';

try{
  const applied=await migrate(tursoDatabase());
  console.log(applied?'Applied SplitMate initial schema.':'SplitMate schema is already up to date.');
}catch(error){
  console.error(error.message);
  process.exitCode=1;
}
