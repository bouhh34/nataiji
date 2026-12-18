import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';

const origin=process.env.NATAIJI_TEST_URL||'http://127.0.0.1:3222';
assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const browser=await chromium.launch();
const context=await browser.newContext({viewport:{width:360,height:640},isMobile:true,hasTouch:true,locale:'ar'});
const request=context.request;
const api=async(path,method='GET',data)=>{
 const response=await request.fetch(origin+path,{method,data});
 assert.ok(response.ok(),method+' '+path+': '+response.status());
 return response.json();
};
const roster=async id=>(await api('/api/professor/profile')).profile.classes.find(cls=>cls.id===id).students;
const page=await context.newPage();
const importModal=page.locator('.nataiji-student-import-modal');
const layouts=[[320,568],[360,640],[390,844],[412,915]];
function rosterPdf(){
 const content='BT /F1 16 Tf 40 720 Td (Synthetic roster) Tj ET';
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
 ];
 let pdf='%PDF-1.4\n';
 const offsets=objects.map((object,i)=>{const offset=pdf.length;pdf+=`${i+1} 0 obj\n${object}\nendobj\n`;return offset});
 const xref=pdf.length;
 pdf+=`xref\n0 6\n0000000000 65535 f \n${offsets.map(offset=>String(offset).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${xref}\n%%EOF\n`;
 return Buffer.from(pdf);
}
async function schoolCsv(){
 const school=await browser.newContext({viewport:{width:360,height:640},locale:'ar'});
 const call=async(path,method='GET',data)=>{
  const response=await school.request.fetch(origin+path,{method,data});
  assert.ok(response.ok(),method+' '+path+': '+response.status());
  return response.json();
 };
 const tab=await school.newPage(),classId='primary',term='الفصل الأول';
 await call('/api/auth/register','POST',{name:'CSV QA',email:`csv-${crypto.randomUUID()}@example.com`,password:'Import-QA-90210',school:'CSV QA'});
 await call('/api/account/profile-type','POST',{type:'teacher'});
 await call('/api/structure','PUT',{structure:{classes:[{id:classId,name:'1AF CSV',code:'1AF'}],terms:[term],activeClassId:classId,term}});
 const key='auto-'+crypto.randomUUID();
 await call('/api/pupils','POST',{classId,clientKey:key,pupil:['OLD','اسم سابق','','','Original',1,'',key],compact:true});
 await call('/api/subjects','PUT',{classId,subjects:[['الرياضيات',1,'','Mathématiques','math']]});
 await call('/api/marks','PUT',{classId,term,marks:[['14']]});
 await tab.goto(origin,{waitUntil:'domcontentloaded'});
 await tab.waitForFunction(()=>typeof state!=='undefined'&&state.activeClassId==='primary'&&state.pupils.length===1);
 await tab.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await school.setOffline(true);
 await tab.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await tab.locator('#importFile').setInputFiles({name:'roster.csv',mimeType:'text/csv',buffer:Buffer.from(`NNS;Nom;Sexe;Date
A-1;محمد سالم;M;2016-01-01
A-2;محمد سالم;M;2016-02-02`)});
 const modal=tab.locator('.nataiji-student-import-modal');
 await modal.locator('[data-save]').click();
 await tab.waitForFunction(()=>document.querySelector('[data-receipt]')?.textContent.includes('بانتظار المزامنة'));
 await modal.locator('[data-done]').click();
 assert.deepEqual(await tab.evaluate(()=>({ids:state.pupils.map(row=>row[0]),mark:state.marks[0][0]})),{ids:['OLD','A-1','A-2'],mark:'14'});
 await school.setOffline(false);await tab.evaluate(()=>window.dispatchEvent(new Event('online')));
 await tab.waitForFunction(async()=>{
  try{return (await (await fetch('/api/state?classId=primary')).json()).state.pupils.length===3}catch{return false}
 });
 const {state}=await call('/api/state?classId=primary');
 assert.deepEqual(state.pupils.map(row=>row[0]),['OLD','A-1','A-2']);
 assert.equal(state.marks[0][0],'14');
 const [old,first,second]=state.pupils;
 await call('/api/pupils/'+first[7],'PUT',{classId,expected:first,pupil:first.map((value,index)=>index===5?7:value),compact:true});
 await call('/api/marks','PUT',{classId,term,marks:[['14'],['17'],['11']]});
 await tab.reload({waitUntil:'domcontentloaded'});
 await tab.waitForFunction(()=>state.pupils.some(row=>row[5]===7)&&state.marks[1]?.[0]==='17');
 await school.setOffline(true);
 await tab.locator('[data-view="students"]:visible').first().click();
 await tab.locator('#list .nataiji-delete-pupil').first().evaluate(button=>button.click());
 await tab.locator('.nataiji-power-modal .confirm').click();
 const projection=()=>({calls:state.pupils.map(pupil=>[pupil[7],pupil[5]]),marks:state.marks.map(row=>row[0])});
 const expected={calls:[[second[7],1],[first[7],2]],marks:['11','17']};
 await tab.waitForFunction(()=>state.pupils.length===2);
 assert.deepEqual(await tab.evaluate(projection),expected);
 await tab.reload({waitUntil:'domcontentloaded'});
 await tab.waitForFunction(()=>state.pupils.length===2&&state.marks[1]?.[0]==='17');
 assert.deepEqual(await tab.evaluate(projection),expected);
 await school.setOffline(false);await tab.evaluate(()=>window.dispatchEvent(new Event('online')));
 let after;
 for(let attempt=0;attempt<60;attempt++){
  after=(await call('/api/state?classId=primary')).state;
  if(after.pupils.length===2&&after.pupils.every(row=>row[7]!==old[7]))break;
  await wait(500);
 }
 assert.deepEqual({calls:after.pupils.map(pupil=>[pupil[7],pupil[5]]),marks:after.marks.map(row=>row[0])},expected);
 console.log('PASS school deletion: explicit call order, restart offline, and grades remapped by stable identity in the UI and server');
 console.log('PASS school CSV: local append, stable IDs after sync and grade unchanged');
 await school.close();
}
async function gradeRetryAfterPeerDeletion(email,password){
 const saved=await api('/api/professor/profile');
 const cls=saved.profile.classes.find(row=>row.id==='individual');
 const [gone,survivor]=cls.students;
 const assignmentId='math-deletion';
 saved.profile.assignments.push({id:assignmentId,classId:cls.id,subject:'Mathématiques',subjectKey:'math'});
 await api('/api/professor/profile','PUT',{profile:saved.profile,revision:saved.revision});
 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('[data-prof-nav="grades"]').click();
 await page.locator('#pv2GradeClassSelect').selectOption(cls.id);
 const path='/api/professor/assignments/'+assignmentId+'/grades';
 let blocked=false,rejectedDeleted=false;
 const trap=async route=>{
  if(!blocked){blocked=true;await route.fulfill({status:503,json:{error:'test_unavailable'}});return}
  const response=await route.fetch();
  if(response.status()===400&&(await response.json()).error==='professor_student_not_found')rejectedDeleted=true;
  await route.fulfill({response});
 };
 await page.route('**'+path,trap);
 const peer=await browser.newContext();
 try{
  await page.locator('[data-exam][data-sid="'+gone.id+'"]').fill('9');
  await page.locator('[data-exam][data-sid="'+survivor.id+'"]').fill('16');
  await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='error');
  assert.ok(blocked);
  assert.equal((await peer.request.post(origin+'/api/auth/login',{data:{email,password}})).status(),200);
  assert.equal((await peer.request.put(origin+'/api/professor/classes/'+cls.id+'/roster',{data:{removeStudentId:gone.id}})).status(),200);
  await page.locator('#profSyncRetry').click();
  let mark;
  for(let attempt=0;attempt<40;attempt++){
   mark=(await api('/api/professor/profile')).profile.marks[assignmentId]?.[survivor.id]?.terms['1']?.exam;
   if(mark==='16')break;
   await wait(250);
  }
  assert.equal(mark,'16');
  assert.ok(rejectedDeleted,'the stale client must encounter the removed identity before retry');
  const profile=(await api('/api/professor/profile')).profile;
  assert.equal(profile.marks[assignmentId]?.[gone.id],undefined);
  assert.equal(profile.classes.find(row=>row.id===cls.id).students[0].id,survivor.id);
  assert.equal(profile.classes.find(row=>row.id===cls.id).students[0].callNumber,1);
  console.log('PASS two devices: retry preserves the survivor grade when an older grade batch includes a deleted pupil');
 }finally{await page.unroute('**'+path,trap);await peer.close()}
}

