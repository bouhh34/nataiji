/* Durable, account-scoped drafts. No credentials or pupil names are stored. */
(function(global){
 'use strict';
 class GradeJournal {
  constructor(storage,userId,indexedDB,onState){
   this.storage=storage;this.key='nataiji-grade-drafts-v1:'+String(userId);this.prefix=this.key+':row:';
   this.rows=new Map();this.available=true;this.load();this.legacyReadable=this.available;
   this.onState=onState;
   if(indexedDB){
    this.indexedDB=indexedDB;
    this.restoreDurable();
   }
  }
  restoreDurable(){
   this.committing=true;
   this.ready=this.openDurable(this.indexedDB).then(db=>{
    this.db=db;this.durableFailed=false;this.available=true;
   },()=>{
    this.durableFailed=true;this.available=false;
   }).finally(()=>{
    this.committing=false;this.onState?.();
   });
   this.lastWrite=this.ready;
   return this.ready;
  }
  async retry(){
   await this.settled();
   if(this.available)return true;
   if(!this.indexedDB)return false;
   if(this.durableFailed)await this.restoreDurable();
   else this.commitDurable();
   return this.settled();
  }
  id(r){return JSON.stringify([String(r.assignmentId),Number(r.term),String(r.studentId)])}
  pair(r){return {test:String(r?.test??''),exam:String(r?.exam??'')}}
  load(){
   if(this.ready||!this.available)return;
   try{
    const raw=this.storage.getItem(this.key),data=raw?JSON.parse(raw):{version:1,rows:[]};
    if(data.version!==1||!Array.isArray(data.rows))throw Error('draft_invalid');
    const rows=new Map();
    const add=r=>{
     if(!r.assignmentId||!r.studentId||![1,2,3].includes(r.term)||!r.expected||!r.value)throw Error('draft_invalid');
     rows.set(this.id(r),r);
    };
    for(const row of data.rows)add(row);
    if(this.storage.key){
     for(let i=0;i<this.storage.length;i++){
      const key=this.storage.key(i);
      if(!key?.startsWith(this.prefix))continue;
      const value=JSON.parse(this.storage.getItem(key));
      if(value==null)rows.delete(key.slice(this.prefix.length));else add(value);
     }
    }
    this.rows=rows;
   }catch{this.available=false}
  }
  openDatabase(indexedDB){
   return new Promise((resolve,reject)=>{
    const request=indexedDB.open('nataiji-professor-grade-drafts',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('accounts');
    request.onsuccess=()=>{
     const db=request.result;
     db.onversionchange=()=>{db.close();if(this.db===db)this.db=null};
     resolve(db);
    };
    request.onerror=()=>reject(request.error);
   });
  }
  async openDurable(indexedDB){
   const db=await this.openDatabase(indexedDB);
   const legacy=[...this.rows.values()];
   let rows;
   try{rows=await new Promise((resolve,reject)=>{
    const tx=db.transaction('accounts','readwrite',{durability:'strict'}),store=tx.objectStore('accounts');
    const request=store.get(this.key);
    request.onsuccess=()=>{
     if(request.result!==undefined)return;
     if(!this.legacyReadable){tx.abort();return}
     store.put(legacy,this.key);
    };
    tx.oncomplete=()=>resolve(request.result??legacy);
    tx.onabort=()=>reject(tx.error);
   })}catch(error){db.close();throw error}
   this.rows=new Map(rows.map(row=>[this.id(row),row]));
   this.available=true;
   this.mirror(rows);
   return db;
  }
  mirror(rows){
   // Keep the old aggregate readable if a cached shell predates IndexedDB.
   // IndexedDB remains authoritative on this Android shell.
   try{
    const stale=[];
    for(let i=0;i<this.storage.length;i++){
     const key=this.storage.key(i);
     if(key?.startsWith(this.prefix))stale.push(key);
    }
    if(rows.length)this.storage.setItem(this.key,JSON.stringify({version:1,rows}));
    else this.storage.removeItem(this.key);
    for(const key of stale)this.storage.removeItem(key);
   }catch{}
  }
  commitDurable(){
   if(this.durableFailed)return false;
   const rows=this.snapshot();
   this.committing=true;
   const commit=this.lastWrite.then(async()=>{
    if(!this.db)this.db=await this.openDatabase(this.indexedDB);
    return new Promise((resolve,reject)=>{
    const tx=this.db.transaction('accounts','readwrite',{durability:'strict'});
    tx.objectStore('accounts').put(rows,this.key);
    tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
   }).then(()=>{this.available=true;this.mirror(rows)},()=>{this.available=false}).finally(()=>{
    if(this.lastWrite===commit){this.committing=false;this.onState?.()}
   });
   this.lastWrite=commit;
   return true;
  }
  async settled(){
   let write;
   do{write=this.lastWrite;if(write)await write}while(write!==this.lastWrite);
   return this.available;
  }
  write(id){
   if(this.ready)return this.commitDurable();
   try{
    if(!this.available)throw Error('draft_unavailable');
    const rowKey=this.prefix+id;
    if(this.storage.key)this.storage.setItem(rowKey,JSON.stringify(this.rows.get(id)??null));
    if(this.rows.size)this.storage.setItem(this.key,JSON.stringify({version:1,rows:[...this.rows.values()]}));
    else this.storage.removeItem(this.key);
    if(this.storage.key&&!this.rows.has(id))this.storage.removeItem(rowKey);
    return true;
   }catch{this.available=false;return false}
  }
  stage(context,studentId,expected,value,field){
   if(this.indexedDB&&(this.durableFailed||!this.db&&this.committing))return false;
   this.load();
   const row={assignmentId:String(context.assignmentId),term:Number(context.term),studentId:String(studentId)},id=this.id(row),old=this.rows.get(id),base=old?.expected||this.pair(expected),next=this.pair(value);
   if(old&&field&&Object.hasOwn(next,field)){
    const other=field==='test'?'exam':'test';next[other]=old.value[other];
   }
   if(!old&&JSON.stringify(base)===JSON.stringify(next))return this.available;
   this.rows.set(id,{...row,expected:base,value:next,revision:global.crypto?.randomUUID?.()||String(Date.now())+Math.random()});
   return this.write(id);
  }
  snapshot(){this.load();return structuredClone([...this.rows.values()])}
  ack(sent){
   for(const row of sent){
    this.load();
    const id=this.id(row),current=this.rows.get(id);
    if(!current)continue;
    if(current.revision===row.revision)this.rows.delete(id);
    else{
     current.expected=this.pair(row.value);
     if(JSON.stringify(current.expected)===JSON.stringify(current.value))this.rows.delete(id);
    }
    if(!this.write(id))return false;
   }
   return this.available;
  }
  resolve(row,current,useServer){
   this.load();
   const id=this.id(row),draft=this.rows.get(id);
   if(!draft)return false;
   if(useServer)this.rows.delete(id);
   else{draft.expected=this.pair(current);draft.revision=global.crypto?.randomUUID?.()||String(Date.now())+Math.random()}
   return this.write(id);
  }
  clear(){
   if(this.ready){this.rows.clear();return this.commitDurable()}
   const keys=[];
   if(this.storage.key)for(let i=0;i<this.storage.length;i++){
    const key=this.storage.key(i);
    if(key?.startsWith(this.prefix))keys.push(key);
   }
   for(const key of keys)this.storage.removeItem(key);
   this.storage.removeItem(this.key);this.rows.clear();this.available=true;
  }
 }
 global.NataijiGradeJournal=GradeJournal;
})(globalThis);
