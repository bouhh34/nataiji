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
async function enqueue(operation){
 const record={...operation,durable:true};
 await put(operationKey(record.key),record);
 pending.set(record.key,record);
}
// Keep the import atomic on device, with independently retryable server writes.
const batchSize=50;
function split(scope,operation){
 const {key,count,ids,contacts,changes,pupils,payload}=operation;
 const parts=[];
 for(let i=0;i<count;i+=batchSize){
  const end=i+batchSize,partIds=ids.slice(i,end);
  const part={...operation,key:count>batchSize?key+':'+String(parts.length).padStart(2,'0'):key,
   batchKey:key,count:partIds.length,ids:partIds,scope};
  if(changes){
   const selected=new Set(partIds);
   part.changes=changes.slice(i,end);
   part.contacts=contacts?.filter(contact=>selected.has(contact.studentKey))||[];
  }else{
   part.pupils=pupils.slice(i,end);
   part.payload={...payload,students:payload.students.slice(i,end)};
  }
  parts.push(part);
 }
 return parts;
}
async function commit(scope,operation,remainder){
 const {key,count,ids}=operation;
 const keys=(operation.changes||operation.pupils).map(row=>row.student?.id??row[7]);
 if(!count||new Set(ids).size!==count||keys.length!==count||keys.some((id,i)=>!id||id!==ids[i]))throw Error('invalid_local_import');
 const parts=split(scope,operation);
 // An interrupted save leaves either the editable draft or every outbox part.
 let inserted=false,receipt;
 try{
  await transaction('readwrite',store=>{
   const request=store.get(receiptKey(scope));
   request.onsuccess=()=>{
    if(request.result?.key===key){receipt=request.result;return}
    inserted=true;
    receipt={key,count,verified:0,state:'pending'};
    for(const part of parts)store.put(part,operationKey(part.key));
    store.put(receipt,receiptKey(scope));
    store.put(remainder,draftKey(scope));
   };
  });
 }catch(error){throw Object.assign(new Error('import_storage_failed',{cause:error}),{code:'import_storage_failed'})}
 if(inserted)for(const part of parts)pending.set(part.key,part);
 else if(receipt.state!=='synced')await restore(key);
 notify(scope);
 return receipt;
}
async function acknowledge(operation,state){
 if(operation.durable){
  if(state==='synced'){
   await transaction('readwrite',store=>store.delete(operationKey(operation.key)));
   pending.delete(operation.key);
  }
  return;
 }
 if(!operation.scope)return;
 const {key,scope,count,batchKey=key}=operation;
 await transaction('readwrite',store=>{
  const part=store.get(operationKey(key));
  part.onsuccess=()=>{
   if(!part.result)return;
   if(state==='synced')store.delete(operationKey(key));
   const request=store.get(receiptKey(scope));
   request.onsuccess=()=>{
    const receipt=request.result;
    if(receipt?.key!==batchKey||receipt.state==='synced')return;
    const verified=(receipt.verified||0)+(state==='synced'?count:0);
    const next=verified===receipt.count?'synced':state==='failed'?'failed':'pending';
    store.put({...receipt,verified,state:next},receiptKey(scope));
   };
  };
 });
 if(state==='synced')pending.delete(key);
 notify(scope);
}
window.NataijiImportStore={
 load:async scope=>({draft:await get(draftKey(scope)),receipt:await get(receiptKey(scope))}),
 saveDraft:(scope,draft)=>put(draftKey(scope),draft),
 commit,restore,operations,enqueue,acknowledge
};
})();
