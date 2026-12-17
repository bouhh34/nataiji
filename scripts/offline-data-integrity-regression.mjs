import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
import {applyRosterChanges,retainLegacyRoster} from '../src/professor-roster-integrity.js';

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
