import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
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
try{
 await api('/api/auth/register','POST',{name:'Import QA',email:`import-${crypto.randomUUID()}@example.com`,password:'Import-QA-90210'});
 await api('/api/account/profile-type','POST',{type:'professor'});
 const cases=[
  {id:'own',mode:'own',size:25},{id:'individual',mode:'individual',size:50},
  {id:'shared',mode:'own',size:100},{id:'large',mode:'individual',size:500}
 ];
 const classes=cases.map(({id,mode})=>({id,name:'2AS '+id,levelCode:'2AS',managementMode:mode,students:[{id:id+'-existing',name:'تلميذ سابق',callNumber:1}]}));
 await api('/api/professor/profile','PUT',{profile:{schoolName:'Import QA',year:'2026-2027',onboardingComplete:true,classes,assignments:[]}});
 await api('/api/professor/classes/shared/share','POST',{});
 const image=await readFile(new URL('../public/nataiji-brand-mark.png',import.meta.url));
 for(const {id,size} of cases){
  const path='/api/professor/classes/'+id+'/roster';
  let failures=0,putCount=0,postedIds=[];
  const intercept=async route=>{
   putCount++;
   if(putCount===1){failures++;await route.fulfill({status:503,json:{error:'synthetic_connection_failure'}});return}
   postedIds=route.request().postDataJSON().changes.map(change=>change.student.id);
   // Keep the reply delayed to exercise retry without slowing down the UI.
   await new Promise(resolve=>setTimeout(resolve,1000));
   await route.continue();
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
  await importModal.locator('[data-file]').setInputFiles({name:'class.jpg',mimeType:'image/png',buffer:image});
  await importModal.locator('[data-read-smart]').click();
  await importModal.locator('[data-row]').first().waitFor();
  assert.equal(await importModal.locator('[data-row]').count(),size);
  for(const [width,height] of layouts){
   await page.setViewportSize({width,height});
   const geometry=await importModal.evaluate(modal=>{
    const body=modal.querySelector('.professor-modal-body'),save=modal.querySelector('[data-save]');
    const before=save.getBoundingClientRect().bottom;
    body.scrollTop=body.scrollHeight;
    return {before,after:save.getBoundingClientRect().bottom,innerHeight};
   });
   assert.ok(geometry.before>0&&geometry.after<=geometry.innerHeight&&Math.abs(geometry.before-geometry.after)<1,`Footer at ${width}×${height}`);
  }
  await context.setOffline(true);
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await importModal.locator('[data-save]').evaluate(button=>{button.click();button.click()});
  await page.waitForFunction(()=>document.querySelector('[data-receipt]')?.textContent.includes('بانتظار المزامنة'));
  await importModal.locator('[data-done]').click();
  assert.equal(await page.locator('.prof-student-row').count(),size+1);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-prof-nav="students"]').click();
  await page.locator('[data-manage-class="'+id+'"]').click();
  assert.equal(await page.locator('.prof-student-row').count(),size+1);
  const localIds=await page.locator('[data-edit-student]').evaluateAll(nodes=>nodes.map(el=>el.dataset.editStudent).sort());
  assert.equal(new Set(localIds).size,size+1);
  await page.locator('#pv2ImportStudents').click();
  await context.setOffline(false);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>document.querySelector('[data-receipt]')?.textContent.includes('تعذرت المزامنة'));
  await page.waitForFunction(n=>document.querySelector('[data-receipt]')?.textContent.includes(`${n} من ${n}`),size,{timeout:40000});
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
 }
}finally{await browser.close()}
