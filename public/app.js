const DEFAULT={teacher:'',school:'',schoolFr:'',region:'',regionFr:'',inspection:'',inspectionFr:'',year:'',term:'',className:'',classNameFr:'',classCode:'',subjects:[],pupils:[],marks:[],terms:[],marksByTerm:{},classes:[],activeClassId:'',classData:{},onboardingComplete:null};
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state=structuredClone(DEFAULT),currentUser=null,storageMode='memory',syncBusy=false;

async function api(url,options={}){
 const method=String(options.method||'GET').toUpperCase();
 // Restoring a session may need to wait for the server to wake up on a mobile connection.
 // Retry only this read: never replay a login, grade save, or other mutation.
 const sessionStatus=method==='GET'&&url==='/api/auth/status';
 if(sessionStatus&&typeof navigator!=='undefined'&&navigator.onLine===false)throw Error('offline');
 for(let attempt=0;;attempt++){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),sessionStatus?45000:method==='GET'?15000:30000);
 try{
  const r=await fetch(url,{credentials:'same-origin',cache:method==='GET'?'no-store':'no-cache',...options,signal:options.signal||controller.signal,headers:{'Content-Type':'application/json','Cache-Control':'no-cache',...(options.headers||{})}});
  let data={};try{data=await r.json()}catch{if(sessionStatus&&r.ok)throw Object.assign(new Error('invalid_response'),{code:'invalid_response'})}
  if(!r.ok){const e=new Error(data.error||'request_failed');e.code=data.error||'request_failed';e.status=r.status;e.data=data;throw e}return data
 }catch(error){
  if(!sessionStatus||attempt>=1||options.signal?.aborted||error.status&&![502,503,504].includes(error.status))throw error;
  clearTimeout(timer);
  await new Promise(resolve=>setTimeout(resolve,1500));
 }finally{clearTimeout(timer)}
 }
}
function localState(){try{return JSON.parse(localStorage.getItem('nataiji-data'))}catch{return null}}
function localStateDataCount(s){
 if(!s||typeof s!=='object')return 0;let n=0;
 if(Array.isArray(s.classes))n+=s.classes.length*10;
 if(Array.isArray(s.pupils))n+=s.pupils.length*5;
 if(Array.isArray(s.subjects))n+=s.subjects.length*3;
 const cd=s.classData&&typeof s.classData==='object'?s.classData:{};
 for(const d of Object.values(cd)){n+=(Array.isArray(d?.pupils)?d.pupils.length:0)*5;n+=(Array.isArray(d?.subjects)?d.subjects.length:0)*3;for(const matrix of Object.values(d?.marksByTerm||{}))for(const row of Array.isArray(matrix)?matrix:[])for(const v of Array.isArray(row)?row:[])if(v!==''&&v!=null)n++}
 return n
}
function recoveryStorageKey(id){return'nataiji-recovery-snapshot-v1:'+(id||'unknown')}
function normalizeState(serverState){if(serverState&&typeof serverState==='object'){const incoming=structuredClone(serverState),merged={...structuredClone(DEFAULT),...incoming};merged.subjects=Array.isArray(incoming.subjects)?incoming.subjects:[];merged.pupils=Array.isArray(incoming.pupils)?incoming.pupils:[];merged.marks=Array.isArray(incoming.marks)?incoming.marks:[];return merged}const local=localState();return local&&typeof local==='object'?{...structuredClone(DEFAULT),...local}:structuredClone(DEFAULT)}
let saveTail=Promise.resolve(),saveSerial=0;async function save(silent=false){if(!currentUser)throw new Error('not_authenticated');const serial=++saveSerial,snapshot=structuredClone(state);const run=async()=>{syncBusy=true;try{const r=await api('/api/state',{method:'PUT',body:JSON.stringify({state:snapshot})});if(!r?.revision||!r?.state||r.state.saveRevision!==r.revision)throw Object.assign(new Error('save_not_verified'),{code:'save_not_verified'});if(serial===saveSerial){const fresh=normalizeState(r.state);for(const k of Object.keys(state))delete state[k];Object.assign(state,fresh);localStorage.setItem('nataiji-data',JSON.stringify(state));if($('#saveState')){$('#saveState').textContent='✓ محفوظ فعليًا على الخادم';$('#saveState').classList.remove('dirty')}}return true}catch(e){if($('#saveState')){$('#saveState').textContent='فشل الحفظ الحقيقي — أعد المحاولة';$('#saveState').classList.add('dirty')}if(e.status===401)await showAuth();throw e}finally{syncBusy=false;if(!silent)renderDashboard()}};const job=saveTail.then(run,run);saveTail=job.catch(()=>{});return job}

