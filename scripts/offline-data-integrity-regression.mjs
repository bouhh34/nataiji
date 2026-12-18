import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
import {applyRosterChanges,removeAndRenumberProfessorPupil,retainLegacyRoster} from '../src/professor-roster-integrity.js';

const pupil=(id,nns,callNumber)=>({id,name:'محمد سالم',nameFr:'Mohamed Salem',nns,callNumber,sex:'',birthDate:''});
test('homonyms keep independent identities and retries are idempotent',()=>{
 const a=pupil('a','NNS-1',1),b=pupil('b','NNS-2',1);
 const first=applyRosterChanges([a],[{student:b,expected:null,autoCall:true}]);
 assert.deepEqual(first.students.map(row=>[row.id,row.callNumber]),[['a',1],['b',2]]);
 const retry=applyRosterChanges(first.students,[{student:{...b,callNumber:1},expected:null,autoCall:true}]);
 assert.deepEqual(retry.students,first.students);
});
test('a concurrent edit conflicts, a duplicate NNS cannot partially mutate the roster',()=>{
 const a=pupil('a','NNS-1',1),b=pupil('b','NNS-2',2);
 const roster=[a,b],current={...a,name:'حديث'};
 assert.throws(()=>applyRosterChanges([current,b],[{student:{...a,name:'نسخة قديمة'},expected:a}]),/professor_roster_conflict/);
 assert.throws(()=>applyRosterChanges(roster,[{student:pupil('c','NNS-3',3),expected:null},{student:pupil('d','NNS-2',4),expected:null}]),/professor_duplicate_nns/);
 assert.deepEqual(roster.map(row=>row.id),['a','b']);
});
test('legacy snapshots retain existing rows, identity and assignments',()=>{
 const a=pupil('a','NNS-1',1),b=pupil('b','NNS-2',2);
 const before={classes:[{id:'room',students:[a,b]}],assignments:[{id:'math'}]};
 const result=retainLegacyRoster(before,{classes:[{id:'room',students:[{...a,name:'قديم'}]}],assignments:[]});
 assert.deepEqual(result.classes[0].students,[a,b]);
 assert.deepEqual(result.assignments,[{id:'math'}]);
});
test('explicit deletion compacts the current call order and a replay preserves subsequent edits',()=>{
 const list=[pupil('third','C',8),pupil('first','A',2),pupil('second','B',4),pupil('no-call','D',null)];
 const compact=removeAndRenumberProfessorPupil(list,'second');
 assert.deepEqual(compact.students.map(row=>[row.id,row.nns,row.callNumber]),[['first','A',1],['third','C',2],['no-call','D',3]]);
 const reordered=applyRosterChanges(compact.students,[{student:{...compact.students[1],callNumber:7},expected:compact.students[1]}]).students;
 assert.equal(removeAndRenumberProfessorPupil(reordered,'second').students,reordered);
 assert.equal(applyRosterChanges(compact.students,[{student:{...list[0],name:'Edited on device two'},expected:list[0]}]).students[1].callNumber,2);
 assert.throws(()=>applyRosterChanges(compact.students,[{student:{...list[0],callNumber:7},expected:list[0]}]),/professor_roster_conflict/);
});
test('cached collective reports drop deleted pupils and rank surviving grades by stable ID',()=>{
 const source=fs.readFileSync(new URL('../public/professor-v2.js',import.meta.url),'utf8');
 const helper=source.slice(source.indexOf('function collectiveReportFromCache'),source.indexOf('async function renderResults'));
 const context=vm.createContext({});
 vm.runInContext(helper,context);
 const third=pupil('third','C',3),second=pupil('second','B',2);
 const students=[
  {student:pupil('first','A',1),general:18,rank:1,officialReady:true,complete:true},
  {student:second,general:12,rank:2,officialReady:true,complete:true},
  {student:third,general:8,rank:3,officialReady:false,complete:false}
 ];
 const result=context.collectiveReportFromCache({students},[{...second,callNumber:1},{...third,callNumber:2}]);
 assert.deepEqual(Array.from(result.students,s=>[s.student.id,s.student.callNumber,s.rank,s.general]),[['second',1,1,12],['third',2,2,8]]);
 assert.equal(result.classAverage,10);
 assert.equal(result.officialClassAverage,12);
 assert.equal(result.totalStudents,2);
 assert.equal(students[1].rank,2);
});
test('two open grade journals preserve different pupils and acknowledgments',()=>{
 const ctx=vm.createContext({structuredClone,crypto:globalThis.crypto});
 vm.runInContext(fs.readFileSync(new URL('../public/grade-journal.js',import.meta.url),'utf8'),ctx);
 const rows=new Map(),storage={get length(){return rows.size},key:i=>[...rows.keys()][i],getItem:k=>rows.get(k)??null,setItem:(k,v)=>rows.set(k,v),removeItem:k=>rows.delete(k)};
 const a=new ctx.NataijiGradeJournal(storage,'owner'),b=new ctx.NataijiGradeJournal(storage,'owner');
 const subject={assignmentId:'math',term:1},empty={test:'',exam:''};
 a.stage(subject,'a',empty,{test:'0',exam:'10'});
 b.stage(subject,'b',empty,{test:'12',exam:'ABSENT'});
 assert.deepEqual(Array.from(a.snapshot(),r=>r.studentId),['a','b']);
 a.ack([a.snapshot()[0]]);
 assert.deepEqual(Array.from(b.snapshot(),r=>r.studentId),['b']);
});
test('native report markup embeds the seal once even across two pages',()=>{
 const root={nodeType:1,matches:()=>false,querySelectorAll:()=>[]},window={};
 const ctx=vm.createContext({window,document:{body:root,documentElement:root},MutationObserver:class{observe(){}}});
 vm.runInContext(fs.readFileSync(new URL('../public/official-seal-v1.js',import.meta.url),'utf8'),ctx);
 const img='<img src="/1280px-National_Seal_of_Mauritania.svg.png" alt="Seal">';
 const one=window.nataijiEmbedOfficialSeal('<html><body>'+img+'</body></html>');
 assert.match(one,/<img src="data:image\/webp;base64,/);
 const multiple=window.nataijiEmbedOfficialSeal('<html><body>'+img+img+'</body></html>');
 assert.equal((multiple.match(/data:image\/webp;base64,/g)||[]).length,1);
 assert.equal((multiple.match(/<use href="#nataiji-seal-image"/g)||[]).length,2);
});

test('queued edits follow a remapped auto-call without changing explicit call edits',()=>{
 const source=fs.readFileSync(new URL('../public/professor-v2.js',import.meta.url),'utf8');
 const helper=source.slice(source.indexOf('function rebaseRosterCall'),source.indexOf('async function syncRoster'));
 const seed=pupil('new','NNS-1',2),later={...seed,name:'Updated'},manual={...later,callNumber:8};
 const edits=[
  {key:'edit-name',createdAt:2,classId:'class',changes:[{expected:seed,student:later}]},
  {key:'edit-call',createdAt:3,classId:'class',changes:[{expected:later,student:manual}]},
  {key:'other-room',createdAt:4,classId:'other',changes:[{expected:seed,student:later}]}
 ];
 const stored=new Map(edits.map(row=>[row.key,JSON.stringify(row)]));
 const ctx={pendingRoster:()=>structuredClone(edits),localStorage:{getItem:key=>stored.get(key),setItem:(key,value)=>stored.set(key,value)}};
 vm.runInNewContext(helper,ctx);
 ctx.reconcileQueuedRosterCalls('owner',{createdAt:1,classId:'class',changes:[{expected:null,student:seed,autoCall:true}]},new Map([[seed.id,{...seed,callNumber:4}]]));
 const read=key=>JSON.parse(stored.get(key)).changes[0];
 assert.equal(read('edit-name').expected.callNumber,4);
 assert.equal(read('edit-name').student.callNumber,4);
 assert.equal(read('edit-call').expected.callNumber,4);
 assert.equal(read('edit-call').student.callNumber,8);
 assert.equal(read('other-room').expected.callNumber,2);
});
