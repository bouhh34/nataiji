import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {IDBFactory} from 'fake-indexeddb';
const ctx=vm.createContext({structuredClone,crypto:globalThis.crypto,Date,Math});
vm.runInContext(fs.readFileSync(new URL('../public/grade-journal.js',import.meta.url),'utf8'),ctx);
const Journal=ctx.NataijiGradeJournal,c={assignmentId:'math',term:1},empty={test:'',exam:''};
function storage(){const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map}}
test('draft survives reload, preserves zero and absence, and isolates accounts',()=>{const s=storage(),a=new Journal(s,'a');a.stage(c,'p',empty,{test:'0',exam:'ABSENT'});assert.equal(new Journal(s,'a').snapshot()[0].value.test,'0');assert.equal(new Journal(s,'b').rows.size,0);assert.equal(s.map.size,1)});
test('edits are coalesced without changing original baseline',()=>{const a=new Journal(storage(),'a');a.stage(c,'p',empty,{test:'12',exam:''});a.stage(c,'p',{test:'12',exam:''},{test:'14',exam:''});assert.equal(a.rows.size,1);assert.equal(a.snapshot()[0].expected.test,'')});
test('acknowledging an older in-flight write preserves a newer draft',()=>{const a=new Journal(storage(),'a');a.stage(c,'p',empty,{test:'12',exam:''});const sent=a.snapshot();a.stage(c,'p',empty,{test:'14',exam:''});a.ack(sent);assert.equal(a.rows.size,1);assert.equal(a.snapshot()[0].expected.test,'12');assert.equal(a.snapshot()[0].value.test,'14');a.ack(a.snapshot());assert.equal(a.rows.size,0)});
test('reverting while save is in flight sends a compensating edit',()=>{const a=new Journal(storage(),'a');a.stage(c,'p',empty,{test:'12',exam:''});const sent=a.snapshot();a.stage(c,'p',empty,empty);a.ack(sent);assert.equal(a.rows.size,1);assert.equal(a.snapshot()[0].expected.test,'12');assert.equal(a.snapshot()[0].value.test,'')});
test('contexts stay attached to their original assignment and trimester',()=>{const a=new Journal(storage(),'a');a.stage(c,'p',empty,{test:'12',exam:''});a.stage({...c,term:2},'p',empty,{test:'13',exam:''});a.stage({...c,assignmentId:'arabic'},'p',empty,{test:'14',exam:''});assert.equal(a.rows.size,3)});
test('storage failure is explicit and does not discard in-memory drafts',()=>{const s=storage();s.setItem=()=>{throw Error('quota')};const a=new Journal(s,'a');assert.equal(a.stage(c,'p',empty,{test:'12',exam:''}),false);assert.equal(a.available,false);assert.equal(a.rows.size,1)});
test('conflict resolution requires chosen server baseline, preserves local value',()=>{const a=new Journal(storage(),'a');a.stage(c,'p',empty,{test:'12',exam:''});a.resolve(a.snapshot()[0],{test:'15',exam:''},false);assert.equal(a.snapshot()[0].expected.test,'15');assert.equal(a.snapshot()[0].value.test,'12');a.resolve(a.snapshot()[0],{test:'15',exam:''},true);assert.equal(a.rows.size,0)});
test('corrupt storage is preserved and not silently overwritten',()=>{const s=storage();s.setItem('nataiji-grade-drafts-v1:a','broken');const a=new Journal(s,'a');assert.equal(a.available,false);a.stage(c,'p',empty,{test:'12',exam:''});assert.equal(s.getItem(a.key),'broken')});

