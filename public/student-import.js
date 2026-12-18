/* Local OCR stays on device; optional cloud OCR sends the image for transcription. */
(()=>{'use strict';
function reserveImportCallNumbers(numbers=[]){
 const used=new Set(numbers.map(Number));let n=1;
 return ()=>{while(used.has(n))n++;return n++};
}
window.reserveImportCallNumbers=reserveImportCallNumbers;
const base='/vendor/student-import/',esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let extracting=false;
let engine,cachedWorker,cachedLanguage,workerProgress=()=>{},idleTimer;
async function loadEngine(){if(window.Tesseract)return; if(!engine)engine=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=base+'tesseract.min.js';s.onload=resolve;s.onerror=()=>{engine=null;s.remove();reject(Error('OCR unavailable'))};document.head.append(s)});await engine}
function parse(text){return String(text).split(/\r?\n/).map(s=>s.trim().replace(/^[\d٠-٩۰-۹]+[\s.)،:-]+/u,'').replace(/\s+/g,' ')).filter(s=>/[\p{L}]/u.test(s)&&s.length<=160&&(s.match(/\p{L}/gu)||[]).length>=3&&!/^(?:NNS|N°|Nom|Prénom|Liste|Classe|École|الاسم|لائحة|قائمة|القسم|المدرسة|الرقم)(?:\s|$)/iu.test(s));}
function ocrLines(data){
 const words=String(data.tsv||'').split(/\r?\n/).slice(1).map(row=>row.split('\t')).filter(c=>c[0]==='5'&&c[11]?.trim()).map(c=>({x:+c[6],y:+c[7],w:+c[8],h:+c[9],text:c.slice(11).join('\t').trim()})).sort((a,b)=>a.y-b.y);
 if(!words.length)return data.text;
 const lines=[];for(const word of words){let line=lines.find(l=>Math.min(l.bottom,word.y+word.h)-Math.max(l.top,word.y)>Math.min(l.bottom-l.top,word.h)*.45);if(!line){line={top:word.y,bottom:word.y+word.h,words:[]};lines.push(line)}line.words.push(word);line.top=Math.min(line.top,word.y);line.bottom=Math.max(line.bottom,word.y+word.h)}
 return lines.sort((a,b)=>a.top-b.top).map(l=>{const rtl=l.words.filter(w=>/[\u0600-\u06ff]/.test(w.text)).length>l.words.length/2;return l.words.sort((a,b)=>rtl?b.x-a.x:a.x-b.x).map(w=>w.text).join(' ')}).join('\n');
}
function encodeCloudImage(canvas){for(const quality of [.95,.9,.85,.75,.65]){const encoded=canvas.toDataURL('image/jpeg',quality);if(encoded.length<=2800000)return encoded}throw Error('Image too large / الصورة كبيرة؛ قصّ الصورة حول القائمة');}
async function extract(file,progress,cancelled,language='both',cloud=false,rotation=0){
 if(file.size>20*1024*1024)throw Error('الحد الأقصى 20 MB / Maximum 20 Mo');
 if(!(/\.(pdf|png|jpe?g|webp|bmp)$/i.test(file.name)||/^image\/(png|jpeg|webp|bmp)$/.test(file.type)))throw Error('اختر PDF أو صورة JPG/PNG / Choisissez un PDF ou une image JPG/PNG');
 if(extracting)throw Error('القراءة قيد التنفيذ / Lecture en cours');extracting=true;
 let worker,doc,pendingWorker,timer,failed=false;const output=[],confidences=[],students=[];clearTimeout(idleTimer);
 const stages={'loading tesseract core':'تحميل قارئ الصور / Chargement du lecteur','initializing tesseract':'تهيئة قارئ الصور / Initialisation','loading language traineddata':'تحميل لغة اللائحة لأول مرة / Chargement de la langue','initializing api':'تجهيز القراءة / Préparation','recognizing text':'استخراج الأسماء / Lecture des noms'};
 const timed=promise=>Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('انتهت مهلة القراءة؛ جرّب صورة أصغر / Délai dépassé : essayez une image plus petite')),180000)})]).finally(()=>clearTimeout(timer));
 const ocr=async image=>{if(cloud){progress('قراءة الصورة بالذكاء الاصطناعي / Lecture de l’image');const response=await fetch('/api/student-document/recognize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image:encodeCloudImage(image),mode:'details'}),signal:AbortSignal.timeout(65000)});const result=await response.json();if(!response.ok)throw Error(result.error==='vision_model_unavailable'?'نموذج Gemini غير متاح لهذا المشروع / Modèle Gemini indisponible':result.error==='vision_request_invalid'?'رفض Gemini صيغة الطلب (400) / Requête Gemini refusée (400)':result.error==='vision_incomplete'?'لم تكتمل القراءة؛ جرّب صورة مقتصة حول الأسماء / Lecture incomplète, recadrez les noms':result.error==='vision_invalid_result'?'تعذر تحليل الأسماء المستخرجة / Réponse illisible':result.error==='vision_unconfigured'?'القراءة الذكية غير مفعلة / Lecture intelligente non activée':result.error==='vision_quota'?'بلغت خدمة Gemini حد الاستخدام (429) / Quota Gemini atteint (429)':result.error==='vision_invalid_key'?'مفتاح API غير صالح؛ راجعه في Render / Clé API invalide':result.error==='vision_access_denied'?'المفتاح لا يملك صلاحية القراءة / Accès API refusé':result.error==='vision_busy'?'الخدمة مشغولة، أعد المحاولة / Service occupé, réessayez':result.error==='vision_timeout'?'انتهت مهلة استجابة Gemini / Gemini n’a pas répondu à temps':result.error==='vision_provider_error'?'خدمة Gemini غير متاحة مؤقتًا / Gemini temporairement indisponible':result.error==='invalid_image'?'صيغة الصورة أو حجمها غير مدعوم / Format ou taille non pris en charge':'تعذر الاتصال بخدمة القراءة / Connexion au service impossible');const found=Array.isArray(result.students)?result.students:(result.names||[]).map(n=>({...n,phone:'',nns:'',sex:'',birthDate:''}));students.push(...found);confidences.push(found.some(n=>n.uncertain)?0:80);return found.map(n=>n.text).join('\n')}if(cancelled())throw Error('cancelled');progress('تجهيز القراءة / Préparation de la lecture');await loadEngine();workerProgress=m=>{if(!cancelled())progress(`${stages[m.status]||m.status} ${Math.round((m.progress||0)*100)}%`)};if(!worker){if(cachedWorker&&cachedLanguage!==language){await cachedWorker.terminate();cachedWorker=null}if(cachedWorker)worker=cachedWorker;else{pendingWorker=Tesseract.createWorker(language==='both'?['ara','fra']:language,1,{workerPath:base+'worker.min.js',corePath:base+'core',langPath:base.slice(0,-1),logger:m=>workerProgress(m)},{load_system_dawg:'0',load_freq_dawg:'0'});worker=await timed(pendingWorker);cachedWorker=worker;cachedLanguage=language}await worker.setParameters({tessedit_pageseg_mode:'11',preserve_interword_spaces:'1'})}if(cancelled())throw Error('cancelled');progress('استخراج الأسماء / Lecture des noms');const {data}=await timed(worker.recognize(image,{}, {text:true,tsv:true}));confidences.push(Number.isFinite(data.confidence)?data.confidence:0);return ocrLines(data)};
 const photo=async()=>{const url=URL.createObjectURL(file),img=new Image();try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('تعذر فتح الصورة / Image illisible'));img.src=url});const scale=Math.min(1,2800/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');const w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale),sideways=rotation%180!==0;canvas.width=sideways?h:w;canvas.height=sideways?w:h;const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.translate(canvas.width/2,canvas.height/2);context.rotate(rotation*Math.PI/180);context.drawImage(img,-w/2,-h/2,w,h);try{return await ocr(canvas)}finally{canvas.width=canvas.height=0}}finally{URL.revokeObjectURL(url)}};
 try{if(file.type==='application/pdf'||/\.pdf$/i.test(file.name)){
 const pdf=await import(base+'pdf.mjs');pdf.GlobalWorkerOptions.workerSrc=base+'pdf.worker.mjs';doc=await pdf.getDocument({data:new Uint8Array(await file.arrayBuffer()),cMapUrl:base+'cmaps/',cMapPacked:true,standardFontDataUrl:base+'standard_fonts/'}).promise;
 if(doc.numPages>30)throw Error('الحد الأقصى 30 صفحة / Maximum 30 pages');
 for(let n=1;n<=doc.numPages;n++){if(cancelled())throw Error('cancelled');progress(`${n} / ${doc.numPages}`);const page=await doc.getPage(n);
 // Render each page for Gemini, even if the PDF contains embedded text.
 // This avoids inconsistent local extraction when a PDF mixes scans and text.
 const initial=page.getViewport({scale:1}),scale=Math.min(2,2200/Math.max(initial.width,initial.height)),view=page.getViewport({scale}),canvas=document.createElement('canvas');
 canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);
 try{await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;output.push(await ocr(canvas))}
 finally{canvas.width=canvas.height=0;page.cleanup()}}
 }else output.push(await photo());return {text:output.join('\n'),confidence:confidences.length?Math.min(...confidences):100,students};
 }catch(err){failed=true;throw err}finally{extracting=false;clearTimeout(timer);workerProgress=()=>{};if(failed||cancelled()){if(worker){if(cachedWorker===worker)cachedWorker=null;await worker.terminate()}else pendingWorker?.then(w=>w.terminate()).catch(()=>{})}else if(worker){idleTimer=setTimeout(()=>{const old=cachedWorker;cachedWorker=null;old?.terminate().catch(()=>{})},120000)}await doc?.destroy()}
}
window.nataijiStudentImport={parse,parseCsv,open({scope,nextCall,onSave,initialRows}){
 if(document.querySelector('.nataiji-student-import-modal'))return;
 const french=localStorage.getItem('nataiji-lang')==='fr';
 const t=(ar,fr)=>french?fr:ar;
 const wrap=document.createElement('div');wrap.className='professor-modal nataiji-student-import-modal';
 wrap.innerHTML=`<div class="professor-modal-card" role="dialog" aria-modal="true" aria-labelledby="nti-import-title" dir="${french?'ltr':'rtl'}">
 <header>
   <div class="nti-heading"><span class="nti-heading-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg></span><div><small>${t('لائحة التلاميذ','Liste des élèves')}</small><h2 id="nti-import-title">${t('استيراد التلاميذ','Importer des élèves')}</h2></div></div>
   <button type="button" data-close aria-label="${t('إغلاق','Fermer')}">×</button>
 </header>
 <div class="professor-modal-body">
   <div class="nti-steps" aria-label="${t('مراحل الاستيراد','Étapes de l’importation')}">
     <div data-step="1" aria-current="step"><b>1</b><span>${t('اختيار الملف','Choisir le fichier')}</span></div>
     <div data-step="2"><b>2</b><span>${t('الأسماء المستخرجة','Noms extraits')}</span></div>
     <div data-step="3"><b>3</b><span>${t('حفظ التلاميذ','Enregistrer')}</span></div>
   </div>
   <p class="nti-intro">${t('ارفع صورة واضحة أو ملف PDF، ثم راجع الأسماء بالعربية والفرنسية قبل الحفظ.','Importez une photo nette ou un PDF, puis vérifiez les noms en arabe et en français avant de les enregistrer.')}</p>
   <div class="nti-upload-grid" data-upload>
     <label class="nti-upload-choice">
       <span class="nti-upload-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg></span>
       <span class="nti-upload-copy"><strong>${t('اختيار PDF أو صورة','Choisir un PDF ou une photo')}</strong><small>PDF · JPG · PNG · WebP</small></span>
       <input type="file" data-file accept="application/pdf,image/jpeg,image/png,image/webp,image/bmp,.pdf" aria-label="${t('اختيار ملف PDF أو صورة','Sélectionner un PDF ou une photo')}">
       <output data-file-feedback aria-live="polite"></output>
     </label>
     <label class="nti-upload-choice">
       <span class="nti-upload-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13.5" r="3.5"/></svg></span>
       <span class="nti-upload-copy"><strong>${t('التقاط صورة بالكاميرا','Prendre une photo')}</strong><small>${t('تصوير لائحة التلاميذ','Photographier la liste')}</small></span>
       <input type="file" data-camera accept="image/*" capture="environment" aria-label="${t('تصوير لائحة التلاميذ','Photographier la liste des élèves')}">
       <output data-camera-feedback aria-live="polite"></output>
     </label>
   </div>
   <div data-reading-choice class="nti-reading-choice" hidden>
     <strong>${t('جاهز لاستخراج الأسماء','Prêt à extraire les noms')}</strong>
     <p class="nti-reading-hint">${t('يدعم الصور واللوائح المكتوبة بخط اليد أو المطبوعة.','Pour les listes manuscrites ou imprimées.')}</p>
     <p data-smart-disclosure class="nti-smart-disclosure"></p>
     <button type="button" data-read-smart class="nti-smart-choice">${t('✨ استخراج الأسماء والبيانات وأرقام أولياء الأمور','✨ Extraire les noms, informations et téléphones avec Gemini')}</button>
   </div>
   <p data-status class="nti-status" role="status" aria-live="polite"></p>
   <label class="nti-text-field" data-source-field><strong>${t('الأسماء المستخرجة (اسم في كل سطر)','Noms extraits (un nom par ligne)')}</strong><textarea data-text rows="5" dir="auto" placeholder="${t('ستظهر الأسماء هنا، ويمكنك تعديلها أو لصقها يدويًا','Les noms apparaîtront ici. Vous pouvez les corriger ou les coller.')}"></textarea></label>
   <section data-review-tools hidden>
    <button type="button" data-back>${t('رجوع إلى النص الأصلي','Revenir au texte original')}</button>
    <input type="search" data-search aria-label="${t('بحث عن تلميذ','Rechercher un élève')}" placeholder="${t('بحث بالاسم أو رقم النداء','Nom ou numéro d’appel')}">
    <div class="nti-selection"><button type="button" data-select-all>${t('تحديد الجميع','Tout sélectionner')}</button><button type="button" data-select-none>${t('إلغاء تحديد الجميع','Tout désélectionner')}</button></div>
   </section>
   <div data-rows class="nti-review-list"></div>
 </div>
 <footer class="nti-save-footer" data-footer hidden>
   <p data-receipt role="status" aria-live="polite"></p>
   <button type="button" class="primary nti-save-button" data-save hidden></button>
   <button type="button" data-new hidden>${t('استيراد آخر','Nouvelle importation')}</button>
   <button type="button" data-done hidden>${t('عرض القسم','Voir la classe')}</button>
 </footer></div>`;
 document.body.append(wrap);
 const q=s=>wrap.querySelector(s),status=q('[data-status]'),save=q('[data-save]');
 const text=q('[data-text]'),list=q('[data-rows]'),store=window.NataijiImportStore;
 let model={batchId:crypto.randomUUID(),text:'',rows:[],materials:[],step:1};
 let busy=false,saving=false,closed=false,hydrated=false,closeAfterSave=false,pendingFile,receipt,choiceGeneration=0,write=Promise.resolve();
 const edits=new Set();
 const originalFocus=document.activeElement;
 const storageError=()=>t('تعذر حفظ المسودة على الجهاز. اترك النافذة مفتوحة وأعد المحاولة.','Impossible d’enregistrer le brouillon sur cet appareil. Gardez la fenêtre ouverte et réessayez.');
 const setStatus=message=>{status.textContent=message};
 const lock=()=>{for(const field of wrap.querySelectorAll('input,textarea,select,button:not([data-close])'))field.disabled=busy||saving||!hydrated;updateSelection()};
 function persist(){
  const snapshot=structuredClone(model);
  write=write.catch(()=>{}).then(()=>scope&&store?.saveDraft(scope,snapshot));
  write.catch(()=>{if(!closed)setStatus(storageError())});
  return write;
 }
 function close(){
  if(saving)return;
  closed=true;window.removeEventListener('nataiji-import-state',refreshReceipt);
  window.removeEventListener('online',renderReceipt);window.removeEventListener('offline',renderReceipt);
  window.removeEventListener('nataiji-import-auth-required',authRequired);wrap.remove();
  if(originalFocus?.isConnected)originalFocus.focus();
 }
 function authRequired(){if(saving)closeAfterSave=true;else close()}
 window.addEventListener('nataiji-import-auth-required',authRequired);
 q('[data-close]').onclick=close;q('[data-done]').onclick=close;
 q('[data-new]').onclick=()=>{setStep(1);void persist();text.focus()};
 wrap.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();close()}
  if(e.key!=='Tab')return;
  const fields=[...wrap.querySelectorAll('button,input,textarea,select')].filter(el=>!el.disabled&&el.getClientRects().length);
  if(e.shiftKey&&document.activeElement===fields[0]){e.preventDefault();fields.at(-1)?.focus()}
  else if(!e.shiftKey&&document.activeElement===fields.at(-1)){e.preventDefault();fields[0]?.focus()}
 });
 async function refreshReceipt(event){
  if(!scope||!store||event&&event.detail!==scope)return;
  try{const value=await store.load(scope);if(!closed){receipt=value.receipt;renderReceipt()}}catch{}
 }
 function renderReceipt(){
  const out=q('[data-receipt]');
  const verified=receipt?.verified||0;
  const offline=navigator.onLine===false||window.__nataijiOfflineActive===true;
  const state=offline&&receipt?.state==='failed'?'pending':receipt?.state;
  out.textContent=receipt?{
   pending:t(`تم حفظ ${receipt.count} تلميذًا على الجهاز. ${receipt.count-verified} تلميذًا بانتظار المزامنة.`,`${receipt.count} élève(s) enregistré(s) sur cet appareil. ${receipt.count-verified} en attente de synchronisation.`),
   failed:t('تعذرت المزامنة، بياناتك محفوظة محليًا.','Échec de la synchronisation. Vos données sont enregistrées sur cet appareil.'),
   synced:t(`تمت مزامنة ${receipt.count} من ${receipt.count} تلميذًا بنجاح.`,`${receipt.count} élève(s) sur ${receipt.count} synchronisé(s).`)
  }[state]||'':'';
  q('[data-footer]').hidden=save.hidden&&!receipt;
  q('[data-new]').hidden=q('[data-done]').hidden=!(receipt&&model.step===3);
 }
 window.addEventListener('nataiji-import-state',refreshReceipt);
 window.addEventListener('online',renderReceipt);window.addEventListener('offline',renderReceipt);
 const selected=()=>model.rows.filter(row=>row.selected);
 function updateSelection(){
  const count=selected().length;
  const valid=model.rows.length>0&&model.rows.length<=800;
  save.hidden=model.step===3||!valid;
  save.disabled=busy||saving||!hydrated||!count||!valid;
  renderReceipt();
  save.textContent=t(`حفظ التلاميذ في القسم (${count})`,`Enregistrer les élèves dans la classe (${count})`);
 }
 function setStep(number){
  model.step=number;
  for(const el of wrap.querySelectorAll('[data-step]')){
   const active=Number(el.dataset.step)===number;
   if(active)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
   el.classList.toggle('is-current',active);
  }
  q('[data-upload]').hidden=number!==1;
  q('.nti-intro').hidden=number!==1;
  q('[data-source-field]').hidden=number!==1;
  q('[data-review-tools]').hidden=number===3||!model.rows.length;
  q('[data-back]').hidden=number!==2;
  list.hidden=number===3||!model.rows.length;
  renderReceipt();updateSelection();
 }
 const matchKey=value=>String(value??'').normalize('NFKC').replace(/[\u064b-\u065f\u0670ـ]/g,'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
 // Local usage varies across families. Suggest spellings only for recognized
 // names and keep the source and both manually edited fields separately.
 const entries=[
  ['محمد','Mohamed','Mohammed','Muhammad'],['أحمد','Ahmed','Ahmad'],['محمود','Mahmoud'],
  ['محمد الأمين','Mohamed Lemine','Mohamed El Amine'],['الأمين','Lemine','El Amine'],
  ['عبد الله','Abdallahi','Abdallah'],['عبد الرحمن','Abderrahmane','Abderrahman'],
  ['عبد القادر','Abdel Kader','Abdelkader'],['عبد الودود','Abdel Wedoud','Abdelwedoud'],['عبد الفتاح','Abdel Fattah','Abdelfettah'],['عبد العزيز','Abdel Aziz','Abdelaziz'],
  ['محمدن','Mohameden'],['أحمدو','Ahmedou'],['بابه','Baba'],['الشيخ','Cheikh','Echeikh'],
  ['الشيخاني','Cheikhani'],['سيدي','Sidi'],['سالم','Salem'],['علي','Ali'],['الحسن','El Hassen','Hassen'],
  ['الحسين','El Houssein','Houssein'],['المختار','El Mokhtar','Mokhtar','El Moctar','Moctar','Moktar'],['المصطفى','El Moustapha','Moustapha'],
  ['الطالب','Taleb'],['يحيى','Yahya','Yahia'],['إبراهيم','Ibrahim'],['يسلم','Yeslem','Yesslem'],
  ['بوه','Bouh'],['الغزواني','El Ghazouani','Ghazouani'],['اجاي','Djay','Jayi'],['اطول عمرو','Etoul Oumrou'],['الولي','El Wely','El Weli'],
  ['فاطمة','Fatimetou','Fatima'],['خديجة','Khadijetou','Khadija'],['عائشة','Aïcha','Aicha'],
  ['مريم','Mariem','Mariam','Meriem'],['آمنة','Amnetou'],['أمينة','Amina'],['زينب','Zeinebou','Zeinab'],
  ['معلومة','Maâlouma','Malouma'],['منت','Mint'],['بنت','Mint'],['ولد','Ould']
 ];
 const nameKey=name=>matchKey(name).replace(/[أإآٱ]/g,'ا').replace(/\s+/g,' ');
 const arToLatin=new Map(),latinToAr=new Map();
 for(const [ar,...latin] of entries){
  arToLatin.set(nameKey(ar),latin[0]);
  for(const variant of latin)if(!latinToAr.has(nameKey(variant)))latinToAr.set(nameKey(variant),ar);
 }
 function propose(value){
  const raw=String(value||'').trim(),arabic=/\p{Script=Arabic}/u.test(raw);
  const fallback={ar:arabic?raw:'',fr:arabic?'':raw,suggested:true};
  if(arabic&&/\p{Script=Latin}/u.test(raw))return fallback;
  const dictionary=arabic?arToLatin:latinToAr;
  // Search with punctuation removed, while retaining the original input verbatim.
  const parts=raw.replace(/[,،\p{Pd}]/gu,' ').trim().split(/\s+/);const pieces=[];
  for(let i=0;i<parts.length;){
   let match='',length=0;
   for(let n=Math.min(3,parts.length-i);n>=1;n--){
    const name=parts.slice(i,i+n).join(' '),key=nameKey(name);
    const candidate=dictionary.get(key)||dictionary.get(key.replace(/^عبد(?!\s)(.+)$/u,'عبد $1'));
    if(candidate){match=candidate;length=n;break}
   }
   if(!match)return fallback;
   pieces.push(match);i+=length;
  }
  return {ar:arabic?raw:pieces.join(' '),fr:arabic?pieces.join(' '):raw,suggested:true};
 }
 function sourceLine(line){return String(line||'').trim().replace(/\s+/g,' ')}
 function createRow(source,info){
  const names=propose(source),birth=String(info.birthDate||'');
  const validBirth=/^\d{4}-\d{2}-\d{2}$/.test(birth)&&!Number.isNaN(Date.parse(birth))&&new Date(birth).toISOString().slice(0,10)===birth;
  return {id:crypto.randomUUID(),source,...names,ar:info.ar||names.ar,fr:info.fr||names.fr,
   arManual:!!info.ar,frManual:!!info.fr,selected:true,uncertain:!!info.uncertain||!!birth&&!validBirth,
   nns:String(info.nns||'').slice(0,80),sex:/^(male|m|gar[cç]on|ذكر)$/i.test(info.sex)?'male':/^(female|f|fille|أنثى)$/i.test(info.sex)?'female':'',
   birth:validBirth?birth:'',
   phone:String(info.phone||'').slice(0,30),consent:false};
 }
 function mergeRows(sources,materials=[]){
  const bucket=items=>{
   const byName=new Map();
   for(const item of items){
    const name=sourceLine(item.source||item.text);
    if(!byName.has(name))byName.set(name,[]);
    byName.get(name).push(item);
   }
   return byName;
  };
  const old=bucket(model.rows),info=bucket(materials);
  return sources.map(source=>{
   const metadata=info.get(source)?.shift()||{};
   return old.get(source)?.shift()||createRow(source,metadata);
  });
 }
 function proposeCalls(){
  return nextCall?nextCall():reserveImportCallNumbers();
 }
 function renderRows(){
  const search=matchKey(q('[data-search]').value),allocate=proposeCalls();
  list.innerHTML=model.rows.map(row=>{
   row.call=row.selected?allocate():'—';
   if(search&&!matchKey([row.source,row.ar,row.fr,row.nns,row.call].join(' ')).includes(search))return '';
   const open=edits.has(row.id),needsReview=row.uncertain||!row.ar||!row.fr||!row.arManual&&!row.frManual||!!row.phone&&!row.consent;
   return `<article data-row data-id="${row.id}">
    <div class="nti-row-summary">
     <label><input type="checkbox" data-field="selected" ${row.selected?'checked':''} aria-label="${esc(row.source)}"></label>
     <b class="nti-call" aria-label="${t('رقم النداء','Numéro d’appel')}">${row.call}</b>
     <div class="nti-row-names"><strong dir="auto">${esc(row.ar||row.source)}</strong><span dir="auto">${esc(row.fr||'—')}</span>${needsReview?`<small data-hint>${t('يحتاج مراجعة','À vérifier')}</small>`:''}</div>
     <button type="button" data-edit aria-expanded="${open}">${open?t('تم','Terminé'):t('تعديل','Modifier')}</button>
    </div>
    ${open?`<div class="nti-row-edit">
     <small dir="auto">${t('الاسم الأصلي','Nom original')} · ${esc(row.source)}</small>
     <label>${t('الاسم بالعربية','Nom en arabe')}<input data-ar data-field="ar" maxlength="160" dir="rtl" value="${esc(row.ar)}"></label>
     <label>${t('الاسم بالفرنسية','Nom en français')}<input data-fr data-field="fr" maxlength="160" dir="ltr" value="${esc(row.fr)}"></label>
     <label>${t('الرقم المدرسي','NNS')}<input data-nns data-field="nns" maxlength="80" dir="ltr" value="${esc(row.nns)}"></label>
     <label>${t('الجنس','Sexe')}<select data-sex data-field="sex"><option value="">—</option><option value="male" ${row.sex==='male'?'selected':''}>${t('ذكر','Garçon')}</option><option value="female" ${row.sex==='female'?'selected':''}>${t('أنثى','Fille')}</option></select></label>
     <label>${t('تاريخ الميلاد','Date de naissance')}<input data-birth data-field="birth" type="date" value="${esc(row.birth)}"></label>
     <label>${t('واتساب ولي الأمر','WhatsApp du parent')}<input data-phone data-field="phone" type="tel" maxlength="30" dir="ltr" value="${esc(row.phone)}"></label>
     <label class="nti-consent"><input data-consent data-field="consent" type="checkbox" ${row.consent?'checked':''}> ${t('أؤكد موافقة ولي الأمر على مراسلات واتساب.','Je confirme l’accord du parent pour les messages WhatsApp.')}</label>
     <small>${t('يمكن حفظ التلميذ دون تفعيل واتساب.','L’élève peut être enregistré sans activer WhatsApp.')}</small>
    </div>`:''}
   </article>`;
  }).join('');
  updateSelection();
 }
 function showReview(rows){
  model.rows=rows;setStep(2);renderRows();setStatus('');
  void persist().then(()=>{
   if(!closed&&model.rows===rows&&model.step===2)setStatus(t(`تم استخراج ${rows.length} تلميذًا.`,`${rows.length} élève(s) extrait(s).`));
  }).catch(()=>{});

 }
 function syncTypedRows(){
  const names=parse(text.value);
  model.text=text.value;
  model.rows=mergeRows(names,model.materials);
  setStep(1);renderRows();
  setStatus(names.length>800?t('أدخل من 1 إلى 800 اسم.','Saisissez de 1 à 800 noms.'):names.length?t(`عدد الأسماء: ${names.length}`,`Nombre de noms : ${names.length}`):'');
  void persist();
 }
 q('[data-back]').onclick=()=>{setStep(1);void persist();text.focus()};
 q('[data-search]').oninput=renderRows;
 for(const [selector,checked] of [['[data-select-all]',true],['[data-select-none]',false]])q(selector).onclick=()=>{
  for(const row of model.rows)row.selected=checked;
  renderRows();void persist();
 };
 list.addEventListener('click',event=>{
  if(saving||!event.target.closest('[data-edit]'))return;
  const id=event.target.closest('[data-row]').dataset.id;
  if(edits.has(id))edits.delete(id);else edits.add(id);
  renderRows();
  list.querySelector(`[data-id="${id}"] ${edits.has(id)?'[data-ar]':'[data-edit]'}`)?.focus();
 });
 list.addEventListener('input',event=>{
  if(saving)return;
  const field=event.target.dataset.field,id=event.target.closest('[data-row]')?.dataset.id,row=model.rows.find(row=>row.id===id);
  if(!field||!row)return;
  row[field]=event.target.type==='checkbox'?event.target.checked:event.target.value;
  if(field==='ar'||field==='fr'){row[field+'Manual']=true;row.uncertain=false}
  if(field==='phone'){row.consent=false;event.target.closest('[data-row]').querySelector('[data-consent]').checked=false}
  updateSelection();void persist();
 });
 text.oninput=syncTypedRows;
 q('[data-close]').focus();
 setStep(1);lock();

 let photoRotation=0;
 const rotateButton=document.createElement('button');rotateButton.type='button';rotateButton.textContent=t('تدوير الصورة 90°','Tourner la photo de 90°');q('[data-read-smart]').after(rotateButton);
 rotateButton.onclick=()=>{if(!pendingFile||busy)return;photoRotation=(photoRotation+90)%360;rotateButton.textContent=t('تدوير الصورة','Tourner la photo')+' '+photoRotation+'°';};
 async function processFile(file){
  if(!file||busy||closed)return;
  busy=true;lock();
  pendingFile=null;q('[data-reading-choice]').hidden=true;
  try{
   setStatus(t('جارٍ استخراج الأسماء…','Extraction des noms en cours…'));
   const result=await extract(file,message=>setStatus(message),()=>closed,'both',true,photoRotation);
   if(closed)return;
   const materials=(result.students||[]).map(row=>({...row,uncertain:row.uncertain||result.confidence<65}));
   const names=materials.length?materials.map(row=>sourceLine(row.text||row.ar||row.fr)):parse(result.text);
   if(names.some(name=>!name))throw Error(t('توجد صفوف بلا اسم في نتيجة القراءة؛ أعد استخراج الوثيقة.','Des lignes sans nom ont été détectées ; relancez la lecture.'));
   materials.forEach((row,i)=>{row.text=names[i]});
   if(!names.length||names.length>800)throw Error(t('لم أجد قائمة من 1 إلى 800 اسم.','Aucune liste valide de 1 à 800 noms.'));
   model.text=text.value=result.text;model.materials=materials;
   showReview(mergeRows(names,materials));
   if(materials.length&&model.rows.length!==materials.length)throw Error('import_count_mismatch');
  }catch(error){if(!closed)setStatus(t('تعذر استخراج الأسماء. ','Extraction impossible. ')+error.message)}
  finally{busy=false;lock()}
 }
 async function read(event){
  const input=event.target,file=input.files?.[0];if(!file||busy||closed)return;
  const generation=++choiceGeneration;photoRotation=0;rotateButton.hidden=file.type==='application/pdf'||/\.pdf$/i.test(file.name);rotateButton.textContent=t('تدوير الصورة 90°','Tourner la photo de 90°');
  q('[data-reading-choice]').hidden=true;pendingFile=null;
  q(input.hasAttribute('data-camera')?'[data-camera-feedback]':'[data-file-feedback]').textContent=file.name;
  input.value='';
  setStatus(t('جارٍ تجهيز خيارات القراءة…','Préparation des options de lecture…'));
  try{
   const response=await fetch('/api/student-document/status',{signal:AbortSignal.timeout(8000)});
   const info=response.ok?await response.json():{};
   if(generation!==choiceGeneration||closed)return;
   if(info.provider!=='Gemini'||!info.available)throw Error('unavailable');
   pendingFile=file;
   q('[data-smart-disclosure]').textContent=t('بالضغط على استخراج، توافق على إرسال بيانات الصورة إلى Gemini. راجع الأرقام وأكد موافقة ولي الأمر قبل تفعيل واتساب.','En cliquant sur Extraire, vous acceptez l’envoi à Gemini des données de l’image. Vérifiez les numéros et confirmez l’accord du parent avant d’activer WhatsApp.');
   q('[data-reading-choice]').hidden=false;
   setStatus(t('اضغط استخراج الأسماء لبدء القراءة.','Appuyez sur Extraire pour analyser le document.'));
   q('[data-read-smart]').focus();
  }catch{if(generation===choiceGeneration&&!closed)setStatus(t('Gemini غير متاح. يمكنك كتابة الأسماء أو لصقها ثم حفظها.','Gemini est indisponible. Saisissez ou collez les noms pour les enregistrer.'))}
 }
 q('[data-read-smart]').onclick=()=>{if(pendingFile)void processFile(pendingFile)};
 q('[data-file]').onchange=read;q('[data-camera]').onchange=read;

 save.onclick=async()=>{
  if(busy||saving||!hydrated||model.step===3||model.rows.length>800)return;
  const reviewRows=selected();
  if(!reviewRows.length)return;
  const rows=[];
  for(const row of reviewRows){
   const phone=row.phone.trim().replace(/[٠-٩۰-۹]/g,digit=>String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)%10)).replace(/[\s().-]/g,'').replace(/^\+|^00/,'');
   if(row.consent&&!/^(?:222)?\d{8}$/.test(phone)){
    edits.add(row.id);renderRows();
    list.querySelector(`[data-id="${row.id}"] [data-phone]`)?.focus();
    setStatus(t('صحح رقم واتساب أو ألغِ الموافقة لحفظ التلميذ دون المراسلة.','Corrigez le numéro WhatsApp ou décochez l’accord pour enregistrer l’élève sans messagerie.'));
    return;
   }
   rows.push({id:row.id,name:row.ar.trim()||row.fr.trim()||row.source,nameFr:row.fr.trim(),sourceName:row.source,
    nns:row.nns.trim(),sex:row.sex,birthDate:row.birth,phone:row.consent?phone:'',guardianConsent:row.consent});
  }
  const remaining=model.rows.filter(row=>!row.selected);
  const remainder={batchId:crypto.randomUUID(),text:remaining.map(row=>row.source).join('\n'),rows:remaining,materials:[],step:remaining.length?2:3};
  saving=true;lock();
  try{
   await write.catch(()=>{});
   const saved=await onSave(rows,{batchId:model.batchId,remainder});
   receipt=saved;model=remainder;text.value=model.text;edits.clear();
   setStatus('');setStep(remainder.step);renderRows();
   void refreshReceipt();
  }catch(error){setStatus(error?.code==='import_storage_failed'?storageError():error.message||storageError())}
  finally{saving=false;if(closeAfterSave)close();else lock()}
 };
 async function start(){
  try{
   if(scope&&store){
    const existing=await store.load(scope);
    if(closed)return;
    if(existing.draft)model=existing.draft;
    receipt=existing.receipt;
   }
   hydrated=true;text.value=model.text;setStep(model.step);
   if(initialRows?.length){
    // Append to a restored review instead of discarding earlier corrections.
    const sourceText=initialRows.map(row=>row.text).join('\n');
    const existingNames=model.step===1?parse(model.text):model.rows.map(row=>row.source);
    if(existingNames.length+initialRows.length>800){setStatus(t('تجاوزت المسودة 800 تلميذ.','Le brouillon dépasse 800 élèves.'));return}
    const sourceRows=mergeRows(existingNames,model.materials);
    model.text=text.value=[model.text,sourceText].filter(Boolean).join('\n');
    model.materials=[...model.materials,...initialRows];
    showReview([...sourceRows,...initialRows.map(row=>createRow(row.text,row))]);
   }else if(model.step===1){if(model.rows.length)renderRows();else if(model.text)syncTypedRows()}else if(model.step===2){renderRows();setStatus(t(`تم استخراج ${model.rows.length} تلميذًا.`,`${model.rows.length} élève(s) extrait(s).`))}
  }catch{setStatus(storageError())}finally{lock()}
 }
 void start();
}};
function parseCsv(value){
 const source=String(value).replace(/^\uFEFF/,'');
 const separator=source.split(/\r?\n|\r/,1)[0].includes(';')?';':',';
 const records=[];let fields=[],field='',quoted=false;
 for(let i=0;i<source.length;i++){
  const char=source[i];
  if(char==='"'&&(quoted||!field.trim())){
   if(quoted&&source[i+1]==='"'){field+='"';i++}else quoted=!quoted;
  }else if(!quoted&&(char===separator||char==='\n'||char==='\r')){
   fields.push(field.trim());field='';
   if(char!==separator){if(char==='\r'&&source[i+1]==='\n')i++;if(fields.some(Boolean))records.push(fields);fields=[]}
  }else field+=char;
 }
 if(quoted)throw Error('CSV غير صالح / CSV invalide');
 fields.push(field.trim());if(fields.some(Boolean))records.push(fields);
 if(/NNS|الرقم|matricule/i.test(records[0]?.[0]||''))records.shift();
 if(records.some(row=>!row[1]||row[1].length>160))throw Error('راجع عمود الاسم في ملف CSV / Vérifiez la colonne des noms');
 return records.map(([nns,text,sex,birthDate,fr])=>({text,nns,sex,birthDate,fr}));
}
})();
