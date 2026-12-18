/* Offline grade edits for the school workspace. Rows contain stable record IDs,
   values and account scope only; never pupil names, passwords or session data. */
(function(global){
 'use strict';
 class SchoolGradeJournal{
  constructor(storage,userId,durableStore){
   this.storage=storage;this.key='nataiji-school-grade-drafts-v1:'+String(userId);
   this.rows=new Map();this.available=true;this.load();
   this.legacyReadable=this.available;this.durableStore=durableStore;
   if(durableStore)this.restore();
  }
  id(r){return JSON.stringify([String(r.account),String(r.classId),String(r.term),String(r.pupilKey),String(r.subjectId)])}
  readRows(data){
   if(data.version!==1||!Array.isArray(data.rows)||data.rows.length>10000)throw Error('draft_invalid');
   const rows=new Map();
   for(const row of data.rows){
    if(!row.account||!row.classId||!row.term||!row.pupilKey||!row.subjectId||typeof row.expected!=='string'||typeof row.value!=='string'||!row.revision)throw Error('draft_invalid');
    rows.set(this.id(row),row);
   }
   return rows;
  }
  load(){
   try{const raw=this.storage.getItem(this.key);if(raw)this.rows=this.readRows(JSON.parse(raw))}
   catch{this.available=false}
  }
  restore(){
   this.ready=false;this.committing=true;
   this.lastWrite=(async()=>{
    try{
     const {draft}=await this.durableStore.load(this.key);
     if(draft)this.rows=this.readRows(draft);
     else{
      if(!this.legacyReadable)throw Error('draft_invalid');
      await this.durableStore.saveDraft(this.key,{version:1,rows:this.snapshot()});
     }
     this.available=true;this.ready=true;
    }catch{this.available=false}
    finally{this.committing=false}
   })();
   return this.lastWrite;
  }
  async settled(){
   let write;
   do{write=this.lastWrite;if(write)await write}while(write!==this.lastWrite);
   return this.available;
  }
  async retry(){
   if(await this.settled())return true;
   if(!this.durableStore)return false;
   if(!this.ready)await this.restore();
   else this.persist();
   return this.settled();
  }
  stage(context,pupilKey,subjectId,expected,value){
   if(this.durableStore&&!this.ready)return null;
   const base={account:String(context.account),classId:String(context.classId),term:String(context.term),pupilKey:String(pupilKey),subjectId:String(subjectId)},id=this.id(base),old=this.rows.get(id);
   if(!old&&this.rows.size>=10000){this.available=false;return null}
   const row={...base,expected:old?.expected??String(expected??''),value:String(value??''),revision:global.crypto?.randomUUID?.()||String(Date.now())+Math.random()};
   this.rows.set(id,row);this.persist();return structuredClone(row)
  }
  persist(){
   if(this.durableStore){
    if(!this.ready)return false;
    const data={version:1,rows:this.snapshot()};this.committing=true;
    const write=this.lastWrite.then(()=>this.durableStore.saveDraft(this.key,data))
     .then(()=>{this.available=true;this.mirror(data)},()=>{this.available=false})
     .finally(()=>{if(this.lastWrite===write)this.committing=false});
    this.lastWrite=write;
    return true;
   }
   if(!this.available)return false;
   return this.available=this.mirror({version:1,rows:this.snapshot()});
  }
  mirror(data){
   try{
    if(data.rows.length)this.storage.setItem(this.key,JSON.stringify(data));
    else this.storage.removeItem(this.key);
    return true;
   }catch{return false}
  }
  snapshot(){return structuredClone([...this.rows.values()])}
  ack(sent){for(const r of sent){const id=this.id(r),current=this.rows.get(id);if(!current)continue;if(current.revision===r.revision)this.rows.delete(id);else{current.expected=String(r.value??'');delete current.conflictValue}}return this.persist()}
  setConflict(row,currentValue){const current=this.rows.get(this.id(row));if(!current)return false;current.conflictValue=String(currentValue??'');return this.persist()}
  rebase(row,currentValue){const current=this.rows.get(this.id(row));if(!current)return false;current.expected=String(currentValue??'');delete current.conflictValue;current.revision=global.crypto?.randomUUID?.()||String(Date.now())+Math.random();return this.persist()}
  discard(row){this.rows.delete(this.id(row));return this.persist()}
 }
 global.NataijiSchoolGradeJournal=SchoolGradeJournal;
})(globalThis);