test('Android migrates legacy grades and commits a newer grade before confirming a local save',async()=>{
 const idb=new IDBFactory(),legacy=storage();
 new Journal(legacy,'a').stage(c,'p',empty,{test:'0',exam:'12'});
 const a=new Journal(legacy,'a',idb);
 await a.ready;
 assert.equal(a.snapshot()[0].value.exam,'12');
 a.stage(c,'p',empty,{test:'0',exam:'15'});
 assert.equal(a.committing,true);
 assert.equal(JSON.parse(legacy.getItem(a.key)).rows[0].value.exam,'12');
 assert.equal(await a.settled(),true);
 assert.equal(a.committing,false);
 const reopened=new Journal(storage(),'a',idb);
 await reopened.ready;
 assert.equal(reopened.snapshot()[0].value.exam,'15');
 assert.equal(reopened.snapshot()[0].value.test,'0');
 await reopened.ack(reopened.snapshot());
 await reopened.settled();
 const fullySynced=new Journal(legacy,'a',idb);
 await fullySynced.ready;
 assert.equal(fullySynced.snapshot().length,0,'old localStorage must not resurrect a verified grade');
 const other=new Journal(legacy,'b',idb);
 await other.ready;
 assert.equal(other.snapshot().length,0);
});
test('Android retains an invalid legacy record for recovery without adopting an empty mirror',async()=>{
 const legacy=storage(),idb=new IDBFactory();
 legacy.setItem('nataiji-grade-drafts-v1:a','broken');
 const a=new Journal(legacy,'a',idb);
 assert.equal(await a.settled(),false);
 assert.equal(legacy.getItem(a.key),'broken');
});

test('a failed Android database open can recover committed drafts without using an empty mirror',async()=>{
 const idb=new IDBFactory(),legacy=storage(),seed=new Journal(legacy,'a',idb);
 await seed.ready;
 seed.stage(c,'p',empty,{test:'0',exam:'ABSENT'});
 assert.equal(await seed.settled(),true);
 let attempts=0;
 const interrupted={open(...args){
  if(attempts++)return idb.open(...args);
  const request={error:Error('temporary database error')};
  queueMicrotask(()=>request.onerror());
  return request;
 }};
 const reopened=new Journal(storage(),'a',interrupted);
 assert.equal(await reopened.settled(),false);
 assert.equal(reopened.stage(c,'p',empty,{test:'',exam:'12'}),false);
 assert.equal(await reopened.retry(),true);
 assert.equal(reopened.snapshot()[0].value.test,'0');
 assert.equal(reopened.snapshot()[0].value.exam,'ABSENT');
});

test('drafts restored before the roster survive its failure and render when its IDs arrive',async()=>{
 const idb=new IDBFactory(),seed=new Journal(storage(),'a',idb);
 await seed.ready;
 seed.stage(c,'p',empty,{test:'0',exam:'ABSENT'});
 seed.stage(c,'q',empty,{test:'',exam:'14'});
 await seed.settled();
 const journal=new Journal(storage(),'a',idb);
 await journal.ready;
 const source=fs.readFileSync(new URL('../public/professor-v2.js',import.meta.url),'utf8');
 let roster=[],fail=true;
 const marks={},user={id:'a'};
 const context=vm.createContext({
  professorUser:user,currentUser:user,gradeJournal:journal,professorRosterRestoreFailed:false,
  profile:{assignments:[{id:'math',classId:'room'}]},classById:()=>({students:roster}),
  marksFor:()=>marks,ensureProfessorTerm:(mark,term)=>(mark.terms[term]??={tests:[''],exam:''}),
  rosterPrefix:()=>'test-prefix',applyLocalRoster(){},renderCurrent(){},
  window:{NataijiImportStore:{async restore(){if(fail)throw Error('temporary roster failure');roster=[{id:'p'},{id:'q'}]}}}
 });
 vm.runInContext(source.slice(source.indexOf('async function restoreProfessorRoster'),source.indexOf('async function reviewRosterDraft')),context);
 context.overlayDrafts();
 assert.deepEqual(Object.keys(marks),[]);
 assert.equal(await context.restoreProfessorRoster(user),false);
 assert.equal(vm.runInContext('professorRosterRestoreFailed',context),true);
 assert.equal(journal.snapshot().length,2);
 fail=false;
 assert.equal(await context.retryProfessorLocalStorage(),true);
 assert.equal(marks.p.terms[1].tests[0],'0');
 assert.equal(marks.p.terms[1].exam,'ABSENT');
 assert.equal(marks.q.terms[1].tests[0],'');
 assert.equal(marks.q.terms[1].exam,'14');
 assert.equal(journal.snapshot().length,2);
});
