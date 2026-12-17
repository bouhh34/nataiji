/* Import drafts and their outbox use committed IndexedDB transactions. */
(()=>{
'use strict';
const pending=new Map();
let database;
function connect(){
 if(!database)database=new Promise((resolve,reject)=>{
  const request=indexedDB.open('nataiji-student-import',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('records');
  request.onsuccess=()=>{
   const db=request.result;
   db.onversionchange=()=>{db.close();database=null};
   resolve(db);
  };
  request.onerror=()=>reject(request.error);
 }).catch(error=>{database=null;throw error});
 return database;
}
async function transaction(mode,work){
 const db=await connect();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('records',mode,mode==='readwrite'?{durability:'strict'}:undefined);
  const result=work(tx.objectStore('records'));
  tx.oncomplete=()=>resolve(result?.result);
  tx.onabort=tx.onerror=()=>reject(tx.error||Error('import_storage_failed'));
 });
}
const notify=scope=>window.dispatchEvent(new CustomEvent('nataiji-import-state',{detail:scope}));
const draftKey=scope=>'draft:'+scope;
const receiptKey=scope=>'receipt:'+scope;
const operationKey=key=>'operation:'+key;
const get=key=>transaction('readonly',store=>store.get(key));
const put=(key,value)=>transaction('readwrite',store=>store.put(value,key));
async function restore(prefix){
 const root=operationKey(prefix);
 const rows=await transaction('readonly',store=>store.getAll(IDBKeyRange.bound(root,root+'\uffff')));
 for(const row of rows)if(!pending.has(row.key))pending.set(row.key,row);
}
function operations(prefix){return [...pending.values()].filter(row=>row.key.startsWith(prefix))}
async function commit(scope,operation,remainder){
 const {key,count,ids}=operation;
 const keys=(operation.changes||operation.pupils).map(row=>row.student?.id??row[7]);
 const unique=new Set(ids),actual=new Set(keys);
 if(!count||unique.size!==count||actual.size!==count||keys.length!==count||keys.some(id=>!id||!unique.has(id)))throw Error('invalid_local_import');
 // Atomic receipt + outbox + remaining draft. An interrupted save leaves either
 // the editable draft or the complete queued operation.
 let retained,receipt;
 try{
  await transaction('readwrite',store=>{
   const request=store.get(receiptKey(scope));
   request.onsuccess=()=>{
    if(request.result?.key===key){
     receipt=request.result;
     const existing=store.get(operationKey(key));
     existing.onsuccess=()=>{retained=existing.result};
     return;
    }
    retained={...operation,scope};
    receipt={key,count,state:'pending'};
    store.put(retained,operationKey(key));
    store.put(receipt,receiptKey(scope));
    store.put(remainder,draftKey(scope));
   };
  });
 }catch(error){throw Object.assign(new Error('import_storage_failed',{cause:error}),{code:'import_storage_failed'})}
 if(retained)pending.set(key,retained);
 notify(scope);
 return receipt;
}
async function acknowledge(operation,state){
 if(!operation.scope)return;
 const {key,scope,count}=operation;
 await transaction('readwrite',store=>{
  const request=store.get(receiptKey(scope));
  request.onsuccess=()=>{
   if(request.result?.key===key&&request.result.state!=='synced')store.put({key,count,state},receiptKey(scope));
   if(state==='synced')store.delete(operationKey(key));
  };
 });
 if(state==='synced')pending.delete(key);
 notify(scope);
}
window.NataijiImportStore={
 load:async scope=>({draft:await get(draftKey(scope)),receipt:await get(receiptKey(scope))}),
 saveDraft:(scope,draft)=>put(draftKey(scope),draft),
 commit,restore,operations,acknowledge
};
})();