function calc(i){const row=state.marks[i]||[],w=state.subjects.map(x=>Number(x[1])||1),weighted=row.reduce((a,n,j)=>a+(n===''||n==null?0:Number(n)||0)*w[j],0),used=w.reduce((a,b,j)=>a+(row[j]===''||row[j]==null?0:b),0);const valid=row.filter(n=>n!==''&&n!=null).map(Number).filter(Number.isFinite);return{sum:valid.reduce((a,b)=>a+b,0),avg:used?weighted/used:0}}
function ranks(){
 const av=state.pupils.map((_,i)=>(state.marks[i]||[]).some(v=>v!==''&&v!=null&&!schoolMarkIsAbsent(v)&&Number.isFinite(Number(v)))?calc(i).avg:null),sorted=av.filter(x=>x!=null).sort((a,b)=>b-a),rankByAverage=new Map();
 sorted.forEach((average,i)=>{if(!rankByAverage.has(average))rankByAverage.set(average,i+1)});
 return av.map(average=>rankByAverage.get(average));
}
function setView(name){$$('.view').forEach(v=>v.classList.toggle('hidden',v.dataset.page!==name));$$('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===name));scrollTo({top:0,behavior:'smooth'});if(name==='reports')renderReports()}
function applyPermissions(){const admin=currentUser?.role==='admin',canPupils=admin||currentUser?.permissions?.includes('pupils');['#subjectsBtn','#inviteBtn','#settingsBtn'].forEach(s=>{const el=$(s);if(el)el.style.display=admin?'':'none'});if($('#addStudent'))$('#addStudent').style.display=canPupils?'':'none';if($('#importBtn'))$('#importBtn').style.display=canPupils?'':'none';const small=$('#teacherName small');if(small)small.textContent=admin?'المعلم / إدارة أقسامه':'المعلم / إدخال النتائج'}
function selectorClasses(){const rows=(Array.isArray(state.classes)?state.classes:[]).filter(x=>x&&x.id);if(rows.length)return rows;const id=String(state.activeClassId||currentUser?.preferredClassId||currentUser?.classIds?.[0]||'');if(id&&(String(state.className||state.classCode||'').trim()||(state.pupils||[]).length||(state.subjects||[]).length))return[{id,name:String(state.className||state.classCode||'القسم الحالي'),nameFr:String(state.classNameFr||''),code:String(state.classCode||'')}];return[]}
function selectorTerms(){let rows=[...new Set((Array.isArray(state.terms)?state.terms:[]).map(x=>String(x||'').trim()).filter(Boolean))];if(!rows.length&&state.marksByTerm&&typeof state.marksByTerm==='object')rows=[...new Set(Object.keys(state.marksByTerm).map(x=>String(x||'').trim()).filter(Boolean))];const current=String(state.term||'').trim();if(current&&!rows.includes(current))rows.unshift(current);return rows}
function sameSelectValues(el,values){const current=[...el.options].map(o=>String(o.value));return current.length===values.length&&current.every((v,i)=>v===String(values[i]))}
function renderCoreSelectors(){
 const y=$('#yearTop');
 if(y){y.dir='ltr';if(y.options.length!==1||String(y.value)!==String(state.year)){y.innerHTML=`<option value="${esc(state.year)}">${esc(state.year)}</option>`}}
 const tt=$('#term'),terms=selectorTerms();
 if(tt){
  const pendingTerm=String(window.__nataijiPendingTerm||'');const active=terms.includes(pendingTerm)?pendingTerm:(terms.includes(String(state.term||''))?String(state.term):terms[0]||'');
  const values=terms.length?terms:[''];
  if(!sameSelectValues(tt,values))tt.innerHTML=terms.length?terms.map(t=>`<option value="${esc(t)}">${esc(t)}</option>`).join(''):'<option value="">أضف فصلًا دراسيًا</option>';
  if(active&&tt.value!==active)tt.value=active;
  if(active&&!state.term)state.term=active;
  tt.disabled=!terms.length
 }
 const ct=$('#classTop');
 if(ct&&!window.nataijiWorkspaceSelectorReady){
  const classes=selectorClasses(),pendingClass=String(window.__nataijiPendingClassId||''),active=classes.some(x=>String(x.id)===pendingClass)?pendingClass:(classes.some(x=>x.id===state.activeClassId)?state.activeClassId:(classes[0]?.id||'')),values=classes.length?classes.map(x=>x.id):[''];
  if(!sameSelectValues(ct,values))ct.innerHTML=classes.length?classes.map(x=>`<option value="${esc(x.id)}">${esc(x.name||x.code||'القسم الحالي')}</option>`).join(''):'<option value="">أضف قسمًا من الإعدادات</option>';
  if(active&&ct.value!==active)ct.value=active;
  ct.disabled=!classes.length
 }
}
window.nataijiRenderCoreSelectors=renderCoreSelectors;
function render(){window.nataijiApplySchoolRoster?.(state);overlaySchoolGradeDrafts(state);state.marks=state.pupils.map((_,i)=>state.subjects.map((_,j)=>state.marks?.[i]?.[j]??''));const displayName=currentUser?.name||state.teacher;$('#teacherName').childNodes[0].nodeValue=displayName;$('#welcomeName').textContent=displayName;renderCoreSelectors();$('#subjectPicker').innerHTML=state.subjects.map((s,i)=>`<option value="${i}">${esc(s[0])}</option>`).join('');$('#scoreHead').innerHTML=`<tr><th>#</th><th>اسم التلميذ</th>${state.subjects.map(s=>`<th>${esc(s[0])}<br><small>/20</small></th>`).join('')}</tr>`;$('#scores').innerHTML=state.pupils.map((p,i)=>`<tr><td>${i+1}</td><td class="sticky-name">${esc(p[1])}</td>${state.subjects.map((_,j)=>`<td><input class="mark" inputmode="decimal" data-i="${i}" data-j="${j}" value="${state.marks[i][j]}"></td>`).join('')}</tr>`).join('');$('#list').innerHTML=state.pupils.map((p,i)=>`<tr><td>${i+1}</td><td>${esc(p[0])}</td><td>${esc(p[1])}</td><td>${esc(p[2])}</td><td>${esc(p[3])}</td></tr>`).join('');$('#student').innerHTML=state.pupils.map((p,i)=>`<option value="${i}">${esc(p[1])}</option>`).join('');bindMarks();renderMobileScores();renderDashboard();if(!document.querySelector('[data-page="reports"]')?.classList.contains('hidden'))renderReports();applyPermissions();window.nataijiRenderStudentMobileCards?.();window.nataijiRefreshPupilToolbar?.()}
function markDirty(){if($('#saveState')){$('#saveState').textContent='توجد تغييرات غير محفوظة';$('#saveState').classList.add('dirty')}}
function cleanMark(v){if(v==='')return '';v=Number(v);if(!Number.isFinite(v))return '';return Math.max(0,Math.min(20,v))}
function bindMarks(){$$('.mark').forEach(x=>x.oninput=e=>{const v=cleanMark(e.target.value);e.target.value=v;state.marks[+e.target.dataset.i][+e.target.dataset.j]=v;markDirty();renderDashboard()})}
function renderMobileScores(){const j=Number($('#subjectPicker').value)||0;$('#mobileScores').innerHTML=`<div class="subject-title"><b>${esc(state.subjects[j]?.[0])}</b><span>الدرجة من 20</span></div>`+state.pupils.map((p,i)=>`<label class="score-row"><span><b>${i+1}. ${esc(p[1])}</b><small>${esc(p[0])}</small></span><input class="mobile-mark" inputmode="decimal" data-i="${i}" data-j="${j}" value="${state.marks[i]?.[j]??''}" placeholder="—"><em>/20</em></label>`).join('');$$('.mobile-mark').forEach(x=>x.oninput=e=>{const v=cleanMark(e.target.value);e.target.value=v;state.marks[+e.target.dataset.i][+e.target.dataset.j]=v;markDirty();renderDashboard()})}
function renderDashboard(){
 const total=state.pupils.length*state.subjects.length,
       filled=state.marks.flat().filter(x=>x!==''&&x!=null).length,
       complete=total>0&&filled===total,
       avgEl=$('#statAverage'),needsEl=$('#statNeeds'),
       isFr=localStorage.getItem('nataiji-lang')==='fr',
       hasValue=v=>v!==''&&v!=null,
       isAbsent=v=>/^(غائب|absent|a)$/i.test(String(v??'').trim()),
       maxFor=(s)=>{const n=Number(s?.[3]);return Number.isFinite(n)&&n>0?n:20},
       partialAvgs=state.pupils.map((_,i)=>{
         const row=state.marks?.[i]||[];let sum=0,max=0,count=0;
         state.subjects.forEach((sub,j)=>{
           const v=row[j];if(!hasValue(v))return;
           const m=maxFor(sub);max+=m;count++;
           const n=isAbsent(v)?0:Number(v);
           sum+=Number.isFinite(n)?Math.max(0,Math.min(m,n)):0
         });
         return count&&max?sum*20/max:null
       }).filter(v=>v!=null&&Number.isFinite(v)),
       finalAvgs=complete?state.pupils.map((_,i)=>Number(calc(i)?.avg)).filter(Number.isFinite):partialAvgs,
       provisional=!complete&&filled>0&&partialAvgs.length>0;
 $('#statStudents').textContent=state.pupils.length;
 $('#statComplete').textContent=(total?Math.round(filled/total*100):0)+'%';
 avgEl.textContent=finalAvgs.length?(finalAvgs.reduce((a,b)=>a+b,0)/finalAvgs.length).toFixed(1)+'/20':'—';
 needsEl.textContent=finalAvgs.length?finalAvgs.filter(x=>x<10).length:'—';
 [avgEl,needsEl].forEach(el=>{
   if(!el)return;
   const article=el.closest('article');if(!article)return;
   let note=article.querySelector('.stat-pending');
   if(provisional){
     if(!note){note=document.createElement('small');note.className='stat-pending';article.appendChild(note)}
     note.textContent=isFr?'Provisoire selon les notes saisies':'مؤقت حسب الدرجات المدخلة';
   }else if(!filled&&total>0){
     if(!note){note=document.createElement('small');note.className='stat-pending';article.appendChild(note)}
     note.textContent=isFr?'S’affiche après la saisie des premières notes':'يظهر بعد إدخال أولى الدرجات';
   }else if(note)note.remove();
 });
 $('#subjectProgress').innerHTML=state.subjects.map((s,j)=>{const n=state.marks.filter(r=>r[j]!==''&&r[j]!=null).length,p=state.pupils.length?Math.round(n/state.pupils.length*100):0,raw=`${s?.[0]||''} ${s?.[2]||''}`,iconKey=window.nataijiSubjectIconKey?.(raw)||'generic',iconMarkup=window.nataijiSubjectIconMarkup?.(iconKey)||'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4.5h9a3 3 0 0 1 3 3v12H9a3 3 0 0 1-3-3v-12Z"/><path d="M9 8h6M9 11h6"/></svg>',label=isFr?(window.nataijiSubjectFrLabel?.(s,s?.[0])||s?.[2]||s?.[0]):s?.[0];return `<div><span><span class="subject-premium-icon" data-icon="${esc(iconKey)}" aria-hidden="true">${iconMarkup}</span><b class="subject-progress-name" dir="${isFr?'ltr':'rtl'}">${esc(label)}</b><small>${n}/${state.pupils.length}</small></span><i><b style="width:${p}%"></b></i><strong>${p}%</strong></div>`}).join('')
}
function renderReports(){
 const filter=$('#schoolHideAbsent');if(filter)filter.checked=localStorage.getItem('nataiji-school-hide-absent:'+currentUser?.id)==='1';
 const pupils=Array.isArray(state.pupils)?state.pupils:[],subjects=Array.isArray(state.subjects)?state.subjects:[],marks=Array.isArray(state.marks)?state.marks:[],setText=(selector,value)=>{const el=$(selector);if(el)el.textContent=value??''};
 if(!pupils.length){const sheet=$('#sheet');if(sheet)sheet.innerHTML='';const paper=$('#paperResults');if(paper)paper.innerHTML='';const list=$('#paperList');if(list)list.innerHTML='';return false}
 const selector=$('#student');
 if(selector){
  for(const option of selector.options)option.hidden=option.disabled=schoolReportHidden(Number(option.value));
  if(selector.selectedOptions[0]?.disabled)selector.value=[...selector.options].find(option=>!option.disabled)?.value||'';
  const sheetView=$('#officialSheet');if(sheetView)sheetView.style.display=selector.value===''?'none':'';
 }
 const selected=Math.max(0,Math.min(pupils.length-1,Number(selector?.value)||0)),p=pupils[selected]||[],c=calc(selected),rank=ranks()[selected],row=Array.isArray(marks[selected])?marks[selected]:subjects.map(()=>'');
 const sheet=$('#sheet');if(sheet)sheet.innerHTML=subjects.map((sub,j)=>`<tr><td>${esc(sub?.[0]||'')}</td><td>${row[j]??''}</td><td></td></tr>`).join('')+`<tr><td>المجموع</td><td>${c.sum}</td><td></td></tr><tr><td>المعدل</td><td>${c.avg.toFixed(1)}</td><td></td></tr><tr><td>الرتبة</td><td>${rank??'—'}</td><td></td></tr>`;
 setText('#sheetNns',p[0]||'');setText('#sheetName',p[1]||'');setText('#sheetSchool',state.school||'—');setText('#sheetRegion',state.region||'—');setText('#sheetInspection',state.inspection||'—');setText('#sheetYear',state.year||'');setText('#sheetTerm',state.term||'');
 const list=$('#paperList');if(list)list.innerHTML=pupils.map((x,i)=>`<tr><td>${i+1}</td><td>${esc(x?.[0]||'')}</td><td>${esc(x?.[1]||'')}</td><td>${esc(x?.[2]||'')}</td><td>${esc(x?.[3]||'')}</td></tr>`).join('');
 setText('#classReportTitle',`امتحان ${state.term||''} ${state.className||''}`);
 const paper=$('#paperResults'),rs=ranks();if(paper)paper.innerHTML=`<thead><tr><th>#</th><th>التلميذ</th>${subjects.map(sub=>`<th>${esc(sub?.[0]||'')}</th>`).join('')}<th>المعدل</th><th>الرتبة</th></tr></thead><tbody>${pupils.map((x,i)=>{if(schoolReportHidden(i))return '';const r=Array.isArray(marks[i])?marks[i]:subjects.map(()=>'');return `<tr><td>${i+1}</td><td>${esc(x?.[1]||'')}</td>${subjects.map((_,j)=>`<td>${r[j]??''}</td>`).join('')}<td>${rs[i]==null?(schoolAbsentFromExams(i)?'غائب':'—'):calc(i).avg.toFixed(1)}</td><td>${rs[i]??'—'}</td></tr>`}).join('')}</tbody>`;
 try{window.nataijiFinalizeReports?.()}catch{}
 return true
}
function modal(title,body){const p=document.createElement('div');p.className='modal';p.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>${title}</h2><button class="x">×</button></div>${body}</div>`;document.body.appendChild(p);p.querySelector('.x').onclick=()=>p.remove();p.onclick=e=>{if(e.target===p)p.remove()};return p}
async function addStudent(){
 if(currentUser?.role!=='admin'&&!currentUser?.permissions?.includes('pupils'))return;
 const p=modal('إضافة تلميذ',
  '<label>NNS<input id="an"></label><label>اسم التلميذ<input id="aa"></label><label>الجنس<select id="ag"><option>ذكر</option><option>أنثى</option></select></label><label>تاريخ الميلاد<input id="ad" type="date"></label>'+
  '<label>رقم واتساب ولي الأمر (اختياري) · +222<input id="aGuardian" type="tel" inputmode="tel" autocomplete="off" placeholder="+222 34 12 34 56"></label>'+
  '<label style="display:flex;align-items:center;gap:8px"><input id="aGuardianConsent" type="checkbox"> أؤكد موافقة ولي الأمر على المراسلات المدرسية عبر واتساب</label>'+
  '<button class="primary action">إضافة التلميذ</button><p class="message"></p>');
 p.querySelector('.action').onclick=async()=>{
  const n=$('#an').value.trim(),a=$('#aa').value.trim(),raw=$('#aGuardian').value.trim(),consent=$('#aGuardianConsent').checked,msg=p.querySelector('.message');
  if(!n||!a){msg.textContent='أدخل الرقم المدرسي والاسم';return}
  if(state.pupils.some(x=>x[0]===n)){msg.textContent='الرقم المدرسي موجود مسبقًا';return}
  if(raw&&!consent){msg.textContent='يلزم تأكيد موافقة ولي الأمر لحفظ رقم واتساب';return}
  const digits=raw.replace(/[^0-9]/g,'').replace(/^00/,'');
  if(raw&&!/^[0-9]{8}$/.test(digits)&&!/^222[0-9]{8}$/.test(digits)){msg.textContent='رقم واتساب الموريتاني غير صحيح';return}
  try{
   const result=await api('/api/pupils',{method:'POST',body:JSON.stringify({classId:state.activeClassId,pupil:[n,a,$('#ag').value,$('#ad').value]})});
   if(!result?.ok||!Array.isArray(result.pupils))throw Error('pupil_save_not_verified');
   state.pupils=structuredClone(result.pupils);
   state.marks=state.pupils.map((_,i)=>state.subjects.map((_,j)=>state.marks?.[i]?.[j]??''));
   if(state.classData?.[state.activeClassId])state.classData[state.activeClassId].pupils=structuredClone(state.pupils);
   localStorage.setItem('nataiji-data',JSON.stringify(state));
  }catch{msg.textContent='تعذر حفظ التلميذ على الخادم';return}
  if(raw){
   try{await api('/api/family/contacts',{method:'PUT',body:JSON.stringify({classId:state.activeClassId,studentKey:n,phone:digits,consent:true})})}
   catch{render();msg.textContent='تم حفظ التلميذ، لكن تعذر حفظ رقم ولي الأمر. أضفه لاحقًا من قسم المراسلات.';return}
  }
  render();p.remove()
 }
}
function openSettings(){if(currentUser?.role!=='admin')return;const p=modal('إعدادات المدرسة',`<label>اسم المعلم في الكشف<input id="st" value="${esc(state.teacher)}"></label><label>اسم المدرسة<input id="ss" value="${esc(state.school)}"></label><label>الإدارة الجهوية<input id="sr" value="${esc(state.region)}"></label><label>المفتشية<input id="si" value="${esc(state.inspection)}"></label><label>السنة الدراسية<input id="sy" value="${esc(state.year)}"></label><label>اسم القسم<input id="sc" value="${esc(state.className)}"></label><button class="primary action">حفظ</button><p class="message"></p>`);p.querySelector('.action').onclick=async()=>{state.teacher=$('#st').value.trim()||state.teacher;state.school=$('#ss').value.trim();state.region=$('#sr').value.trim();state.inspection=$('#si').value.trim();state.year=$('#sy').value.trim()||state.year;state.className=$('#sc').value.trim()||state.className;await save(true);render();p.querySelector('.message').textContent='تم الحفظ على الخادم'}}
function openSubjects(){if(currentUser?.role!=='admin')return;const p=modal('المواد والمعاملات',`<div id="subjectEdit">${state.subjects.map((s,i)=>`<div class="subject-edit"><input data-name="${i}" value="${esc(s[0])}"><input type="number" min="0.1" step="0.1" data-weight="${i}" value="${s[1]}"><button data-del="${i}">×</button></div>`).join('')}</div><button id="newSubject">+ مادة جديدة</button><button class="primary action">حفظ المواد</button><p class="message"></p>`);const durable=async subjects=>{const classId=state.activeClassId,r=await api('/api/subjects',{method:'PUT',body:JSON.stringify({classId,subjects})});if(!r?.ok)throw new Error('subjects_save_failed');const verify=await api('/api/subjects?classId='+encodeURIComponent(classId));if(!verify?.ok)throw new Error('subjects_verify_failed');state.subjects=structuredClone(verify.subjects||[]);if(state.classData?.[classId])state.classData[classId].subjects=structuredClone(state.subjects);localStorage.setItem('nataiji-data',JSON.stringify(state));return true};p.querySelector('#newSubject').onclick=async()=>{const next=structuredClone(state.subjects);next.push(['مادة جديدة',1,'']);try{await durable(next);p.remove();render();openSubjects()}catch{p.querySelector('.message').textContent='تعذر تثبيت المادة الجديدة'}};p.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(state.subjects.length<=1)return;const next=structuredClone(state.subjects),i=+b.dataset.del;next.splice(i,1);try{await durable(next);state.marks.forEach(r=>r.splice(i,1));p.remove();render();openSubjects()}catch{p.querySelector('.message').textContent='تعذر تثبيت حذف المادة'}});p.querySelector('.action').onclick=async()=>{const next=structuredClone(state.subjects);p.querySelectorAll('[data-name]').forEach(x=>next[+x.dataset.name][0]=x.value.trim()||'مادة');p.querySelectorAll('[data-weight]').forEach(x=>next[+x.dataset.weight][1]=Math.max(.1,Number(x.value)||1));try{await durable(next);render();p.querySelector('.message').textContent='✓ تم حفظ المواد وتثبيتها'}catch{p.querySelector('.message').textContent='تعذر تثبيت المواد على الخادم'}}}
function schoolMarkIsAbsent(value){return /^(غائب|غائبة|absent|absente|a)$/i.test(String(value??'').trim())}
function schoolReportTerms(){
 const keys=(Array.isArray(state.terms)?state.terms:[]).filter(Boolean);
 const third=keys[2]||'الفصل الثالث';
 return state.term===third||/الثالث|3e|3ème|3eme|third/i.test(String(state.term||''))?[keys[0]||'الفصل الأول',keys[1]||'الفصل الثاني',third]:[state.term];
}
function schoolReportRow(i,term){return (term===state.term?state.marks:state.marksByTerm?.[term])?.[i]||[]}
function schoolAbsentFromExams(i){
 return state.subjects.length>0&&schoolReportTerms().every(term=>state.subjects.every((_,j)=>schoolMarkIsAbsent(schoolReportRow(i,term)[j])));
}
function schoolReportHidden(i){return localStorage.getItem('nataiji-school-hide-absent:'+currentUser?.id)==='1'&&schoolAbsentFromExams(i)}
window.nataijiSchoolReportHidden=schoolReportHidden;
window.nataijiZeroResultPupil=schoolAbsentFromExams;
let nativePrintStartedAt=0,nativePrintCleanupPending=false;
function armNativePrintLifecycle(){
 nativePrintStartedAt=Date.now();
 nativePrintCleanupPending=false;
}
function finishNativePrintLifecycle(){
 if(!nativePrintCleanupPending&&document.body.dataset.print==null)return;
 nativePrintCleanupPending=false;
 nativePrintStartedAt=0;
 delete document.body.dataset.print;
 window.dispatchEvent(new CustomEvent('nataiji-print-finished'));
}
function requestNativePrintCleanup(){
 nativePrintCleanupPending=true;
 const elapsed=Date.now()-nativePrintStartedAt;
 if(document.hasFocus()&&elapsed>1200)finishNativePrintLifecycle()
}
window.nataijiArmPrintLifecycle=armNativePrintLifecycle;
window.nataijiFinishPrintLifecycle=finishNativePrintLifecycle;
window.addEventListener('beforeprint',()=>{if(!nativePrintStartedAt)armNativePrintLifecycle()});
window.addEventListener('afterprint',requestNativePrintCleanup);
window.addEventListener('focus',()=>{if(nativePrintCleanupPending)setTimeout(finishNativePrintLifecycle,160)});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&nativePrintCleanupPending)setTimeout(finishNativePrintLifecycle,160)});
document.addEventListener('pointerdown',()=>{if(nativePrintCleanupPending)finishNativePrintLifecycle()},{capture:true});
function printOnly(type){
 const isFr=localStorage.getItem('nataiji-lang')==='fr';
 if(!Array.isArray(state.pupils)||!state.pupils.length){modal(isFr?'Aucun élève':'لا يوجد تلاميذ',`<p>${isFr?'Choisissez une classe contenant des élèves avant d’imprimer.':'اختر قسمًا يحتوي على تلاميذ قبل الطباعة.'}</p>`);return false}
 try{renderReports();window.nataijiRefreshOfficialReports?.();window.nataijiFinalizeReports?.()}catch(e){console.error('report preflight failed',e)}
 if(type==='student'){
  const i=Math.max(0,Math.min(state.pupils.length-1,Number($('#student')?.value)||0));
  if(schoolReportHidden(i))return false;
  const sheet=$('#officialSheet');if(!sheet||!String(sheet.textContent||'').trim()){modal(isFr?'Rapport indisponible':'تعذر تجهيز الكشف','<p>'+ (isFr?'Le relevé n’est pas encore prêt. Rechargez la classe puis réessayez.':'الكشف غير جاهز بعد. أعد تحميل القسم ثم حاول مرة أخرى.') +'</p>');return false}
 }
 armNativePrintLifecycle();document.body.dataset.print=type;requestAnimationFrame(()=>requestAnimationFrame(async()=>{try{await window.nataijiWaitForOfficialSeal?.(document);window.print()}catch{finishNativePrintLifecycle()}}));return true
}
async function importCsv(file){
 try{await window.nataijiImportSchool?.(file)}
 catch(error){modal('استيراد CSV / Importer un CSV',`<p>${esc(error.message)}</p>`)}
}
function showReport(type){$$('[data-report]').forEach(b=>b.classList.toggle('active',b.dataset.report===type));$('#studentReport').classList.toggle('hidden',type!=='student');$('#classReport').classList.toggle('hidden',type!=='class');$('#listReport').classList.toggle('hidden',type!=='list')}

function authError(code){return({bad_credentials:'البريد الإلكتروني أو كلمة المرور غير صحيحة',invalid_input:'تحقق من جميع الحقول. كلمة المرور 8 أحرف على الأقل',invalid_invite:'رمز الدعوة غير صحيح أو انتهت صلاحيته',email_exists:'هذا البريد مستخدم مسبقًا',already_initialized:'تم إنشاء الحساب الرئيسي مسبقًا'}[code]||'تعذر إتمام العملية. حاول مرة أخرى')}
function authMarkup(initialized){const setup=!initialized;const form=setup?`<form class="auth-form" id="authForm"><label>اسم المعلم<input name="name" autocomplete="name" required></label><label>البريد الإلكتروني<input name="email" type="email" autocomplete="email" required></label><label>كلمة المرور<input name="password" type="password" minlength="8" autocomplete="new-password" required></label><button class="auth-submit">إنشاء الحساب وبدء الاستخدام</button><p class="auth-error"></p></form>`:`<form class="auth-form" id="authForm"><label>البريد الإلكتروني<input name="email" type="email" autocomplete="email" required></label><label>كلمة المرور<input name="password" type="password" autocomplete="current-password" required></label><button class="auth-submit">تسجيل الدخول</button><p class="auth-error"></p></form>`;return `<div class="auth-box"><div class="auth-brand"><div class="mark">◆</div><h1>نتائجي</h1><p>${setup?'إعداد الحساب لأول مرة':'نظام النتائج المدرسية'}</p></div>${form}<div class="auth-storage"><span class="server-badge ${storageMode==='redis'?'':'local'}">${storageMode==='redis'?'متصل بخادم البيانات':'تعذر الاتصال بخادم البيانات — أعد المحاولة'}</span></div></div>`}
async function showAuth(forceMode='login'){let status;try{status=await api('/api/auth/status')}catch{status={initialized:true,user:null,storage:'memory'}}storageMode=status.storage||'memory';if(status.user&&(!forceMode||forceMode==='resume')){currentUser=status.user;return startApp()}currentUser=null;let gate=$('.auth-gate');if(!gate){gate=document.createElement('div');gate.className='auth-gate';document.body.appendChild(gate)}gate.innerHTML=authMarkup(status.initialized);const form=gate.querySelector('#authForm');form.onsubmit=async e=>{e.preventDefault();const btn=form.querySelector('.auth-submit'),err=form.querySelector('.auth-error'),fd=Object.fromEntries(new FormData(form));btn.disabled=true;err.textContent='';try{const endpoint=status.initialized?'/api/auth/login':'/api/auth/register',res=await api(endpoint,{method:'POST',body:JSON.stringify(fd)});currentUser=res.user;gate.remove();await startApp()}catch(ex){err.textContent=authError(ex.code)}finally{btn.disabled=false}}}
async function startApp(){
 // Every class or workspace navigation invalidates older bootstrap responses.
 const epoch=window.__nataijiStateViewEpoch=(window.__nataijiStateViewEpoch||0)+1;
 const context=JSON.stringify([currentUser?.id,currentUser?.schoolId,currentUser?.activeSharedGrant]);
 const isCurrent=()=>epoch===window.__nataijiStateViewEpoch&&context===JSON.stringify([currentUser?.id,currentUser?.schoolId,currentUser?.activeSharedGrant]);
 const schoolJournal=getSchoolGradeJournal();
 const [,rosterReady]=await Promise.all([
  schoolJournal?.settled(),Promise.resolve(window.nataijiRestoreSchoolImports?.()).then(()=>true,()=>false)
 ]);
 if(!isCurrent())return;
 schoolRosterReadFailed=!rosterReady;
 let remote=null,recoveredLocal=false,recoveryFailure=false;
 const beforeRemote=localState(),beforeScore=localStateDataCount(beforeRemote),activeLocalUser=localStorage.getItem('nataiji-active-user');
 // A previously verified offline session can open its account-scoped snapshot.
 // Never upload this snapshot as a replacement for authoritative server results.
 function openCachedWorkspace(){
  if(!isCurrent()||activeLocalUser!==currentUser?.id||!beforeRemote||localStateDataCount(beforeRemote)===0)return false;
  state=normalizeState(beforeRemote);
  render();setView('home');
  markSaveStatus(schoolRosterReadFailed?
   gradeText('تعذر استعادة قائمة التلاميذ المحلية؛ أعد المحاولة','Impossible de restaurer la liste locale ; réessayez'):
   gradeText('دون اتصال · النتائج المحفوظة على الجهاز فقط، والمزامنة معلقة','Hors ligne · données sur cet appareil, synchronisation en attente'),true);
  return true
 }
 if(window.__nataijiOfflineActive&&openCachedWorkspace())return;
 try{const r=await api('/api/state');if(!isCurrent())return;currentUser=r.user||currentUser;remote=r.state}catch(e){if(!isCurrent())return;if(e.status===401){currentUser=null;return showAuth('login')}if(!e.status||[502,503,504].includes(e.status)){if(window.NataijiOfflineResume?.read()){window.__nataijiOfflineActive=true;if(openCachedWorkspace())return}}throw e}
 const sameAccount=!activeLocalUser||activeLocalUser===currentUser?.id,recoveryKey=recoveryStorageKey(currentUser?.id),storedRecovery=(()=>{try{return JSON.parse(localStorage.getItem(recoveryKey))}catch{return null}})(),candidate=localStateDataCount(storedRecovery)>beforeScore?storedRecovery:beforeRemote,candidateScore=localStateDataCount(candidate),remoteScore=localStateDataCount(remote);
 if(sameAccount&&candidateScore>0){
  try{localStorage.setItem(recoveryKey,JSON.stringify(candidate))}catch{}
  if(currentUser?.role==='admin'&&remoteScore===0){
   try{
    const rr=await api('/api/recovery/local-state',{method:'POST',body:JSON.stringify({state:candidate})});
    if(rr?.ok){const fresh=await api('/api/state');if(!isCurrent())return;remote=fresh.state;currentUser=fresh.user||currentUser;recoveredLocal=true}
   }catch(e){if(!['recovery_target_not_empty','recovery_snapshot_empty'].includes(e.code))recoveryFailure=true}
  }
 }
 if(!isCurrent())return;
 const nextState=normalizeState(remote);
 if(currentUser?.role==='admin'&&!remote?.subjects)nextState.teacher=currentUser.name||nextState.teacher;
 // /api/state supplies canonical subject IDs and the matching marks. Avoid a
 // second request that could race with a class switch and mix two revisions.
 if(!isCurrent())return;
 state=nextState;
 try{
  localStorage.setItem('nataiji-data',JSON.stringify(state));
  localStorage.setItem('nataiji-offline-school-scope-v1',JSON.stringify([String(currentUser.id),String(currentUser.schoolId||''),String(currentUser.activeSharedGrant||'')]));
 }catch{}
 render();setView('home');
 void flushSchoolGradeJournal();
 if(recoveredLocal)setTimeout(()=>modal('تم استرجاع البيانات',`<p><b>تم العثور على نسخة محلية محفوظة على هذا الجهاز واسترجاعها إلى الخادم بنجاح.</b></p><p>تحقق من الأقسام والتلاميذ والدرجات قبل إجراء أي تعديل جديد.</p>`),120);
 else if(recoveryFailure)setTimeout(()=>modal('نسخة استرجاع محفوظة',`<p>وجدت نسخة محلية قديمة وحفظتها على الجهاز، لكن لم أستطع استعادتها تلقائيًا إلى الخادم.</p><p>لا تمسح بيانات التطبيق أو المتصفح.</p>`),120)
}

$$('[data-view]').forEach(b=>b.onclick=()=>setView(b.dataset.view));
$$('[data-go]').forEach(b=>b.onclick=()=>setView(b.dataset.go));
$('#subjectPicker').onchange=renderMobileScores;
// Capture save targets before queueing: navigation must never redirect a grade.
let markCellSaveTail=Promise.resolve();
const pendingGradeSaves=new Map(),failedGradeSaves=new Map();
const gradeText=(ar,fr)=>document.documentElement.lang==='fr'?fr:ar;
const gradeAccount=()=>JSON.stringify([currentUser?.id,currentUser?.schoolId,currentUser?.activeSharedGrant]);
let schoolRosterReadFailed=false;
let manualGradeSaveActive=false,schoolGradeJournal=null,schoolGradeJournalUser='',activeGradeConflictDialog=null;
const gradeExpectedValues=new Map(),gradeQueuedValues=new Map();
const gradeContext=()=>({account:gradeAccount(),classId:state.activeClassId,term:state.term});
const gradeKey=c=>JSON.stringify([c.account,c.classId,c.term]);
const sameGradeContext=c=>gradeKey(c)===gradeKey(gradeContext());
window.nataijiClearSchoolGradeDrafts=async userId=>{
 const key='nataiji-school-grade-drafts-v1:'+String(userId||'');
 try{
  await window.NataijiImportStore?.saveDraft(key,{version:1,rows:[]});
  localStorage.removeItem(key);
 }catch{}
};
function getSchoolGradeJournal(){
 const id=String(currentUser?.id||'');if(!id||!window.NataijiSchoolGradeJournal)return null;
 if(!schoolGradeJournal||schoolGradeJournalUser!==id){schoolGradeJournal=new window.NataijiSchoolGradeJournal(localStorage,id,window.NataijiImportStore);schoolGradeJournalUser=id}
 return schoolGradeJournal
}
function overlaySchoolGradeDrafts(workspace){
 for(const row of getSchoolGradeJournal()?.snapshot()||[]){
  if(row.account!==gradeAccount())continue;
  const data=workspace.classData?.[row.classId],active=String(workspace.activeClassId)===row.classId;
  const pupils=active?workspace.pupils:data?.pupils,subjects=active?workspace.subjects:data?.subjects;
  const i=(pupils||[]).findIndex(pupil=>String(pupil[7]||pupil[0]||'')===row.pupilKey);
  const j=(subjects||[]).findIndex(subject=>String(subject[4]||'')===row.subjectId);
  if(i<0||j<0)continue;
  const write=matrix=>{matrix[i]??=[];matrix[i][j]=row.value};
  if(data){data.marksByTerm??={};write(data.marksByTerm[row.term]??=[])}
  if(active){
   workspace.marksByTerm??={};write(workspace.marksByTerm[row.term]??=[]);
   if(row.term===String(workspace.term))write(workspace.marks);
  }
 }
}
function rowsForGradeContext(context){return(getSchoolGradeJournal()?.snapshot()||[]).filter(r=>r.account===context.account&&r.classId===String(context.classId)&&r.term===String(context.term))}
function gradeCellKey(context,pupilKey,subjectId){return JSON.stringify([context.account,context.classId,context.term,pupilKey,subjectId])}
function markSaveStatus(text,dirty=false){
 const el=$('#saveState');if(!el)return;
 el.textContent=text;el.classList.toggle('dirty',dirty);
 // Keep real conflicts visible and actionable after the original dialog is dismissed.
 if(/تعارض|conflit/i.test(text)){
  const row=rowsForGradeContext(gradeContext()).find(r=>r.conflictValue!==undefined);
  if(row){
   const review=document.createElement('button');
   review.type='button';review.className='grade-conflict-review';
   review.textContent=gradeText('مراجعة التعارض','Examiner le conflit');
   review.onclick=()=>showGradeConflict(row,String(row.conflictValue??''));
   el.appendChild(review);
  }
 }
}
function updateLocalGrade(row,value,refresh=true){
 if(row.account!==gradeAccount())return;
 const id=gradeCellKey({account:row.account,classId:row.classId,term:row.term},row.pupilKey,row.subjectId);gradeExpectedValues.set(id,String(value??''));gradeQueuedValues.delete(id);
 if(String(state.activeClassId)!==row.classId||String(state.term)!==row.term)return;
 const i=state.pupils.findIndex(p=>String(p?.[7]||p?.[0]||'')===row.pupilKey),j=state.subjects.findIndex(x=>String(x?.[4]||'')===row.subjectId);
 if(i<0||j<0)return;
 if(!state.marks[i])state.marks[i]=[];state.marks[i][j]=value;
 state.marksByTerm=state.marksByTerm||{};state.marksByTerm[row.term]=structuredClone(state.marks);
 const data=state.classData?.[row.classId];if(data){data.marksByTerm=data.marksByTerm||{};data.marksByTerm[row.term]=structuredClone(state.marks)}
 try{localStorage.setItem('nataiji-data',JSON.stringify(state))}catch{}if(refresh)render();
}
function showGradeConflict(row,currentValue){
 if(activeGradeConflictDialog?.isConnected)return;
 const j=getSchoolGradeJournal();if(!j)return;j.setConflict(row,currentValue);
 const student=state.pupils?.find(p=>String(p?.[7]||p?.[0]||'')===row.pupilKey),subject=state.subjects?.find(x=>String(x?.[4]||'')===row.subjectId);
 const title=gradeText('تعارض في درجة محفوظة','Conflit sur une note enregistrée');
 const dialog=modal(title,`<p>${gradeText('حُفظت درجة مختلفة على الخادم. اختر الدرجة التي تريد اعتمادها.','Une note différente a été enregistrée sur le serveur. Choisissez celle à conserver.')}</p><p><b>${esc(student?.[1]||row.pupilKey)} — ${esc(subject?.[0]||row.subjectId)}</b></p><div class="grade-conflict-values"><div>${gradeText('على الخادم','Sur le serveur')}: <b>${esc(currentValue||'—')}</b></div><div>${gradeText('على هذا الجهاز','Sur cet appareil')}: <b>${esc(row.value||'—')}</b></div></div><div class="grade-conflict-actions"><button type="button" class="secondary use-server">${gradeText('اعتماد درجة الخادم','Garder la note du serveur')}</button><button type="button" class="primary keep-device">${gradeText('اعتماد درجة هذا الجهاز','Garder la note de cet appareil')}</button></div>`);
 activeGradeConflictDialog=dialog;
 dialog.querySelector('.use-server').onclick=()=>{
  j.discard(row);updateLocalGrade(row,String(currentValue??''));dialog.remove();activeGradeConflictDialog=null;
  const context={account:row.account,classId:row.classId,term:row.term},remaining=rowsForGradeContext(context);
  if(!remaining.length){failedGradeSaves.delete(gradeKey(context));markSaveStatus(gradeText('تم اعتماد درجة الخادم؛ لا توجد مسودات معلقة','La note du serveur est conservée ; aucun brouillon en attente'),false)}
  else if(remaining.some(r=>r.conflictValue!==undefined))markSaveStatus(gradeText('يوجد تعارض يحتاج مراجعتك','Un conflit nécessite votre choix'),true);
  else markSaveStatus(gradeText(`بقيت ${remaining.length} درجة في انتظار المزامنة`,`${remaining.length} note(s) en attente de synchronisation`),true)
 };
 dialog.querySelector('.keep-device').onclick=async()=>{j.rebase(row,String(currentValue??''));dialog.remove();activeGradeConflictDialog=null;await flushSchoolGradeJournal({account:row.account,classId:row.classId,term:row.term})};
}
function queueGradeSave(context,operation,onSaved,onFailed){
 const key=gradeKey(context);
 pendingGradeSaves.set(key,(pendingGradeSaves.get(key)||0)+1);
 if(sameGradeContext(context))markSaveStatus(gradeText('جارٍ حفظ النتائج…','Enregistrement des notes…'),true);
 const run=async()=>{
  try{
   if(context.account!==gradeAccount())throw new Error('save_account_changed');
   const result=await operation();
   if(!result?.ok)throw new Error('marks_save_failed');
   await onSaved?.(result);
   return true;
  }catch(error){failedGradeSaves.set(key,true);onFailed?.(error);return false}
  finally{
   const remaining=(pendingGradeSaves.get(key)||1)-1;
   if(remaining)pendingGradeSaves.set(key,remaining);else pendingGradeSaves.delete(key);
   if(sameGradeContext(context)){
    const hasFailure=failedGradeSaves.has(key),drafts=rowsForGradeContext(context);
    if(!getSchoolGradeJournal()?.available)markSaveStatus(gradeText('تعذر تثبيت المسودة على الجهاز؛ أعد المحاولة دون إغلاق التطبيق','Le brouillon ne peut pas être enregistré ; réessayez sans fermer l’application'),true);
    else if(remaining)markSaveStatus(gradeText('جارٍ حفظ النتائج…','Enregistrement des notes…'),true);
    else if(drafts.some(r=>r.conflictValue!==undefined))markSaveStatus(gradeText('يوجد تعارض يحتاج مراجعتك','Un conflit nécessite votre choix'),true);
    else if(hasFailure&&drafts.length&&globalThis.navigator?.onLine===false)markSaveStatus(gradeText(`الاتصال منقطع؛ ${drafts.length} درجة محفوظة على هذا الجهاز` ,`Hors connexion ; ${drafts.length} note(s) gardée(s) sur cet appareil`),true);
    else if(hasFailure&&drafts.length)markSaveStatus(gradeText(`تعذر المزامنة؛ ${drafts.length} درجة محفوظة محليًا — اضغط حفظ النتائج للمحاولة` ,`Synchronisation impossible ; ${drafts.length} note(s) gardée(s) localement — appuyez sur Enregistrer`),true);
    else if(hasFailure)markSaveStatus(gradeText('تعذر الحفظ — أعد المحاولة بزر حفظ النتائج','Échec de l’enregistrement — réessayez'),true);
    else if(drafts.length)markSaveStatus(gradeText(`جارٍ انتظار مزامنة ${drafts.length} درجة`,`En attente de synchronisation de ${drafts.length} note(s)`),true);
    else markSaveStatus(gradeText('تم حفظ النتائج على الخادم','Notes enregistrées sur le serveur'),false);
   }
  }
 };
 const job=markCellSaveTail.then(run,run);markCellSaveTail=job.catch(()=>{});return job;
}
function persistMarkCell(input){
 const i=Number(input?.dataset?.i),j=Number(input?.dataset?.j);
 if(!Number.isInteger(i)||!Number.isInteger(j)||input.disabled)return;
 const pupil=state.pupils?.[i],subject=state.subjects?.[j],pupilKey=String(pupil?.[7]||pupil?.[0]||''),subjectId=String(subject?.[4]||'');
 if(!pupilKey||!subjectId)return;
 const max=Number(subject?.[3])>0?Number(subject[3]):20,raw=String(input.value??'').trim(),check=typeof window.nataijiValidateGradeValue==='function'?window.nataijiValidateGradeValue(raw,max):{ok:true,value:raw};
 if(check.ok===false){window.nataijiShowGradeValidationError?.(input,check);markSaveStatus(gradeText('صحح الدرجة غير الصالحة قبل الحفظ','Corrigez la note avant d’enregistrer'),true);return}
 // This listener runs in capture phase, before the input's change handler.
 const previousMark=state.marks?.[i]?.[j]??'';
 const previousAbsent=/^(غائب|غائبة|absent|absente|abs|a)$/i.test(String(previousMark).trim());
 const gender=String(pupil?.[2]??pupil?.[6]??pupil?.gender??'').trim().toLowerCase();
 const canonicalAbsent=/أنثى|انثى|female|féminin|feminin|fille/.test(gender)?'غائبة':'غائب';
 const normalizedValue=check.absent?(previousAbsent?previousMark:canonicalAbsent):(check.value??'');
 const value=normalizedValue,context=gradeContext(),cellKey=gradeCellKey(context,pupilKey,subjectId),expectedValue=String(gradeQueuedValues.has(cellKey)?gradeQueuedValues.get(cellKey):(gradeExpectedValues.has(cellKey)?gradeExpectedValues.get(cellKey):(input.dataset.lastValid!==undefined?input.dataset.lastValid:(state.marks?.[i]?.[j]??'')))),payload={classId:context.classId,term:context.term,pupilKey,subjectId,value,expectedValue};
 gradeQueuedValues.set(cellKey,value);
 if(!state.marks[i])state.marks[i]=[];
 state.marks[i][j]=value;
 state.marksByTerm=state.marksByTerm||{};state.marksByTerm[context.term]=structuredClone(state.marks);
 const data=state.classData?.[context.classId];if(data){data.marksByTerm=data.marksByTerm||{};data.marksByTerm[context.term]=structuredClone(state.marks)}
 const journal=getSchoolGradeJournal(),draft=journal?.stage(context,pupilKey,subjectId,expectedValue,value);
 if(!journal?.available)markSaveStatus(gradeText('تعذر حفظ نسخة الدرجة على هذا الجهاز؛ أبق التطبيق مفتوحًا حتى يتصل الخادم','Impossible de garder une copie locale ; gardez l’application ouverte jusqu’au retour du réseau'),true);
 return queueGradeSave(context,async()=>{
  if(!draft||!await journal.settled())throw Error('grade_draft_not_committed');
  if(context.account!==gradeAccount())throw Error('save_account_changed');
  if(navigator.onLine===false||window.__nataijiOfflineActive)throw new TypeError('offline');
  return api('/api/mark',{method:'PUT',body:JSON.stringify(payload)});
 },async()=>{
  journal.ack([{...draft,expected:expectedValue,value}]);
  if(!await journal.settled())throw Error('grade_draft_ack_not_committed');
  gradeExpectedValues.set(cellKey,value);if(gradeQueuedValues.get(cellKey)===value)gradeQueuedValues.delete(cellKey);
  if(sameGradeContext(context))try{localStorage.setItem('nataiji-data',JSON.stringify(state))}catch{}
 },error=>{
  if(error.code==='mark_conflict'&&draft){const current=error.data?.currentValue??'';journal?.setConflict(draft,current);const latest=journal?.snapshot().find(r=>r.account===draft.account&&r.classId===draft.classId&&r.term===draft.term&&r.pupilKey===draft.pupilKey&&r.subjectId===draft.subjectId)||draft;showGradeConflict(latest,String(current))}
 });
}
// Serialize reconnect, manual-save and visibility-triggered retries. Two parallel
// /api/mark writes for one draft would otherwise generate a false conflict.
let schoolGradeFlushTail=Promise.resolve();
function flushSchoolGradeJournal(contextFilter=null){
 const run=schoolGradeFlushTail.catch(()=>{}).then(()=>runSchoolGradeFlush(contextFilter));
 schoolGradeFlushTail=run;
 return run;
}
async function runSchoolGradeFlush(contextFilter=null){
 let activeStateChanged=false;const journal=getSchoolGradeJournal();if(!journal||!await journal.settled()){if(sameGradeContext(contextFilter||gradeContext()))markSaveStatus(gradeText('تعذر قراءة مسودات الدرجات المحلية؛ لا تحذف بيانات التطبيق','Impossible de lire les brouillons locaux ; ne supprimez pas les données de l’application'),true);return false}
 if(schoolRosterReadFailed){
  try{await window.nataijiRestoreSchoolImports?.();schoolRosterReadFailed=false;render()}
  catch{markSaveStatus(gradeText('قائمة التلاميذ المحلية غير متاحة؛ أعد المحاولة','Liste locale indisponible ; réessayez'),true);return false}
 }
 if(globalThis.navigator?.onLine===false||window.__nataijiOfflineActive){const ctx=contextFilter||gradeContext();if(sameGradeContext(ctx))markSaveStatus(gradeText('الاتصال منقطع؛ ستتم المحاولة عند عودته','Hors connexion ; nouvelle tentative au retour du réseau'),true);return false}
 if(window.nataijiSyncSchoolRoster&&!await window.nataijiSyncSchoolRoster())return false;
 for(const row of journal.snapshot()){
  if(row.account!==gradeAccount())continue;
  const roster=row.classId===state.activeClassId?state.pupils:state.classData?.[row.classId]?.pupils;
  if(Array.isArray(roster)&&!roster.some(pupil=>String(pupil[7]||pupil[0])===row.pupilKey))continue;

  if(contextFilter&&(row.classId!==String(contextFilter.classId)||row.term!==String(contextFilter.term)))continue;
  if(row.conflictValue!==undefined){showGradeConflict(row,row.conflictValue);return false}
  try{
   await api('/api/mark',{method:'PUT',body:JSON.stringify({classId:row.classId,term:row.term,pupilKey:row.pupilKey,subjectId:row.subjectId,value:row.value,expectedValue:row.expected})});
   journal.ack([row]);if(!await journal.settled())throw Error('grade_draft_ack_not_committed');const cellKey=gradeCellKey({account:row.account,classId:row.classId,term:row.term},row.pupilKey,row.subjectId);gradeExpectedValues.set(cellKey,row.value);if(gradeQueuedValues.get(cellKey)===row.value)gradeQueuedValues.delete(cellKey);const newer=journal.snapshot().some(r=>r.account===row.account&&r.classId===row.classId&&r.term===row.term&&r.pupilKey===row.pupilKey&&r.subjectId===row.subjectId);if(!newer){updateLocalGrade(row,row.value,false);activeStateChanged=true}const key=gradeKey({account:row.account,classId:row.classId,term:row.term});
   if(!rowsForGradeContext({account:row.account,classId:row.classId,term:row.term}).length)failedGradeSaves.delete(key);
  }catch(error){
   if(error.code==='mark_target_not_found')continue;
   const key=gradeKey({account:row.account,classId:row.classId,term:row.term});failedGradeSaves.set(key,true);
   if(error.code==='mark_conflict'){const current=String(error.data?.currentValue??'');journal.setConflict(row,current);showGradeConflict({...row,conflictValue:current},current)}
   if(sameGradeContext({account:row.account,classId:row.classId,term:row.term}))markSaveStatus(error.code==='mark_conflict'?gradeText('يوجد تعارض يحتاج مراجعتك','Un conflit nécessite votre choix'):gradeText(`تعذر المزامنة؛ بقيت ${journal.snapshot().length} درجة محفوظة محليًا`,`Synchronisation impossible ; ${journal.snapshot().length} note(s) gardée(s) localement`),true);
   return false;
  }
 }
 if(activeStateChanged)render();
 const ctx=contextFilter||gradeContext();if(sameGradeContext(ctx)){const left=rowsForGradeContext(ctx);if(!left.length){failedGradeSaves.delete(gradeKey(ctx));markSaveStatus(gradeText('تمت مزامنة الدرجات المحفوظة محليًا','Les notes locales sont synchronisées'),false)}}
 return true;
}
window.nataijiFlushSchoolGrades=flushSchoolGradeJournal;
window.addEventListener('online',()=>{void flushSchoolGradeJournal()});
document.addEventListener('input',e=>{const el=e.target;if(!el?.matches?.('.mark,.mobile-mark'))return;const i=Number(el.dataset.i),j=Number(el.dataset.j),p=state.pupils?.[i],sub=state.subjects?.[j],pupilKey=String(p?.[7]||p?.[0]||''),subjectId=String(sub?.[4]||'');if(!pupilKey||!subjectId)return;const ctx=gradeContext(),id=gradeCellKey(ctx,pupilKey,subjectId);if(!gradeExpectedValues.has(id))gradeExpectedValues.set(id,String(state.marks?.[i]?.[j]??''))},true);
document.addEventListener('input',e=>{const el=e.target;if(!el?.matches?.('.mark,.mobile-mark'))return;const i=Number(el.dataset.i),j=Number(el.dataset.j),p=state.pupils?.[i],sub=state.subjects?.[j],pupilKey=String(p?.[7]||p?.[0]||''),subjectId=String(sub?.[4]||'');if(!pupilKey||!subjectId)return;const max=Number(sub?.[3])>0?Number(sub[3]):20,check=typeof window.nataijiValidateGradeValue==='function'?window.nataijiValidateGradeValue(String(el.value??'').trim(),max):{ok:true,value:el.value};if(!check.ok)return;const ctx=gradeContext(),id=gradeCellKey(ctx,pupilKey,subjectId),expected=String(gradeQueuedValues.has(id)?gradeQueuedValues.get(id):(gradeExpectedValues.get(id)??(state.marks?.[i]?.[j]??''))),jrn=getSchoolGradeJournal();const draft=jrn?.stage(ctx,pupilKey,subjectId,expected,check.value);
 markSaveStatus(gradeText('جارٍ حفظ المسودة على الجهاز…','Enregistrement du brouillon sur cet appareil…'),true);
 void jrn?.settled().then(committed=>{
  if(!sameGradeContext(ctx)||pendingGradeSaves.get(gradeKey(ctx)))return;
  markSaveStatus(committed&&draft?gradeText('حُفظت المسودة على هذا الجهاز؛ جارٍ انتظار مزامنتها','Brouillon gardé sur cet appareil ; synchronisation en attente'):
   gradeText('تعذر حفظ المسودة محليًا؛ أعد المحاولة دون إغلاق التطبيق','Impossible d’enregistrer le brouillon ; réessayez sans fermer l’application'),true);
 })},false);
// Absence buttons commit the local mark BEFORE dispatching "change". Capture the
// previous server baseline first or a blank -> absent edit becomes a false 409.
document.addEventListener('click',e=>{
 const button=e.target?.closest?.('[data-page="grades"] .absent-btn');if(!button)return;
 const row=button.closest?.('.compact-score-row,.score-row');
 const input=row?.querySelector?.('.mobile-mark,.mark');if(!input)return;
 const i=Number(input.dataset.i),j=Number(input.dataset.j);
 const pupil=state.pupils?.[i],subject=state.subjects?.[j];
 const pupilKey=String(pupil?.[7]||pupil?.[0]||''),subjectId=String(subject?.[4]||'');
 if(!pupilKey||!subjectId)return;
 const id=gradeCellKey(gradeContext(),pupilKey,subjectId);
 if(!gradeExpectedValues.has(id)&&!gradeQueuedValues.has(id))
  gradeExpectedValues.set(id,String(state.marks?.[i]?.[j]??''));
},true);
document.addEventListener('change',e=>{if(!manualGradeSaveActive&&e.target?.matches?.('.mark,.mobile-mark'))persistMarkCell(e.target)},true);
window.addEventListener('beforeunload',e=>{
 const focused=document.activeElement;if(focused?.matches?.('.mark,.mobile-mark'))focused.dispatchEvent(new Event('change',{bubbles:true}));
 if(pendingGradeSaves.size){e.preventDefault();e.returnValue=''}
});

$('#saveGrades').onclick=async()=>{
 if(syncBusy)return;
 const button=$('#saveGrades'),old=button.textContent,context=gradeContext(),key=gradeKey(context);
 button.disabled=true;button.textContent=gradeText('جارٍ التحقق…','Vérification…');
 try{
  // Grades are persisted by the per-cell autosave endpoint. The manual button
  // must not resend the whole matrix because teacher/subject scopes can differ
  // from the full server matrix. It only flushes pending autosaves and confirms
  // that no cell save failed.
  const localJournal=getSchoolGradeJournal();
  if(localJournal&&!await localJournal.settled()){
   if(!await localJournal.retry())throw Error('grade_draft_not_committed');
   render();
  }
  const focused=document.activeElement;
  if(focused?.matches?.('.mark,.mobile-mark')){
   focused.dispatchEvent(new Event('change',{bubbles:true}));
   focused.blur();
  }
  await markCellSaveTail.catch(()=>{});
  while((pendingGradeSaves.get(key)||0)>0)await new Promise(r=>setTimeout(r,40));
  if(!sameGradeContext(context))return;
  if(schoolRosterReadFailed||failedGradeSaves.has(key)||rowsForGradeContext(context).length){const synced=await flushSchoolGradeJournal(context);if(!synced||rowsForGradeContext(context).length)throw new Error('cell_save_failed');failedGradeSaves.delete(key)}
  localStorage.setItem('nataiji-data',JSON.stringify(state));
  markSaveStatus(gradeText('تم حفظ النتائج على الخادم','Notes enregistrées sur le serveur'),false);
 }catch(error){
  if(sameGradeContext(context)){const drafts=rowsForGradeContext(context);
   const conflict=drafts.some(r=>r.conflictValue!==undefined);
   markSaveStatus(conflict?gradeText('يوجد تعارض يحتاج مراجعتك','Un conflit nécessite votre choix'):(drafts.length?gradeText(`تعذر المزامنة؛ بقيت ${drafts.length} درجة محفوظة محليًا`,`Synchronisation impossible ; ${drafts.length} note(s) gardée(s) localement`):gradeText('تعذر حفظ بعض النتائج — أعد المحاولة','Certaines notes ne sont pas enregistrées — réessayez')),true);
  }
 }finally{button.textContent=old;button.disabled=false}
};
$('#student').onchange=renderReports;const showResultBtn=$('#showResult');if(showResultBtn)showResultBtn.onclick=renderReports;$('#addStudent').onclick=addStudent;$('#settingsBtn').onclick=openSettings;$('#subjectsBtn').onclick=openSubjects;
$('#familyTeacherBtn').onclick=()=>window.NataijiFamily?.openTeacher(currentUser,state);
 $('#logoutBtn').onclick=async()=>{try{await api('/api/auth/logout',{method:'POST',body:'{}'})}catch{}window.NataijiOfflineResume?.clear();currentUser=null;await showAuth('login')};
$('#printResult').onclick=()=>printOnly('student');$('#printList').onclick=()=>{setView('reports');showReport('list');setTimeout(()=>printOnly('list'),50)};
$('#importBtn').onclick=()=>$('#importFile').click();$('#importFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)void importCsv(file)};
const schoolAbsentToggle=$('#schoolHideAbsent');
if(schoolAbsentToggle){
 schoolAbsentToggle.addEventListener('change',()=>{localStorage.setItem('nataiji-school-hide-absent:'+currentUser?.id,schoolAbsentToggle.checked?'1':'0');renderReports()});
}
$$('[data-report]').forEach(b=>b.onclick=()=>showReport(b.dataset.report));$$('.report-print').forEach(b=>b.onclick=()=>printOnly(b.dataset.print));

// Authentication boot is owned by auth-access-v2.js; never start the legacy login in parallel.
window.__nataijiBootPromise=Promise.resolve();
