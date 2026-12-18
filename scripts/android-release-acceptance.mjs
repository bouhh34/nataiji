import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import pg from 'pg';

const root=process.cwd(), evidence=path.join(root,'qa-evidence');
const serial=process.env.ANDROID_SERIAL||'emulator-5554';
const pkg='mr.nataiji.app.qa',origin='http://127.0.0.1:3222';
if(!/^emulator-\d+$/.test(serial)||!process.env.RUNNER_TEMP||!process.env.DATABASE_URL)throw Error('This test requires the isolated GitHub Android emulator');
assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1');
const adb=(...args)=>execFileSync('adb',['-s',serial,...args],{timeout:45000,maxBuffer:4000000,stdio:['ignore','pipe','pipe']});
const shell=(...args)=>adb('shell',...args).toString().trim();
const air=enabled=>shell('cmd','connectivity','airplane-mode',enabled?'enable':'disable');
const apk=name=>path.join(root,'qa-apks','Nataiji-QA-'+name+'.apk');
const db=new pg.Pool({connectionString:process.env.DATABASE_URL});
const email='android-'+crypto.randomUUID()+'@example.com',password='Android-Acceptance-9021';
let server, activePort=3223, blockWrites=false, mutations=0, attempts=0;
const scenario=process.env.NATAIJI_ANDROID_SCENARIO;
const smallDevice=scenario==='import-repeat';
const importOnly=scenario==='import'||smallDevice, printOnly=scenario==='print';
let acceptedLogins=0;
const children=[];
const proxy=http.createServer((incoming,outgoing)=>{
 if(/\/(?:grades|roster)(?:\?|$)/.test(incoming.url)&&incoming.method==='PUT'){
  attempts++;
  if(blockWrites){outgoing.writeHead(503,{'Content-Type':'application/json'}).end('{"error":"qa_writes_paused"}');return}
  mutations++;
 }
 const remote=http.request({hostname:'127.0.0.1',port:activePort,path:incoming.url,method:incoming.method,headers:incoming.headers},response=>{
  if(incoming.method==='POST'&&incoming.url==='/api/auth/login'&&response.statusCode===200)acceptedLogins++;
  outgoing.writeHead(response.statusCode,response.headers);response.pipe(outgoing);
 });
 remote.on('error',()=>{if(!outgoing.headersSent)outgoing.writeHead(502);outgoing.end()});
 incoming.pipe(remote);
});
let cdp;
await fs.mkdir(evidence,{recursive:true});
const events=[];
async function record(stage,data={}){
 events.push({stage,...data});
 console.log(stage,JSON.stringify(data));
 await fs.writeFile(path.join(evidence,'events.json'),JSON.stringify(events,null,2));
}
const until=async (work,label,ms=35000)=>{
 const started=Date.now(),deadline=started+ms;let last;
 while(Date.now()<deadline){
  try{await recoverLauncher(Date.now()-started>5000);const result=await work();if(result)return result}catch(error){last=error.message}
  await wait(350);
 }
 throw Error(label+' timed out'+(last?' ('+last+')':''));
};
async function startApp(port,cwd){
 const log=await fs.open(path.join(evidence,'backend-'+port+'.log'),'w');
 const child=spawn(process.execPath,['--import','./src/gmail-mail-bridge.js','src/server.js'],{cwd,env:{...process.env,PORT:String(port),NODE_ENV:'test'},stdio:['ignore',log.fd,log.fd]});
 children.push(child);await log.close();
 await until(async()=> (await fetch('http://127.0.0.1:'+port+'/health')).ok,'local backend');
}
async function deviceClient(){
 let failures=0;
 const ws=await until(async()=>{
  const pid=shell('pidof',pkg).split(' ')[0];
  if(!pid)return false;
  adb('forward','tcp:9222','localabstract:webview_devtools_remote_'+pid);
  const response=await fetch('http://127.0.0.1:9222/json/list',{
   headers:{Connection:'close'},signal:AbortSignal.timeout(3000)
  });
  if(!response.ok)throw Error('WebView target discovery returned HTTP '+response.status);
  const target=(await response.json()).find(page=>page.type==='page'&&page.url.startsWith(origin));
  if(!target)return false;
  // Android can publish a target and replace it before the debugger opens,
  // particularly during the first page navigation after reboot.
  const socket=new WebSocket(target.webSocketDebuggerUrl);
  try{
   await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('WebView debugger handshake timed out')),4000);
    socket.addEventListener('open',()=>{clearTimeout(timeout);resolve()},{once:true});
    socket.addEventListener('error',event=>{
     clearTimeout(timeout);reject(Error(event.message||'WebView debugger handshake failed'));
    },{once:true});
   });
  }catch(error){
   socket.close();failures++;throw error;
  }
  return socket;
 },'connect to the live embedded WebView debugger',55000);
 if(failures)await record('webview-debugger-handshake-recovered',{failedAttempts:failures});
 const pending=new Map();let id=0;
 ws.addEventListener('message',event=>{
  const message=JSON.parse(event.data),entry=pending.get(message.id);
  if(!entry)return;
  pending.delete(message.id);clearTimeout(entry.timeout);
  if(message.error)entry.reject(Error(message.error.message));else entry.resolve(message.result);
 });
 ws.addEventListener('close',()=>{
  for(const entry of pending.values()){clearTimeout(entry.timeout);entry.reject(Error('WebView debugger disconnected'))}
  pending.clear();
 });
 return {close:()=>ws.close(),send:(method,params={})=>new Promise((resolve,reject)=>{
  if(ws.readyState!==WebSocket.OPEN){reject(Error('WebView debugger closed'));return}
  const n=++id,timeout=setTimeout(()=>{pending.delete(n);reject(Error(method+' timed out'))},6000);
  pending.set(n,{resolve,reject,timeout});
  try{ws.send(JSON.stringify({id:n,method,params}))}
  catch(error){clearTimeout(timeout);pending.delete(n);reject(error)}
 })};
}
async function evaluate(expression,replayable=false){
 const send=()=>cdp.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true});
 let reply;
 try{reply=await send()}catch(error){
  if(!replayable||!/(timed out|disconnected|closed|context|Target)/i.test(error.message))throw error;
  cdp.close();cdp=await deviceClient();reply=await send();
 }
 if(reply.exceptionDetails)throw Error(reply.exceptionDetails.exception?.description||reply.exceptionDetails.text);
 return reply.result.value;
}
const professorVisible="!!document.querySelector('#profSyncStatus')?.getClientRects().length&&!document.querySelector('#auth2Form')?.getClientRects().length";
async function pageReady(){await until(()=>evaluate(professorVisible,true),'professor screen',60000)}
async function openGrades(id){
 const field=JSON.stringify('[data-exam][data-sid="'+id+'"]');
 await until(()=>evaluate(`(()=>{
  if(document.querySelector(${field})?.getClientRects().length)return true;
  const nav=document.querySelector('[data-prof-nav="grades"]');
  if(nav?.getClientRects().length)nav.click();
  return false;
 })()`,true),'visible grade input for '+id,50000);
}
async function openScreen(){
 cdp?.close();cdp=null;
 const component=pkg+'/mr.nataiji.app.MainActivity';
 await until(()=>{
  // ADB and sys.boot_completed can become available before Android restores
  // the current user's package and launcher state.
  const launch=shell('am','start','-W','-n',component);
  if(!/Status: ok|Activity not started/.test(launch))throw Error(launch);
  return true;
 },'launch installed Android activity',90000);
 cdp=await deviceClient();
}
function install(name){assert.match(adb('install','-r',apk(name)).toString(),/\bSuccess\b/)}
async function click(selector,navigates=false){
 const sel=JSON.stringify(selector);
 // A login or update click can replace the execution context before CDP
 // acknowledges the command. Acknowledge dispatch before running handlers;
 // each caller still checks the real UI or durable data after the click.
 const action=navigates?'setTimeout(()=>el.click(),150)':'el.click()';
 await until(()=>evaluate(`(()=>{const el=document.querySelector(${sel});if(!el||el.disabled||!el.getClientRects().length)return false;${action};return true})()`),'dispatch tap '+selector);
}
async function fill(selector,value){
 const sel=JSON.stringify(selector),input=JSON.stringify(value);
 await until(()=>evaluate(`(()=>{const el=document.querySelector(${sel});if(!el)return false;if(el.value!==${input}){el.value=${input};el.dispatchEvent(new Event('input',{bubbles:true}));}return true})()`,true),'fill '+selector);
}
function readDraftExam(accountId,id){
 const key='nataiji-grade-drafts-v1:'+accountId;
 return evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(key)})||'{"rows":[]}').rows.find(row=>row.studentId===${JSON.stringify(id)})?.value?.exam`,true);
}
async function verifyDurableGrade(accountId,id,grade){
 const selector='[data-exam][data-sid="'+id+'"]';
 await openGrades(id);
 await fill(selector,grade);
 await until(async()=>await readDraftExam(accountId,id)===grade&&await evaluate("document.querySelector('#profSyncStatus')?.dataset.state!=='persisting'",true),'candidate grade durably committed');
 cdp.close();cdp=null;shell('am','force-stop',pkg);
 await openScreen();await pageReady();
 assert.equal(await readDraftExam(accountId,id),grade,'grade must survive immediate force-stop after the local receipt');
 await openGrades(id);
 await until(()=>evaluate(`document.querySelector(${JSON.stringify(selector)})?.value===${JSON.stringify(grade)}`,true),'restored grade visible in the UI');
 await record('candidate-offline-grade-survived-immediate-force-stop',{grade});
}
let cookie='';
async function api(p,method='GET',data){
 const r=await fetch('http://127.0.0.1:'+activePort+p,{method,headers:{cookie,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
 if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
 return {status:r.status,json:await r.json()};
}
async function form(){
 const before=acceptedLogins;
 let startupRetry=false;
 await until(async()=>{
  const state=await evaluate(`(()=>{
   if(document.querySelector('#auth2Form input[name="identifier"]')?.getClientRects().length)return 'login';
   if(document.querySelector('[data-auth-retry]')?.getClientRects().length)return 'retry';
   return 'loading';
  })()`,true);
  if(state==='login')return true;
  if(state==='retry'&&!startupRetry){
   startupRetry=true;
   await record('android-login-startup-retry-visible');
   await click('[data-auth-retry]',true);
  }
  return false;
 },'visible Android login form after session status check',60000);
 await fill('#auth2Form input[name="identifier"]',email);
 await fill('#auth2Form input[name="password"]',password);
 let scheduled=false;
 await until(async()=>{
  // A navigation can destroy the debugger context before click acknowledgement.
  // Require the real login response plus the visible authenticated screen.
  if(acceptedLogins>before)return evaluate(professorVisible,true);
  if(!scheduled){
   scheduled=await evaluate(`(()=>{
    const button=document.querySelector('#auth2Form .auth-submit');
    if(!button||button.disabled||!button.getClientRects().length)return false;
    setTimeout(()=>button.click(),0);return true;
   })()`);
  }
  return false;
 },'authenticated WebView after login',60000);
 await record('android-login-verified',{acceptedLogins});
}
const home=()=>shell('input','keyevent','KEYCODE_HOME');
async function capture(name){await fs.writeFile(path.join(evidence,name+'.png'),adb('exec-out','screencap','-p'))}
function tapNode(node){
 const bounds=/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node).slice(1).map(Number);
 shell('input','tap',String(Math.floor((bounds[0]+bounds[2])/2)),String(Math.floor((bounds[1]+bounds[3])/2)));
}
function enabledNodes(xml){
 return [...xml.matchAll(/<node\b[^>]*>/g)].map(match=>match[0]).filter(node=>
  /enabled="true"/.test(node)&&/bounds="\[\d+,\d+\]\[\d+,\d+\]"/.test(node));
}
let lastFocusProbe=0,lastHierarchyProbe=0;
async function recoverLauncher(stalled){
 if(Date.now()-lastFocusProbe<2000)return;
 lastFocusProbe=Date.now();
 const focus=shell('dumpsys','window').split('\n').find(line=>line.includes('mCurrentFocus='))||'';
 const launcherFocused=/not responding|AppErrorDialog/i.test(focus)&&focus.includes('com.google.android.apps.nexuslauncher');
 if(!launcherFocused&&(!stalled||Date.now()-lastHierarchyProbe<9000))return;
 lastHierarchyProbe=Date.now();
 // On this emulator the ANR overlay can leave the app as mCurrentFocus.
 // The hierarchy must identify Pixel Launcher before we can dismiss it.
 const file='/sdcard/launcher-probe.xml';
 let xml;
 try{
  shell('rm','-f',file);
  shell('timeout','6','uiautomator','dump',file);
  xml=shell('cat',file);
 }catch{return}
 if(!/text="Pixel Launcher isn(?:'|’|&apos;|&#39;)t responding"/.test(xml))return;
 const close=enabledNodes(xml).find(node=>/text="Close app"|resource-id="android:id\/aerr_close"/.test(node));
 if(!close)return;
 await capture('pixel-launcher-anr-'+events.length);
 tapNode(close);
 await record('dismissed-unrelated-pixel-launcher-anr',{focus:focus.trim()});
}
async function tapSystem(pattern,label){
 const node=await until(()=>{
  shell('uiautomator','dump','/sdcard/window.xml');
  return enabledNodes(shell('cat','/sdcard/window.xml')).find(item=>pattern.test(item));
 },label,60000);
 tapNode(node);
}
async function openImportRoster(showDialog=false){
 const nav=JSON.stringify('[data-prof-nav="students"]'),manage=JSON.stringify('[data-manage-class="a"]');
 await until(()=>evaluate(`(()=> {
  const dialog=document.querySelector('.nataiji-student-import-modal');
  if(${showDialog}&&dialog?.getClientRects().length)return true;
  const open=document.querySelector('#pv2ImportStudents');
  if(!${showDialog}&&open?.getClientRects().length)return true;
  const next=open||document.querySelector(${manage})||document.querySelector(${nav});
  if(next?.getClientRects().length&&!next.disabled)next.click();
  return false;
 })()`,true),'open test class or import dialog after the workspace has rendered',50000);
}
async function runImport(){
 activePort=3224;
 if(smallDevice){
  shell('wm','size','720x1280');shell('wm','density','360');
 }
 install('candidate');
 await openScreen();await form();await pageReady();
 await until(()=>evaluate('!!navigator.serviceWorker.controller',true),'candidate Service Worker cache',60000);
 await openImportRoster(true);
 await fill('[data-text]',Array.from({length:25},(_,i)=>'محمد سالم '+(i+1)).join('\n'));
 assert.equal(await evaluate("document.querySelector('[data-review]')===null",true),true,'manual review gate must not exist');
 await until(()=>evaluate("document.querySelectorAll('.nti-review-list [data-row]').length===25",true),'25 pupil review');
 const footer=await evaluate(`(() => {
  const button=document.querySelector('[data-save]'),body=document.querySelector('.nataiji-student-import-modal .professor-modal-body');
  const before=button.getBoundingClientRect().bottom;body.scrollTop=body.scrollHeight;
  const after=button.getBoundingClientRect().bottom;
  return {visible:after<=innerHeight&&after>0,stationary:Math.abs(after-before)<1,scrollable:body.scrollHeight>body.clientHeight};
 })()`);
 assert.deepEqual(footer,{visible:true,stationary:true,scrollable:true});
 const viewport={width:await evaluate('innerWidth',true),height:await evaluate('innerHeight',true)};
 if(smallDevice)assert.ok(viewport.width<=360&&viewport.height<=600);
 await record('android-import-footer',viewport);
 blockWrites=true;
 air(true);shell('svc','wifi','disable');adb('reverse','--remove','tcp:3222');proxy.closeAllConnections();
 await until(()=>evaluate('navigator.onLine===false',true),'airplane mode detected before import save');
 await evaluate(`(() =>{const save=document.querySelector('[data-save]');save.click();save.click();return true})()`);
 await until(()=>evaluate("document.querySelector('[data-receipt]')?.textContent.includes('بانتظار المزامنة')",true),'committed import receipt');
 await click('[data-done]');
 await until(()=>evaluate("document.querySelectorAll('.prof-student-row').length===29",true),'local roster after import');
 const ids=await evaluate(`Array.from(document.querySelectorAll('[data-edit-student]'), el=>el.dataset.editStudent)`);
 assert.equal(new Set(ids).size,29);
 await record('android-import-25-airplane-mode',{count:ids.length});
 cdp.close();cdp=null;shell('am','force-stop',pkg);
 await openScreen();await pageReady();await openImportRoster();
 await until(()=>evaluate("document.querySelectorAll('.prof-student-row').length===29",true),'offline roster after force-stop');
 assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('[data-edit-student]'), el=>el.dataset.editStudent)`),ids);
 const serverBefore=(await api('/api/professor/profile')).json.profile.classes.find(cls=>cls.id==='a').students;
 assert.equal(serverBefore.length,4);
 await record('android-import-survived-force-stop',{count:ids.length});
 await openImportRoster(true);
 await until(()=>evaluate("document.querySelector('[data-receipt]')?.textContent.includes('بانتظار المزامنة')",true),'restored import receipt');
 await db.query("UPDATE kv_store SET expires_at=now()-interval '1 day' WHERE key LIKE 'nataiji:session:%'");
 blockWrites=true;
 const sentBefore=attempts;
 adb('reverse','tcp:3222','tcp:3222');air(false);shell('svc','wifi','enable');
 await until(()=>evaluate('navigator.onLine===true',true),'Android reconnected');
 await until(()=>evaluate("!!document.querySelector('#auth2Form input[name=identifier]') && !document.querySelector('.nataiji-student-import-modal')",true),'expired session login clears the import modal',60000);
 assert.equal(attempts,sentBefore);
 assert.equal((await api('/api/professor/profile')).status,401);
 await record('android-import-reauthentication-required');
 await form();await pageReady();
 cookie='';assert.equal((await api('/api/auth/login','POST',{identifier:email,password})).status,200);
 await openImportRoster(true);
 await until(()=>evaluate("document.querySelector('[data-receipt]')?.textContent.includes('تعذرت المزامنة')",true),'import retry receipt',60000);
 blockWrites=false;
 await until(async()=>{
  const actual=(await api('/api/professor/profile')).json.profile.classes.find(cls=>cls.id==='a').students.map(row=>row.id);
  return actual.length===ids.length&&ids.every(id=>actual.includes(id));
 },'server-confirmed imported identities',60000);
 await until(()=>evaluate("document.querySelector('[data-receipt]')?.textContent.includes('25 من 25')",true),'verified 25 of 25 receipt',60000);
 await record('android-import-verified-after-retry',{count:25});
}

