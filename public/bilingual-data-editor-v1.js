(()=>{'use strict';if(window.__nataijiBiEditorV1)return;window.__nataijiBiEditorV1=true;const q=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot',"'":'&#39;'}[c]));const S=()=>{try{return state}catch{return null}},clone=x=>structuredClone(x);const names={'محمد':'Mohamed','أحمد':'Ahmed','احمد':'Ahmed','محمود':'Mahmoud','سالم':'Salem','خالد':'Khaled','ياسين':'Yacine','إبراهيم':'Ibrahim','ابراهيم':'Ibrahim','أمينة':'Amina','امينه':'Amina','فاطمة':'Fatimetou','مريم':'Mariem','علي':'Ali','عمر':'Oumar','عبد':'Abd','الرحمن':'Rahmane','عبدالرحمن':'Abderrahmane','عبد الرحمن':'Abderrahmane','مصطفى':'Moustapha','الحسن':'El Hacen','الحسين':'El Houssein','سيدي':'Sidi','بمب':'Bemba','بمبا':'Bemba','آمنة':'Aminetou','امنة':'Aminetou','منت':'Mint','ولد':'Ould','الشيخ':'Cheikh','المختار':'Moctar','بوبكر':'Boubacar','الأمين':'Lemine','الامين':'Lemine','عبدالله':'Abdallahi','عبد الله':'Abdallahi'};const terms={'مدرسة':'École','المدرسة':'École','النجاح':'Nejah','نجاح':'Nejah','آدرار':'Adrar','ادرار':'Adrar','نواكشوط':'Nouakchott','نواذيبو':'Nouadhibou','لبراكنة':'Brakna','براكنة':'Brakna','مال':'Mâl','ألاك':'Aleg','الاك':'Aleg','مقطع لحجار':'Magta Lahjar','كرمسين':'Keur Macène','روصو':'Rosso','أطار':'Atar','اطار':'Atar','شنقيط':'Chinguetti','نواذيبو':'Nouadhibou','السنة الأولى ابتدائية':'1ère année fondamentale','السنة الثانية ابتدائية':'2ème année fondamentale','السنة الثالثة ابتدائية':'3ème année fondamentale','السنة الرابعة ابتدائية':'4ème année fondamentale','السنة الخامسة ابتدائية':'5ème année fondamentale','السنة السادسة ابتدائية':'6ème année fondamentale','التربية الإسلامية':'Éducation islamique','القراءة':'Lecture','التعبير':'Expression','الكتابة':'Écriture','التربية المدنية':'Éducation civique','الرياضيات':'Mathématiques','التربية الفنية':'Éducation artistique','التربية البدنية':'Éducation physique'};const arMap={'ا':'a','أ':'a','إ':'i','آ':'a','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'ch','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'a','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','ة':'a','و':'ou','ؤ':'ou','ي':'i','ى':'a','ئ':'i','ء':''};function translitWord(w){if(names[w])return names[w];let r='';for(const c of w)r+=arMap[c]??c;return r?r[0].toUpperCase()+r.slice(1):r}function arToFr(v){let z=String(v||'').trim();if(terms[z])return terms[z];for(const [a,f] of Object.entries(terms).sort((x,y)=>y[0].length-x[0].length)){if(z.includes(a))return z.replace(a,f)}if(names[z])return names[z];const words=z.split(/\s+/);let out=[];for(let i=0;i<words.length;i++){const two=words.slice(i,i+2).join(' ');if(names[two]){out.push(names[two]);i++;continue}out.push(translitWord(words[i]))}return out.join(' ').replace(/Abd Rahmane/gi,'Abderrahmane').replace(/Abd Al Rahmane/gi,'Abderrahmane')}
const SCHOOL_NUM_FR={'واحد':1,'واحدة':1,'اثنان':2,'اثنين':2,'ثلاثة':3,'أربعة':4,'اربعة':4,'خمسة':5,'ستة':6,'سبعة':7,'ثمانية':8,'تسعة':9,'عشرة':10};
function schoolToFr(v){const raw=String(v||'').trim();if(!raw)return'';const match=raw.match(/^(?:المدرسة|مدرسة|الإعدادية|الاعدادية|إعدادية|اعدادية|الثانوية|ثانوية)(?=\s|$)/u);
 if(!match)return arToFr(raw);
 const kind=match[0],prefix=/مدرسة/.test(kind)?'École':/عدادية/.test(kind)?'Collège':'Lycée',rest=raw.slice(kind.length).trim();if(!rest)return prefix;
 const number=rest.match(/^رقم\s+(.+)$/u);if(number){const rawNumber=number[1].trim().replace(/[٠-٩۰-۹]/g,ch=>{const x='٠١٢٣٤٥٦٧٨٩'.indexOf(ch);return String(x>=0?x:'۰۱۲۳۴۵۶۷۸۹'.indexOf(ch))});const n=/^\d+$/.test(rawNumber)?rawNumber:SCHOOL_NUM_FR[rawNumber];if(n!=null)return prefix+' n° '+n}
 return prefix+' '+arToFr(rest)}
const reverseTerms=Object.fromEntries(Object.entries(terms).map(([a,f])=>[String(f).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''),a]));
const reverseNames=Object.fromEntries(Object.entries(names).map(([a,f])=>[String(f).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''),a]));
function normLatin(v){return String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
function latinWordToAr(w){let x=normLatin(w);if(reverseTerms[x])return reverseTerms[x];if(reverseNames[x])return reverseNames[x];x=x.replace(/ch/g,'ش').replace(/kh/g,'خ').replace(/gh/g,'غ').replace(/ou/g,'و').replace(/th/g,'ث').replace(/ph/g,'ف').replace(/dj/g,'ج').replace(/sh/g,'ش');const m={a:'ا',b:'ب',c:'ك',d:'د',e:'',f:'ف',g:'غ',h:'ه',i:'ي',j:'ج',k:'ك',l:'ل',m:'م',n:'ن',o:'و',p:'ب',q:'ق',r:'ر',s:'س',t:'ت',u:'و',v:'ف',w:'و',x:'كس',y:'ي',z:'ز'};let o='';for(const ch of x)o+=m[ch]??ch;return o}
function frToAr(v){const z=String(v||'').trim();if(!z)return'';const n=normLatin(z);if(reverseTerms[n])return reverseTerms[n];if(reverseNames[n])return reverseNames[n];return z.split(/\s+/).map(latinWordToAr).join(' ')}window.nataijiArToFr=arToFr;window.nataijiFrToAr=frToAr;function nextCall(s){const set=new Set((s.pupils||[]).map(p=>Number(p?.[5])).filter(n=>Number.isInteger(n)&&n>0));let n=1;while(set.has(n))n++;return n}function canEdit(){try{return currentUser?.role==='admin'||currentUser?.permissions?.includes('pupils')}catch{return true}}function syncActiveClass(){const s=S();if(!s)return;if(s.activeClassId&&s.classData){const d=s.classData[s.activeClassId]||(s.classData[s.activeClassId]={});d.pupils=clone(s.pupils||[]);d.subjects=clone(s.subjects||[]);d.marksByTerm=d.marksByTerm&&typeof d.marksByTerm==='object'?d.marksByTerm:{};if(s.term)d.marksByTerm[s.term]=clone(s.marks||[])}const c=(s.classes||[]).find(x=>x.id===s.activeClassId);if(c){c.name=s.className||c.name;c.nameFr=s.classNameFr||c.nameFr||''}}async function persist(){const s=S();syncActiveClass();localStorage.setItem('nataiji-data',JSON.stringify(s));if(typeof save==='function')await save(true);syncActiveClass();localStorage.setItem('nataiji-data',JSON.stringify(s))}function modal(title,html){const x=document.createElement('div');x.className='modal nataiji-bi-editor';x.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>${title}</h2><button class="x">×</button></div>${html}</div>`;document.body.appendChild(x);x.querySelector('.x').onclick=()=>x.remove();x.onclick=e=>{if(e.target===x)x.remove()};return x}function pair(x,aSel,fSel,generate=arToFr){
 const a=x.querySelector(aSel),f=x.querySelector(fSel);if(!a||!f)return{reset(){}};
 let arManual=!!a.value.trim(),frManual=!!f.value.trim()&&f.value.trim()!==generate(a.value),syncing=false;
 if(arManual&&!f.value.trim())f.value=generate(a.value);
 else if(f.value.trim()&&!arManual){a.value=frToAr(f.value);arManual=false}
 const fromAr=()=>{if(syncing||frManual)return;syncing=true;f.value=generate(a.value);syncing=false};
 const fromFr=()=>{if(syncing||arManual)return;syncing=true;a.value=frToAr(f.value);syncing=false};
 a.addEventListener('input',()=>{arManual=!!a.value.trim();fromAr()});
 f.addEventListener('input',()=>{frManual=!!f.value.trim();fromFr()});
 return{reset(){frManual=false;f.value=generate(a.value)}}
}const schoolOffline=()=>navigator.onLine===false||window.__nataijiOfflineActive;
const rosterScope=()=>JSON.stringify([currentUser?.id,currentUser?.schoolId,currentUser?.activeSharedGrant||'']);
const schoolRosterPrefix=scope=>'nataiji-school-roster-v1:'+scope+':';
function schoolPending(scope=rosterScope()){
 const prefix=schoolRosterPrefix(scope),operations=window.NataijiImportStore?.operations(prefix)||[];
 for(let i=0;i<localStorage.length;i++){
  const key=localStorage.key(i);
  if(key?.startsWith(prefix))operations.push({key,...JSON.parse(localStorage.getItem(key))});
 }
 return operations.sort((a,b)=>a.at-b.at||a.key.localeCompare(b.key));
}
window.nataijiRestoreSchoolImports=()=>currentUser?.id?window.NataijiImportStore?.restore(schoolRosterPrefix(rosterScope())):undefined;
function projectSchoolPupil(state,pupil){
 const key=pupil[7],index=state.pupils.findIndex(row=>String(row[7]||row[0])===key);
 if(index<0)state.pupils.push(pupil);else state.pupils[index]=pupil;
 const active=state.classData?.[state.activeClassId];
 if(active)active.pupils=clone(state.pupils);
}
const schoolPupilKey=pupil=>String(pupil[7]||pupil[0]);
function projectSchoolRoster(state,classId,pupils){
 const data=state.classData?.[classId],active=state.activeClassId===classId;
 if(!data&&!active)return;
 const previous=active?state.pupils:data.pupils;
 const indexes=new Map(previous.map((pupil,index)=>[schoolPupilKey(pupil),index]));
 const remap=matrix=>pupils.map(pupil=>matrix?.[indexes.get(schoolPupilKey(pupil))]||[]);
 const terms=Object.fromEntries(Object.entries((active?state.marksByTerm:data.marksByTerm)||{}).map(([term,matrix])=>[term,remap(matrix)]));
 if(active){
  state.marks=remap(state.marks);state.marksByTerm=terms;state.pupils=clone(pupils);
  if(state.term)terms[state.term]=clone(state.marks);
 }
 if(data){data.pupils=clone(pupils);data.marksByTerm=clone(terms)}
}
function applySchoolRosterOperation(state,operation){
 const {classId,removePupilKey,pupil}=operation.payload;
 if(operation.payload.operationId&&pupil){
  const previous=state.activeClassId===classId?state.pupils:state.classData?.[classId]?.pupils;
  if(!Array.isArray(previous))return;
  const call=row=>Number(row[5])||10000,ordered=[...previous].sort((a,b)=>call(a)-call(b));
  const index=ordered.findIndex(row=>schoolPupilKey(row)===schoolPupilKey(pupil));
  const next=Array.from(pupil),expected=operation.payload.expected;
  if(index>=0){
   if(expected&&Number(expected[5])===Number(pupil[5])){
    next[5]=ordered[index][5];
    const revised=previous.map(row=>schoolPupilKey(row)===schoolPupilKey(next)?next:row);
    projectSchoolRoster(state,classId,revised);
    return;
   }
   if(JSON.stringify(ordered[index])===JSON.stringify(next))return;
   ordered.splice(index,1);
  }
  const position=operation.payload.autoCall&&index<0?ordered.length:Math.min(ordered.length,Math.max(0,Number(next[5])-1));
  ordered.splice(position,0,next);
  projectSchoolRoster(state,classId,ordered.map((row,i)=>row.map((value,j)=>j===5?i+1:value)));
  return;
 }
 if(removePupilKey){
  const previous=state.activeClassId===classId?state.pupils:state.classData?.[classId]?.pupils;
  if(!previous?.some(row=>schoolPupilKey(row)===removePupilKey))return;
  const call=row=>Number(row[5])||10000;
  const survivors=previous.filter(row=>schoolPupilKey(row)!==removePupilKey).sort((a,b)=>call(a)-call(b));
  projectSchoolRoster(state,classId,survivors.map((row,index)=>{const next=Array.from(row);next[5]=index+1;return next}));
 }else if(state.activeClassId===classId)for(const row of operation.pupils||[pupil])projectSchoolPupil(state,row);
}
window.nataijiApplySchoolRoster=state=>{
 if(!currentUser?.id||!state?.activeClassId)return;
 for(const operation of schoolPending())applySchoolRosterOperation(state,operation);
};
let schoolRosterFlush=null,schoolRosterRetry=null;
window.nataijiSyncSchoolRoster=async()=>{
 if(schoolRosterFlush)return schoolRosterFlush;
 if(!currentUser?.id||schoolOffline())return false;
 const scope=rosterScope(),operations=schoolPending(scope);
 if(!operations.length)return true;
 schoolRosterFlush=(async()=>{
  let processing;
  try{
   for(const operation of operations){
    processing=operation;
    const {key,method,url,payload,pupils}=operation;
    if(rosterScope()!==scope)return false;
    const r=await api(url,{method,body:JSON.stringify({...payload,compact:true})});
    if(rosterScope()!==scope)return false;
    if(!r?.ok||!r.verified||r.classId!==payload.classId)throw Error('pupil_save_failed');
    const removal=payload.removePupilKey;
    const positional=!!payload.operationId&&!!payload.pupil;
    const verified=pupils||removal||positional?r.pupils:[r.pupil];
    if(positional){
     if(r.operationId!==payload.operationId||r.pupilKey!==schoolPupilKey(payload.pupil)||!Array.isArray(verified)||
        new Set(verified.map(schoolPupilKey)).size!==verified.length||
        (!r.replayed&&!verified.some(row=>schoolPupilKey(row)===r.pupilKey)))throw Error('pupil_order_verification_failed');
    }else if(removal){
     const ids=new Set(verified?.map(schoolPupilKey));
     if(r.pupilKey!==removal||!Array.isArray(verified)||ids.size!==verified.length||ids.has(removal))throw Error('pupil_delete_verification_failed');
    }else if(pupils){
     const ids=new Set(verified?.map(row=>row[7]));
     if(r.imported!==pupils.length||ids.size!==pupils.length||pupils.some(row=>!ids.has(row[7])))throw Error('pupil_import_verification_failed');
    }else{
     const expected=clone(payload.pupil);
     if(payload.autoCall||payload.expected?.[5]===expected[5])expected[5]=r.pupil?.[5];
     if(r.pupilKey!==expected[7]||JSON.stringify(r.pupil)!==JSON.stringify(expected))throw Error('pupil_save_failed');
    }

    const s=S();
    if(s&&(removal||positional))projectSchoolRoster(s,payload.classId,verified);
    else if(s?.activeClassId===payload.classId)for(const row of verified)projectSchoolPupil(s,row);
    if(s)localStorage.setItem('nataiji-data',JSON.stringify(s));
    if(operation.scope||operation.durable)await window.NataijiImportStore.acknowledge(operation,'synced');
    else localStorage.removeItem(key);
    if(s){
     window.nataijiApplySchoolRoster(s);
     localStorage.setItem('nataiji-data',JSON.stringify(s));
     if((removal||positional)&&s.activeClassId===payload.classId)render();
    }
   }
   return true;
  }catch(error){
   if(rosterScope()===scope){
    if(processing?.scope)await window.NataijiImportStore.acknowledge(processing,'failed').catch(()=>{});
    if(error.status===401&&rosterScope()===scope)window.dispatchEvent(new Event('nataiji-import-session-expired'));
    const indicator=q('#saveState');if(indicator)indicator.textContent='تعديلات التلاميذ محفوظة محليًا وبانتظار المزامنة / Élèves à synchroniser';
    if(!error.status||error.status>=500||error.status===429){clearTimeout(schoolRosterRetry);schoolRosterRetry=setTimeout(()=>void window.nataijiSyncSchoolRoster().then(ok=>{if(ok)window.nataijiFlushSchoolGrades?.()}),7000)}
   }
   return false;
  }finally{schoolRosterFlush=null}
 })();
 const success=await schoolRosterFlush;
 if(success&&rosterScope()===scope&&schoolPending(scope).length)return window.nataijiSyncSchoolRoster();
 return success;
};
function queueSchoolPupil(method,url,payload,pupils){
 const key=schoolRosterPrefix(rosterScope())+crypto.randomUUID();
 const operation={method,url,payload,pupils,at:Math.max(Date.now(),(schoolPending().at(-1)?.at||0)+1)};
 localStorage.setItem(key,JSON.stringify(operation));
 applySchoolRosterOperation(S(),operation);
 render();
 const indicator=q('#saveState');if(indicator)indicator.textContent='محفوظ على الجهاز · ينتظر المزامنة / Enregistré sur cet appareil';
}
window.nataijiQueueSchoolPupilRemoval=async(classId,key)=>{
 if(!canEdit()||!currentUser?.id||!classId||!key)throw Error('forbidden');
 const scope=rosterScope();
 const operation={
  key:schoolRosterPrefix(scope)+crypto.randomUUID(),
  method:'DELETE',url:'/api/pupils/'+encodeURIComponent(key)+'?classId='+encodeURIComponent(classId),
  payload:{classId,removePupilKey:key},at:Math.max(Date.now(),(schoolPending().at(-1)?.at||0)+1)
 };
 await window.NataijiImportStore.enqueue(operation);
 if(rosterScope()!==scope)return;
 applySchoolRosterOperation(S(),operation);
 render();
 void window.nataijiSyncSchoolRoster().then(ok=>{if(ok)window.nataijiFlushSchoolGrades?.()});
};
function pupilForm(i=null){
 if(!canEdit())return;
 const s=S(),p=i==null?['','','','','',null]:s.pupils[i];if(!p)return;
 const classId=String(s.activeClassId||''),oldKey=i==null?'':String(p[7]||p[0]||''),suggested=i==null?(s.pupils.length+1):(p[5]??i+1),initialFr=String(p[4]||'').trim()||arToFr(p[1]);
 const x=modal(i==null?'إضافة تلميذ / Ajouter un élève':'تعديل التلميذ / Modifier l’élève',`
 <label>الاسم الكامل بالعربية<input id="bi-ar" dir="rtl" value="${esc(p[1])}" autocomplete="off"><small class="bi-hint">يُقترح الاسم الفرنسي تلقائيًا، ويمكن تعديله.</small></label>
 <label>Nom complet en français<input id="bi-fr" dir="ltr" value="${esc(initialFr)}" autocomplete="off"><small class="bi-hint">La modification manuelle est conservée.</small></label>
 <label>الرقم المدرسي / NNS <small class="bi-hint">اختياري / Facultatif</small><input id="bi-nns" value="${esc(p[0])}"></label>
 <label>رقم النداء / N° d’appel<input id="bi-call" type="number" min="1" placeholder="${esc(suggested)}" value="${i==null?'':esc(suggested)}"></label>
 <label>الجنس / Sexe<select id="bi-sex"><option value="ذكر" ${p[2]==='ذكر'?'selected':''}>ذكر / Garçon</option><option value="أنثى" ${p[2]==='أنثى'?'selected':''}>أنثى / Fille</option></select></label>
 <label>تاريخ الميلاد / Date de naissance <small class="bi-hint">اختياري / Facultatif</small><input id="bi-dob" type="date" value="${esc(p[3])}"></label>
 <fieldset class="bi-guardian"><legend>ولي الأمر / Parent</legend>
 <label for="bi-guardian-phone">واتساب ولي الأمر / WhatsApp du parent</label>
 <input id="bi-guardian-phone" type="tel" inputmode="tel" dir="ltr" placeholder="+222 …" autocomplete="off" aria-describedby="bi-guardian-status">
 <label class="bi-consent"><input id="bi-guardian-consent" type="checkbox"> موافقة ولي الأمر على المراسلات المدرسية / Accord du parent pour les messages scolaires</label>
 <small class="bi-hint">يمكن حفظ الرقم دون موافقة، لكن لا تُتاح المراسلة إلا بعد الموافقة وبمبادرة المعلم. / Envoi uniquement avec accord et à l’initiative de l’enseignant.</small>
 <p id="bi-guardian-status" role="status"></p><button type="button" id="bi-guardian-retry" hidden>إعادة المحاولة / Réessayer</button></fieldset>
 <button class="primary bi-save">حفظ / Enregistrer</button><p class="message" role="status"></p>`);
 pair(x,'#bi-ar','#bi-fr');
 const phone=x.querySelector('#bi-guardian-phone'),consent=x.querySelector('#bi-guardian-consent'),status=x.querySelector('#bi-guardian-status'),btn=x.querySelector('.bi-save'),msg=x.querySelector('.message'),retry=x.querySelector('#bi-guardian-retry');
 const normalize=v=>{let d=String(v).replace(/[٠-٩۰-۹]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.includes(c)?'٠١٢٣٤٥٦٧٨٩'.indexOf(c):'۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[\s().-]/g,'').replace(/^\+/,'').replace(/^00/,'');return /^\d{8}$/.test(d)?'222'+d:d};
 let loaded=i==null,storedPhone='';
 phone.addEventListener('input',()=>{if(normalize(phone.value)!==storedPhone)consent.checked=false});
 async function loadContact(){
  loaded=false;btn.disabled=true;phone.disabled=true;consent.disabled=true;retry.hidden=true;
  status.textContent='جارٍ جلب الرقم المحفوظ… / Chargement…';
  try{
   const r=await api('/api/family/contacts?classId='+encodeURIComponent(classId));
   if(!r?.ok)throw Error('contacts_unavailable');if(!x.isConnected)return;
   const contact=(r.contacts||[]).find(c=>String(c.student_key)===oldKey);
   storedPhone=contact?.phone||'';phone.value=storedPhone?'+'+storedPhone:'';consent.checked=!!contact?.consent;
   loaded=true;btn.disabled=false;phone.disabled=false;consent.disabled=false;
   status.textContent=storedPhone?'رقم محفوظ ومرتبط بالتلميذ / Numéro lié à cet élève':'لا يوجد رقم مسجل / Aucun numéro enregistré';
  }catch{status.textContent='تعذر جلب الرقم. أعد المحاولة قبل الحفظ لحماية البيانات. / Chargement impossible. Réessayez avant de sauvegarder.';retry.hidden=false}
 }
 retry.onclick=loadContact;
 const protectContact=i!=null&&schoolOffline();
 if(protectContact){
  loaded=true;phone.disabled=true;consent.disabled=true;
  status.textContent='يمكن تعديل التلميذ محليًا. تبقى بيانات ولي الأمر دون تغيير / Modification locale sans toucher au parent';
 }else if(i!=null)void loadContact();
 btn.onclick=async()=>{
  if(btn.disabled||!loaded)return;
  if(String(S()?.activeClassId||'')!==classId){msg.textContent='تغير القسم، أعد فتح النموذج / La classe a changé. Rouvrez le formulaire.';return}
  const av=x.querySelector('#bi-ar').value.trim(),fv=x.querySelector('#bi-fr').value.trim()||arToFr(av),nns=x.querySelector('#bi-nns').value.trim(),callInput=x.querySelector('#bi-call').value.trim(),call=Number(callInput||suggested),raw=phone.value.trim(),number=normalize(raw);
  const durable=Boolean(window.NataijiImportStore?.enqueue);
  if(!av){msg.textContent='الاسم العربي مطلوب / Nom arabe obligatoire';return}
  if(!Number.isInteger(call)||call<1||call>9999){msg.textContent='رقم النداء غير صالح / Numéro d’appel invalide';return}
  if(nns&&s.pupils.some((z,k)=>k!==i&&String(z[0])===nns)){msg.textContent='NNS موجود مسبقًا / NNS déjà utilisé';return}
  if(!durable&&s.pupils.some((z,k)=>k!==i&&Number(z?.[5])===call)){msg.textContent='رقم النداء مستخدم لطالب آخر / Numéro d’appel déjà utilisé';return}
  if(raw&&!/^222\d{8}$/.test(number)){msg.textContent='أدخل 8 أرقام أو +222 ثم 8 أرقام / Saisissez 8 chiffres ou +222 suivi de 8 chiffres';return}
  if(!raw&&consent.checked){msg.textContent='أدخل رقم ولي الأمر / Saisissez le numéro du parent';return}
  const key=oldKey||'auto-'+crypto.randomUUID();
  const row=[nns,av,x.querySelector('#bi-sex').value,x.querySelector('#bi-dob').value,fv,call,p[6]??'',key];
  if(p[8])row[8]=p[8];
  const method=i==null?'POST':'PUT',url=i==null?'/api/pupils':'/api/pupils/'+encodeURIComponent(oldKey);
  const payload={classId,pupil:row,...(i==null?{clientKey:key,autoCall:call===suggested}:{expected:clone(p)}),...(protectContact?{}:{guardian:{phone:number,consent:consent.checked}})};
  if(durable){
   const scope=rosterScope(),operationId=crypto.randomUUID();
   btn.disabled=true;
   try{
    const operation={key:schoolRosterPrefix(scope)+operationId,method:'POST',url:'/api/pupils/position',
     payload:{...payload,expected:i==null?null:clone(p),autoCall:i==null&&!callInput,operationId},
     at:Math.max(Date.now(),(schoolPending().at(-1)?.at||0)+1)};
    await window.NataijiImportStore.enqueue(operation);
    if(rosterScope()!==scope)return;
    applySchoolRosterOperation(S(),operation);render();x.remove();enhance();
    void window.nataijiSyncSchoolRoster().then(ok=>{if(ok)window.nataijiFlushSchoolGrades?.()});
   }catch{btn.disabled=false;msg.textContent='تعذر الحفظ على الجهاز / Stockage local indisponible'}
   return;
  }
  if(currentUser?.id&&(schoolOffline()||schoolPending().length)){
   try{queueSchoolPupil(method,url,payload);x.remove();enhance();void window.nataijiSyncSchoolRoster()}catch{msg.textContent='تعذر الحفظ على الجهاز / Stockage local indisponible'}
   return;
  }
  btn.disabled=true;msg.textContent='جارٍ حفظ التلميذ ورقم ولي الأمر… / Enregistrement…';
  try{
   const r=await api(url,{method,body:JSON.stringify(payload)});
   if(!r?.ok)throw Error('pupil_save_failed');
   if(Array.isArray(r.pupils))projectSchoolRoster(s,classId,r.pupils);else if(r.verified&&r.pupilKey===key)projectSchoolPupil(s,r.pupil);else throw Error('pupil_save_failed');
   if(s.classData){const d=s.classData[classId]||(s.classData[classId]={pupils:[],subjects:[],marksByTerm:{}});d.pupils=clone(s.pupils)}
   // A local-storage quota failure must not invite a duplicate server save.
   try{localStorage.setItem('nataiji-data',JSON.stringify(s))}catch{}
   msg.textContent='✓ تم حفظ التلميذ ورقم ولي الأمر / Élève et parent enregistrés';
   try{render();window.nataijiRefreshSelectors?.()}catch{}
   x.remove();enhance();
  }catch(err){
   if(currentUser?.id&&(!err.status||err.status>=500||err.status===429)){
    try{queueSchoolPupil(method,url,payload);x.remove();enhance();void window.nataijiSyncSchoolRoster();return}catch{}
   }
   btn.disabled=false;const code=String(err?.code||err?.message||'request_failed');msg.textContent='تعذر الحفظ، لم يُعتمد أي تغيير / Enregistrement impossible : '+code}
 };
}
function enhance(){const s=S(),body=q('#list');if(!s||!body)return;[...body.rows].forEach((r,i)=>{if(r.querySelector('.nataiji-edit-pupil'))return;const c=r.insertCell(-1);c.innerHTML=`<button type="button" class="nataiji-edit-pupil" data-i="${i}">تعديل<br><small>Modifier</small></button>`});const table=body.closest('table'),hr=table?.tHead?.rows?.[0];if(hr&&hr.cells.length===5){const th=document.createElement('th');th.innerHTML='تعديل<br>Modifier';hr.appendChild(th)}}async function ensurePupilClassSelected(){const st=S(),sel=q('#classTop');if(!sel)return!!String(st?.activeClassId||'').trim();const raw=String(sel.value||'').trim();if(window.nataijiWorkspaceSelectorReady){if(!raw)return false;const [kind,id,classId]=raw.split('|');if(!classId)return false;const matches=kind==='shared'?String(currentUser?.activeSharedGrant||'')===String(id)&&String(st?.activeClassId||'')===String(classId):!currentUser?.activeSharedGrant&&String(currentUser?.schoolId||'')===String(id)&&String(st?.activeClassId||'')===String(classId);if(!matches&&typeof sel.onchange==='function')await sel.onchange();return String(S()?.activeClassId||'')===String(classId)}return!!String(st?.activeClassId||'').trim()}async function importSchoolStudents(file){
 if(!canEdit())return;
 if(!await ensurePupilClassSelected()){requireClassNotice();return}
 const classId=String(S().activeClassId||''),account=JSON.stringify([currentUser?.id,currentUser?.schoolId,currentUser?.activeSharedGrant]);
 const sameContext=()=>String(S()?.activeClassId||'')===classId&&JSON.stringify([currentUser?.id,currentUser?.schoolId,currentUser?.activeSharedGrant])===account;
 const scope=JSON.stringify(['school',account,classId]);
 let initialRows;
 if(file){
  if(file.size>1024*1024)throw Error('الحد الأقصى 1 MB / Maximum 1 Mo');
  initialRows=window.nataijiStudentImport.parseCsv(await file.text());
  if(!initialRows.length)throw Error('ملف CSV فارغ / Fichier CSV vide');
 }
 if(!sameContext())return;
 window.nataijiStudentImport.open({scope,initialRows,nextCall:()=>reserveImportCallNumbers(S()?.pupils.map(row=>row[5])),onSave:async (students,{batchId,remainder})=>{
  if(!sameContext())throw Error('أعد فتح القسم الصحيح / Rouvrez la classe');
  const s=S();
  if(s.pupils.length+students.length>800)throw Error('الحد الأقصى للقسم 800 تلميذ / Maximum 800 élèves');
  const usedCalls=new Set(s.pupils.map(row=>Number(row[5]))),usedNns=new Set(s.pupils.map(row=>String(row[0]||'')).filter(Boolean));
  const keyed=students.map(({id,...student})=>({...student,clientKey:'auto-'+id}));
  let next=1;
  const pupils=keyed.map(student=>{
   const nns=String(student.nns||'').trim();
   if(nns&&usedNns.has(nns))throw Error('رقم مدرسي مكرر / NNS déjà utilisé');
   if(nns)usedNns.add(nns);
   while(usedCalls.has(next))next++;
   const sex=/^(male|m|ذكر)$/i.test(student.sex)?'ذكر':/^(female|f|أنثى)$/i.test(student.sex)?'أنثى':'';
   return [nns,student.name,sex,student.birthDate||'',student.nameFr,next++,'',student.clientKey,student.sourceName];
  });
  const key=schoolRosterPrefix(rosterScope())+batchId,count=pupils.length;
  const receipt=await window.NataijiImportStore.commit(scope,{key,count,ids:pupils.map(row=>row[7]),method:'POST',url:'/api/pupils/import',payload:{classId,students:keyed},pupils,at:Math.max(Date.now(),(schoolPending().at(-1)?.at||0)+1)},remainder);
  if(sameContext()){
   render();
   if(!schoolOffline())void window.nataijiSyncSchoolRoster().then(ok=>{if(ok&&sameContext())render()});
  }
  return receipt;

 }});
}
window.nataijiImportSchool=importSchoolStudents;
document.addEventListener('click',e=>{if(!e.target.closest?.('#importDocumentBtn'))return;e.preventDefault();void importSchoolStudents().catch(()=>requireClassNotice())});
function requireClassNotice(){const sel=q('#classTop');if(sel){try{sel.scrollIntoView({behavior:'smooth',block:'center'});sel.focus()}catch{}sel.classList.add('nataiji-class-required');setTimeout(()=>sel.classList.remove('nataiji-class-required'),1800)}alert(localStorage.getItem('nataiji-lang')==='fr'?'Choisissez d’abord une classe avant d’ajouter un élève.':'اختر القسم أولًا قبل إضافة التلميذ.')}document.addEventListener('click',async e=>{const edit=e.target.closest?.('.nataiji-edit-pupil');if(edit){e.preventDefault();e.stopImmediatePropagation();pupilForm(+edit.dataset.i);return}if(e.target.closest?.('#addStudent')){e.preventDefault();e.stopImmediatePropagation();try{if(!await ensurePupilClassSelected()){requireClassNotice();return}pupilForm(null)}catch{requireClassNotice()}}},true);function settings(e){if(!e.target.closest?.('#settingsBtn'))return;e.preventDefault();e.stopImmediatePropagation();const s=S();if(!s)return;const schoolAr=s.school||'',schoolFr=s.schoolFr||schoolToFr(schoolAr),regionAr=s.region||'',regionFr=s.regionFr||arToFr(regionAr),inspAr=s.inspection||'',inspFr=s.inspectionFr||arToFr(inspAr),classAr=s.className||'',classFr=s.classNameFr||arToFr(classAr);const x=modal('<span class="bi-modal-title-text">بيانات المؤسسة</span><span class="bi-title-badge" dir="ltr">AR / FR</span>',`<label>اسم المدرسة بالعربية<input id="bs-ar" dir="rtl" value="${esc(schoolAr)}"></label><label>Nom de l’école en français<input id="bs-fr" dir="ltr" value="${esc(schoolFr)}"></label><label>الإدارة الجهوية للتربية بولاية<input id="br-ar" dir="rtl" value="${esc(regionAr)}"></label><label>Direction régionale de l’Éducation – Wilaya de<input id="br-fr" dir="ltr" value="${esc(regionFr)}"></label><label>المفتشية بمقاطعة<input id="bi-ar2" dir="rtl" value="${esc(inspAr)}"></label><label>Inspection – Moughataa de<input id="bi-fr2" dir="ltr" value="${esc(inspFr)}"></label><label>القسم بالعربية<input id="bc-ar" dir="rtl" value="${esc(classAr)}"></label><label>Classe en français<input id="bc-fr" dir="ltr" value="${esc(classFr)}"></label><label>السنة الدراسية / Année scolaire<input id="by" class="bi-year-input" dir="ltr" value="${esc(s.year||'')}"></label><button type="button" id="biRegenerateFr">إعادة التوليد من العربية / Régénérer le français</button><button class="primary bi-save">حفظ / Enregistrer</button><p class="message"></p>`);const schoolPairs=[pair(x,'#bs-ar','#bs-fr',schoolToFr),pair(x,'#br-ar','#br-fr'),pair(x,'#bi-ar2','#bi-fr2'),pair(x,'#bc-ar','#bc-fr')];x.querySelector('#biRegenerateFr').onclick=()=>schoolPairs.forEach(p=>p.reset());x.querySelector('.bi-save').onclick=async()=>{const ga=id=>x.querySelector(id).value.trim(),payload={classId:s.activeClassId,school:ga('#bs-ar'),schoolFr:ga('#bs-fr')||schoolToFr(ga('#bs-ar')),region:ga('#br-ar'),regionFr:ga('#br-fr')||arToFr(ga('#br-ar')),inspection:ga('#bi-ar2'),inspectionFr:ga('#bi-fr2')||arToFr(ga('#bi-ar2')),className:ga('#bc-ar'),classNameFr:ga('#bc-fr')||arToFr(ga('#bc-ar')),classCode:s.classCode||'',year:ga('#by')},btn=x.querySelector('.bi-save'),msg=x.querySelector('.message');btn.disabled=true;msg.textContent='جارٍ الحفظ والتثبيت…';try{const r=await api('/api/settings',{method:'PUT',body:JSON.stringify(payload)});if(!r?.ok)throw new Error('settings_save_failed');Object.assign(s,r.settings||payload);const cls=(s.classes||[]).find(z=>z.id===s.activeClassId);if(cls){cls.name=s.className;cls.nameFr=s.classNameFr;cls.code=s.classCode||cls.code}localStorage.setItem('nataiji-data',JSON.stringify(s));try{render()}catch{}msg.textContent='✓ تم الحفظ والتثبيت';setTimeout(()=>x.remove(),250)}catch(err){btn.disabled=false;msg.textContent='تعذر تثبيت بيانات المدرسة على الخادم'}}}document.addEventListener('click',settings,true);function subjects(e){if(!e.target.closest?.('#subjectsBtn'))return;e.preventDefault();e.stopImmediatePropagation();const s=S();if(!s)return;let draft=clone(s.subjects||[]).map(a=>[String(a?.[0]||''),1,String(a?.[2]||''),String(a?.[3]??'').trim(),String(a?.[4]||'')]);const x=modal('المواد AR / FR',`<p class="bi-subject-note"><span class="bi-guide-arrow">⌄</span> السهم لفتح المادة وتعديلها <span class="bi-guide-sep">•</span> <span class="bi-guide-delete">×</span> لحذف المادة</p><div id="biSubjectRows"></div><div class="bi-subject-total">المجموع العام للدرجات: <strong id="biSubjectTotal">0</strong></div><button type="button" id="biAddSubject">+ إضافة مادة</button><div class="bi-subject-actions"><button class="primary bi-save">حفظ جميع المواد / Enregistrer</button></div><p class="message"></p>`);const rows=x.querySelector('#biSubjectRows'),total=x.querySelector('#biSubjectTotal'),msg=x.querySelector('.message');const refreshTotal=()=>{total.textContent=String(Number(draft.reduce((a,z)=>a+(Number(z?.[3])||0),0).toFixed(2)))};const renderRows=()=>{rows.innerHTML=draft.map((a,i)=>`<div class="bi-subject" data-row="${i}"><div class="bi-subject-head"><b>${i+1}. ${esc(a[0]||'مادة جديدة')}</b><button type="button" class="bi-subject-delete" data-del="${i}" aria-label="حذف">×</button></div><label><span class="bi-field-label">اسم المادة بالعربية <em class="bi-required-badge" data-err-sa="${i}" hidden>مطلوب</em></span><input data-sa="${i}" dir="rtl" value="${esc(a[0])}" placeholder="مثال: العلوم"></label><label><span class="bi-field-label">Nom de la matière en français <em class="bi-required-badge" data-err-sf="${i}" hidden>Requis</em></span><input data-sf="${i}" dir="ltr" value="${esc(a[2]||arToFr(a[0]))}" placeholder="Ex. Sciences"></label><label class="bi-max-label"><span class="bi-field-label">الدرجة من / Note sur <em class="bi-required-badge" data-err-sm="${i}" hidden>مطلوب</em></span><input data-sm="${i}" type="number" min="0.1" step="0.1" value="${esc(a[3])}" placeholder="مثال: 20 أو 40"></label></div>`).join('');rows.querySelectorAll('.bi-subject').forEach(r=>pair(r,'[data-sa]','[data-sf]'));rows.querySelectorAll('input').forEach(el=>el.addEventListener('input',()=>{const i=Number(el.closest('.bi-subject')?.dataset.row);if(!Number.isInteger(i))return;const ar=rows.querySelector(`[data-sa="${i}"]`),fr=rows.querySelector(`[data-sf="${i}"]`),mx=rows.querySelector(`[data-sm="${i}"]`);draft[i][0]=ar?.value.trim()||'';draft[i][2]=fr?.value.trim()||'';draft[i][3]=String(mx?.value??'').trim();[ar,fr,mx].forEach(input=>{if(input){input.classList.remove('bi-field-invalid');input.closest('label')?.querySelector('.bi-required-badge')?.setAttribute('hidden','')}});refreshTotal()}));rows.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{if(draft.length<=1){msg.textContent='يجب الإبقاء على مادة واحدة على الأقل.';return}if(!confirm('حذف هذه المادة؟ ستُحذف درجاتها المحفوظة من هذا القسم.'))return;draft.splice(+b.dataset.del,1);renderRows();refreshTotal()});refreshTotal()};renderRows();x.querySelector('#biAddSubject').onclick=()=>{draft.push(['',1,'','','']);renderRows();rows.lastElementChild?.scrollIntoView({behavior:'smooth',block:'nearest'});setTimeout(()=>rows.lastElementChild?.querySelector('[data-sa]')?.focus(),120)};x.querySelector('.bi-save').onclick=async()=>{let firstInvalid=null;const issues=[];rows.querySelectorAll('.bi-field-invalid').forEach(el=>el.classList.remove('bi-field-invalid'));rows.querySelectorAll('.bi-required-badge').forEach(el=>el.setAttribute('hidden',''));for(let i=0;i<draft.length;i++){const row=rows.querySelector(`.bi-subject[data-row="${i}"]`);if(row){const ar=row.querySelector('[data-sa]'),fr=row.querySelector('[data-sf]'),mx=row.querySelector('[data-sm]'),av=ar.value.trim(),fv=fr.value.trim(),mv=mx.value.trim(),max=Number(mv),missing=[];const invalid=(input,selector,label)=>{input.classList.add('bi-field-invalid');row.querySelector(selector)?.removeAttribute('hidden');missing.push(label);if(!firstInvalid)firstInvalid=input};if(!av)invalid(ar,`[data-err-sa="${i}"]`,'الاسم بالعربية');if(!fv)invalid(fr,`[data-err-sf="${i}"]`,'الاسم بالفرنسية');if(!mv||!Number.isFinite(max)||max<=0)invalid(mx,`[data-err-sm="${i}"]`,'الدرجة القصوى');if(missing.length)issues.push(`المادة ${i+1}: ${missing.join('، ')}`);draft[i][0]=av;draft[i][2]=fv;draft[i][3]=mv;draft[i][1]=1}}if(firstInvalid){msg.textContent=`تعذر الحفظ: أكمل الحقول المطلوبة — ${issues.join('؛ ')}.`;msg.classList.add('bi-save-error');firstInvalid.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>firstInvalid.focus(),180);return}msg.classList.remove('bi-save-error');for(let i=0;i<draft.length;i++)draft[i][3]=Number(draft[i][3]);const btn=x.querySelector('.bi-save');btn.disabled=true;msg.textContent='جارٍ حفظ المواد وتحديث الكشوف…';try{const r=await api('/api/subjects',{method:'PUT',body:JSON.stringify({classId:s.activeClassId,subjects:draft})});if(!r?.ok)throw new Error('subjects_save_failed');const fresh=await api('/api/state?classId='+encodeURIComponent(s.activeClassId)+'&term='+encodeURIComponent(s.term||''));currentUser=fresh.user||currentUser;const next=normalizeState(fresh.state);for(const k of Object.keys(s))delete s[k];Object.assign(s,next);localStorage.setItem('nataiji-data',JSON.stringify(s));try{render();window.nataijiRefreshSelectors?.();window.nataijiFinalizeReports?.()}catch{}msg.textContent='✓ تم حفظ المواد وتحديث المقاسات والحسابات';setTimeout(()=>x.remove(),350)}catch(err){btn.disabled=false;msg.textContent='تعذر تثبيت المواد على الخادم — لم يتم اعتماد التغيير'}}}document.addEventListener('click',subjects,true);const style=document.createElement('style');style.textContent='.bi-guardian{margin:16px 0;padding:12px;border:1px solid #b9dcca;border-radius:12px;background:#f4fbf7;min-width:0}.bi-guardian legend{font-weight:800;color:#12634d}.nataiji-bi-editor .bi-consent{display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:1.6}.nataiji-bi-editor .bi-consent input{width:20px;min-width:20px;height:20px;flex:none}.bi-guardian p{font-size:12px} .nataiji-edit-pupil{padding:6px 9px;border:1px solid #ccd6df;border-radius:8px;background:#fff;font-weight:700;cursor:pointer}.nataiji-bi-editor label{display:block;margin:9px 0;font-weight:700}.nataiji-bi-editor input,.nataiji-bi-editor select{width:100%;box-sizing:border-box;margin-top:4px}.nataiji-bi-editor input:focus,.nataiji-bi-editor select:focus{outline:none!important;border-color:#0b8d78!important;box-shadow:0 0 0 3px rgba(11,141,120,.14)!important}.bi-field-label{display:flex;align-items:center;justify-content:space-between;gap:8px}.bi-required-badge{font-style:normal;font-size:10px;line-height:1;padding:5px 7px;border-radius:999px;background:#fee2e2;color:#b91c1c;border:1px solid #fecaca}.bi-field-invalid{border-color:#dc2626!important;box-shadow:0 0 0 3px rgba(220,38,38,.10)!important}.nataiji-bi-editor input.bi-field-invalid:focus{border-color:#dc2626!important;box-shadow:0 0 0 3px rgba(220,38,38,.14)!important}.bi-save-error{color:#b91c1c!important;font-weight:800!important}.nataiji-bi-editor .modal-head h2:has(.bi-title-badge){display:flex;align-items:center;gap:8px;flex-wrap:wrap}.bi-title-badge{display:inline-flex;align-items:center;padding:3px 7px;border-radius:999px;background:#eef7f5;border:1px solid #d5e8e3;color:#277566;font-size:10.5px;font-weight:800;letter-spacing:.04em}.bi-year-input{direction:ltr!important;unicode-bidi:plaintext!important;text-align:left!important}.nataiji-bi-editor .bi-hint{display:block;margin-top:3px;font-size:11px;font-weight:500;color:#64748b}.bi-subject-note{display:flex;align-items:center;justify-content:center;gap:7px;flex-wrap:wrap;margin:0 0 12px;padding:7px 10px;border:0;border-radius:10px;background:#f6faf9;color:#607784;font-size:12px;font-weight:700;line-height:1.4}.bi-guide-arrow{color:#087d67;font-size:17px;font-weight:900}.bi-guide-delete{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;border-radius:7px;background:#fff1f1;color:#b42318;font-size:17px;font-weight:900}.bi-guide-sep{color:#b8c6cc}.bi-subject{display:grid;grid-template-columns:1fr 1fr 125px;gap:8px 10px;border:1px solid #dfe8ee;border-radius:14px;padding:10px;margin:9px 0;background:#fff}.bi-subject-head{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:10px}.bi-subject-head b{color:#173850}.bi-subject-delete{width:34px;height:34px;border:0;border-radius:9px;background:#fff1f1;color:#b42318;font-size:20px;font-weight:900}.bi-max-label input{font-weight:900;text-align:center}.bi-subject-total{position:sticky;bottom:64px;z-index:2;margin:10px 0;padding:10px 12px;border-radius:11px;background:#eef8ff;border:1px solid #cfe8f7;font-weight:800}.bi-subject-actions{position:sticky;bottom:0;z-index:3;background:#fff;padding:8px 0 2px}.bi-subject-actions .bi-save,#biAddSubject{width:100%;min-height:44px}#biAddSubject{border:1px solid #cbdbe5;background:#fff;border-radius:10px;font-weight:800;color:#274e69}.nataiji-class-required{outline:3px solid rgba(201,139,25,.32)!important;box-shadow:0 0 0 5px rgba(201,139,25,.12)!important}@media(max-width:650px){.bi-subject{grid-template-columns:1fr}.bi-subject-head{grid-column:1}.nataiji-bi-editor .modal-card{max-height:92dvh;overflow:auto}}';document.head.appendChild(style);new MutationObserver(()=>setTimeout(enhance,0)).observe(document.documentElement,{subtree:true,childList:true});document.addEventListener('DOMContentLoaded',()=>setTimeout(enhance,200));setTimeout(enhance,400)})();
