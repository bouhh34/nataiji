import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import {firefox} from 'playwright';

const base=process.env.NATAIJI_TEST_URL;
if(!base||!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw Error('Use a disposable local deployment');
const db=new pg.Pool({connectionString:process.env.DATABASE_URL});
const directory=await fs.mkdtemp(path.join(os.tmpdir(),'nataiji-offline'));
const opts={viewport:{width:390,height:844}};
const email='browser-offline-'+crypto.randomUUID()+'@example.com',password='Offline-Browser-2026';
let context;
async function open(){
 const page=context.pages()[0]||await context.newPage();
 await page.goto(base,{waitUntil:'commit',timeout:15000});
 await page.locator('#profSyncStatus').waitFor({timeout:15000});
 return page;
}
async function openRoster(page){
 await page.locator('[data-prof-nav="students"]').click();
 await page.locator('[data-manage-class="a"]').click();
 await page.locator('#pv2AddStudent').waitFor();
}
try{
 context=await firefox.launchPersistentContext(directory,opts);
 const account=await context.request.post(base+'/api/auth/register',{data:{name:'Offline audit',email,password}});
 assert.equal(account.status(),201);
 await context.request.post(base+'/api/account/profile-type',{data:{type:'professor'}});
 const profile={schoolName:'Audit',year:'2026-2027',onboardingComplete:true,classes:[{id:'a',name:'2AS Audit',levelCode:'2AS',managementMode:'individual',students:[{id:'previous',name:'محمد سالم',nameFr:'Mohamed Salem',callNumber:1}]}],assignments:[{id:'math',classId:'a',subject:'Mathématiques',subjectKey:'math'}]};
 assert.equal((await context.request.put(base+'/api/professor/profile',{data:{profile}})).status(),200);
 const cookie=(await context.cookies()).find(c=>c.name==='nataiji_session');
 let page=await open();
 await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
 await openRoster(page);
 await context.setOffline(true);
 await page.locator('#pv2AddStudent').click();
 await page.locator('#pv2StudentName').fill('محمد سالم');
 await page.locator('#pv2StudentNameFr').fill('Mohamed Salem');
 await page.locator('#pv2StudentNns').fill('N-SECOND');
 await page.locator('#pv2StudentSave').click();
 await page.waitForFunction(()=>document.querySelectorAll('.prof-student-row').length===2);
 const studentId=await page.evaluate(()=>JSON.parse(Object.entries(localStorage).find(([k])=>k.startsWith('nataiji-professor-roster-v1:'))[1]).changes[0].student.id);
 await page.locator(`[data-edit-student="${studentId}"]`).click();
 await page.locator('#pv2StudentNameFr').fill('Mohamed Salem Test');
 await page.locator('#pv2StudentSave').click();
 await page.locator('[data-prof-nav="grades"]').click();
 const grade=page.locator(`[data-exam][data-sid="${studentId}"]`);
 await grade.fill('13');
 await context.close();context=null;

 const digest=crypto.createHash('sha256').update(cookie.value).digest('hex');
 await db.query("UPDATE kv_store SET expires_at=now()-interval '30 days' WHERE key=$1",['nataiji:session:'+digest]);
 context=await firefox.launchPersistentContext(directory,opts);
 await context.setOffline(true);
 await context.addInitScript(()=>{const clock=Date.now;Date.now=()=>clock()+30*864e5});
 page=await open();
 assert.equal(await page.evaluate(()=>window.__nataijiOfflineActive&&!!navigator.serviceWorker.controller),true);
 await openRoster(page);
 assert.equal(await page.locator('.prof-student-row').count(),2);
 await page.locator('[data-prof-nav="grades"]').click();
 assert.equal(await page.locator(`[data-exam][data-sid="${studentId}"]`).inputValue(),'13');
 await page.locator('[data-prof-nav="reports"]').click();
 await page.locator('[data-report-section="individual"]').click();
 await page.locator('#pv2PrintClass').waitFor();
 await page.locator('#pv2HideAbsent').check();
 await context.setOffline(false);
 // Firefox's Playwright offline toggle does not dispatch the browser online event in this environment.
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await page.locator('#auth2Form input[name="identifier"]').fill(email);
 await page.locator('#auth2Form input[name="password"]').fill(password);
 await page.locator('#auth2Form .auth-submit').click();
 await page.locator('#profSyncStatus').waitFor({timeout:15000});
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved',{},{timeout:15000});
 const saved=await (await context.request.get(base+'/api/professor/profile')).json();
 assert.equal(saved.profile.classes[0].students.length,2);
 assert.equal(saved.profile.classes[0].students.find(row=>row.id===studentId).nameFr,'Mohamed Salem Test');
 assert.equal(saved.profile.marks.math[studentId].terms['1'].exam,'13');
 console.log('Firefox Day 30: cached reopen, offline add/edit/grade/individual report, and verified reauthentication sync.');
}finally{
 await context?.close();
 await db.end();
 await fs.rm(directory,{recursive:true,force:true});
}