try{
 const email=`import-${crypto.randomUUID()}@example.com`,password='Import-QA-90210';
 await api('/api/auth/register','POST',{name:'Import QA',email,password});
 await api('/api/account/profile-type','POST',{type:'professor'});
 const cases=[
  {id:'own',mode:'own',size:25},{id:'individual',mode:'individual',size:50},
  {id:'shared',mode:'own',size:100},{id:'large',mode:'individual',size:500}
 ];
 const classes=cases.map(({id,mode})=>({id,name:'2AS '+id,levelCode:'2AS',managementMode:mode,students:[{id:id+'-existing',name:'تلميذ سابق',callNumber:1}]}));
 await api('/api/professor/profile','PUT',{profile:{schoolName:'Import QA',year:'2026-2027',onboardingComplete:true,classes,assignments:[]}});
 await api('/api/professor/classes/shared/share','POST',{});
 const device=await context.newCDPSession(page);
 const image=await readFile(new URL('../public/nataiji-brand-mark.png',import.meta.url));
 for(const {id,size} of cases){
  const path='/api/professor/classes/'+id+'/roster';
  let failures=0,putCount=0,postedIds=[];
  const intercept=async route=>{
   putCount++;
   if(putCount===1){failures++;await route.fulfill({status:503,json:{error:'synthetic_connection_failure'}});return}
   const req=route.request(),payload=req.postDataJSON();
   assert.ok(payload.changes.length<=50);
   postedIds.push(...payload.changes.map(change=>change.student.id));
   const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
   if(size===500){
    await wait(800+Buffer.byteLength(req.postData())/8192*1000);
    const response=await route.fetch();
    const body=await response.body();
    await wait(body.length/16384*1000);
    await route.fulfill({response,body});
   }else{
    await wait(250);
    await route.continue();
   }
  };
  const status='**/api/student-document/status',recognize='**/api/student-document/recognize';
  await page.route(status,route=>route.fulfill({json:{available:true,provider:'Gemini'}}));
  await page.route(recognize,route=>route.fulfill({json:{students:Array.from({length:size},(_,i)=>({
   text:i<2?'محمد ولد سالم':'مريم بنت سالم '+(i+1),nns:'N-'+(i+1)
  }))}}));
  await page.route('**'+path,intercept);
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.locator('[data-prof-nav="students"]').click();
  await page.locator('[data-manage-class="'+id+'"]').click();
  await page.locator('#pv2ImportStudents').click();
  const doc=id==='shared'?{name:'class.pdf',mimeType:'application/pdf',buffer:rosterPdf()}:{name:'class.png',mimeType:'image/png',buffer:image};
  await importModal.locator(id==='individual'?'[data-camera]':'[data-file]').setInputFiles(doc);
  if(size===500)await device.send('Emulation.setCPUThrottlingRate',{rate:4});
  const reviewStart=performance.now();
  await importModal.locator('[data-read-smart]').click();
  await importModal.locator('[data-row]').first().waitFor();
  const reviewMs=Math.round(performance.now()-reviewStart);
  assert.equal(await importModal.locator('[data-row]').count(),size);
  for(const [width,height] of layouts){
   await page.setViewportSize({width,height});
   const geometry=await importModal.evaluate(modal=>{
    const body=modal.querySelector('.professor-modal-body'),save=modal.querySelector('[data-save]');
    const before=save.getBoundingClientRect().bottom;
    body.scrollTop=body.scrollHeight;
    const rect=save.getBoundingClientRect(),hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
    return {before,after:rect.bottom,innerHeight,tappable:save.contains(hit)};
   });
   assert.ok(geometry.before>0&&geometry.after<=geometry.innerHeight&&geometry.tappable&&Math.abs(geometry.before-geometry.after)<1,`Footer at ${width}×${height}`);
  }
  if(size===500){
   await page.setViewportSize({width:320,height:568});
   const searchStart=performance.now();
   await importModal.locator('[data-search]').fill('N-500');
   await importModal.locator('[data-row]').first().waitFor();
   assert.equal(await importModal.locator('[data-row]').count(),1);
   const searchMs=Math.round(performance.now()-searchStart);
   await importModal.locator('[data-search]').fill('');
   assert.equal(await importModal.locator('[data-row]').count(),500);
   assert.ok(reviewMs<=8000,`Review exceeded the 8 s throttled test budget: ${reviewMs} ms`);
   assert.ok(searchMs<=2000,`Search exceeded the 2 s throttled test budget: ${searchMs} ms`);
   console.log(`IMPORT PERFORMANCE: 500 rows, 320×568 viewport, 4× CPU slowdown, review ${reviewMs} ms, search ${searchMs} ms`);
  }
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  const saveStart=performance.now();
  await importModal.locator('[data-save]').evaluate(button=>{button.click();button.click()});
  await page.waitForFunction(()=>document.querySelector('[data-receipt]')?.textContent.includes('بانتظار المزامنة'));
  if(size===500){
   const saveMs=Math.round(performance.now()-saveStart);
   assert.ok(saveMs<=6000,`Local save exceeded the 6 s throttled test budget: ${saveMs} ms`);
   console.log(`IMPORT PERFORMANCE: local receipt ${saveMs} ms under 4× CPU slowdown`);
   await device.send('Emulation.setCPUThrottlingRate',{rate:1});
  }
  await importModal.locator('[data-done]').click();
  assert.equal(await page.locator('.prof-student-row').count(),size+1);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-prof-nav="students"]').click();
  await page.locator('[data-manage-class="'+id+'"]').click();
  assert.equal(await page.locator('.prof-student-row').count(),size+1);
  const localIds=await page.locator('[data-edit-student]').evaluateAll(nodes=>nodes.map(el=>el.dataset.editStudent).sort());
  assert.equal(new Set(localIds).size,size+1);
  await page.locator('#pv2ImportStudents').click();
  if(id==='own')await context.clearCookies();
  await context.setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  if(id==='own'){
   await page.locator('#auth2Form input[name=identifier]').waitFor();
   await importModal.waitFor({state:'detached'});
   assert.equal(putCount,0);
   await page.locator('#auth2Form input[name=identifier]').fill(email);
   await page.locator('#auth2Form input[name=password]').fill(password);
   await page.locator('#auth2Form .auth-submit').click();
   await page.locator('[data-prof-nav="students"]').click();
   await page.locator('[data-manage-class="'+id+'"]').click();
   await page.locator('#pv2ImportStudents').click();
  }
  await page.waitForFunction(()=>document.querySelector('[data-receipt]')?.textContent.includes('تعذرت المزامنة'));
  await page.waitForFunction(n=>document.querySelector('[data-receipt]')?.textContent.includes(`${n} من ${n}`),size,{timeout:120000});
  const server=await roster(id);
  assert.deepEqual(server.map(row=>row.id).sort(),localIds);
  assert.equal(postedIds.length,size);
  assert.equal(new Set(postedIds).size,size);
  assert.equal(server.filter(row=>row.sourceName==='محمد ولد سالم').length,2);
  assert.equal(failures,1);
  console.log(`PASS ${id}: ${size} names, stable identities after offline restart, retry and mobile footer`);
  await importModal.locator('[data-done]').click();
  await page.unroute('**'+path,intercept);
  await page.unroute(status);await page.unroute(recognize);
  if(id!=='large'){
   const survivorIds=server.filter(row=>row.id!==id+'-existing').sort((a,b)=>a.callNumber-b.callNumber).map(row=>row.id);
   await importModal.waitFor({state:'detached'});
   if(id==='shared'){
    await page.locator('[data-prof-nav="reports"]').click();
    await page.locator('[data-report-section="collective"]').click();
    await page.locator('#pv2ResultsClass').selectOption(id);
    await page.locator('[data-results-term="3"]').click();
    await page.waitForFunction(count=>Object.entries(localStorage).some(([key,value])=>
     key.endsWith(':shared:3:collective')&&JSON.parse(value).students.length===count),size+1);
   }
   await page.locator('[data-prof-nav="students"]').click();
   await page.locator('[data-manage-class="'+id+'"]').click();
   await context.setOffline(true);
   page.once('dialog',dialog=>dialog.accept());
   await page.locator('[data-remove-student="'+id+'-existing"]').click();
   await page.waitForFunction(n=>document.querySelectorAll('.prof-student-row').length===n,size);
   const visibleRoster=()=>Array.from(document.querySelectorAll('.prof-student-row'),row=>[row.querySelector('[data-edit-student]').dataset.editStudent,Number(row.dataset.call)]);
   const expected=survivorIds.map((studentId,index)=>[studentId,index+1]);
   assert.deepEqual(await page.evaluate(visibleRoster),expected);
   await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('[data-prof-nav="students"]').click();
   await page.locator('[data-manage-class="'+id+'"]').click();
   assert.deepEqual(await page.evaluate(visibleRoster),expected);
   if(id==='shared'){
    await page.locator('[data-prof-nav="reports"]').click();
    await page.locator('[data-report-section="collective"]').click();
    await page.locator('#pv2ResultsClass').selectOption(id);
    await page.locator('[data-results-term="3"]').click();
    await page.locator('#pv2ReportBulletins').click();
    await page.locator('[data-report-student]').first().waitFor();
    assert.equal(await page.locator('[data-report-student]').count(),size);
    assert.equal(await page.locator('[data-report-student]').filter({hasText:'تلميذ سابق'}).count(),0);
    console.log('PASS shared annual reports: cached report omits the pupil deleted offline');
   }
   await context.setOffline(false);await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved');
   assert.deepEqual((await roster(id)).map(row=>[row.id,row.callNumber]),expected);
   console.log('PASS '+id+': deletion compacts calls after offline reload and verifies the same stable identities on the server');
  }
 }
 await gradeRetryAfterPeerDeletion(email,password);
 await schoolCsv();
}finally{await browser.close()}
