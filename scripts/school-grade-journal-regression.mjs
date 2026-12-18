import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx=vm.createContext({structuredClone,crypto:globalThis.crypto,Date,Math});
vm.runInContext(fs.readFileSync(new URL('../public/school-grade-journal.js',import.meta.url),'utf8'),ctx);
const Journal=ctx.NataijiSchoolGradeJournal;
function storage(){const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map}}
const context={account:'["user-a","school-a",""]',classId:'class-a',term:'term-1'};

test('grade drafts survive reload and remain account scoped',()=>{
 const s=storage(),a=new Journal(s,'user-a');a.stage(context,'p-1','math','', '0');
 assert.equal(new Journal(s,'user-a').snapshot()[0].value,'0');assert.equal(new Journal(s,'user-b').snapshot().length,0);
});
test('rapid edits keep the original server baseline and acknowledge safely',()=>{
 const j=new Journal(storage(),'user-a'),first=j.stage(context,'p-1','math','5','12');
 j.stage(context,'p-1','math','12','14');assert.equal(j.snapshot()[0].expected,'5');
 j.ack([first]);assert.equal(j.snapshot()[0].expected,'12');assert.equal(j.snapshot()[0].value,'14');
 j.ack(j.snapshot());assert.equal(j.snapshot().length,0);
});
test('a conflict is held until the user rebases or discards it',()=>{
 const j=new Journal(storage(),'user-a'),r=j.stage(context,'p-1','math','5','12');
 j.setConflict(r,'15');assert.equal(j.snapshot()[0].conflictValue,'15');
 j.rebase(r,'15');assert.equal(j.snapshot()[0].expected,'15');assert.equal(j.snapshot()[0].value,'12');
 j.discard(j.snapshot()[0]);assert.equal(j.snapshot().length,0);
});
test('storage failure remains visible and drafts are not reported as durable',()=>{
 const s=storage();s.setItem=()=>{throw Error('quota')};const j=new Journal(s,'user-a');
 j.stage(context,'p-1','math','5','12');assert.equal(j.available,false);assert.equal(j.snapshot().length,1);
});

test('manual and reconnect synchronization must pass through one serialized queue',async()=>{
 const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const first=app.indexOf('let schoolGradeFlushTail=Promise.resolve()');
 const second=app.indexOf('async function runSchoolGradeFlush(',first);
 assert.ok(first>0&&second>first);
 const wrapper=app.slice(first,second);
 assert.match(wrapper,/function flushSchoolGradeJournal\(contextFilter=null\)/);
 assert.match(wrapper,/schoolGradeFlushTail\.catch\(\(\)=>\{\}\)\.then\(\(\)=>runSchoolGradeFlush\(contextFilter\)\)/);
 assert.match(app,/window\.addEventListener\('online',\(\)=>\{void flushSchoolGradeJournal\(\)\}\)/);
 // Exercise the exact queue pattern with delayed simulated requests.
 let active=0,peak=0;
 let tail=Promise.resolve();
 const calls=[];
 const execute=n=>{
  const run=tail.catch(()=>{}).then(async()=>{
   active++;peak=Math.max(peak,active);calls.push(n);
   await new Promise(resolve=>setTimeout(resolve,5));active--;
  });
  tail=run;return run
 };
 await Promise.all([execute('auto'),execute('manual'),execute('retry')]);
 assert.equal(peak,1);
 assert.deepEqual(calls,['auto','manual','retry']);
});

test('school drafts are confirmed only after a durable write and recover without a localStorage mirror',async()=>{
 const rows=new Map(),legacy=storage();
 let complete,fail=false;
 const store={
  async load(key){return {draft:structuredClone(rows.get(key))}},
  async saveDraft(key,data){
   if(fail)throw Error('temporary IndexedDB failure');
   if(complete)await complete;
   rows.set(key,structuredClone(data));
  }
 };
 const school=new Journal(legacy,'user-a',store);
 assert.equal(await school.settled(),true);
 let release;
 complete=new Promise(resolve=>{release=resolve});
 school.stage(context,'p-1','math','','0');
 assert.equal(school.committing,true);
 assert.equal(rows.get(school.key).rows.length,0);
 release();assert.equal(await school.settled(),true);
 const reopened=new Journal(storage(),'user-a',store);
 await reopened.settled();
 assert.equal(reopened.snapshot()[0].value,'0');
 fail=true;
 reopened.stage(context,'p-2','math','','غائب');
 assert.equal(await reopened.settled(),false);
 assert.equal(reopened.snapshot().length,2);
 fail=false;
 assert.equal(await reopened.retry(),true);
 const again=new Journal(storage(),'user-a',store);
 assert.equal(await again.settled(),true);
 assert.deepEqual(Array.from(again.snapshot(),row=>row.value),['0','غائب']);
});

test('school grade overlay ignores temporarily absent pupils and applies their drafts after the roster arrives',()=>{
 const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const env=vm.createContext({gradeAccount:()=>context.account,getSchoolGradeJournal:()=>journal});
 const journal=new Journal(storage(),'user-a');
 journal.stage(context,'new-key','math','','0');
 vm.runInContext(app.slice(app.indexOf('function overlaySchoolGradeDrafts'),app.indexOf('function rowsForGradeContext')),env);
 const state={activeClassId:'class-a',term:'term-1',pupils:[],subjects:[['math','','','','math']],marks:[],
  classData:{'class-a':{marksByTerm:{}}},marksByTerm:{}};
 env.overlaySchoolGradeDrafts(state);
 assert.equal(state.marks.length,0);
 assert.equal(journal.snapshot().length,1);
 state.pupils=[['','new pupil','','','','',null,'new-key']];
 env.overlaySchoolGradeDrafts(state);
 assert.equal(state.marks[0][0],'0');
 assert.equal(state.classData['class-a'].marksByTerm['term-1'][0][0],'0');
});
