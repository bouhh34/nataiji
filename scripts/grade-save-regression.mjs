import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const journalSource=fs.readFileSync(new URL('../public/school-grade-journal.js',import.meta.url),'utf8');
const source=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('let markCellSaveTail='),source.indexOf("$('#student').onchange="));
function fixture(){
 const requests=[],deferred=[];
 const status={textContent:'',classList:{toggle(_,value){this.dirty=value}}};
 const button={textContent:'Save',disabled:false};
 const student={value:'0'};
 const state={activeClassId:'class-a',term:'term-1',pupils:[['1','Pupil','','','','','','pupil-1']],subjects:[['Subject',1,'Subject',30,'subject-1']],marks:[[5]],marksByTerm:{},classData:{'class-a':{}}};
 const events={},stored=new Map();
 const document={documentElement:{lang:'ar'},activeElement:null,querySelector:()=>null,addEventListener(name,callback){events[name]=callback},createElement(){return {textContent:'',type:'',onclick:null}}};
 const window={addEventListener(){},nataijiFindInvalidMark(){return false},nataijiValidateGradeValue(raw,max){const n=Number(raw);return raw===''?{ok:true,value:''}:/^(غائب|غائبة|abs|absent|absente)$/i.test(raw)?{ok:true,value:raw,absent:true}:{ok:Number.isFinite(n)&&n>=0&&n<=max,value:n}}};
 const ctx=vm.createContext({state,currentUser:{id:'owner',schoolId:'school'},document,window,navigator:{onLine:true},structuredClone,console,Event,syncBusy:false,setTimeout,localStorage:{getItem:key=>stored.get(key),setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},renderReports(){},$:s=>s==='#saveState'?status:s==='#student'?student:button,api:async(url,options)=>{requests.push({url,...JSON.parse(options.body)});return await new Promise((resolve,reject)=>deferred.push({resolve,reject}))}});
 vm.runInContext(journalSource,ctx);
 vm.runInContext('window.NataijiSchoolGradeJournal=NataijiSchoolGradeJournal',ctx);
 vm.runInContext(code,ctx);
 return {ctx,state,status,button,requests,deferred,events,edit(value,lastValid){ctx.input={value,dataset:{i:'0',j:'0',...(lastValid===undefined?{}:{lastValid})},classList:{contains:()=>false}};return vm.runInContext('persistMarkCell(input)',ctx)}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('capture-phase save uses entered value instead of old state',async()=>{
 const f=fixture();const job=f.edit('12');await tick();assert.equal(f.requests[0].value,12);f.deferred[0].resolve({ok:true});await job;
});
test('queued grades retain original class and term after navigation',async()=>{
 const f=fixture(),first=f.edit('10');await tick();const second=f.edit('11');f.state.activeClassId='class-b';f.state.term='term-2';f.deferred[0].resolve({ok:true});await first;await tick();assert.equal(f.requests[1].classId,'class-a');assert.equal(f.requests[1].term,'term-1');f.deferred[1].resolve({ok:true});await second;
});
test('success is not displayed while another save is pending',async()=>{
 const f=fixture(),first=f.edit('10');await tick();const second=f.edit('11');f.deferred[0].resolve({ok:true});await first;await tick();assert.equal(f.status.classList.dirty,true);f.deferred[1].resolve({ok:true});await second;assert.equal(f.status.classList.dirty,false);
});
test('later success does not hide an earlier failed save',async()=>{
 const f=fixture(),first=f.edit('10');await tick();const second=f.edit('11');f.deferred[0].reject(new Error('offline'));await first;await tick();f.deferred[1].resolve({ok:true});await second;assert.equal(f.status.classList.dirty,true);
});
test('manual save confirmation does not issue a bulk overwrite',async()=>{
 const f=fixture();assert.equal(typeof f.button.onclick,'function');await f.button.onclick();assert.equal(f.requests.length,0);assert.equal(f.button.disabled,false);assert.equal(f.status.classList.dirty,false);
});
test('manual save confirmation does not overwrite another class',async()=>{
 const f=fixture();f.state.activeClassId='class-b';f.state.marks=[[24]];await f.button.onclick();assert.equal(f.requests.length,0);assert.equal(f.state.marks[0][0],24);
});
test('zero, absence and blank stay distinct; invalid values are not sent',async()=>{
 const f=fixture();for(const [raw,expected] of [['0',0],['غائب','غائب'],['','']]){const job=f.edit(raw);await tick();assert.equal(f.requests.at(-1).value,expected);f.deferred.at(-1).resolve({ok:true});await job}await f.edit('31');assert.equal(f.requests.length,3);
});
test('queued saves are not sent under a different account',async()=>{
 const f=fixture(),first=f.edit('10');await tick();const second=f.edit('11');vm.runInContext("currentUser={id:'other',schoolId:'other-school'}",f.ctx);f.deferred[0].resolve({ok:true});await first;await second;assert.equal(f.requests.length,1);
});
test('manual save waits for queued single-cell writes and preserves failure',async()=>{
 const f=fixture();const cell=f.edit('10');await tick();const confirm=f.button.onclick();assert.equal(f.requests.length,1);f.deferred[0].reject(new Error('offline'));await cell;await tick();assert.equal(f.requests.length,2);
 f.deferred[1].reject(new Error('offline'));await confirm;assert.equal(f.status.classList.dirty,true);
});

test('absence button snapshots the previous mark before mobile UI mutates state',async()=>{
 const f=fixture();
 const input={dataset:{i:'0',j:'0'}};
 const row={querySelector:()=>input};
 const button={closest:selector=>selector.includes('data-page=')?button:row};
 assert.equal(typeof f.events.click,'function','capture listener for absence button must exist');
 f.events.click({target:button});
 f.state.marks[0][0]='غائب';// final-grade-entry commits BEFORE emitting change
 const job=f.edit('غائب');await tick();
 assert.equal(f.requests.length,1);
 assert.equal(f.requests[0].expectedValue,'5','must compare with saved grade before button click');
 assert.equal(f.requests[0].value,'غائب');
 f.deferred[0].resolve({ok:true});await job;
});

test('retry with identical saved mark is idempotent but distinct concurrent values still conflict',()=>{
 const server=fs.readFileSync(new URL('../src/server.js',import.meta.url),'utf8');
 const segment=server.slice(server.indexOf("app.put('/api/mark'"),server.indexOf("app.put('/api/marks'"));
 assert.match(segment,/if\(String\(current\)===String\(v\)\)/);
 assert.match(segment,/alreadySaved:true/);
 assert.match(segment,/res\.status\(409\)\.json\(\{error:'mark_conflict'/);
 assert.ok(segment.indexOf('alreadySaved:true')<segment.indexOf("mark_conflict"));
});

test('French Abs is only a display token, never an overwrite of an existing saved Arabic absence',async()=>{
 const f=fixture();f.state.marks[0][0]='غائب';const job=f.edit('Abs');await tick();
 assert.equal(f.requests[0].value,'غائب');assert.equal(f.state.marks[0][0],'غائب');
 f.deferred[0].resolve({ok:true});await job;
});
test('New French Abs maps to canonical female absence before API persistence',async()=>{
 const f=fixture();f.state.pupils[0][2]='أنثى';f.state.marks[0][0]='';
 const job=f.edit('Abs');await tick();assert.equal(f.requests[0].value,'غائبة');
 f.deferred[0].resolve({ok:true});await job;
});

test('absence button preserves the previous server value as optimistic concurrency baseline',async()=>{
 const f=fixture();f.state.marks[0][0]='غائب'; // UI click already changed local state before capture-phase save.
 const job=f.edit('Abs','5');await tick();
 assert.equal(f.requests[0].value,'غائب');assert.equal(f.requests[0].expectedValue,'5');
 f.deferred[0].resolve({ok:true});await job;
});