async function verifyOfflinePrint(fixture){
 assert.equal(await evaluate('navigator.onLine',true),false);
 const before=attempts;
 await click('[data-prof-nav="reports"]');
 await click('[data-report-section="individual"]');
 await click('#pv2PrintClass');
 await tapSystem(/text="Select a printer"|text="Save as PDF"/,'Android printer destination selector');
 await tapSystem(/text="Save as PDF"/,'Android PDF destination');
 await tapSystem(/resource-id="[^"]*:id\/print_button"|content-desc="Save as PDF"/,'Android PrintManager save button');
 await tapSystem(/resource-id="[^"]*:id\/action_menu_save"|text="SAVE"|text="Save"/,'Android document Save button');
 const pdfPath=await until(()=>{
  const files=shell('find','/sdcard/Download','/sdcard/Documents','-name','*.pdf','2>/dev/null').split('\n').filter(Boolean);
  // DocumentsUI creates an empty destination before the print adapter finishes its write.
  return files.find(file=>{
   const quoted="'"+file.replaceAll("'","'\\''")+"'";
   return /%%EOF$/.test(shell('tail','-c','128',quoted));
  });
 },'Android finished writing the PDF',60000);
 const file=path.join(evidence,'android-offline-first-print.pdf');
 adb('pull',pdfPath,file);
 const imageList=execFileSync('pdfimages',['-list',file],{encoding:'utf8'});
 assert.match(imageList,/\b168\s+168\b/);
 const reportText=execFileSync('pdftotext',[file,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
 assert.match(reportText,/R[ée]publique Islamique de Mauritanie/i);
 assert.match(reportText,/Mohamed Salem/i);
 assert.equal(attempts,before);
 await fs.writeFile(path.join(evidence,'pdf-images.txt'),imageList);
 await record('native-offline-pdf-first-attempt-with-seal',{fixture});
}

try{
 assert.match(shell('getprop','ro.kernel.qemu'),/^1$/);
 await record('android-device',{release:shell('getprop','ro.build.version.release'),webview:shell('dumpsys','webviewupdate').split('\n').find(line=>line.includes('Current WebView package'))?.trim()});
 await startApp(3223,path.join(process.env.RUNNER_TEMP,'nataiji-baseline'));
 await startApp(3224,root);
 server=await new Promise(resolve=>{const s=proxy.listen(3222,'127.0.0.1',()=>resolve(s))});
 adb('reverse','tcp:3222','tcp:3222');
 if(importOnly||printOnly)activePort=3224;
 assert.equal((await api('/api/auth/register','POST',{name:'Android QA',email,password})).status,201);
 const account=(await api('/api/account/profile-type','POST',{type:'professor'})).json.user;
 const classes=[
  {id:'a',name:'2AS Android',levelCode:'2AS',managementMode:'individual',students:[
   {id:'old',name:'محمد سالم',nameFr:'Mohamed Salem',callNumber:1},
   {id:'absent',name:'التلميذ الغائب',nameFr:'Absent Fixture',callNumber:2},
   {id:'zero',name:'التلميذ صفر',nameFr:'Zero Fixture',callNumber:3},
   {id:'blank',name:'التلميذ غير المكتمل',nameFr:'Blank Fixture',callNumber:4}
  ]},
  {id:'own',name:'2AS Own',levelCode:'2AS',managementMode:'own',students:[{id:'own-pupil',name:'تلميذ المواد',callNumber:1}]},
  {id:'shared',name:'2AS Shared',levelCode:'2AS',managementMode:'own',students:[{id:'shared-pupil',name:'تلميذ مشترك',callNumber:1}]}
 ];
 const assignments=classes.map(cls=>({id:cls.id==='a'?'math':'math-'+cls.id,classId:cls.id,subject:'Mathématiques',subjectKey:'math'}));
 assert.equal((await api('/api/professor/profile','PUT',{profile:{schoolName:'Android Test',year:'2026-2027',onboardingComplete:true,classes,assignments}})).status,200);
 assert.equal((await api('/api/professor/classes/shared/share','POST',{})).status,201);
 assert.equal((await api('/api/professor/assignments/math/grades','PUT',{term:1,rows:[{studentId:'absent',test:'ABSENT',exam:'ABSENT'},{studentId:'zero',test:'0',exam:'0'}]})).status,200);

 if(importOnly)await runImport();
 else if(printOnly){
  install('candidate');
  await openScreen();await form();await pageReady();
  await until(()=>evaluate('!!navigator.serviceWorker.controller',true),'candidate worker control',60000);
  blockWrites=true;
  air(true);shell('svc','wifi','disable');adb('reverse','--remove','tcp:3222');proxy.closeAllConnections();
  await until(()=>evaluate('navigator.onLine===false',true),'airplane mode before first print');
  await verifyDurableGrade(account.id,'old','15');
  assert.equal((await api('/api/professor/profile')).json.profile.marks.math.old,undefined);
  await verifyOfflinePrint('candidate after offline grade restart');
 }else{
 install('baseline');
 await openScreen();
 await form();await pageReady();
 await until(()=>evaluate('!!navigator.serviceWorker.controller',true),'baseline Service Worker cache',60000);
 const session=await until(async()=>{
  try{return await cdp.send('Network.getCookies',{urls:[origin]})}
  catch(error){
   if(!/(timed out|disconnected|closed|context|Target)/i.test(error.message))throw error;
   cdp.close();cdp=await deviceClient();
   return false;
  }
 },'read baseline session cookie across WebView recreation');
 const token=session.cookies.find(entry=>entry.name==='nataiji_session').value;
 const draftExam=id=>readDraftExam(account.id,id);
 await openGrades('old');
 // An already-open emulator loopback connection can outlive adb reverse removal.
 // Reject mutations too, so this fixture cannot upload even across a radio transition.
 blockWrites=true;
 air(true);shell('svc','wifi','disable');adb('reverse','--remove','tcp:3222');proxy.closeAllConnections();
 await until(()=>evaluate('navigator.onLine===false',true),'airplane mode detected in baseline WebView');
 await fill('[data-exam][data-sid="old"]','12');
 await until(async()=>await draftExam('old')==='12','old APK grade draft persisted');
 await evaluate(`(()=>{const key='nataiji-offline-session-v1',s=JSON.parse(localStorage.getItem(key));s.verifiedAt=Date.now()-30*864e5;localStorage.setItem(key,JSON.stringify(s));return true})()`);
 assert.equal((await api('/api/professor/profile')).json.profile.marks.math.old,undefined);
 await record('baseline-offline-grade-staged');
 // Keep the legacy renderer foregrounded while its localStorage batch settles.
 // The legacy WebView batches localStorage writes. Prove the legacy fixture
 // survived a process restart before testing its migration across APKs.
 await wait(12000);
 cdp.close();cdp=null;shell('am','force-stop',pkg);
 await openScreen();await pageReady();
 assert.equal(await draftExam('old'),'12','legacy draft must survive process restart before upgrade');
 assert.equal(await evaluate('window.__nataijiOfflineActive===true && navigator.onLine===false',true),true);
 await record('baseline-offline-grade-persisted');
 home();cdp.close();cdp=null;shell('am','force-stop',pkg);
 install('candidate');
 assert.match(shell('dumpsys','package',pkg),/versionCode=102\b/);
 adb('reboot');
 await until(()=>shell('getprop','sys.boot_completed')==='1','Android reboot',120000);
 assert.equal(shell('settings','get','global','airplane_mode_on'),'1');
 shell('wm','dismiss-keyguard');
 await openScreen();await pageReady();
 const restored=await until(async()=>{
  const state=await evaluate(`({
  offline:window.__nataijiOfflineActive===true&&!navigator.onLine,
  days:Math.floor((Date.now()-JSON.parse(localStorage.getItem('nataiji-offline-session-v1'))?.verifiedAt)/864e5)
  })`,true);
  return state?.offline&&state.days===30&&state;
 },'candidate workspace restored on simulated day 30 in airplane mode',45000);
 assert.deepEqual(restored,{offline:true,days:30});
 assert.equal(await draftExam('old'),'12','candidate must retain the pre-upgrade draft');
 await openGrades('old');
 await until(()=>evaluate(`document.querySelector('[data-exam][data-sid="old"]')?.value==='12'`,true),'restored grade visible in the UI',45000);
 await record('apk-upgrade-and-android-reboot-preserved-day-30-draft');

 activePort=3224;blockWrites=true;
 adb('reverse','tcp:3222','tcp:3222');
 air(false);shell('svc','wifi','enable');
 await until(()=>evaluate('navigator.onLine===true',true),'restored Android network after reboot',45000);
 await until(()=>evaluate(`navigator.serviceWorker.getRegistration().then(registration=>{
  if(!registration)return false;
  void registration.update().catch(error=>console.warn('QA update request failed',error));
  return true;
 })`,true),'request candidate Service Worker update');
 await until(()=>evaluate("caches.keys().then(keys=>keys.includes('nataiji-shell-v240'))",true),'candidate Service Worker precache',80000);
 // Precache creation can precede activation. Use the same update control as users.
 await click('#nataijiUpdateNotice button.primary',true);
 await wait(500);
 cdp.close();
 cdp=await deviceClient();
 await until(()=>evaluate("Array.from(document.scripts).some(s=>s.src.includes('professor-v2.js?v=117'))",true),'updated WebView app shell',60000);
 assert.equal(await draftExam('old'),'12');
 const resumed=await until(()=>evaluate(`(() => {
  if(document.querySelector('#profSyncStatus')?.getClientRects().length)return 'professor';
  if(document.querySelector('#auth2Form input[name=identifier]')?.getClientRects().length)return 'login';
  return null;
 })()`,true),'post-update WebView screen',60000);
 if(resumed==='login'){
  await record('service-worker-update-retained-draft-at-login');
  await form();
 }
 await pageReady();
 assert.equal(await draftExam('old'),'12');
 await record('service-worker-update-preserved-draft');
 air(true);shell('svc','wifi','disable');adb('reverse','--remove','tcp:3222');
 await until(()=>evaluate('navigator.onLine===false',true),'candidate airplane mode');
 await openImportRoster();
 await click('#pv2AddStudent');
 await fill('#pv2StudentName','محمد سالم');
 await fill('#pv2StudentNameFr','Mohamed Salem');
 await fill('#pv2StudentNns','N-ANDROID');
 await click('#pv2StudentSave');
 await until(()=>evaluate("document.querySelectorAll('.prof-student-row').length===5",true),'offline pupil list');
 const newId=await until(()=>evaluate(`Array.from(document.querySelectorAll('.prof-student-row')).find(row=>row.dataset.search.includes('n-android'))?.querySelector('[data-edit-student]')?.dataset.editStudent`,true),'stable identity of the newly committed pupil');
 await click('[data-edit-student="'+newId+'"]');
 await fill('#pv2StudentNameFr','Mohamed Salem Android');
 await click('#pv2StudentSave');
 await verifyDurableGrade(account.id,newId,'15');
 await record('candidate-offline-edit-and-grade',{newId});
 let printFailure;
 try{await verifyOfflinePrint('candidate roster')}catch(error){
  printFailure=error;
  await record('native-offline-print-failed',{error:error.message});
  await capture('print-failure').catch(()=>{});
  shell('input','keyevent','KEYCODE_BACK');
 }
 const peer={student:{id:'concurrent',name:'طالب جهاز ثان',nameFr:'Concurrent Device',nns:'N-PEER',callNumber:5},expected:null,autoCall:false};
 assert.equal((await api('/api/professor/classes/a/roster','PUT',{changes:[peer]})).status,200);
 const tokenHash=crypto.createHash('sha256').update(token).digest('hex');
 await db.query("UPDATE kv_store SET expires_at=now()-interval '30 days' WHERE key=$1",['nataiji:session:'+tokenHash]);
 await db.query("UPDATE kv_store SET expires_at=now()-interval '30 days' WHERE key LIKE 'nataiji:session:%'");
 const writesBefore=mutations;
 blockWrites=false;
 adb('reverse','tcp:3222','tcp:3222');
 air(false);shell('svc','wifi','enable');home();await openScreen();
 await until(()=>evaluate("Boolean(document.querySelector('#auth2Form input[name=identifier]'))",true),'reauthentication after expiry',60000);
 assert.equal(mutations,writesBefore,'no writes using the expired session');
 assert.equal(await draftExam(newId),'15');
 await form();await pageReady();
 await until(()=>evaluate("document.querySelector('#profSyncStatus')?.dataset.state==='saved'",true),'queue fully verified',60000);
 cookie='';
 assert.equal((await api('/api/auth/login','POST',{identifier:email,password})).status,200);
 const final=(await api('/api/professor/profile')).json.profile;
 assert.equal(final.classes[0].students.length,6);
 assert.equal(final.classes[0].students.find(row=>row.id===newId).callNumber,6);
 assert.equal(final.classes[0].students.find(row=>row.id===newId).nameFr,'Mohamed Salem Android');
 assert.equal(final.marks.math.old.terms['1'].exam,'12');
 assert.equal(final.marks.math[newId].terms['1'].exam,'15');
 await record('reauthenticated-and-verified-server-roster-and-grades');
 await click('[data-prof-nav="reports"]');
 for(const [mode,id] of [['own','own'],['individual','a'],['collective','shared']]){
  await click('[data-report-section="'+mode+'"]');
  await until(()=>evaluate(`(()=>{const el=document.querySelector('#pv2ResultsClass');if(!el||!Array.from(el.options).some(o=>o.value===${JSON.stringify(id)}))return false;el.value=${JSON.stringify(id)};el.dispatchEvent(new Event('change'));return true})()`),'select '+mode+' report');
  await until(()=>evaluate("Boolean(document.querySelector('#pv2ReportBulletins'))",true),mode+' confirmed report');
 }
 const results=(await api('/api/professor/classes/a/results?term=1&mode=own')).json.students;
 assert.equal(results.find(row=>row.student.id==='absent').absentFromExams,true);
 assert.equal(results.find(row=>row.student.id==='zero').absentFromExams,false);
 assert.notEqual(results.find(row=>row.student.id==='zero').rank,null);
 assert.equal(results.find(row=>row.student.id==='blank').rank,null);
 await record('android-report-modes-zero-absence-and-blank');
 if(printFailure)throw printFailure;
 blockWrites=true;
 air(true);shell('svc','wifi','disable');adb('reverse','--remove','tcp:3222');proxy.closeAllConnections();
 await until(()=>evaluate('navigator.onLine===false',true),'airplane mode before pupil deletion');
 await openImportRoster();
 await click('[data-remove-student="absent"]',true);
 await tapSystem(/resource-id="android:id\/button1"|text="OK"/,'confirm offline pupil deletion');
 const survivorCalls=Object.fromEntries(final.classes[0].students.filter(student=>student.id!=='absent')
  .sort((a,b)=>a.callNumber-b.callNumber).map((student,index)=>[student.id,index+1]));
 const expected=JSON.stringify(survivorCalls);
 const restoredCalls=`(()=>{const rows=Array.from(document.querySelectorAll('.prof-student-row'));
  if(rows.length!==5)return false;
  const actual=Object.fromEntries(rows.map(row=>[row.querySelector('[data-edit-student]').dataset.editStudent,Number(row.dataset.call)]));
  return Object.entries(${expected}).every(([id,call])=>actual[id]===call)
 })()`;
 await until(()=>evaluate(restoredCalls,true),'contiguous local calls after deletion');
 cdp.close();cdp=null;shell('am','force-stop',pkg);
 await openScreen();await pageReady();await openImportRoster();
 await until(()=>evaluate(restoredCalls,true),'local deletion after immediate force-stop');
 await openGrades(newId);
 assert.equal(await evaluate(`document.querySelector('[data-exam][data-sid="${newId}"]').value`,true),'15');
 await record('android-offline-deletion-survived-force-stop',{count:5});
 await db.query("UPDATE kv_store SET expires_at=now()-interval '1 day' WHERE key LIKE 'nataiji:session:%'");
 const writesBeforeDeletionSync=mutations;
 blockWrites=false;
 adb('reverse','tcp:3222','tcp:3222');air(false);shell('svc','wifi','enable');
 await until(()=>evaluate("!!document.querySelector('#auth2Form input[name=identifier]')?.getClientRects().length",true),'login required before synchronizing deletion',60000);
 assert.equal(mutations,writesBeforeDeletionSync,'the queued deletion must wait for reauthentication');
 await form();await pageReady();
 cookie='';
 assert.equal((await api('/api/auth/login','POST',{identifier:email,password})).status,200);
 await until(async()=>{
  const fresh=(await api('/api/professor/profile')).json.profile;
  const pupils=fresh.classes[0].students;
  if(pupils.length!==5||pupils.some(student=>survivorCalls[student.id]!==student.callNumber))return false;
  assert.equal(fresh.marks.math.old.terms['1'].exam,'12');
  assert.equal(fresh.marks.math[newId].terms['1'].exam,'15');
  return true;
 },'server confirmed deletion, calls and survivor grades',60000);
 await record('android-offline-deletion-compacted-stable-roster',{count:5});
 }
}catch(error){
 await record('failed',{error:error.message});
 await capture('failure-screen').catch(()=>{});
 try{await fs.writeFile(path.join(evidence,'android-logcat.txt'),adb('logcat','-d','-t','350'))}catch{}
 throw error;
}finally{
 cdp?.close();
 server?.close();
 for(const child of children)child.kill('SIGTERM');
 await db.end();
}
