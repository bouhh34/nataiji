import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script,runInNewContext} from 'node:vm';

const annual=readFileSync(new URL('../public/annual-results-v1.js',import.meta.url),'utf8');
const batch=readFileSync(new URL('../public/two-students-a4-v1.js',import.meta.url),'utf8');
new Script(annual);
new Script(batch);

const terms=['الفصل الأول','الفصل الثاني','الفصل الثالث'];
const state={
  terms,term:terms[2],
  subjects:[['الرياضيات',6,'Mathématiques',40],['العربية',5,'Arabe',20]],
  pupils:[['1','تلميذ','ذكر']],
  marksByTerm:{[terms[0]]:[[24,12]],[terms[1]]:[[30,16]]},
  marks:[[36,18]],
};
const document={
  createElement:()=>({textContent:'',innerHTML:'',classList:{add(){}},setAttribute(){}}),
  head:{appendChild(){}},querySelector(){return null},
  querySelectorAll(){return []},addEventListener(){},
};
const win={addEventListener(){}};
const saved=JSON.stringify(state);
runInNewContext(annual,{
  state,document,window:win,localStorage:{getItem:()=>null},
  setTimeout:()=>0,clearTimeout:()=>{},
});
assert.equal(win.nataijiAnnualSubjectValue(0,0,terms[0]),'12.00','T1 reuses saved grade');
assert.equal(win.nataijiAnnualSubjectValue(0,0,terms[1]),'15.00','T2 reuses saved grade');
assert.equal(win.nataijiAnnualSubjectValue(0,0,terms[2]),'18.00','T3 reuses current grade');
assert.equal(win.nataijiAnnualSubjectResult(0,0),'16.00','T1×1 + T2×2 + T3×3 over 6');
assert.equal(win.nataijiAnnualSubjectResult(0,1),'16.33','per-subject annual average');
assert.equal(JSON.stringify(state),saved,'read-only report must not alter student marks');
state.marksByTerm[terms[0]][0][0]='';
assert.equal(win.nataijiAnnualSubjectValue(0,0,terms[0]),'—');
assert.equal(win.nataijiAnnualSubjectResult(0,0),'—','no fabricated missing term');
state.marksByTerm[terms[0]][0][0]='غائب';
assert.equal(win.nataijiAnnualSubjectValue(0,0,terms[0]),'غائب');
assert.equal(win.nataijiAnnualSubjectResult(0,0),'—','absence remains explicit');
state.marksByTerm[terms[0]][0][0]=24;
state.marks[0][0]=0;
assert.equal(win.nataijiAnnualSubjectResult(0,0),'7.00','zero is a valid saved grade');
assert.match(annual,/if\(!finalTerm\(\)\|\|!root\)return;/,'non-final bulletins unchanged');
assert.match(batch,/ta-final-matrix/,'two-per-A4 report contains annual columns');
assert.match(batch,/colspan="\$\{third\?4:1\}"/,'two-per-A4 summaries span annual columns');
const professor=readFileSync(new URL('../public/professor-v2.js',import.meta.url),'utf8');
const server=readFileSync(new URL('../src/server.js',import.meta.url),'utf8');
assert.match(server,/termAverages:term===3\?\[1,2,3\]\.map/,'server returns saved T1/T2/T3 subject averages');
const begin=professor.indexOf('function professorSecondaryBulletinTable(data,row){');
const finish=professor.indexOf('function professorCurriculumNoticePair(',begin);
assert.ok(begin>=0&&finish>begin,'professor bulletin table exists');
const view={
  profSubjectPair:()=>({ar:'الرياضيات',fr:'Mathématiques'}),
  professorRemarkPair:()=>({ar:'جيد',fr:'Bien'}),
  dualReportLabel:(ar,fr)=>ar+' / '+fr,
  reportMark:v=>v==null?'—':String(v),
  professorReportTermAverage:(a,b,avg)=>String(avg),
  resultText:v=>v==null?'—':Number(v).toFixed(2),
  esc:String,
};
runInNewContext(professor.slice(begin,finish)+'\nthis.buildProfessorBulletin=professorSecondaryBulletinTable;',view);
const subject={subject:'الرياضيات',coefficient:6};
const subjectResult={tests:[14],exam:18,average:16,annualAverage:15,termAverages:[12,14,16],weighted:90};
const finalTable=view.buildProfessorBulletin({term:3,subjects:[subject]},{subjectResults:[subjectResult],student:{}});
assert.match(finalTable,/معدل الفصل الأول/);
assert.match(finalTable,/معدل الفصل الثاني/);
assert.match(finalTable,/12\.00/,'T1 shown from saved summary');
assert.match(finalTable,/14\.00/,'T2 shown from saved summary');
assert.match(finalTable,/15\.00/,'annual subject average retained');
const firstTable=view.buildProfessorBulletin({term:1,subjects:[subject]},{subjectResults:[subjectResult],student:{}});
assert.doesNotMatch(firstTable,/historical-term-head/,'T1 keeps its original columns');
const index=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const sw=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
for(const asset of ['/annual-results-v1.js?v=24','/two-students-a4-v1.js?v=19','/professor-v2.js?v=101']){
  assert.ok(index.includes(asset)&&sw.includes(asset),'matching online/offline assets: '+asset);
}

console.log('Annual subject bulletin regression: OK');
