import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import {IDBFactory, IDBKeyRange} from 'fake-indexeddb';

const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const source=read('public/student-import.js'),storage=read('public/student-import-store.js');
const styles=read('public/student-import-modal-v1.css'),scope='professor:fixture:class';
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
async function until(check){
 for(let attempt=0;attempt<100;attempt++){if(check())return;await tick()}
 assert.ok(check(),'UI did not reach the expected state');
}
async function harness({idb=new IDBFactory(),language='ar',available=true,initialRows,onSave}={}){
 const dom=new JSDOM('<!doctype html><body></body>',{url:'https://nataiji.example/',runScripts:'outside-only'});
 const w=dom.window,calls=[];
 w.localStorage.setItem('nataiji-lang',language);
 Object.assign(w,{indexedDB:idb,IDBKeyRange,structuredClone});
 w.URL.createObjectURL=()=> 'blob:fixture';
 w.URL.revokeObjectURL=()=>{};
 w.Image=class{naturalWidth=120;naturalHeight=90;set src(value){queueMicrotask(()=>this.onload())}};
 w.HTMLCanvasElement.prototype.getContext=()=>({fillRect(){},drawImage(){}});
 w.HTMLCanvasElement.prototype.toDataURL=()=> 'data:image/jpeg;base64,YQ==';
 w.fetch=async url=>{
  calls.push(url);
  return url.endsWith('/status')?{ok:true,json:async()=>({available,provider:available?'Gemini':null})}
    :{ok:true,json:async()=>({students:[{text:'محمد ولد المختار',phone:'34123456',nns:'123',uncertain:true}]})};
 };
 w.eval(storage);w.eval(source);
 const q=selector=>w.document.querySelector(selector);
 const save=onSave||((rows,{batchId,remainder})=>w.NataijiImportStore.commit(scope,{
  key:'outbox:'+batchId,count:rows.length,ids:rows.map(row=>row.id),changes:rows.map(student=>({student}))
 },remainder));
 w.nataijiStudentImport.open({scope,onSave:save,initialRows});
 await until(()=>!q('[data-text]').disabled);
 function input(selector,value){
  const field=q(selector);field.value=value;field.dispatchEvent(new w.Event('input',{bubbles:true}));
 }
 async function select(selector='[data-file]'){
  const field=q(selector);
  Object.defineProperty(field,'files',{value:[{name:'handwriting.jpg',size:123,type:'image/jpeg'}]});
  await field.onchange({target:field});
 }
 function paste(rows){input('[data-text]',rows.join('\n'));assert.equal(q('[data-review]'),null);assert.ok(q('[data-row]'))}
 return {w,q,calls,select,paste,input,close:()=>w.close()};
}
test('Arabic and French file and camera paths require affirmative Gemini consent',async()=>{
 for(const language of ['ar','fr']){
  const x=await harness({language});
  assert.ok(x.q('[data-camera]')&&x.q('[data-file]'));
  assert.equal(x.q('[data-step="1"]').getAttribute('aria-current'),'step');
  assert.ok(x.q('[data-reading-choice]').hidden);
  await x.select(language==='ar'?'[data-file]':'[data-camera]');
  assert.equal(x.q('[data-reading-choice]').hidden,false);
  assert.match(x.q('[data-smart-disclosure]').textContent,/Gemini/);
  assert.equal(x.calls.filter(url=>url.endsWith('/recognize')).length,0);
  x.q('[data-read-smart]').click();
  await until(()=>x.q('[data-row]'));
  assert.equal(x.calls.filter(url=>url.endsWith('/recognize')).length,1);
  assert.equal(x.q('[data-review]'),null);assert.ok(x.q('[data-source-field]').hidden);
  assert.equal(x.q('[data-phone]'),null);
  assert.ok(x.q('[data-hint]'));
  x.q('[data-edit]').click();
  assert.equal(x.q('[data-phone]').value,'34123456');
  assert.equal(x.q('[data-consent]').checked,false);
  x.w.addEventListener('error',event=>{throw event.error});
  x.w.fetch=async()=>{throw Error('airplane-mode')};
  x.q('[data-save]').click();
  await until(()=>x.q('[data-receipt]').textContent.includes('1'));
  const [operation]=x.w.NataijiImportStore.operations('outbox:');
  assert.equal(operation.changes[0].student.phone,'');
  assert.equal(operation.changes[0].student.sourceName,'محمد ولد المختار');
  assert.equal(operation.changes[0].student.nameFr,'Mohamed Ould El Mokhtar');
  x.close();
 }
});
test('unavailable Gemini allows manual review and never sends the image',async()=>{
 const x=await harness({available:false});
 await x.select();
 assert.ok(x.q('[data-reading-choice]').hidden);
 assert.match(x.q('[data-status]').textContent,/Gemini غير متاح/);
 assert.equal(x.calls.filter(url=>url.endsWith('/recognize')).length,0);
 x.paste(['اسم غير معروف']);
 assert.ok(x.q('[data-row]'));
 x.q('[data-save]').click();
 await until(()=>x.q('[data-receipt]').textContent.includes('1'));
 assert.equal(x.w.NataijiImportStore.operations('outbox:')[0].changes[0].student.nameFr,'');
 x.close();
});
for(const count of [25,50,100,500])test(`durably save and reopen ${count} selected pupils without network or duplicates`,async()=>{
 const idb=new IDBFactory();
 const x=await harness({idb});
 x.w.fetch=async()=>{throw Error('airplane-mode')};
 x.paste(Array.from({length:count},(_,i)=>'محمد '+i));
 assert.equal(x.w.document.querySelectorAll('[data-row]').length,count);
 assert.ok(x.q('[data-save]').textContent.includes(String(count)));
 x.q('[data-save]').click();x.q('[data-save]').click();
 await until(()=>x.q('[data-receipt]').textContent.includes(String(count)));
 x.close();
 const y=await harness({idb});
 await y.w.NataijiImportStore.restore('outbox:');
 const parts=y.w.NataijiImportStore.operations('outbox:');
 assert.equal(parts.length,Math.ceil(count/50));
 assert.equal(new Set(parts.flatMap(operation=>operation.ids)).size,count);
 assert.equal(parts.flatMap(operation=>operation.changes).length,count);
 await y.w.NataijiImportStore.acknowledge(parts[0],'failed');
 await until(()=>y.q('[data-receipt]').textContent.includes('تعذرت المزامنة'));
 for(const part of parts){
  await y.w.NataijiImportStore.acknowledge(part,'synced');
  await y.w.NataijiImportStore.acknowledge(part,'synced'); // a second tab can also receive the response
 }
 await until(()=>y.q('[data-receipt]').textContent.includes(`${count} من ${count}`));
 assert.equal(y.w.NataijiImportStore.operations('outbox:').length,0);
 y.close();
});
test('an earlier import sync error reopens as pending while the device is offline',async()=>{
 const idb=new IDBFactory(),x=await harness({idb});
 x.paste(['محمد سالم']);x.q('[data-save]').click();
 await until(()=>x.q('[data-receipt]').textContent.includes('بانتظار المزامنة'));
 const [operation]=x.w.NataijiImportStore.operations('outbox:');
 await x.w.NataijiImportStore.acknowledge(operation,'failed');
 await until(()=>x.q('[data-receipt]').textContent.includes('تعذرت المزامنة'));
 x.close();
 const y=await harness({idb});
 try{
  Object.defineProperty(y.w.navigator,'onLine',{value:false,configurable:true});
  y.w.dispatchEvent(new y.w.Event('offline'));
  await until(()=>y.q('[data-receipt]').textContent.includes('بانتظار المزامنة'));
  const {receipt}=await y.w.NataijiImportStore.load(scope);
  assert.deepEqual(receipt,{key:operation.key,count:1,verified:0,state:'failed'});
  await y.w.NataijiImportStore.restore('outbox:');
  assert.deepEqual(Array.from(y.w.NataijiImportStore.operations('outbox:'),part=>Array.from(part.ids)),[Array.from(operation.ids)]);
  Object.defineProperty(y.w.navigator,'onLine',{value:true});
  y.w.dispatchEvent(new y.w.Event('online'));
  await until(()=>y.q('[data-receipt]').textContent.includes('تعذرت المزامنة'));
  await y.w.NataijiImportStore.acknowledge(operation,'synced');
  await until(()=>y.q('[data-receipt]').textContent.includes('1 من 1'));
 }finally{y.close()}
});
test('review edits and unused pupils survive closing and reopening without changing identities',async()=>{
 const idb=new IDBFactory();
 const x=await harness({idb});
 x.paste(['محمد ولد المختار','مريم بنت سالم','عبدالله']);
 const firstId=x.q('[data-row]').dataset.id;
 x.q('[data-edit]').click();x.input('[data-fr]','Mohamed Ould El Moctar');
 x.input('[data-search]','El Moctar');assert.equal(x.w.document.querySelectorAll('[data-row]').length,1);
 x.q('[data-select-none]').click();assert.ok(x.q('[data-save]').disabled);
 x.q('[data-row] [data-field="selected"]').click();assert.equal(x.q('[data-save]').disabled,false);
 await until(()=>x.q('[data-save]').textContent.includes('(1)'));
 for(let i=0;i<100;i++){
  const {draft}=await x.w.NataijiImportStore.load(scope);
  if(draft?.rows[0].fr==='Mohamed Ould El Moctar'&&!draft.rows[1].selected)break;
  await tick();
 }
 x.close();
 const y=await harness({idb});
 assert.equal(y.q('[data-row]').dataset.id,firstId);
 assert.match(y.q('[data-row]').textContent,/Mohamed Ould El Moctar/);
 assert.ok(y.q('[data-save]').textContent.includes('(1)'));
 y.q('[data-save]').click();
 await until(()=>y.q('[data-receipt]').textContent.includes('1'));
 assert.equal(y.w.document.querySelectorAll('[data-row]').length,2);
 assert.equal(y.w.NataijiImportStore.operations('outbox:')[0].changes[0].student.sourceName,'محمد ولد المختار');
 y.close();
});
test('CSV preserves original names and optional fields through the same review',async()=>{
 const x=await harness();
 const rows=x.w.nataijiStudentImport.parseCsv('NNS;Nom;Sexe;Naissance\r\n12;"Mariam, Mint Salem";F;2016-10-10');
 assert.equal(rows.length,1);
 assert.equal(rows[0].text,'Mariam, Mint Salem');
 x.close();
 const y=await harness({initialRows:rows});
 y.q('[data-edit]').click();
 assert.equal(y.q('[data-nns]').value,'12');
 assert.equal(y.q('[data-sex]').value,'female');
 assert.equal(y.q('[data-birth]').value,'2016-10-10');
 y.close();
});
test('save error leaves the review open and never displays a local success receipt',async()=>{
 const x=await harness({onSave:async()=>{throw Error('Storage full')}});
 x.paste(['محمد سالم']);x.q('[data-save]').click();
 await until(()=>x.q('[data-status]').textContent==='Storage full');
 assert.ok(x.q('[data-row]'));assert.equal(x.q('[data-receipt]').textContent,'');
 assert.equal(x.q('[data-save]').disabled,false);x.close();
});
test('teacher and professor importer footer sits outside the scrolling area and respects Android insets',()=>{
 assert.match(styles,/minmax\(0,1fr\) auto/);
 assert.match(styles,/env\(safe-area-inset-bottom, 0px\)/);
 assert.match(source,/<\/div>\s*<footer class="nti-save-footer"/);
 assert.doesNotMatch(styles,/@media print/);
});
test('only explicitly authorized cloud recognition is used, including PDF pages',()=>{
 const backend=read('src/server.js');
 assert.match(source,/output.push\(await ocr\(canvas\)\)/);
 assert.match(source,/extract\(file,message=>setStatus\(message\),\(\)=>closed,'both',true\)/);
 assert.doesNotMatch(source,/data-read-local/);
 assert.match(backend,/if\(visionProvider\(\)!=='Gemini'\)return res.status\(503\)/);
});
test('regular student editor still requires explicit guardian consent and retains the contact controls',()=>{
 const professor=read('public/professor-v2.js');
 const editor=professor.slice(professor.indexOf('function studentEditor('),professor.indexOf('function cleanGrade('));
 assert.ok(editor.indexOf('prof-student-family-panel')<editor.indexOf('pv2StudentNns'));
 assert.match(editor,/pv2GuardianConsent/);
 assert.match(editor,/\/api\/family\/contacts/);
 assert.match(editor,/Aucun message/);
});

