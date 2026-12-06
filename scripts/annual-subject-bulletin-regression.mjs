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
console.log('Annual subject bulletin regression: OK');
