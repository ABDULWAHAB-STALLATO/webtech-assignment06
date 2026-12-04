import {handleApi} from './api.mjs';
import {tursoDatabase} from './turso-db.mjs';

export function createVercelHandler(getDatabase=()=>tursoDatabase()){
  let database;
  return async function fetch(request){
    try{database??=getDatabase();}
    catch{
      console.error('SplitMate database configuration is missing or invalid.');
      return Response.json({error:'Database unavailable. Please contact the site owner.'},{status:503,headers:{'Cache-Control':'no-store'}});
    }
    return handleApi(request,database);
  };
}