test('Mauritanian name fixtures support common variants without guessing mixed or unknown names',async()=>{
 const fixtures=[
  ['محمد ولد الشيخ الغزواني','ar','Mohamed Ould Cheikh El Ghazouani'],
  ['EL-MOCTAR Ould Djay','fr','المختار ولد اجاي'],
  ['Mariam, Mint Salem','fr','مريم منت سالم'],
  ['عبد  ٱلله','ar','Abdallahi'],
  ['عبداللّه ولد أحمد','ar','Abdallahi Ould Ahmed'],
  ['Aïcha Mint Salem','fr','عائشة منت سالم'],
  ['Mariem بنت سالم','ar',''],
  ['Mohamed Unknownfamily','fr','']
 ];
 const x=await harness();
 for(const [source,script,suggestion] of fixtures){
  x.paste([source]);
  x.q('[data-edit]').click();
  assert.equal(x.q(script==='ar'?'[data-fr]':'[data-ar]').value,suggestion,source);
  assert.equal(x.q(script==='ar'?'[data-ar]':'[data-fr]').value,source.replace(/\s+/g,' '),source);
  if(!x.q('[data-back]').hidden)x.q('[data-back]').click();
 }
 x.close();
});

// Independently transcribed expectations. These are synthetic combinations, not
// a list of real pupils. The two full-name examples below use public AMI forms.
const referenceGivenNames=[
 ['محمد','Mohamed','ولد'],['محمد الأمين','Mohamed Lemine','ولد'],['أحمدو','Ahmedou','ولد'],
 ['عبد الله','Abdallahi','ولد'],['عبد الرحمن','Abderrahmane','ولد'],['عبد الودود','Abdel Wedoud','ولد'],
 ['عبد القادر','Abdel Kader','ولد'],['محمدن','Mohameden','ولد'],['سيدي','Sidi','ولد'],
 ['يحيى','Yahya','ولد'],['فاطمة','Fatimetou','بنت'],['خديجة','Khadijetou','بنت'],
 ['عائشة','Aïcha','بنت'],['مريم','Mariem','بنت'],['آمنة','Amnetou','بنت'],
 ['أمينة','Amina','بنت'],['زينب','Zeinebou','بنت'],['معلومة','Maâlouma','بنت'],
 ['محمود','Mahmoud','ولد'],['إبراهيم','Ibrahim','ولد']
];
const referenceLineage=[
 ['سالم','Salem'],['علي','Ali'],['الحسن','El Hassen'],['الحسين','El Houssein'],
 ['المختار','El Mokhtar'],['الشيخ','Cheikh'],['الشيخاني','Cheikhani'],['المصطفى','El Moustapha'],
 ['الطالب','Taleb'],['يسلم','Yeslem'],['بوه','Bouh'],['الولي','El Wely'],
 ['اطول عمرو','Etoul Oumrou'],['اجاي','Djay']
];
test('500+ distinct Mauritanian name references are checked through reviewed roster persistence',async()=>{
 const pairs=referenceGivenNames.flatMap(([ar,fr,link])=>referenceLineage.flatMap(([endAr,endFr])=>{
  const latinLink=link==='ولد'?'Ould':'Mint',reverseLink=link==='ولد'?'ولد':'منت';
  const arabic=ar+' '+link+' '+endAr,latin=fr+' '+latinLink+' '+endFr;
  return [
   {source:arabic,ar:arabic,fr:latin},
   {source:latin,ar:ar+' '+reverseLink+' '+endAr,fr:latin}
  ];
 }));
 const variants=[
  ['محمد ولد الشيخ الغزواني','ar','Mohamed Ould Cheikh El Ghazouani'],
  ['El Moctar Ould Djay','fr','المختار ولد اجاي'],
  ['MOHAMMED OULD SALEM','fr','محمد ولد سالم'],
  ['Mohamed-El-Amine Ould El Hassen','fr','محمد الأمين ولد الحسن'],
  ['Mariam، Mint Salem','fr','مريم منت سالم'],
  ['Aicha Mint Moktar','fr','عائشة منت المختار'],
  ['Mériem Mint El Weli','fr','مريم منت الولي'],
  ['Fatima Mint Echeikh','fr','فاطمة منت الشيخ'],
  ['Abdallah Ould Houssein','fr','عبد الله ولد الحسين'],
  ['Yahia Ould Jayi','fr','يحيى ولد اجاي'],
  ['عَبْداللَّه ولد علي','ar','Abdallahi Ould Ali'],
  ['عبد ٱلله ولد الطالب','ar','Abdallahi Ould Taleb'],
  ['محمد، ولد الحسن','ar','Mohamed Ould El Hassen'],
  ['مريم بنت سالم‍','ar',''],
  ['مريم بنت Неведомый','ar',''],
  ['Mariem بنت علي','ar',''],
  ['Aminata UnknownLineage','fr',''],
  ['اسم غير معروف','ar','']
 ];
 for(const [source,direction,target] of variants){
  pairs.push({source,ar:direction==='ar'?source:target,fr:direction==='fr'?source:target});
 }
 const count=pairs.length;
 assert.ok(count>=500);
 assert.equal(new Set(pairs.map(row=>row.source)).size,count);
 const x=await harness();
 try{
  x.paste(pairs.map(row=>row.source));
  await until(()=>x.q('[data-status]').textContent.includes(String(count)));
  // The visible count is synchronous; IndexedDB commits asynchronously.
  let draft;
  for(let attempt=0;attempt<100;attempt++){
   ({draft}=await x.w.NataijiImportStore.load(scope));
   if(draft?.rows.length===count)break;
   await tick();
  }
  assert.ok(draft,'The full draft must be committed to IndexedDB');
  assert.equal(draft.rows.length,count);
  assert.equal(new Set(draft.rows.map(row=>row.id)).size,count);
  for(const [i,expected] of pairs.entries()){
   const {source,ar,fr}=draft.rows[i];
   assert.deepEqual({source,ar,fr},expected,expected.source);
  }
 }finally{x.close()}
});

test('identical names remain distinct and ordered in the durable bulk import',async()=>{
 const x=await harness();
 try{
  x.paste(['محمد سالم','Jean Dupont','محمد سالم','Jean Dupont']);
  assert.equal(x.w.document.querySelectorAll('[data-row]').length,4);
  x.q('[data-save]').click();
  await until(()=>x.w.NataijiImportStore.operations('outbox:').length===1);
  const rows=x.w.NataijiImportStore.operations('outbox:')[0].changes.map(c=>c.student);
  assert.deepEqual(Array.from(rows,r=>r.sourceName),['محمد سالم','Jean Dupont','محمد سالم','Jean Dupont']);
  assert.equal(new Set(rows.map(r=>r.id)).size,4);
 }finally{x.close()}
});
