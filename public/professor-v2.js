(()=>{
'use strict';
const q=(s,r=document)=>r.querySelector(s),qa=(s,r=document)=>[...r.querySelectorAll(s)];
const lang=()=>localStorage.getItem('nataiji-lang')||'ar',fr=()=>lang()==='fr';
const tr=(ar,f)=>fr()?f:ar;
function syncProfessorLanguage(){const l=lang();document.documentElement.lang=l;document.documentElement.dir=l==='fr'?'ltr':'rtl';document.documentElement.classList.toggle('lang-fr',l==='fr');document.documentElement.classList.toggle('lang-ar',l!=='fr')}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>globalThis.crypto?.randomUUID?.()||('p-'+Date.now().toString(36)+Math.random().toString(36).slice(2));
let profile={schoolName:'',year:'',classes:[],assignments:[],marks:{}},links={},professorUser=null,currentView='home',academicCatalog={version:'',levels:[]};
let homeClassId='';
let gradeSaveTimer=null,gradeEditRevision=0,gradeSavedRevision=0,gradeSaveInFlight=null;
let professorInstallPrompt=null;
window.addEventListener('beforeinstallprompt',e=>{try{e.preventDefault();professorInstallPrompt=e}catch{}});
window.addEventListener('appinstalled',()=>{professorInstallPrompt=null});
function professorRunsAsInstalledApp(){
 try{
  if(window.Capacitor?.isNativePlatform?.())return true;
  if(window.Capacitor?.getPlatform?.()&&window.Capacitor.getPlatform()!=='web')return true
 }catch{}
 if(window.matchMedia?.('(display-mode: standalone)')?.matches||navigator.standalone===true)return true;
 return /;\s*wv\)|\bwv\b/i.test(String(navigator.userAgent||''))&&/Android/i.test(String(navigator.userAgent||''))
}
function professorIsWebsite(){return !professorRunsAsInstalledApp()}


function hideLegacy(){
 document.documentElement.classList.add('nataiji-professor-mode');
 q('.app-shell')?.style.setProperty('display','none');
 q('.bottom-nav')?.style.setProperty('display','none');
}
function showLegacy(){
 document.documentElement.classList.remove('nataiji-professor-mode');
 q('.app-shell')?.style.removeProperty('display');q('.bottom-nav')?.style.removeProperty('display');q('#nataijiProfessorRoot')?.remove()
}
function root(){let el=q('#nataijiProfessorRoot');if(!el){el=document.createElement('main');el.id='nataijiProfessorRoot';el.className='professor-app professor-v2';document.body.appendChild(el)}return el}
function normalize(p){const x=p&&typeof p==='object'?structuredClone(p):{};x.schoolName=String(x.schoolName||'');x.schoolNameFr=String(x.schoolNameFr||'');x.region=String(x.region||'');x.regionFr=String(x.regionFr||'');x.inspection=String(x.inspection||'');x.inspectionFr=String(x.inspectionFr||'');for(const key of ['wilaya','wilayaFr','district','districtFr'])x[key]=String(x[key]||'');x.onboardingComplete=x.onboardingComplete===true;x.schoolNns=String(x.schoolNns||'');x.year=String(x.year||'');x.classes=Array.isArray(x.classes)?x.classes:[];x.assignments=Array.isArray(x.assignments)?x.assignments:[];x.marks=x.marks&&typeof x.marks==='object'?x.marks:{};return x}

const PROF_SUBJECT_FR={
 'التربية الإسلامية':'Éducation islamique','اللغة العربية':'Langue arabe','العربية':'Langue arabe','الرياضيات':'Mathématiques',
 'اللغة الفرنسية':'Français','الفرنسية':'Français','اللغة الإنجليزية':'Anglais','الإنجليزية':'Anglais',
 'الفيزياء':'Physique','العلوم الفيزيائية':'Sciences physiques','الكيمياء':'Chimie','العلوم الطبيعية':'Sciences naturelles','علوم الحياة والأرض':'Sciences de la vie et de la Terre',
 'التاريخ والجغرافيا':'Histoire et géographie','التاريخ':'Histoire','الجغرافيا':'Géographie','التربية المدنية':'Éducation civique',
 'الفلسفة':'Philosophie','الفكر الإسلامي':'Pensée islamique','التشريع والتفسير':'Législation et exégèse','الإعلام الآلي':'Informatique','المعلوماتية':'Informatique','التربية البدنية':'Éducation physique',
 'الرياضة':'Éducation physique','الرسم':'Arts plastiques'
};
const PROF_NAME_FR={'محمد':'Mohamed','أحمد':'Ahmed','احمد':'Ahmed','محمود':'Mahmoud','عبد الله':'Abdallahi','عبدالله':'Abdallahi','عبد الرحمن':'Abderrahmane','فاطمة':'Fatimetou','خديجة':'Khadijetou','عائشة':'Aïcha','مريم':'Mariam','سارة':'Sara','ياسين':'Yacine','إبراهيم':'Ibrahim','ابراهيم':'Ibrahim','علي':'Ali','سالم':'Salem','أمينة':'Amina','خالد':'Khaled'};
const PROF_PLACE_FR={'الحوض الشرقي':'Hodh Ech Chargui','الحوض الغربي':'Hodh El Gharbi','العصابة':'Assaba','كوركول':'Gorgol','براكنة':'Brakna','البراكنة':'Brakna','لبراكنة':'Brakna','اترارزة':'Trarza','الترارزة':'Trarza','آدرار':'Adrar','داخلت نواذيبو':'Dakhlet Nouadhibou','تكانت':'Tagant','كيديماغا':'Guidimakha','تيرس زمور':'Tiris Zemmour','إنشيري':'Inchiri','انشيري':'Inchiri','نواكشوط الشمالية':'Nouakchott Nord','نواكشوط الغربية':'Nouakchott Ouest','نواكشوط الجنوبية':'Nouakchott Sud','نواكشوط':'Nouakchott','نواذيبو':'Nouadhibou','كرمسين':'Keur Macène','مال':'Mâl','بوتلميت':'Boutilimit','روصو':'Rosso','ألاك':'Aleg','كيهيدي':'Kaédi','كيفة':'Kiffa','النعمة':'Néma','لعيون':'Aioun','أطار':'Atar','ازويرات':'Zouerate','سيلبابي':'Sélibabi','تجكجة':'Tidjikja','بوكي':'Boghé'};
function profTranslit(v){
 const raw=String(v||'').trim();if(!raw)return'';if(PROF_PLACE_FR[raw])return PROF_PLACE_FR[raw];if(PROF_NAME_FR[raw])return PROF_NAME_FR[raw];
 const s=raw.replace(/^ب?ولاية\s+/,'').replace(/^مقاطعة\s+/,'').replace(/[ًٌٍَُِّْـ]/g,'');if(PROF_PLACE_FR[s])return PROF_PLACE_FR[s];
 const m={'ا':'a','أ':'a','إ':'i','آ':'a','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh','د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'ch','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'','غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','ة':'a','و':'ou','ؤ':'ou','ي':'i','ى':'a','ئ':'i','ء':'',' ':' ','-':'-'};
 let out='';for(const ch of s)out+=m[ch]??ch;return out.replace(/\s+/g,' ').trim().replace(/(^|\s)([a-zà-ÿ])/g,(x,a,b)=>a+b.toUpperCase())
}
function profNameFr(v){const raw=String(v||'').trim();if(!raw)return'';return raw.split(/\s+/).map(x=>PROF_NAME_FR[x]||profTranslit(x)).join(' ')}
const PROF_NAME_AR=Object.fromEntries(Object.entries(PROF_NAME_FR).map(([ar,latin])=>[String(latin).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''),ar]));
function profLatinNorm(v){return String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
function profLatinWordAr(v){
 let x=profLatinNorm(v);if(!x)return'';if(PROF_NAME_AR[x])return PROF_NAME_AR[x];
 x=x.replace(/ch/g,'ش').replace(/kh/g,'خ').replace(/gh/g,'غ').replace(/ou/g,'و').replace(/th/g,'ث').replace(/ph/g,'ف').replace(/dj/g,'ج').replace(/sh/g,'ش');
 const map={a:'ا',b:'ب',c:'ك',d:'د',e:'',f:'ف',g:'غ',h:'ه',i:'ي',j:'ج',k:'ك',l:'ل',m:'م',n:'ن',o:'و',p:'ب',q:'ق',r:'ر',s:'س',t:'ت',u:'و',v:'ف',w:'و',x:'كس',y:'ي',z:'ز'};
 let out='';for(const ch of x)out+=map[ch]??ch;return out
}
function profNameAr(v){
 const raw=String(v||'').trim();if(!raw)return'';if(/[\u0600-\u06ff]/u.test(raw))return raw;
 try{const converted=window.nataijiFrToAr?.(raw);if(converted&&/[\u0600-\u06ff]/u.test(converted))return converted}catch{}
 return raw.split(/\s+/).map(profLatinWordAr).join(' ').replace(/\s+/g,' ').trim()
}
function profName(v){const raw=String(v||'').trim();return fr()?profNameFr(raw):raw}
function profSubjectFr(v){const raw=String(v||'').trim();return PROF_SUBJECT_FR[raw]||profTranslit(raw)}
function profSubject(v){const raw=String(v||'').trim();return fr()?profSubjectFr(raw):raw}
function profClassFr(v){const raw=String(v||'').trim();const map={'السنة الأولى ابتدائية':'1re année primaire','السنة الثانية ابتدائية':'2e année primaire','السنة الثالثة ابتدائية':'3e année primaire','السنة الرابعة ابتدائية':'4e année primaire','السنة الخامسة ابتدائية':'5e année primaire','السنة السادسة ابتدائية':'6e année primaire'};return map[raw]||(/^[0-9A-Z-]+$/i.test(raw)?raw:profTranslit(raw))}
function profClass(v){const raw=String(v||'').trim();return fr()?profClassFr(raw):raw}
const PROF_SCHOOL_NUMBERS={'واحد':1,'واحدة':1,'اثنان':2,'اثنين':2,'اثنتان':2,'اثنتين':2,'ثلاثة':3,'ثلاث':3,'أربعة':4,'اربعة':4,'أربع':4,'خمسة':5,'خمس':5,'ستة':6,'ست':6,'سبعة':7,'سبع':7,'ثمانية':8,'ثمان':8,'تسعة':9,'تسع':9,'عشرة':10,'عشر':10};
function profSchoolSuffixFr(v){
 const raw=String(v||'').trim(),match=raw.match(/^(?:رقم|عدد|نمرة|نمبر|numéro|n[°ºo.]?)\s*(.*)$/iu);
 if(!match)return profTranslit(raw);
 const value=String(match[1]||'').trim().replace(/[٠-٩۰-۹]/g,ch=>{const ar='٠١٢٣٤٥٦٧٨٩'.indexOf(ch);return String(ar>=0?ar:'۰۱۲۳۴۵۶۷۸۹'.indexOf(ch))});
 const normalized=value.replace(/[ًٌٍَُِّْـ]/g,''),number=/^\d+$/.test(normalized)?normalized:PROF_SCHOOL_NUMBERS[normalized];
 return number!=null?'n° '+number:'n° '+profTranslit(value)
}
function profSchoolFrAuto(v){
 const raw=String(v||'').trim();if(!raw)return'';
 const rules=[
  [/^(?:الإعدادية|الاعدادية|إعدادية|اعدادية)(?=\s|\d|$)/u,'Collège'],
  [/^(?:الثانوية|ثانوية)(?=\s|\d|$)/u,'Lycée'],
  [/^(?:المدرسة|مدرسة)(?=\s|\d|$)/u,'École']
 ];
 for(const [re,prefix] of rules)if(re.test(raw)){const rest=raw.replace(re,'').trim();return prefix+(rest?' '+profSchoolSuffixFr(rest):'')}
 return profTranslit(raw)
}
function profSchool(){return fr()?(profile.schoolNameFr||profSchoolFrAuto(profile.schoolName)):profile.schoolName}
function profRegion(){return fr()?(profile.regionFr||PROF_PLACE_FR[profile.region]||profTranslit(profile.region)):profile.region}
function profInspection(){return fr()?(profile.inspectionFr||profTranslit(profile.inspection)):profile.inspection}
function profNamePair(v){const raw=String(v||'').trim(),hasArabic=/[\u0600-\u06ff]/u.test(raw);return{ar:hasArabic?raw:'',fr:hasArabic?profNameFr(raw):raw}}
function profStudentName(student){const ar=String(student?.name||'').trim(),manual=String(student?.nameFr||'').trim();return fr()?(manual||profNameFr(ar)):(ar||profNameAr(manual))}
function profStudentNamePair(student){
 const rawAr=String(student?.name||'').trim(),manual=String(student?.nameFr||'').trim();
 if(student?.sourceName)return {ar:rawAr,fr:manual};
 const ar=rawAr||profNameAr(manual);
 return {ar,fr:manual||profNameFr(ar)};
}
function profClassPair(v){const raw=String(v||'').trim();return{ar:raw,fr:profClassFr(raw)}}
function profSchoolPair(){const ar=String(profile.schoolName||'').trim(),frName=String(profile.schoolNameFr||'').trim()||profSchoolFrAuto(ar);return{ar,fr:frName}}
function profRegionPair(){const ar=String(profile.region||'').trim(),frName=String(profile.regionFr||'').trim()||PROF_PLACE_FR[ar]||profTranslit(ar);return{ar,fr:frName}}
function profInspectionPair(){const ar=String(profile.inspection||'').trim(),frName=String(profile.inspectionFr||'').trim()||profTranslit(ar);return{ar,fr:frName}}
function profSubjectPair(subject,subjectKey='',levelCode='',branchCode=''){const spec=catalogSubject(levelCode,subjectKey||subject,branchCode),raw=String(subject||'').trim();return{ar:String(spec?.ar||raw),fr:String(spec?.fr||profSubjectFr(raw)),abbr:String(spec?.abbr||'')}}

function catalogLevel(code){return (academicCatalog.levels||[]).find(x=>x.code===String(code||'').toUpperCase())||null}
function inferredLevelCode(name){const m=String(name||'').toUpperCase().replace(/\s+/g,'').match(/^([123567])AS/);return m?m[1]+'AS':''}
function classLevel(cls){return catalogLevel(cls?.levelCode||inferredLevelCode(cls?.name))}
function normalizedBranchCode(value){const code=String(value||'').trim().toUpperCase(),aliases={M:'C',SN:'D',LM:'A',LO:'O'};return aliases[code]||code}
function catalogBranch(levelCode,branchCode=''){const level=catalogLevel(levelCode),code=normalizedBranchCode(branchCode);return (level?.branches||[]).find(b=>String(b.code||'').toUpperCase()===code)||null}
function catalogSubjects(levelCode,branchCode=''){const level=catalogLevel(levelCode);if(!level)return[];const branch=catalogBranch(levelCode,branchCode);return branch?.subjects?.length?branch.subjects:(level.subjects||[])}
function normalizedSubjectKey(value){
 const raw=String(value||'').trim().toLowerCase();if(!raw)return'';
 for(const level of academicCatalog.levels||[]){
  const all=[...(level.subjects||[]),...(level.branches||[]).flatMap(b=>b.subjects||[])];
  for(const s of all)if(raw===String(s.key||'').toLowerCase()||raw===String(s.ar||'').toLowerCase()||raw===String(s.fr||'').toLowerCase())return s.key
 }
 return''
}
function catalogSubject(levelCode,keyOrName,branchCode=''){const key=normalizedSubjectKey(keyOrName)||String(keyOrName||'');return catalogSubjects(levelCode,branchCode).find(s=>s.key===key)||null}
function levelLabel(cls){const l=classLevel(cls),b=catalogBranch(cls?.levelCode||inferredLevelCode(cls?.name),cls?.branchCode);if(!l)return'';const base=fr()?l.fr:l.ar;return b?base+' · '+(fr()?b.fr:b.ar):base}
function classById(id){return profile.classes.find(c=>String(c.id)===String(id))}
function displayClasses(){return [...(profile.classes||[])].sort((a,b)=>String(a?.name||'').localeCompare(String(b?.name||''),fr()?'fr':'ar',{numeric:true,sensitivity:'base'}))}
function assignmentsForClass(id){
 const cls=classById(id),order=new Map(catalogSubjects(cls?.levelCode||inferredLevelCode(cls?.name),cls?.branchCode).map((s,i)=>[String(s.key),i]));
 return profile.assignments.filter(a=>!a.archived&&String(a.classId)===String(id)).sort((a,b)=>{
  const ak=normalizedSubjectKey(a.subjectKey||a.subject),bk=normalizedSubjectKey(b.subjectKey||b.subject),ai=order.has(ak)?order.get(ak):999,bi=order.has(bk)?order.get(bk):999;
  return ai-bi||profSubject(a.subject).localeCompare(profSubject(b.subject),fr()?'fr':'ar',{sensitivity:'base'})
 })
}
function classManagementMode(cls){
 return cls?.sharedClassId||linkFor(cls?.id)?'collective':cls?.managementMode==='individual'?'individual':'own';
}
function modeLabel(mode){
 return mode==='collective'?tr('قسم جماعي','Classe collective'):mode==='individual'?tr('جميع المواد — فردي','Toutes les matières (individuel)'):tr('موادي فقط','Mes matières uniquement');
}
function modeOptions(){
 return ['own','individual','collective'].map(mode=>`<option value="${mode}">${modeLabel(mode)}</option>`).join('');
}
function gradeClassOption(cls,selected){
 const label=classDisplayName(cls)+' · '+modeLabel(classManagementMode(cls));
 return `<option value="${esc(cls.id)}" ${selected?'selected':''}>${esc(label)}</option>`;
}
function classDisplayName(cls){
 const name=profClass(cls?.name||''),code=String(cls?.levelCode||'').trim(),branch=String(cls?.branchCode||'').trim(),norm=v=>String(v||'').toLowerCase().replace(/[\s._-]+/g,'');
 let out=code&&name&&!norm(name).includes(norm(code))?name+' · '+code:name||code;
 if(branch&&out&&!norm(out).includes(norm(branch)))out+=' · '+branch;
 return out||branch
}
function subjectStatsForTerm(a,term){
 const students=classById(a.classId)?.students||[],marks=marksFor(a.id),values=[];
 for(const student of students){const value=termResult(marks[student.id]||{},term);if(value!=null)values.push(value)}
 const avg=values.length?values.reduce((x,y)=>x+y,0)/values.length:null;
 return{students:students.length,done:values.length,avg,percent:students.length?Math.round(values.length/students.length*100):0}
}
function latestClassTerm(classId){
 const assignments=assignmentsForClass(classId),students=classById(classId)?.students||[];
 for(let term=3;term>=1;term--)for(const a of assignments){const marks=marksFor(a.id);if(students.some(student=>termResult(marks[student.id]||{},term)!=null))return term}
 return 1
}
function homeMetrics(classId){
 const cls=classById(classId),assignments=assignmentsForClass(classId),students=cls?.students||[],term=latestClassTerm(classId);
 const subjectStats=assignments.map(a=>({assignment:a,...subjectStatsForTerm(a,term)}));
 const totalSlots=assignments.length*students.length,completedSlots=subjectStats.reduce((n,x)=>n+x.done,0),completion=totalSlots?Math.round(completedSlots/totalSlots*100):0;
 const studentAverages=[];
 for(const student of students){let weighted=0,coefTotal=0;for(const a of assignments){const value=termResult(marksFor(a.id)[student.id]||{},term);if(value==null)continue;const coef=coefficientOf(a);weighted+=value*coef;coefTotal+=coef}if(coefTotal>0)studentAverages.push(weighted/coefTotal)}
 const average=studentAverages.length?studentAverages.reduce((a,b)=>a+b,0)/studentAverages.length:null,needs=studentAverages.filter(v=>v<10).length;
 return{cls,assignments,students,term,subjectStats,completion,average,needs,completedSlots,totalSlots}
}
function marksFor(id){profile.marks[id]=profile.marks[id]&&typeof profile.marks[id]==='object'?profile.marks[id]:{};return profile.marks[id]}
function linkFor(localId){return links?.[localId]||null}
function coefficientOf(a){const cls=classById(a?.classId),spec=catalogSubject(cls?.levelCode||inferredLevelCode(cls?.name),a?.subjectKey||a?.subject,cls?.branchCode);if(spec?.official&&Number(spec.coefficient)>0)return Number(spec.coefficient);const n=Number(a?.coefficient);return Number.isFinite(n)&&n>0?n:1}
function professorIsAbsent(v){return /^(ABSENT|غائب|غائبة|absent|absente|a)$/i.test(String(v??'').trim())}
function professorAbsentLabel(student){const female=String(student?.sex||'').toLowerCase()==='female';return fr()?(female?'Absente':'Absent'):(female?'غائبة':'غائب')}
function professorGradeDisplay(v,student){return professorIsAbsent(v)?professorAbsentLabel(student):String(v??'')}
function professorTermFullyAbsent(m,term){
 const raw=m?.terms?.[String(term)]||m?.terms?.[term]||{},tests=Array.isArray(raw?.tests)?raw.tests:[];
 return professorIsAbsent(tests[0]??'')&&professorIsAbsent(raw?.exam??'')
}
function professorTermAverageDisplay(m,term){
 const avg=termResult(m,term);if(avg==null)return'—';return professorTermFullyAbsent(m,term)?tr('غائب','Absent'):avg.toFixed(2)+'/20'
}
function professorReportTermAverage(test,exam,avg){
 return professorIsAbsent(test)&&professorIsAbsent(exam)?dualReportLabel('غائب','Absent'):resultText(avg)
}
function hideProfessorAbsentees(){return localStorage.getItem('nataiji-professor-hide-absent:'+professorUser?.id)==='1'}
function filterProfessorReport(data){
 return hideProfessorAbsentees()?{...data,students:data.students.filter(row=>!row.absentFromExams)}:data;
}
function localAbsentFromExams(assignments,studentId,term,annual){
 const periods=annual?[1,2,3]:[term];
 return assignments.length>0&&assignments.every(a=>periods.every(t=>professorIsAbsent(termRecord(marksFor(a.id)?.[studentId],t).displayExam)));
}
function professorStudentFullyAbsent(row){
 const results=Array.isArray(row?.subjectResults)?row.subjectResults:[];
 return results.length>0&&results.every(r=>professorIsAbsent(r?.tests?.[0])&&professorIsAbsent(r?.exam))
}
function markNumber(v){if(v===''||v==null)return null;if(professorIsAbsent(v))return 0;const n=Number(v);return Number.isFinite(n)?n:null}
function ensureProfessorTerm(m,term){
 m.terms=m.terms&&typeof m.terms==='object'?m.terms:{};
 const key=String(term),raw=m.terms[key]&&typeof m.terms[key]==='object'?m.terms[key]:{},tests=Array.isArray(raw.tests)?raw.tests:[];
 m.terms[key]={tests:[tests[0]??''],exam:raw.exam??''};return m.terms[key]
}
function termRecord(m,term){
 const raw=m?.terms?.[String(term)]||m?.terms?.[term]||{},tests=Array.isArray(raw?.tests)?raw.tests:[],rawTest=tests[0]??'',rawExam=raw?.exam??'',test=markNumber(rawTest),exam=markNumber(rawExam);
 return{test,tests:[test],exam,displayTest:professorIsAbsent(rawTest)?'ABSENT':test,displayExam:professorIsAbsent(rawExam)?'ABSENT':exam}
}
function termResult(m,term){
 const rec=termRecord(m,term);if(rec.test==null||rec.exam==null)return null;
 return(rec.test+rec.exam)/2
}
function annualSubjectResult(m){
 const records=[1,2,3].map(term=>termRecord(m,term));
 if(records.every(r=>r.test==null&&r.exam==null))return null;
 return records.reduce((sum,r,index)=>sum+(index+1)*((r.test??0)+(r.exam??0))/2,0)/6
}
function latestTermResult(m){for(let term=3;term>=1;term--){const value=termResult(m,term);if(value!=null)return{term,value}}return{term:0,value:null}}
function statsFor(a){const students=classById(a.classId)?.students||[],marks=marksFor(a.id),byTerm={1:[],2:[],3:[]};for(const s of students){const m=marks[s.id]||{};for(let term=1;term<=3;term++){const value=termResult(m,term);if(value!=null)byTerm[term].push(value)}}let term=0;for(let t=3;t>=1;t--)if(byTerm[t].length){term=t;break}const values=term?byTerm[term]:[],avg=values.length?values.reduce((x,y)=>x+y,0)/values.length:null,coefficient=coefficientOf(a);return{students:students.length,done:values.length,avg,term,coefficient,weighted:avg==null?null:avg*coefficient}}
function iconFor(subject){const s=String(subject||'').toLowerCase();if(/math|رياض/.test(s))return'∑';if(/fran|فرنس/.test(s))return'FR';if(/anglais|english|إنج/.test(s))return'EN';if(/phys|فيز/.test(s))return'⚛';if(/chim|كيم/.test(s))return'⚗';if(/arab|عرب/.test(s))return'ع';if(/islam|إسلام/.test(s))return'☾';return'✦'}
let professorToastTimer=null;
function toast(text){
 let t=q('.professor-toast');if(!t){t=document.createElement('div');t.className='professor-toast';t.setAttribute('role','status');t.setAttribute('aria-live','polite')}
 const status=q('#profSyncStatus');if(status)status.insertAdjacentElement('afterend',t);else root().prepend(t);
 if(professorToastTimer)clearTimeout(professorToastTimer);t.textContent=text;t.classList.add('show');professorToastTimer=setTimeout(()=>t.classList.remove('show'),1800)
}
function modal(title,body){
 const previous=document.activeElement,w=document.createElement('div');w.className='professor-modal';
 w.innerHTML=`<div class="professor-modal-card" role="dialog" aria-modal="true" aria-labelledby="profDialogTitle"><header><h2 id="profDialogTitle">${esc(title)}</h2><button type="button" class="professor-x" aria-label="${esc(tr('إغلاق','Fermer'))}">×</button></header><div class="professor-modal-body">${body}</div></div>`;document.body.appendChild(w);
 const close=()=>{w.remove();if(previous?.isConnected)previous.focus()};q('.professor-x',w).onclick=close;w.onclick=e=>{if(e.target===w)close()};
 if(professorUser?.profileType==='director'){
  w.addEventListener('input',()=>{w.dataset.directorDirty='true'});
  w.addEventListener('change',()=>{w.dataset.directorDirty='true'});
 }
 w.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close()}if(e.key==='Tab'){const controls=qa('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled])',w).filter(x=>!x.hidden&&x.getClientRects().length),first=controls[0],last=controls.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}});q('.professor-x',w).focus();return{wrap:w,close}
}
let gradeJournal=null,confirmedProfile=null,profileRevision='',syncError=null,syncRetry=0;
let rosterFlush=null,rosterRetry=null,rosterError=null;
let professorRosterRestoreFailed=false;
function rosterPrefix(userId=professorUser?.id){return 'nataiji-professor-roster-v1:'+userId+':'}
function pendingRoster(userId=professorUser?.id){
 if(!userId)return [];
 const prefix=rosterPrefix(userId),operations=window.NataijiImportStore?.operations(prefix)||[];
 for(let i=0;i<localStorage.length;i++){
  const key=localStorage.key(i);
  if(key?.startsWith(prefix))operations.push({key,...JSON.parse(localStorage.getItem(key))});
 }
 return operations.sort((a,b)=>a.createdAt-b.createdAt||a.key.localeCompare(b.key));
}
function applyLocalRoster(){
 const operations=pendingRoster();
 for(const classId of new Set(operations.map(operation=>operation.classId))){
  const cls=classById(classId),confirmed=confirmedProfile?.classes.find(row=>row.id===classId);
  if(cls&&confirmed)cls.students=structuredClone(confirmed.students);
 }
 for(const operation of operations){
  const cls=classById(operation.classId);
  if(!cls)continue;
  if(operation.removeStudentId){
   const survivors=cls.students.filter(student=>student.id!==operation.removeStudentId);
   if(survivors.length!==cls.students.length)cls.students=survivors
    .sort((a,b)=>(a.callNumber??10000)-(b.callNumber??10000))
    .map((student,index)=>({...student,callNumber:index+1}));
   continue;
  }
  // Replay positional operations from the confirmed roster, not from an
  // already shifted optimistic roster (which would shift twice on replay).
  let ordered=[...cls.students].sort((a,b)=>(a.callNumber??10000)-(b.callNumber??10000));
  for(const change of operation.changes){
   let {student,expected}=change;
   const index=ordered.findIndex(row=>row.id===student.id),current=ordered[index];
   if(current&&expected&&expected.callNumber===student.callNumber)student={...student,callNumber:current.callNumber};
   if(current&&(JSON.stringify(current)===JSON.stringify(student)||!expected&&JSON.stringify(current)===JSON.stringify({...student,callNumber:current.callNumber})))continue;
   if(current&&expected&&expected.callNumber===change.student.callNumber){ordered[index]=student;continue}
   if(index>=0)ordered.splice(index,1);
   const position=change.autoCall&&!current?ordered.length:Math.min(ordered.length,Math.max(0,student.callNumber-1));
   ordered.splice(position,0,student);
   ordered=ordered.map((row,i)=>row.callNumber===i+1?row:{...row,callNumber:i+1});
  }
  cls.students=ordered;
 }
}
function retryRoster(){
 clearTimeout(rosterRetry);
 rosterRetry=setTimeout(()=>{if(professorUser)void syncRoster()},6000);
}
async function enqueueRoster(classId,changes,contacts=[]){
 const userId=professorUser.id;
 const key=rosterPrefix()+uid();
 const previous=pendingRoster().at(-1)?.createdAt||0;
 await window.NataijiImportStore.enqueue({key,classId,changes,contacts,createdAt:Math.max(Date.now(),previous+1)});
 if(professorUser?.id!==userId||currentUser?.id!==userId)return false;
 applyLocalRoster();
 updateSyncStatus();
 void syncRoster();
}
async function enqueueProfessorRemoval(classId,removeStudentId){
 const userId=professorUser.id,key=rosterPrefix()+uid();
 const previous=pendingRoster().at(-1)?.createdAt||0;
 await window.NataijiImportStore.enqueue({key,classId,removeStudentId,changes:[],createdAt:Math.max(Date.now(),previous+1)});
 if(professorUser?.id!==userId||currentUser?.id!==userId)return false;
 applyLocalRoster();updateSyncStatus();
 void syncRoster().then(()=>flushGradeAutosave());
 return true;
}
function rebaseRosterCall(changes,requested,saved){
 const fields=['id','name','nameFr','nns','birthDate','sex'];
 return changes.map(change=>{
  const baseline=change.expected;
  if(!baseline||baseline.callNumber!==requested.callNumber||!fields.every(field=>String(baseline[field]??'')===String(requested[field]??'')))return change;
  return {...change,expected:{...baseline,callNumber:saved.callNumber},student:change.student.callNumber===requested.callNumber?{...change.student,callNumber:saved.callNumber}:change.student};
 });
}
async function reconcileQueuedRosterCalls(userId,operation,changed){
 const later=pendingRoster(userId).filter(row=>row.createdAt>operation.createdAt&&row.classId===operation.classId);
 for(const {student,expected,autoCall} of operation.changes){
  let requested=student,saved=changed.get(student.id);
  if(!autoCall||expected||!saved||requested.callNumber===saved.callNumber)continue;
  for(const row of later){
   const rebased=rebaseRosterCall(row.changes,requested,saved);
   const updated=rebased.findIndex((change,index)=>change!==row.changes[index]);
   if(updated<0)continue;
   const {key,...data}=row;
   if(row.durable||row.scope)await window.NataijiImportStore.enqueue({...row,changes:rebased});
   else if(localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({...data,changes:rebased}));
   else continue;
   requested=row.changes[updated].student;
   saved=rebased[updated].student;
   row.changes=rebased;
   if(requested.callNumber===saved.callNumber)break;
  }
 }
}
async function syncRoster(){
 if(rosterFlush)return rosterFlush;
 if(professorRosterRestoreFailed||!professorUser||currentUser?.id!==professorUser.id||navigator.onLine===false||window.__nataijiOfflineActive)return false;
 const userId=professorUser.id,operations=pendingRoster(userId);
 if(!operations.length)return true;
 const current=()=>professorUser?.id===userId&&currentUser?.id===userId;
 rosterFlush=(async()=>{
  let processing;
  try{
   rosterError=null;
   for(const entry of operations){
    if(!current())return false;
    const inDatabase=entry.scope||entry.durable;
    const stored=inDatabase?null:localStorage.getItem(entry.key);
    if(!stored&&!inDatabase)continue;
    const operation=inDatabase?entry:{key:entry.key,...JSON.parse(stored)};
    processing=operation;
    const classId=operation.classId;
    const {removeStudentId}=operation;
    const visibleOrder=currentView==='class:'+classId?classById(classId)?.students.map(student=>[student.id,student.callNumber]):null;
    const r=await api('/api/professor/classes/'+encodeURIComponent(classId)+'/roster',{method:'PUT',body:JSON.stringify({changes:operation.changes,removeStudentId,operationId:operation.key})});
    if(!current())return false;
    const ids=new Set(r.studentIds),changed=new Map((r.changed||[]).map(student=>[student.id,student]));
    if(!r.ok||r.classId!==classId||r.count!==ids.size||r.studentIds?.length!==ids.size||operation.changes.some(({student})=>!ids.has(student.id)||!changed.has(student.id)))throw Error('professor_roster_verification_failed');
    if(removeStudentId&&(r.removedStudentId!==removeStudentId||ids.has(removeStudentId)))throw Error('professor_roster_verification_failed');
    const confirmed=confirmedProfile?.classes.find(c=>c.id===classId);
    const authoritative=new Map((confirmed?.students||[]).map(student=>[student.id,student]));
    if(removeStudentId)authoritative.delete(removeStudentId);
    for(const [id,student] of changed)authoritative.set(id,student);
    if(!confirmed||authoritative.size!==ids.size||[...ids].some(id=>!authoritative.has(id))||!profileRevision||r.previousRevision!==profileRevision){
     await refreshProfile(false);
     if(!current())return false;
    }else{
     confirmed.students=r.studentIds.map(id=>authoritative.get(id));
     if(removeStudentId)for(const assignment of confirmedProfile.assignments){
      if(assignment.classId===classId)delete confirmedProfile.marks[assignment.id]?.[removeStudentId];
     }
     profileRevision=r.revision;
     cacheVerifiedProfessorProfile();
    }
    await reconcileQueuedRosterCalls(userId,operation,changed);
    for(const contact of operation.contacts||[]){
     await api('/api/family/contacts',{method:'PUT',body:JSON.stringify({classId,...contact,consent:true})});
     if(!current())return false;
    }
    if(inDatabase)await window.NataijiImportStore.acknowledge(operation,'synced');
    else localStorage.removeItem(operation.key);
    if(!current())return false;
    const cls=classById(classId),saved=confirmedProfile?.classes.find(c=>c.id===classId);
    if(cls&&saved)cls.students=structuredClone(saved.students);
    applyLocalRoster();overlayDrafts();
    if(visibleOrder&&cls&&currentView==='class:'+classId&&JSON.stringify(visibleOrder)!==JSON.stringify(cls.students.map(student=>[student.id,student.callNumber])))openClass(classId);
   }
   return true;
  }catch(error){
   if(current()){
    if(navigator.onLine===false||window.__nataijiOfflineActive)return false;
    rosterError={error,operation:processing};
    if(processing?.scope)await window.NataijiImportStore.acknowledge(processing,'failed').catch(()=>{});
    if(error.status===401&&current())window.nataijiRecheckExpiredSession?.();
    if(!error.status||error.status>=500||error.status===429)retryRoster();
   }
   return false;
  }finally{rosterFlush=null;if(current())updateSyncStatus()}
 })();
 const result=await rosterFlush;
 if(result&&pendingRoster(userId).length&&current())return syncRoster();
 return result;
}
async function restoreProfessorRoster(user){
 try{
  await window.NataijiImportStore?.restore(rosterPrefix(user.id));
  if(professorUser!==user||currentUser?.id!==user.id)return false;
  professorRosterRestoreFailed=false;
  return true;
 }catch{
  if(professorUser===user&&currentUser?.id===user.id)professorRosterRestoreFailed=true;
  return false;
 }
}
async function retryProfessorLocalStorage(){
 const user=professorUser,journal=gradeJournal;
 if(!user||!journal)return false;
 const [gradeOk,rosterOk]=await Promise.all([journal.retry(),restoreProfessorRoster(user)]);
 if(professorUser!==user||gradeJournal!==journal||currentUser?.id!==user.id)return false;
 applyLocalRoster();overlayDrafts();renderCurrent();
 return gradeOk&&rosterOk;
}
function draftPair(record){return {test:String(record?.tests?.[0]??''),exam:String(record?.exam??'')}}
function overlayDrafts(){
 for(const row of gradeJournal?.snapshot()||[]){
  const a=profile.assignments.find(x=>String(x.id)===row.assignmentId),cls=a&&classById(a.classId);
  if(!cls?.students?.some(x=>String(x.id)===row.studentId))continue;
  const marks=marksFor(row.assignmentId),rec=ensureProfessorTerm(marks[row.studentId]||(marks[row.studentId]={terms:{}}),row.term);
  rec.tests[0]=row.value.test;rec.exam=row.value.exam
 }
}
async function reviewRosterDraft(){
 const selected=rosterError,operation=selected?.operation;
 if(!operation)return;
 const userId=professorUser?.id;
 const m=modal(tr('تعديلات التلاميذ المعلقة','Modifications élèves en attente'),`<p class="professor-msg" role="status"></p><div data-roster-review></div><button type="button" id="profRosterExport">${tr('تصدير نسخة','Exporter une copie')}</button>`);
 q('#profRosterExport',m.wrap).onclick=exportProfessorBackup;
 const status=q('.professor-msg',m.wrap);
 if(operation.scope||operation.removeStudentId||selected.error?.code!=='professor_roster_conflict'){
  status.textContent=tr('تعذرت المزامنة. صدّر نسخة واضغط مزامنة لإعادة المحاولة.','La synchronisation a échoué. Exportez une copie, puis réessayez.');
  return;
 }
 try{
  await refreshProfile(false);
  if(professorUser?.id!==userId||!m.wrap.isConnected)return;
  const current=confirmedProfile.classes.find(c=>c.id===operation.classId);
  if(!current)throw Error('professor_class_not_found');
  const existing=new Map(current.students.map(student=>[student.id,student]));
  const changes=operation.changes.map(change=>({...change,expected:existing.get(change.student.id)||null}));
  const table=q('[data-roster-review]',m.wrap);
  table.innerHTML=changes.map(change=>{
   const details=student=>student?esc([student.name,student.nameFr,student.nns,student.callNumber,student.sex,student.birthDate].filter(Boolean).join(' · ')):'—';
   return `<p>${tr('الخادم','Serveur')}: ${details(change.expected)}<br>${tr('الجهاز','Appareil')}: ${details(change.student)}</p>`;
  }).join('')+`<button type="button" data-retry-roster>${tr('حفظ تعديلات هذا الجهاز بعد المراجعة','Enregistrer les modifications de cet appareil après vérification')}</button>`;
  q('[data-retry-roster]',table).onclick=()=>{
   if(professorUser?.id!==userId||!localStorage.getItem(operation.key))return;
   const {key,...stored}=operation;
   try{localStorage.setItem(key,JSON.stringify({...stored,changes}));m.close();void syncRoster().then(()=>flushGradeAutosave())}
   catch{status.textContent=tr('تعذر تثبيت المسودة محليًا','Échec de l’enregistrement local')}
  };
 }catch{status.textContent=tr('تعذر قراءة النسخة الحالية','Impossible de lire la version actuelle')}
}
function cacheVerifiedProfessorProfile(){
 try{if(professorUser?.id&&confirmedProfile)localStorage.setItem('nataiji-professor-profile-v1:'+professorUser.id,
  JSON.stringify({classes:confirmedProfile.classes,profile:confirmedProfile,classLinks:links,catalog:academicCatalog,revision:profileRevision}))}catch{}
}
async function refreshProfile(includeCatalog=true){
 const user=professorUser;
 const [r,cat]=await Promise.all([api('/api/professor/profile'),includeCatalog&&!academicCatalog.levels.length?api('/api/professor/catalog').catch(()=>null):null]);
 if(user!==professorUser)throw Error('save_account_changed');
 profileRevision=r.revision||'';
 confirmedProfile=normalize(r.profile);profile=normalize(r.profile);links=r.classLinks||{};if(cat?.catalog)academicCatalog=cat.catalog;
 cacheVerifiedProfessorProfile();
 applyLocalRoster();overlayDrafts();updateSyncStatus();return r
}
async function saveProfile(message='',removal){
 if(pendingRoster().length){void syncRoster();throw Error('roster_pending')}
 if(!await flushGradeAutosave()){toast(tr('زامن مسودات الدرجات أولًا قبل تعديل بيانات القسم.','Synchronisez les brouillons avant de modifier la classe.'));throw Error('drafts_pending')}
 const sent=structuredClone(profile),sentJson=JSON.stringify(sent);
 let r;
 try{r=await api('/api/professor/profile',{method:'PUT',body:JSON.stringify({profile:sent,revision:profileRevision,removal})})}
 catch(error){
  if(error.code==='professor_profile_conflict')toast(tr('تغيّرت البيانات على جهاز آخر. حدّث القسم ثم أعد العملية.','Les données ont changé sur un autre appareil. Actualisez puis réessayez.'));
  throw error;
 }

 profileRevision=r.revision||'';confirmedProfile=normalize(r.profile);if(JSON.stringify(profile)===sentJson)profile=normalize(r.profile);
 overlayDrafts();links=r.classLinks||links||{};cacheVerifiedProfessorProfile();if(message)toast(message);return r
}
function gradeStatus(text){const el=q('#pv2GradeFeedback');if(el)el.textContent=text}
function hasProfessorGradeTarget(row){
 const assignment=profile.assignments.find(item=>item.id===row.assignmentId);
 return assignment&&classById(assignment.classId)?.students.some(student=>student.id===row.studentId);
}
function updateSyncStatus(){
 const gradeCount=gradeJournal?.rows.size||0, rosterCount=pendingRoster().length, count=gradeCount+rosterCount, unavailable=gradeJournal&&!gradeJournal.available;
 const localRestoreError=professorRosterRestoreFailed||unavailable;
 let text=professorRosterRestoreFailed?tr('تعذر استعادة تعديلات قائمة التلاميذ من الجهاز. أعد محاولة القراءة.','La liste locale en attente est inaccessible. Réessayez sa lecture.'):rosterError?tr('تعديلات التلاميذ محفوظة على الجهاز وبانتظار المراجعة أو المزامنة.','Les modifications des élèves restent sur cet appareil en attente de vérification ou de synchronisation.'):unavailable?tr('تعذر حفظ المسودة على الجهاز؛ لا تغلق التطبيق قبل الحفظ على الخادم.','Brouillon local indisponible : gardez l’application ouverte jusqu’à l’enregistrement serveur.'):
 syncError?.code==='professor_grade_conflict'?tr('توجد علامات مختلفة على جهاز آخر؛ راجعها قبل المزامنة.','Des notes diffèrent sur un autre appareil. Vérifiez avant de synchroniser.'):
 [401,403].includes(syncError?.status)?tr('انتهت الجلسة أو تغيّرت الصلاحيات؛ سجّل الدخول مجددًا لاستعادة مسودتك.','Session expirée ou droits modifiés : reconnectez-vous pour retrouver le brouillon.'):
 count?tr('محفوظ على الجهاز · '+count+' نتيجة بانتظار المزامنة','Enregistré sur cet appareil · '+count+' note(s) à synchroniser'):
 (navigator.onLine===false||window.__nataijiOfflineActive)?tr('الاتصال منقطع · يمكنك إدخال الدرجات هنا','Hors connexion · vous pouvez saisir les notes ici'):
 tr('✓ جميع التغييرات محفوظة على الخادم','✓ Toutes les modifications sont enregistrées sur le serveur');
 const banner=q('#profSyncStatus');if(banner){
  const offline=navigator.onLine===false||window.__nataijiOfflineActive;
  banner.dataset.state=gradeJournal?.committing?'persisting':syncError||rosterError||localRestoreError?'error':count||offline?'pending':'saved';
  q('[data-sync-text]',banner).textContent=banner.dataset.state==='error'?text:
   gradeJournal?.committing?tr('جارٍ حفظ الدرجات على الجهاز…','Enregistrement des notes sur cet appareil…'):
   count?tr('محفوظ محليًا · '+count+' للمزامنة','Enregistré ici · '+count+' à synchroniser'):
   offline?tr('دون اتصال','Hors connexion'):tr('✓ محفوظ','✓ Enregistré');
  banner.title=text;
  q('#profSyncRetry',banner).hidden=!count&&!localRestoreError;
  q('#profSyncRetry',banner).textContent=localRestoreError?tr('إعادة المحاولة','Réessayer'):tr('مزامنة','Synchroniser');
  q('#profSyncReview',banner).hidden=!syncError&&!rosterError;
  q('#profSyncRetry',banner).disabled=!!gradeSaveInFlight;
 }
}
function currentGradeSaveContext(){const m=String(currentView||'').match(/^grade:([^:]+):([123])$/);return m?{assignmentId:m[1],term:Number(m[2])}:null}
function professorGradeRows(ctx,studentId){
 const a=profile.assignments.find(x=>String(x.id)===String(ctx?.assignmentId)),cls=a?classById(a.classId):null,marks=a?marksFor(a.id):{};
 const students=cls?.students||[];
 return (studentId?students.filter(student=>String(student.id)===String(studentId)):students).map(student=>{const rec=ensureProfessorTerm(marks[student.id]||(marks[student.id]={terms:{}}),ctx.term);return{studentId:String(student.id),test:rec.tests[0]??'',exam:rec.exam??''}})
}
function stageGradeDraft(studentId,field){
 const ctx=currentGradeSaveContext();if(!ctx||!gradeJournal)return;
 for(const row of professorGradeRows(ctx,studentId)){
  const expected=draftPair(confirmedProfile?.marks?.[ctx.assignmentId]?.[row.studentId]?.terms?.[String(ctx.term)]);
  gradeJournal.stage(ctx,row.studentId,expected,row,field)
 }
 updateSyncStatus()
}
function scheduleGradeAutosave(studentId,field){
 gradeEditRevision++;stageGradeDraft(studentId,field);if(gradeSaveTimer)clearTimeout(gradeSaveTimer);
 gradeSaveTimer=setTimeout(()=>{gradeSaveTimer=null;void flushGradeAutosave()},800)
}
async function flushGradeAutosave(){
 if(gradeSaveTimer){clearTimeout(gradeSaveTimer);gradeSaveTimer=null}
 if(gradeSaveInFlight)return gradeSaveInFlight;
 gradeJournal?.load();
 if(professorRosterRestoreFailed||gradeJournal?.durableFailed){updateSyncStatus();return false}
 if(!gradeJournal?.rows.size){gradeSavedRevision=gradeEditRevision;return true}
 if(navigator.onLine===false||window.__nataijiOfflineActive){updateSyncStatus();return false}
 const userId=professorUser?.id,journal=gradeJournal;
 gradeSaveInFlight=(async()=>{
  try{
   syncError=null;
   if(pendingRoster(userId).length&&!await syncRoster())return false;
   let checkedMissingStudent=false;
   while(journal.snapshot().length){
    if(journal.ready&&!await journal.settled())throw Error('grade_draft_not_committed');
    if(professorUser?.id!==userId||currentUser?.id!==userId||gradeJournal!==journal)throw Object.assign(Error('save_account_changed'),{status:403});
    const snapshot=journal.snapshot().filter(hasProfessorGradeTarget);if(!snapshot.length)break;
    const first=snapshot[0],batch=snapshot.filter(r=>r.assignmentId===first.assignmentId&&r.term===first.term).slice(0,50);
    let r;
    try{
     r=await api('/api/professor/assignments/'+encodeURIComponent(first.assignmentId)+'/grades',{method:'PUT',body:JSON.stringify({term:first.term,compact:true,rows:batch.map(row=>({studentId:row.studentId,...row.value,expected:row.expected}))})});
    }catch(error){
     if(error.code!=='professor_student_not_found'||checkedMissingStudent)throw error;
     checkedMissingStudent=true;
     await refreshProfile(false);
     if(batch.every(hasProfessorGradeTarget))throw error;
     if(currentView.startsWith('grade:')||currentView.startsWith('class:'))renderCurrent();
     continue;
    }
    if(!r?.ok||r.verified!==true||r.assignmentId!==first.assignmentId||r.rowCount!==batch.length)throw Error('professor_grade_verification_failed');
    if(professorUser?.id!==userId||currentUser?.id!==userId||gradeJournal!==journal)throw Object.assign(Error('save_account_changed'),{status:403});
    for(const row of batch){
     const record=r.marks?.[row.studentId]?.terms?.[String(row.term)];
     if(!record||JSON.stringify(draftPair(record))!==JSON.stringify(row.value))throw Error('professor_grade_verification_failed');
    }
    for(const row of batch){
     const record=r.marks[row.studentId].terms[String(row.term)];
     for(const p of [confirmedProfile,profile]){p.marks[row.assignmentId]=p.marks[row.assignmentId]||{};const m=p.marks[row.assignmentId][row.studentId]||(p.marks[row.assignmentId][row.studentId]={terms:{}});m.terms=m.terms||{};m.terms[String(row.term)]=structuredClone(record)}
    }
    journal.ack(batch);if(journal.ready&&!await journal.settled())throw Error('grade_draft_ack_not_committed');
    cacheVerifiedProfessorProfile();overlayDrafts();updateSyncStatus()
   }
   syncRetry=0;gradeSavedRevision=gradeEditRevision;return true
  }catch(error){
   syncError=error;
   if(error.status===401&&professorUser?.id===userId&&currentUser?.id===userId&&gradeJournal===journal){
    window.nataijiRecheckExpiredSession?.();
   }
   if(!error.status||error.status>=500||error.status===429){
    const delay=Math.min(60000,5000*2**Math.min(syncRetry++,4));
    gradeSaveTimer=setTimeout(()=>{gradeSaveTimer=null;if(document.visibilityState!=='hidden')void flushGradeAutosave()},delay)
   }
   return false
  }finally{gradeSaveInFlight=null;updateSyncStatus()}
 })();updateSyncStatus();return gradeSaveInFlight
}
async function forceProfessorGradeSave(){stageGradeDraft();return flushGradeAutosave()}
function exportProfessorBackup(){
 const data={format:'nataiji-professor-backup',version:1,rosterOperations:pendingRoster().map(({key,...operation})=>operation),createdAt:new Date().toISOString(),userId:professorUser?.id,profile:structuredClone(profile),drafts:gradeJournal?.snapshot()||[]};
 const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Nataiji-backup-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function reviewGradeDrafts(asPage=false){
 asPage=asPage===true;
 const title=tr('النسخ الاحتياطي والمزامنة','Sauvegarde et synchronisation');
 const conflicts=syncError?.data?.conflicts||[],rows=gradeJournal?.snapshot()||[];
 const content=conflicts.map((c,i)=>{const row=rows.find(r=>r.studentId===c.studentId),a=row&&profile.assignments.find(x=>x.id===row.assignmentId),student=a&&classById(a.classId)?.students?.find(x=>String(x.id)===c.studentId);return row?`<article class="prof-draft-conflict"><b>${esc(profStudentName(student)||c.studentId)}</b><p>${tr('على الخادم','Sur le serveur')}: ${esc(c.current.test||'—')} / ${esc(c.current.exam||'—')}</p><p>${tr('مسودتك','Votre brouillon')}: ${esc(row.value.test||'—')} / ${esc(row.value.exam||'—')}</p><div><button data-draft-server="${i}">${tr('اعتماد الخادم','Garder le serveur')}</button><button data-draft-local="${i}">${tr('اعتماد مسودتي','Garder mon brouillon')}</button></div></article>`:''}).join('');
 const body=`<p>${tr('مسوداتك محفوظة لهذا الحساب على هذا الجهاز. صدّر نسخة قبل حذف بيانات المتصفح أو التطبيق.','Les brouillons sont conservés pour ce compte sur cet appareil. Exportez une copie avant d’effacer les données du navigateur ou de l’application.')}</p>${content||`<p>${esc(syncError?.status===401||syncError?.status===403?tr('أعد تسجيل الدخول للمزامنة.','Reconnectez-vous pour synchroniser.'):syncError?tr('تعذر إرسال المسودات. تحقق من الاتصال.','Envoi impossible. Vérifiez la connexion.'):rows.length?tr('مسودات بانتظار المزامنة.','Brouillons en attente de synchronisation.'):tr('لا توجد مسودات بانتظار المزامنة.','Aucun brouillon en attente.'))}</p>`}<label class="prof-backup-import">${tr('استرجاع مسودات من نسخة نتائجي','Restaurer des brouillons Nataiji')}<input type="file" id="profImportDrafts" accept="application/json,.json"></label><p id="profImportMessage" role="status"></p><button class="primary" id="profExportDrafts">${tr('تنزيل نسخة احتياطية','Télécharger une sauvegarde')}</button>`;
 let m;
 if(asPage){
  currentView='backup';const el=root();
  el.innerHTML=`<div class="professor-shell prof-more-compact">${topbar()}
   <button type="button" class="prof-back-inline" id="profBackupBack">‹ ${tr('المزيد','Plus')}</button><h1>${title}</h1>
   <section class="prof-backup-panel">
    <button type="button" id="profMoreRefresh">${tr('تحديث البيانات','Actualiser les données')}</button>
    <p id="profBackupStatus" role="status"></p>${body}
   </section>${nav('more')}</div>`;
  m={wrap:el,close:()=>{currentView='more'}};
  bindTop(el);bindNav(el);
  q('#profBackupBack',el).onclick=renderMore;
  q('#profMoreRefresh',el).onclick=async e=>{
   const button=e.currentTarget,status=q('#profBackupStatus',el);button.disabled=true;
   try{
    if(!await flushGradeAutosave()){
     status.textContent=tr('المسودات بانتظار المزامنة. لم تُستبدل البيانات المحلية.','Brouillons en attente. Les données locales ont été conservées.');return;
    }
    await refreshProfile();if(currentView==='backup')reviewGradeDrafts(true);toast(tr('تم تحديث البيانات','Données actualisées'));
   }catch{status.textContent=tr('تعذر تحديث البيانات. تحقق من الاتصال.','Actualisation impossible. Vérifiez la connexion.')}
   finally{button.disabled=false}
  };
 }else m=modal(title,body);
 q('#profExportDrafts',m.wrap).onclick=exportProfessorBackup;
 q('#profImportDrafts',m.wrap).onchange=async e=>{const file=e.target.files?.[0],msg=q('#profImportMessage',m.wrap);if(!file)return;try{if(file.size>1024*1024)throw Error('too_large');const data=JSON.parse(await file.text());if(data.format!=='nataiji-professor-backup'||data.version!==1||data.userId!==professorUser?.id||!Array.isArray(data.drafts))throw Error('invalid_backup');const valid=v=>v===''||v==='ABSENT'||(Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=20);for(const r of data.drafts){const a=profile.assignments.find(x=>String(x.id)===r.assignmentId),cls=a&&classById(a.classId);if(!cls?.students?.some(x=>String(x.id)===r.studentId)||![1,2,3].includes(r.term)||!r.value||!valid(r.value.test)||!valid(r.value.exam))throw Error('invalid_backup')}if(!data.drafts.length){msg.textContent=tr('هذه النسخة لا تحتوي على مسودات غير متزامنة.','Cette sauvegarde ne contient aucun brouillon en attente.');return}if(!confirm(tr('استرجاع '+data.drafts.length+' مسودة إلى هذا الجهاز؟ ستُراجع أي اختلافات مع الخادم قبل الحفظ.','Restaurer '+data.drafts.length+' brouillon(s) sur cet appareil ? Les conflits seront vérifiés avant l’enregistrement.')))return;for(const r of data.drafts)gradeJournal.stage(r,r.studentId,r.expected||draftPair(confirmedProfile.marks?.[r.assignmentId]?.[r.studentId]?.terms?.[String(r.term)]),r.value);overlayDrafts();m.close();renderCurrent();void flushGradeAutosave()}catch{msg.textContent=tr('تعذر الاسترجاع. استخدم نسخة سليمة لهذا الحساب ولأقسامه الحالية، بحجم أقل من 1 ميغابايت.','Restauration impossible. Utilisez une sauvegarde valide de ce compte et de ses classes actuelles, inférieure à 1 Mo.')}};
 for(const kind of ['server','local'])qa('[data-draft-'+kind+']',m.wrap).forEach(b=>b.onclick=()=>{const c=conflicts[Number(b.dataset[kind==='server'?'draftServer':'draftLocal'])],row=rows.find(r=>r.studentId===c.studentId);gradeJournal.resolve(row,c.current,kind==='server');const cm=confirmedProfile.marks[row.assignmentId]||(confirmedProfile.marks[row.assignmentId]={}),cr=cm[row.studentId]||(cm[row.studentId]={terms:{}});cr.terms=cr.terms||{};cr.terms[String(row.term)]={tests:[c.current.test],exam:c.current.exam};if(kind==='server'){const mark=marksFor(row.assignmentId)[row.studentId];ensureProfessorTerm(mark,row.term).tests[0]=c.current.test;mark.terms[String(row.term)].exam=c.current.exam}syncError=null;m.close();renderCurrent();void flushGradeAutosave()})
}
document.addEventListener?.('visibilitychange',()=>{if(document.visibilityState==='visible'&&professorUser)void syncRoster().then(()=>flushGradeAutosave())});
window.addEventListener('offline',updateSyncStatus);
window.addEventListener('online',()=>{updateSyncStatus();if(professorUser)void syncRoster().then(()=>flushGradeAutosave())});
window.addEventListener('storage',e=>{
 if(!professorUser||!e.key)return;
 if(e.key.startsWith(rosterPrefix())){applyLocalRoster();updateSyncStatus();return}
 if(gradeJournal&&(e.key===gradeJournal.key||e.key.startsWith(gradeJournal.prefix))){gradeJournal.load();overlayDrafts();updateSyncStatus()}
});
window.addEventListener('beforeunload',e=>{if(gradeJournal?.rows.size&&(!gradeJournal.available||gradeJournal.committing)){e.preventDefault();e.returnValue=''}});
function toggleLanguage(){const next=fr()?'ar':'fr';localStorage.setItem('nataiji-lang',next);syncProfessorLanguage();renderCurrent()}

function topbar(title='',subtitle='',home=false){
 const accountName=profName(professorUser?.name||'')||tr('الأستاذ','Professeur'),classes=displayClasses();
 if(home&&(!homeClassId||!classes.some(c=>String(c.id)===String(homeClassId))))homeClassId=classes[0]?.id||'';
 const active=home?classById(homeClassId):null,classOptions=classes.map(c=>`<option value="${esc(c.id)}" ${String(c.id)===String(homeClassId)?'selected':''}>${esc(classDisplayName(c))}</option>`).join('');
 return `<header class="professor-topbar professor-reference-topbar">
  <div class="professor-reference-main">
   <div class="professor-account"><span class="prof-account-avatar">${professorMoreIcon('account')}</span><span><b>${esc(accountName)}</b><small>${tr('أستاذ','Professeur')}${profSchool()?' · '+esc(profSchool()):''}</small></span></div>
   <div class="professor-brand"><span><b>${tr('نتائجي','Nataiji')}</b><small>${tr('مستقبلي يبدأ من هنا','Mon avenir commence ici')}</small></span><img src="/nataiji-brand-mark.png" width="46" height="46" alt=""></div>
   <div class="prof-utility"><button type="button" id="profUtilityToggle" class="prof-utility-toggle" aria-label="${tr('خيارات الحساب','Options du compte')}">⋯</button><div class="professor-top-actions" id="profUtilityMenu"><button type="button" id="profLang" class="ghost prof-lang">${fr()?'العربية':'Français'}</button><button type="button" id="profRefresh" class="ghost prof-icon-action" aria-label="${tr('النسخ الاحتياطي والمزامنة','Sauvegarde et synchronisation')}">↻</button><button type="button" id="profLogout" class="ghost prof-logout">${tr('تسجيل الخروج','Déconnexion')}</button></div></div>
  </div>
  ${home?`<div class="prof-home-context"><button type="button" id="profHomeYear" class="prof-home-context-item"><span>${professorMoreIcon('calendar')}</span><div><small>${tr('السنة الدراسية','Année scolaire')}</small><b dir="ltr">${esc(profile.year||'…')}</b></div></button><label class="prof-home-context-item prof-home-class-select"><span>${professorMoreIcon('class')}</span><div><small>${tr('القسم الحالي','Classe actuelle')}</small><select id="profHomeClass">${classOptions||`<option value="">${tr('لا يوجد قسم','Aucune classe')}</option>`}</select></div></label></div>`:''}
 </header><section class="prof-sync-status" id="profSyncStatus" role="status" aria-live="polite"><span data-sync-text></span><div><button id="profSyncRetry" type="button" hidden>${tr('مزامنة','Synchroniser')}</button><button id="profSyncReview" type="button" hidden>${tr('مراجعة','Vérifier')}</button></div></section>`
}
function bindTop(el){
 updateSyncStatus();q('#profSyncRetry',el)?.addEventListener('click',async()=>{
  if((professorRosterRestoreFailed||!gradeJournal?.available)&&!await retryProfessorLocalStorage())return;
  await syncRoster();await flushGradeAutosave();
 });q('#profSyncReview',el)?.addEventListener('click',()=>rosterError?void reviewRosterDraft():reviewGradeDrafts());
 const menu=q('#profUtilityMenu',el),toggle=q('#profUtilityToggle',el);
 toggle?.addEventListener('click',()=>menu?.classList.toggle('open'));
 q('#profLang',el)?.addEventListener('click',async()=>{await flushGradeAutosave();toggleLanguage()});
 q('#profRefresh',el)?.addEventListener('click',()=>reviewGradeDrafts(true));
 q('#profLogout',el)?.addEventListener('click',async()=>{await flushGradeAutosave();logout()});
 q('#profHomeYear',el)?.addEventListener('click',openSettings);
 q('#profHomeClass',el)?.addEventListener('change',e=>{homeClassId=e.target.value;renderHome()})
}

function nav(active='home'){return `<nav class="professor-nav">
 <button class="${active==='home'?'on':''}" data-prof-nav="home"><span>${professorMoreIcon('home')}</span>${tr('الرئيسية','Accueil')}</button>
 <button class="${active==='grades'?'on':''}" data-prof-nav="grades"><span>${professorMoreIcon('grades')}</span>${tr('الدرجات','Notes')}</button>
 <button class="${active==='students'?'on':''}" data-prof-nav="students"><span>${professorMoreIcon('students')}</span>${tr('التلاميذ','Élèves')}</button>
 <button class="${active==='reports'?'on':''}" data-prof-nav="reports"><span>${professorMoreIcon('reports')}</span>${tr('التقارير','Rapports')}</button>
 <button class="${active==='more'?'on':''}" data-prof-nav="more"><span>${professorMoreIcon('more')}</span>${tr('المزيد','Plus')}</button>
 </nav>`}
function bindNav(el){
 qa('[data-prof-nav]',el).forEach(button=>button.onclick=async()=>{
  const view=button.dataset.profNav,previous=currentView;
  await flushGradeAutosave();
  if(view==='reports'){
   if(previous.startsWith('results:'))return renderCurrent();
   const [,id]=previous.split(':'),classId=previous.startsWith('class:')?id:
    previous.startsWith('grade:')?profile.assignments.find(a=>a.id===id)?.classId:'';
   const cls=classById(classId);
   if(cls)return renderResults(cls.id,1,classManagementMode(cls));
  }
  currentView=view;return renderCurrent();
 });
}

function professorCount(n){return fr()?`${n} professeur${n===1?'':'s'}`:n===1?'أستاذ واحد':n===2?'أستاذان':`${n} أساتذة`}
function archivedAssignmentsPanel(){
 const items=profile.assignments.filter(a=>a.archived);if(!items.length)return '';
 return `<details class="prof-archive-panel"><summary>${tr('المواد المؤرشفة','Matières archivées')} (${items.length})</summary><p>${tr('الدرجات محفوظة. استرجع المادة لإعادة إدخال الدرجات.','Les notes sont conservées. Restaurez une matière pour reprendre la saisie.')}</p>${items.map(a=>`<div><b>${esc(classDisplayName(classById(a.classId)))} · ${esc(profSubject(a.subject))}</b><button data-restore-assignment="${esc(a.id)}">${tr('استرجاع','Restaurer')}</button></div>`).join('')}</details>`
}
function bindCollaborationActions(el){qa('[data-archive-assignment]',el).forEach(b=>b.onclick=()=>archiveAssignment(b.dataset.archiveAssignment));qa('[data-restore-assignment]',el).forEach(b=>b.onclick=()=>archiveAssignment(b.dataset.restoreAssignment,true))}
function collaborationError(e){return e.code==='owner_cannot_leave_shared_class'?tr('انقل مسؤولية القسم إلى مشارك آخر أولًا.','Transférez d’abord la responsabilité de la classe.'):e.code==='shared_subject_taken'?tr('هذه المادة مرتبطة بأستاذ آخر؛ راجع مسؤول القسم قبل استرجاعها.','Cette matière est attribuée à un autre professeur. Contactez le responsable.'):tr('تعذر تنفيذ العملية. تحقق من الاتصال وحدّث البيانات ثم أعد المحاولة.','Opération impossible. Vérifiez la connexion, actualisez puis réessayez.')}
async function archiveAssignment(id,restore=false){
 const a=profile.assignments.find(x=>x.id===id);if(!a)return;
 if(!await flushGradeAutosave()){toast(tr('زامن مسودات الدرجات أولًا.','Synchronisez d’abord les brouillons.'));return}
 const m=modal(restore?tr('استرجاع المادة','Restaurer la matière'):tr('إزالة المادة من موادي','Retirer la matière de mes matières'),`<p><b>${esc(profSubject(a.subject))} · ${esc(classDisplayName(classById(a.classId)))}</b></p><p>${restore?tr('ستعود المادة إلى قائمة موادي بدرجاتها المحفوظة.','La matière retrouvera sa place avec ses notes enregistrées.'):tr('ستُنقل المادة إلى المؤرشفة وتبقى درجاتها محفوظة في الحساب والنتائج الجماعية. يمكنك استرجاعها لاحقًا. لن يُحذف القسم أو أي تلميذ.','La matière sera archivée. Ses notes resteront dans votre compte et les résultats collectifs. Vous pourrez la restaurer. La classe et les élèves seront conservés.')}</p><button class="primary" id="profConfirmArchive">${restore?tr('استرجاع','Restaurer'):tr('تأكيد الإزالة والأرشفة','Confirmer et archiver')}</button><p class="professor-msg" role="status"></p>`);
 q('#profConfirmArchive',m.wrap).onclick=async e=>{e.target.disabled=true;try{await api('/api/professor/assignments/'+encodeURIComponent(id)+'/archive',{method:'POST',body:JSON.stringify({restore})});await refreshProfile();m.close();renderGrades();toast(tr('تم حفظ التغيير','Modification enregistrée'))}catch(err){q('.professor-msg',m.wrap).textContent=collaborationError(err);e.target.disabled=false}}
}
function canLeaveProfessorClass(link){return !!link&&(link.role!=='owner'||Number(link.memberCount)===1)}
async function leaveProfessorClass(classId,button,message){
 if(!canLeaveProfessorClass(linkFor(classId)))return;
 if(!confirm(tr('مغادرة القسم؟ تبقى النتائج السابقة في القسم وتبقى لك نسخة خاصة.','Quitter la classe ? Les résultats précédents restent dans la classe et vous gardez une copie privée.')))return;
 button.disabled=true;
 try{
  if(!await flushGradeAutosave()){message.textContent=tr('زامن المسودات أولًا.','Synchronisez les brouillons.');return}
  await api('/api/professor/classes/'+encodeURIComponent(classId)+'/link',{method:'DELETE',body:'{}'});
  await refreshProfile();button.closest('.professor-modal')?.remove();renderCurrent();
  toast(tr('غادرت القسم. نسختك الخاصة محفوظة.','Classe quittée. Votre copie privée est conservée.'));
 }catch(e){message.textContent=collaborationError(e)}
 finally{button.disabled=false}
}
async function openClassMembers(classId){
 if(!await flushGradeAutosave()){toast(tr('زامن المسودات أولًا.','Synchronisez les brouillons.'));return}
 await refreshProfile();const l=linkFor(classId);if(!l){renderCurrent();return}
 const m=modal(tr('المشاركون وصلاحيات القسم','Participants et droits de la classe'),`<p role="status">${tr('جاري التحميل…','Chargement…')}</p>`);
 try{
  const data=await api('/api/professor/classes/'+encodeURIComponent(classId)+'/members'),owner=data.role==='owner',body=q('.professor-modal-body',m.wrap);
  body.innerHTML=`<p>${tr('مسؤول القسم يدير التلاميذ والمشاركين، وكل أستاذ يدير درجات مواده.','Le responsable gère les élèves et les participants. Chaque professeur gère ses propres notes.')}</p>${data.members.map(member=>`<article class="prof-member-row"><b>${esc(member.name)} ${member.own?tr('(أنت)','(vous)'):''}</b><small>${member.role==='owner'?tr('مسؤول القسم','Responsable'):tr('مشارك · درجات مواده فقط','Participant · notes de ses matières')}</small><p>${member.subjects.map(a=>esc(profSubject(a.subject))).join(' · ')||tr('لم يُضف مادة نشطة','Aucune matière active')}</p>${owner&&!member.own?`<button data-transfer-owner="${esc(member.userId)}">${tr('نقل المسؤولية إليه','Transférer la responsabilité')}</button><button data-remove-member="${esc(member.userId)}">${tr('إزالة المشاركة','Retirer la participation')}</button>`:''}</article>`).join('')}<p class="professor-msg" role="status"></p>`;
  const act=async(button,path,method,payload,message)=>{if(!confirm(message))return;button.disabled=true;try{await api('/api/professor/classes/'+encodeURIComponent(classId)+path,{method,body:JSON.stringify(payload||{})});await refreshProfile();m.close();renderCurrent()}catch(err){q('.professor-msg',m.wrap).textContent=collaborationError(err);button.disabled=false}};
  qa('[data-transfer-owner]',body).forEach(b=>b.onclick=()=>act(b,'/owner','POST',{userId:b.dataset.transferOwner},tr('نقل مسؤولية التلاميذ والمشاركين إلى هذا الأستاذ؟ ستبقى مشاركًا بدرجات موادك.','Transférer la gestion des élèves et participants à ce professeur ? Vous resterez participant avec vos matières.')));
  qa('[data-remove-member]',body).forEach(b=>b.onclick=()=>act(b,'/members/'+encodeURIComponent(b.dataset.removeMember),'DELETE',{},tr('إزالة مشاركة هذا الأستاذ؟ ستبقى درجاته السابقة في القسم. لن يستطيع العودة بالرمز الحالي أو تعديل نتائج القسم بعد الإزالة.','Retirer ce participant ? Ses anciennes notes resteront. Il ne pourra plus rejoindre avec ce code ni modifier les résultats de la classe.')));
 }catch(e){q('.professor-modal-body',m.wrap).textContent=collaborationError(e)}
}
function assignmentCard(a){
 const cls=classById(a.classId),st=statsFor(a),linked=linkFor(a.classId),avg=st.avg==null?'—':st.avg.toFixed(2),percent=st.students?Math.round((st.done/st.students)*100):0,teachers=linked?.memberCount||1;
 return `<article class="prof-v2-assignment prof-luxe-subject-card prof-compact-subject-card">
  <div class="prof-luxe-subject-top">
   <div class="prof-luxe-subject-identity">
    <div class="prof-subject-icon">${esc(iconFor(a.subject))}</div>
    <div class="prof-luxe-subject-copy">
     <div class="prof-card-eyebrow">
      <em class="coef-chip"><span>${tr('المعامل','Coef.')} ×${coefficientOf(a)}</span></em>
      <em class="teacher-chip"><span>${professorCount(teachers)}</span></em>
     </div>
     <h3>${esc(profSubject(a.subject))}</h3>
     <div class="prof-card-meta compact"><strong class="prof-grade-outof" dir="ltr"><span>${avg}</span><span>/20</span></strong><span>${st.done}/${st.students} ${tr('مكتمل','terminé')}${st.term?' · '+tr('الفصل','T')+' '+st.term:''}</span></div>
    </div>
   </div>
  </div>
  <div class="prof-progress compact" aria-hidden="true"><i style="width:${percent}%"></i></div>
  <div class="prof-card-actions prof-luxe-subject-actions compact-actions">
   <button class="prof-open-grade primary-card-action" data-grade-id="${esc(a.id)}"><span>${tr('إدخال الدرجات','Saisir les notes')}</span></button>
   <button class="prof-list-action secondary-card-action" data-subject-list-id="${esc(a.id)}"><span>${tr('لائحة مادتي','Liste de ma matière')}</span></button>
   <button class="prof-archive-action" data-archive-assignment="${esc(a.id)}">${tr('إزالة من موادي','Retirer de mes matières')}</button>
  </div>
 </article>`
}

function renderCurrent(){
 if(currentView==='grades')return renderGrades();
 if(currentView==='students'||currentView==='classes')return renderClasses();
 if(currentView==='reports')return renderReportsHub();
 if(currentView==='results')return renderResults();
 if(currentView==='more')return renderMore();
 if(currentView==='backup')return reviewGradeDrafts(true);
 if(currentView.startsWith('results:')){const [,mode,id,period]=currentView.split(':');return renderResults(id,Number(period)||1,mode)}
 if(currentView.startsWith('class:')){const id=currentView.slice(6);return classById(id)?openClass(id):renderClasses()}
 if(currentView.startsWith('grade:')){const [,id,term]=currentView.split(':');return openGrades(id,Number(term)||1)}
 return renderHome()
}

function professorHeroIllustration(){
 return `<svg class="prof-home-hero-svg" viewBox="0 0 260 210" aria-hidden="true" focusable="false">
  <defs>
   <linearGradient id="profBook1" x1="0" x2="1"><stop offset="0" stop-color="#0d6f68"/><stop offset="1" stop-color="#13a083"/></linearGradient>
   <linearGradient id="profBook2" x1="0" x2="1"><stop offset="0" stop-color="#123f57"/><stop offset="1" stop-color="#0d7d77"/></linearGradient>
   <linearGradient id="profPaper" x1="0" x2="1"><stop offset="0" stop-color="#dff7ef"/><stop offset="1" stop-color="#ffffff"/></linearGradient>
   <linearGradient id="profGold" x1="0" x2="1"><stop offset="0" stop-color="#f5d777"/><stop offset="1" stop-color="#d49d2d"/></linearGradient>
   <filter id="profShadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="8" stdDeviation="8" flood-color="#002d35" flood-opacity=".28"/></filter>
  </defs>
  <g filter="url(#profShadow)">
   <g transform="translate(54 130) rotate(-4)">
    <rect x="0" y="27" rx="9" ry="9" width="151" height="27" fill="url(#profBook2)"/>
    <rect x="13" y="31" rx="4" width="123" height="18" fill="url(#profPaper)" opacity=".95"/>
    <path d="M9 38h132" stroke="#b8ddd5" stroke-width="2" opacity=".7"/>
    <rect x="18" y="0" rx="9" ry="9" width="151" height="29" fill="url(#profBook1)"/>
    <rect x="31" y="4" rx="4" width="123" height="20" fill="url(#profPaper)" opacity=".97"/>
    <path d="M30 12h126M30 18h126" stroke="#b7dcd4" stroke-width="1.7" opacity=".7"/>
   </g>
   <g transform="translate(86 67)">
    <path d="M0 22 72 0l74 25-73 28z" fill="#0e6670" stroke="#7bd5c8" stroke-width="2"/>
    <path d="M17 30v28c33 22 72 23 109 2V31L73 53z" fill="#084e62"/>
    <path d="M73 53c18 8 36 8 53 1v16c-33 19-73 16-109-3V53c19 8 37 9 56 0z" fill="#0b5f6e" opacity=".78"/>
    <circle cx="73" cy="24" r="4.5" fill="#e8c45d"/>
    <path d="M74 25c42 4 54 20 55 56" fill="none" stroke="url(#profGold)" stroke-width="4" stroke-linecap="round"/>
    <path d="m126 80 8 12-6 17-7-17z" fill="url(#profGold)"/>
   </g>
   <g transform="translate(170 35) rotate(11)">
    <rect x="0" y="0" width="62" height="92" rx="12" fill="rgba(255,255,255,.17)" stroke="rgba(255,255,255,.42)" stroke-width="2"/>
    <path d="M15 24h13M15 42h32M15 56h32M15 70h25" stroke="#d9fff6" stroke-width="5" stroke-linecap="round" opacity=".9"/>
    <circle cx="18" cy="19" r="4" fill="#f5d777"/>
   </g>
  </g>
  <g fill="#f3d66b">
   <path d="m36 42 4 10 10 4-10 4-4 10-4-10-10-4 10-4z"/>
   <path d="m226 18 2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z"/>
   <path d="m224 136 3.5 8 8 3.5-8 3.5-3.5 8-3.5-8-8-3.5 8-3.5z"/>
  </g>
 </svg>`
}

function renderHome(){
 currentView='home';const el=root(),classes=displayClasses();if(!homeClassId||!classes.some(c=>String(c.id)===String(homeClassId)))homeClassId=classes[0]?.id||'';
 const m=homeMetrics(homeClassId),className=classDisplayName(m.cls),statusRows=m.subjectStats.map(({assignment:a,students,done,percent})=>`<button type="button" class="prof-home-subject-row" data-home-grade-id="${esc(a.id)}"><div class="prof-home-subject-main"><span class="prof-home-subject-icon">${esc(iconFor(a.subject))}</span><div><b>${esc(profSubject(a.subject))}</b><small>${done}/${students}</small></div></div><div class="prof-home-subject-progress"><span>${percent}%</span><div><i style="width:${percent}%"></i></div></div></button>`).join('');
 const averageText=m.average==null?'—':m.average.toFixed(1);
 el.innerHTML=`<div class="professor-shell prof-home-shell">${topbar('','',true)}
 <section class="prof-v2-hero prof-reference-hero"><div class="prof-home-hero-art" aria-hidden="true">${professorHeroIllustration()}</div><div class="prof-hero-copy"><small class="prof-home-kicker">${tr('لوحة النتائج','Tableau des résultats')}</small><h1>${tr('مرحباً، ','Bonjour, ')}${esc(profName(professorUser?.name||''))}</h1><p>${tr('تابع إدخال النتائج واكتمالها من مكان واحد.','Suivez la saisie et l’avancement des résultats depuis un seul endroit.')}</p><button class="primary" id="profGoGrades"><span>✎</span>${tr('إدخال النتائج','Saisir les résultats')}</button></div></section>
 <section class="prof-v2-stats prof-reference-stats"><article class="students"><span class="prof-stat-icon">${professorMoreIcon('students')}</span><div><strong>${m.students.length}</strong><small>${tr('التلاميذ','Élèves')}</small></div></article><article class="average"><span class="prof-stat-icon">${professorMoreIcon('average')}</span><div><strong class="prof-grade-outof" dir="ltr"><span>${averageText}</span><span>/20</span></strong><small>${tr('معدل موادي في القسم','Moyenne de mes matières')}</small><em>${tr('مؤقت حسب الدرجات المدخلة','Provisoire selon les notes saisies')}</em></div></article><article class="complete"><span class="prof-stat-icon">${professorMoreIcon('complete')}</span><div><strong>${m.completion}%</strong><small>${tr('اكتمال درجات موادي','Saisie de mes matières')}</small></div></article><article class="needs"><span class="prof-stat-icon">${professorMoreIcon('alert')}</span><div><strong>${m.needs}</strong><small>${tr('أقل من 10 في موادي','Sous 10 dans mes matières')}</small><em>${tr('مؤقت حسب الدرجات المدخلة','Provisoire selon les notes saisies')}</em></div></article></section>
 <section class="professor-content prof-home-status"><div class="prof-home-status-head"><div><span class="prof-home-status-icon">${professorMoreIcon('results')}</span><div><h2>${tr('حالة الفصل','État du trimestre')}</h2><p>${tr('نسبة إدخال الدرجات لكل مادة','Progression de la saisie pour chaque matière')} · ${tr('الفصل','T')} ${m.term}${className?' · '+esc(className):''}</p></div></div><button id="profShowAllGrades">${tr('عرض الكل','Tout afficher')}</button></div><div class="prof-home-subject-list">${statusRows||`<div class="professor-empty compact"><div>✎</div><h3>${tr('ابدأ بإضافة مادة','Ajoutez votre première matière')}</h3><p>${tr('بعد إضافة المادة ستظهر نسبة إدخال نتائجها هنا.','Après ajout, sa progression apparaîtra ici.')}</p><div class="prof-home-empty-actions"><button class="primary" id="profEmptyAdd">+ ${tr('إضافة مادة أو قسم','Ajouter une matière ou une classe')}</button><button id="profJoinClass">🔗 ${tr('الانضمام برمز القسم','Rejoindre avec un code')}</button></div></div>`}</div></section>
 ${nav('home')}</div>`;
 bindTop(el);bindNav(el);requestAnimationFrame(()=>{try{window.scrollTo({top:0,left:0,behavior:'instant'})}catch{window.scrollTo(0,0)}});q('#profGoGrades',el).onclick=()=>{currentView='grades';renderGrades()};q('#profShowAllGrades',el)?.addEventListener('click',()=>{currentView='grades';renderGrades()});q('#profEmptyAdd',el)?.addEventListener('click',openAssignment);q('#profJoinClass',el)?.addEventListener('click',openJoinClass);qa('[data-home-grade-id]',el).forEach(b=>b.onclick=()=>openGrades(b.dataset.homeGradeId))
}

function renderGrades(classId='',term=1){
 currentView='grades';const el=root(),classes=displayClasses();
 const cls=classes.find(c=>String(c.id)===String(classId))||classes.find(c=>assignmentsForClass(c.id).length)||classes[0];
 const first=cls&&assignmentsForClass(cls.id)[0];if(first)return openGrades(first.id,term);
 const options=classes.map(c=>gradeClassOption(c,c===cls)).join('');
 el.innerHTML=`<div class="professor-shell prof-grade-reference">${topbar(tr('إدخال الدرجات','Saisie des notes'),'')}<section class="prof-grade-simple-head"><div><h1>${tr('إدخال الدرجات','Saisie des notes')}</h1></div></section><section class="professor-content prof-grade-teacher-style"><div class="prof-grade-context-selectors"><label><span>${tr('القسم','Classe')}</span><select id="pv2EmptyClass">${options}<option value="__add_class__">${tr('＋ إضافة قسم','＋ Ajouter une classe')}</option></select></label><label><span>${tr('المادة','Matière')}</span><button id="pv2EmptySubject" class="primary">${tr('＋ إضافة مادة','＋ Ajouter une matière')}</button></label></div>
 ${cls&&classManagementMode(cls)==='individual'?`<button type="button" id="pv2AddCurriculum">${tr('إضافة المواد المعتمدة دفعة واحدة','Ajouter toutes les matières officielles')}</button>`:''}
 <div class="professor-empty"><p>${tr('أضف مادة للبدء','Ajoutez une matière pour commencer')}</p></div></section>${archivedAssignmentsPanel()}${nav('grades')}</div>`;
 bindTop(el);bindNav(el);bindCollaborationActions(el);updateSyncStatus();
 q('#pv2EmptyClass',el).onchange=e=>{if(e.target.value==='__add_class__'){e.target.value=cls?.id||'';openAssignment('','new',true);return}renderGrades(e.target.value,term)};
 if(!cls)q('#pv2EmptyClass',el).onclick=()=>openAssignment('','new');
 q('#pv2AddCurriculum',el)?.addEventListener('click',e=>void addOfficialCurriculum(cls,e.currentTarget,()=>renderGrades(cls.id,term)));
 q('#pv2EmptySubject',el).onclick=()=>openAssignment(cls?.id||'',cls?'existing':'new');
}

function renderClasses(){
 currentView='students';const el=root();
 const cards=displayClasses().map(cls=>{
  const id=esc(cls.id),students=(cls.students||[]).length;
  return `<article class="prof-class-card prof-student-class-card compact-class">
   <div class="compact-class-summary">
    <b><bdi>${esc(classDisplayName(cls))}</bdi></b>
    <span>${students} ${tr('تلميذ','élève(s)')} · ${modeLabel(classManagementMode(cls))}</span>
   </div>
   <div class="compact-class-row">
    <button type="button" class="compact-class-open" data-manage-class="${id}">${professorMoreIcon('students')}${tr('عرض التلاميذ','Voir les élèves')}</button>
    <button type="button" class="compact-class-options" data-class-options="${id}">${professorMoreIcon('settings')}${tr('إدارة القسم','Gérer la classe')}</button>
   </div>
  </article>`;
 }).join('');
 el.innerHTML=`<div class="professor-shell prof-students-reference compact-classes">${topbar()}
  <section class="compact-classes-head">
   <h1>${tr('التلاميذ','Élèves')}</h1>
   <div><button type="button" class="primary" id="profClassAdd">+ ${tr('إضافة قسم','Ajouter une classe')}</button><button type="button" id="profClassJoin">${tr('الانضمام برمز','Rejoindre avec un code')}</button></div>
  </section>
  <section class="compact-classes-grid">${cards||`<p class="prof-muted">${tr('لا توجد أقسام بعد','Aucune classe pour le moment')}</p>`}</section>
  ${nav('students')}
 </div>`;
 bindTop(el);bindNav(el);
 q('#profClassAdd',el).onclick=()=>openAssignment('','new',true);
 q('#profClassJoin',el).onclick=openJoinClass;
 qa('[data-manage-class]',el).forEach(b=>b.onclick=()=>openClass(b.dataset.manageClass));
 qa('[data-class-options]',el).forEach(b=>b.onclick=()=>openClassManagement(b.dataset.classOptions));
}
function openClassManagement(selectedId=''){
 const classes=displayClasses(),fixedClass=classes.find(cls=>cls.id===selectedId);
 const m=modal(tr('إدارة القسم','Gérer la classe'),classes.length?`
  ${fixedClass?'':`<label>${tr('القسم','Classe')}<select id="profManageClassSelect">${classes.map(cls=>`<option value="${esc(cls.id)}">${esc(classDisplayName(cls))}</option>`).join('')}</select></label>`}
  <div id="profManageDetails" class="class-management-details"></div>
  <div id="profManageActions" class="class-management-actions"></div>
  <p class="professor-msg" role="status"></p>`:
  `<p>${tr('لا توجد أقسام بعد.','Aucune classe pour le moment.')}</p>`);
 if(!classes.length)return;
 const select=q('#profManageClassSelect',m.wrap),details=q('#profManageDetails',m.wrap),actions=q('#profManageActions',m.wrap),message=q('.professor-msg',m.wrap);
 const action=(id,icon,label)=>`<button type="button" id="${id}">${professorMoreIcon(icon)}<span>${label}</span></button>`;
 const update=()=>{
  const cls=fixedClass||classById(select.value),id=cls.id,link=linkFor(id),isPrivate=!cls.sharedClassId&&!link;
  details.innerHTML=`<strong><bdi>${esc(classDisplayName(cls))}</bdi></strong><small id="profManageMode">${modeLabel(classManagementMode(cls))} · ${cls.students?.length||0} ${tr('تلميذ','élève(s)')}</small>`;
  actions.innerHTML=`
   ${isPrivate||link?action('pv2ShareClass','link',link?tr('رمز القسم','Code de la classe'):tr('مشاركة القسم','Partager la classe')):''}
   ${isPrivate?action('profManageClassSettings','settings',tr('تغيير طريقة الإدارة','Changer le mode de gestion')):''}
   ${link?action('pv2ManageMembers','students',tr('المشاركون','Participants')):''}
   ${canLeaveProfessorClass(link)?action('profLeaveClass','logout',tr('مغادرة القسم','Quitter la classe')):''}
   ${link?.role==='owner'&&Number(link.memberCount)>1?`<small>${tr('انقل المسؤولية من قائمة المشاركين لتتمكن من المغادرة.','Transférez la responsabilité depuis les participants pour pouvoir quitter la classe.')}</small>`:''}`;
  message.textContent='';
  q('#pv2ShareClass',actions)?.addEventListener('click',()=>{m.close();void shareClass(id)});
  q('#pv2ManageMembers',actions)?.addEventListener('click',()=>{m.close();void openClassMembers(id)});
  q('#profManageClassSettings',actions)?.addEventListener('click',()=>{m.close();openClassSettings(id)});
  q('#profLeaveClass',actions)?.addEventListener('click',e=>void leaveProfessorClass(id,e.currentTarget,message));
 };
 if(select)select.onchange=update;
 update();
}
function openClassSubjects(id){
 const cls=classById(id);if(!cls)return;
 const subjects=assignmentsForClass(id);
 const m=modal(tr('إدارة المواد','Gérer les matières'),`<div class="prof-subject-chip-list">
  ${subjects.map(a=>`<button type="button" data-class-grade="${esc(a.id)}">${esc(profSubject(a.subject))} · ${tr('معامل','Coef.')} ${coefficientOf(a)}</button>`).join('')}
  ${classManagementMode(cls)==='individual'?`<button type="button" id="pv2AddCurriculum">${tr('إضافة المواد المعتمدة دفعة واحدة','Ajouter toutes les matières officielles')}</button>`:''}
  <button type="button" class="primary" id="pv2ManageAddSubject">+ ${tr('إضافة مادة','Ajouter une matière')}</button>
 </div>`);
 q('#pv2AddCurriculum',m.wrap)?.addEventListener('click',e=>void addOfficialCurriculum(cls,e.currentTarget,()=>{m.close();renderGrades(id)}));
 q('#pv2ManageAddSubject',m.wrap).onclick=()=>{m.close();openAssignment(id)};
 qa('[data-class-grade]',m.wrap).forEach(b=>b.onclick=()=>{m.close();openGrades(b.dataset.classGrade)});
}
async function addOfficialCurriculum(cls,button,onDone){
 if(!cls||classManagementMode(cls)!=='individual')return;
 button.disabled=true;
 try{
  if(!await flushGradeAutosave())throw Error('drafts_pending');
  const result=await api('/api/professor/classes/'+encodeURIComponent(cls.id)+'/official-subjects',{method:'POST',body:'{}'});
  await refreshProfile();
  if(result.added)onDone();
  else toast(tr('لا توجد مواد معتمدة جديدة لإضافتها.','Aucune nouvelle matière officielle à ajouter.'));
 }catch(e){
  const message=e.code==='professor_assignment_limit'?tr('بلغت الحد المسموح للمواد.','Le nombre maximal de matières est atteint.'):
   e.code==='professor_curriculum_required'?tr('حدد المستوى والشعبة أولًا.','Renseignez le niveau et la filière.'):
   tr('تعذر حفظ المواد.','Impossible d’enregistrer les matières.');
  toast(message);
 }finally{button.disabled=false}
}
function openClassSettings(id){
 const cls=classById(id);if(!cls)return;
 if(cls.sharedClassId||linkFor(id))return;
 const m=modal(tr('إعدادات القسم','Paramètres de la classe'),`<h3 dir="auto">${esc(classDisplayName(cls))}</h3>
   <label>${tr('اسم القسم','Nom de la classe')}<input id="pv2RenameClass" maxlength="100" value="${esc(cls.name)}"></label><label>${tr('إدارة النتائج','Gestion des résultats')}<select id="pv2ChangeManagement">${modeOptions()}</select></label><button type="button" class="primary" id="pv2SaveClassName">${tr('حفظ','Enregistrer')}</button><p class="professor-msg" role="status"></p>`);
 const management=q('#pv2ChangeManagement',m.wrap);management.value=classManagementMode(cls);
 q('#pv2SaveClassName',m.wrap).onclick=async e=>{
  const b=e.currentTarget,msg=q('.professor-msg',m.wrap),name=q('#pv2RenameClass',m.wrap).value.trim();
  if(!name){msg.textContent=tr('اكتب اسم القسم','Saisissez le nom de la classe');return}
  if(profile.classes.some(c=>c.id!==id&&c.name.trim().toLowerCase()===name.toLowerCase())){msg.textContent=tr('هذا الاسم مستخدم','Ce nom est déjà utilisé');return}
  const old=cls.name,oldMode=cls.managementMode,selected=management.value;
  if(selected==='collective'&&!confirm(tr('إنشاء رمز مشاركة لهذا القسم؟','Créer un code de partage pour cette classe ?')))return;
  b.disabled=true;cls.name=name;if(selected!=='collective')cls.managementMode=selected;
  try{await saveProfile();m.close();if(selected==='collective')await shareClass(id);else renderCurrent()}catch{cls.name=old;cls.managementMode=oldMode;msg.textContent=tr('تعذر الحفظ','Enregistrement impossible');b.disabled=false}
 };
}
function professorMoreIcon(name){
 const common='viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
 const icons={
  account:`<svg ${common}><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.6-4.1 3.2-6.3 7.5-6.3s6.9 2.2 7.5 6.3"/></svg>`,
  home:`<svg ${common}><path d="m4 10 8-6 8 6v10H4z"/><path d="M9 20v-6h6v6"/></svg>`,
  grades:`<svg ${common}><path d="m4 18 10-10 3 3L7 21H4z"/><path d="m13 9 2-2 3 3-2 2"/></svg>`,
  students:`<svg ${common}><circle cx="12" cy="8" r="3"/><path d="M5.5 20c.6-4 2.8-6 6.5-6s5.9 2 6.5 6"/><path d="M5 9.5a2.4 2.4 0 0 0-2 2.4M19 9.5a2.4 2.4 0 0 1 2 2.4"/></svg>`,
  reports:`<svg ${common}><path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>`,
  more:`<svg ${common}><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></svg>`,
  calendar:`<svg ${common}><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/></svg>`,
  class:`<svg ${common}><path d="M4 19V8l8-4 8 4v11"/><path d="M8 19v-5h8v5M9 10h.01M15 10h.01"/></svg>`,
  results:`<svg ${common}><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h8"/></svg>`,
  spark:`<svg ${common}><path d="m12 3 1.2 3.3L16.5 8l-3.3 1.2L12 12.5l-1.2-3.3L7.5 8l3.3-1.7z"/></svg>`,
  average:`<svg ${common}><path d="M5 18V9M10 18V5M15 18v-7M20 18V7"/></svg>`,
  complete:`<svg ${common}><circle cx="12" cy="12" r="9"/><path d="m8 12 2.6 2.6L16.5 9"/></svg>`,
  alert:`<svg ${common}><path d="M12 4 21 20H3z"/><path d="M12 9v5M12 17h.01"/></svg>`,
  school:`<svg ${common}><path d="M4 20V8l8-4 8 4v12"/><path d="M8 20v-5h3v5M14 11h2M14 15h2M7 11h1"/></svg>`,
  books:`<svg ${common}><path d="M4 5c3-.7 5.5-.1 8 1.7V20c-2.5-1.8-5-2.4-8-1.7z"/><path d="M20 5c-3-.7-5.5-.1-8 1.7V20c2.5-1.8 5-2.4 8-1.7z"/></svg>`,
  link:`<svg ${common}><path d="M9.5 14.5 14.5 9.5"/><path d="M7.3 17.7 5.2 19.8a4 4 0 0 1-5.6-5.6l3.1-3.1a4 4 0 0 1 5.6 0"/><path d="m16.7 6.3 2.1-2.1a4 4 0 0 1 5.6 5.6l-3.1 3.1a4 4 0 0 1-5.6 0"/></svg>`,
  refresh:`<svg ${common}><path d="M20 11a8 8 0 0 0-14.8-4L3 10"/><path d="M3 5v5h5"/><path d="M4 13a8 8 0 0 0 14.8 4L21 14"/><path d="M21 19v-5h-5"/></svg>`,
  language:`<svg ${common}><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>`,
  shield:`<svg ${common}><path d="M12 3 19 6v5c0 4.8-2.7 8-7 10-4.3-2-7-5.2-7-10V6z"/><path d="m9.5 12 1.7 1.7 3.6-4"/></svg>`,
  chat:`<svg ${common}><path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h.01M12 10h.01M16 10h.01"/></svg>`,
  install:`<svg ${common}><path d="M12 3v12"/><path d="m8 11 4 4 4-4"/><path d="M5 20h14"/></svg>`,
  logout:`<svg ${common}><path d="M10 4H5v16h5"/><path d="M13 8l4 4-4 4"/><path d="M17 12H8"/></svg>`,
  share:`<svg ${common}><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.5-4.4M8.2 13.2l7.5 4.4"/></svg>`,
  settings:`<svg ${common}><circle cx="12" cy="12" r="3"/><path d="M19.2 13.5a7.8 7.8 0 0 0 0-3l2-1.2-2-3.4-2.3.7a7.8 7.8 0 0 0-2.6-1.5L13.8 2H10l-.5 3.1a7.8 7.8 0 0 0-2.6 1.5l-2.3-.7-2 3.4 2 1.2a7.8 7.8 0 0 0 0 3l-2 1.2 2 3.4 2.3-.7a7.8 7.8 0 0 0 2.6 1.5l.5 3.1h3.8l.5-3.1a7.8 7.8 0 0 0 2.6-1.5l2.3.7 2-3.4z"/></svg>`,
  trash:`<svg ${common}><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>`
 };return icons[name]||''
}

function openProfessorAccountSettings(){
 const email=String(professorUser?.email||'').trim(),name=profName(professorUser?.name||'');
 const m=modal(tr('إعدادات الحساب','Paramètres du compte'),`<div class="prof-account-settings">
  <div class="prof-account-summary"><span>${professorMoreIcon('account')}</span><div><b>${esc(name||tr('الأستاذ','Professeur'))}</b><small dir="ltr">${esc(email||'—')}</small></div></div>
  <div class="prof-link-explain"><b>${tr('تغيير كلمة المرور','Changer le mot de passe')}</b><p>${tr('أدخل كلمة المرور الحالية ثم كلمة مرور جديدة لا تقل عن 8 أحرف.','Saisissez le mot de passe actuel puis un nouveau mot de passe d’au moins 8 caractères.')}</p></div>
  <label>${tr('كلمة المرور الحالية','Mot de passe actuel')}<input id="profCurrentPassword" type="password" autocomplete="current-password"></label>
  <label>${tr('كلمة المرور الجديدة','Nouveau mot de passe')}<input id="profNewPassword" type="password" autocomplete="new-password" minlength="8"></label>
  <label>${tr('تأكيد كلمة المرور الجديدة','Confirmer le nouveau mot de passe')}<input id="profConfirmPassword" type="password" autocomplete="new-password" minlength="8"></label>
  <button type="button" id="profRevokeSessions">${tr('تسجيل الخروج من الأجهزة الأخرى','Déconnecter les autres appareils')}</button><button class="primary" id="profSavePassword">${tr('حفظ كلمة المرور','Enregistrer le mot de passe')}</button><p class="professor-msg"></p>
 </div><button type="button" class="prof-account-delete-link" id="profMoreDelete">${tr('حذف الحساب','Supprimer le compte')}</button>`);
 q('#profMoreDelete',m.wrap).onclick=()=>{m.close();openProfessorDeleteAccount()};
 q('#profRevokeSessions',m.wrap).onclick=async()=>{const b=q('#profRevokeSessions',m.wrap),msg=q('.professor-msg',m.wrap),currentPassword=q('#profCurrentPassword',m.wrap).value;if(!currentPassword){msg.textContent=tr('أدخل كلمة المرور الحالية أولًا.','Saisissez d’abord le mot de passe actuel.');return}b.disabled=true;try{const r=await api('/api/account/sessions/revoke',{method:'POST',body:JSON.stringify({currentPassword})});professorUser=r.user;msg.textContent=tr('تم إغلاق الجلسات الأخرى، وهذه الجلسة ما زالت مفتوحة.','Les autres sessions sont fermées. Celle-ci reste ouverte.')}catch{msg.textContent=tr('تعذر تنفيذ الطلب. تحقق من كلمة المرور والاتصال.','Échec. Vérifiez le mot de passe et la connexion.')}finally{b.disabled=false}};
 q('#profSavePassword',m.wrap).onclick=async()=>{
  const currentPassword=q('#profCurrentPassword',m.wrap).value,password=q('#profNewPassword',m.wrap).value,confirmPassword=q('#profConfirmPassword',m.wrap).value,msg=q('.professor-msg',m.wrap),btn=q('#profSavePassword',m.wrap);
  if(password.length<8){msg.textContent=tr('كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل.','Le nouveau mot de passe doit contenir au moins 8 caractères.');return}
  if(password!==confirmPassword){msg.textContent=tr('تأكيد كلمة المرور غير مطابق.','La confirmation du mot de passe ne correspond pas.');return}
  btn.disabled=true;try{const r=await api('/api/account/password',{method:'POST',body:JSON.stringify({currentPassword,password})});if(r?.user)professorUser=r.user;m.close();toast(tr('تم تغيير كلمة المرور','Mot de passe modifié'))}catch(e){msg.textContent=e.code==='bad_password'?tr('كلمة المرور الحالية غير صحيحة.','Mot de passe actuel incorrect.'):tr('تعذر تغيير كلمة المرور.','Impossible de modifier le mot de passe.')}finally{btn.disabled=false}
 }
}

function openProfessorPrivacy(){
 const m=modal(tr('سياسة البرنامج','Politique de l’application'),`<div class="prof-info-sheet prof-policy-sheet">
  <span class="prof-info-icon privacy">${professorMoreIcon('shield')}</span>
  <h3>${tr('سياسة برنامج نتائجي','Politique de Nataiji')}</h3>
  <p><b>${tr('استخدام البرنامج:','Utilisation :')}</b> ${tr('نتائجي مخصص لإدارة الأقسام والتلاميذ والدرجات والتقارير المدرسية وفق صلاحيات الحساب.','Nataiji est destiné à la gestion des classes, élèves, notes et rapports scolaires selon les autorisations du compte.')}</p>
  <p><b>${tr('البيانات:','Données :')}</b> ${tr('تُستخدم بيانات الحساب والمؤسسة والأقسام والتلاميذ والدرجات لتشغيل وظائف التطبيق وحفظها ومزامنتها مع الحسابات المصرح لها فقط.','Les données du compte, de l’établissement, des classes, des élèves et des notes servent au fonctionnement, à la sauvegarde et à la synchronisation avec les comptes autorisés.')}</p>
  <p><b>${tr('المسؤولية:','Responsabilité :')}</b> ${tr('على المستخدم التأكد من صحة البيانات المدخلة والمحافظة على سرية كلمة المرور وعدم مشاركة صلاحياته مع غير المخولين.','L’utilisateur doit vérifier l’exactitude des données saisies, protéger son mot de passe et ne pas partager ses accès avec des personnes non autorisées.')}</p>
  <p><b>${tr('الحذف:','Suppression :')}</b> ${tr('يمكن حذف الحساب وبياناته من خيار حذف الحساب. الحذف النهائي لا يمكن التراجع عنه.','Le compte et ses données peuvent être supprimés depuis l’option correspondante. La suppression définitive est irréversible.')}</p>
  <button class="primary professor-x-inline">${tr('حسنًا','Fermer')}</button>
 </div>`);q('.professor-x-inline',m.wrap).onclick=m.close
}

function openProfessorSupport(){
 const wa='22234280062',email='bahmedou596@gmail.com',msg=encodeURIComponent('السلام عليكم، لدي ملاحظة أو أحتاج مساعدة في تطبيق نتائجي.');
 const m=modal(tr('الدعم والملاحظات','Support et commentaires'),`<div class="prof-support-sheet">
  <span class="prof-info-icon support">${professorMoreIcon('chat')}</span>
  <h3>${tr('الدعم والملاحظات','Support et commentaires')}</h3>
  <p>${tr('لأي مشكلة أو اقتراح أو ملاحظة، تواصل مباشرة مع إدارة تطبيق نتائجي.','Pour tout problème, suggestion ou commentaire, contactez directement l’administration de Nataiji.')}</p>
  <div class="prof-support-contact"><b>WhatsApp</b><span dir="ltr">+222 34 28 00 62</span></div>
  <a class="prof-support-link whatsapp" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${msg}">${tr('مراسلة الإدارة عبر WhatsApp','Contacter l’administration sur WhatsApp')}</a>
  <div class="prof-support-contact"><b>Email</b><span dir="ltr">${email}</span></div>
  <a class="prof-support-link email" href="mailto:${email}?subject=${encodeURIComponent('ملاحظة حول تطبيق نتائجي')}">${tr('إرسال بريد إلى الإدارة','Envoyer un e-mail à l’administration')}</a>
 </div>`);
 return m
}

async function openProfessorInstall(){
 if(professorInstallPrompt){
  try{professorInstallPrompt.prompt();const choice=await professorInstallPrompt.userChoice;if(choice?.outcome==='accepted')professorInstallPrompt=null;return}catch{}
 }
 const ua=navigator.userAgent||'',ios=/iPad|iPhone|iPod/i.test(ua);
 const m=modal(tr('تحميل التطبيق','Installer l’application'),`<div class="prof-info-sheet">
  <span class="prof-info-icon install">${professorMoreIcon('install')}</span>
  <h3>${tr('تحميل تطبيق نتائجي','Installer Nataiji')}</h3>
  <a class="prof-support-link" href="/download.html" target="_blank" rel="noopener">${tr('فتح صفحة تحميل التطبيق — Android وiPhone','Ouvrir la page de téléchargement — Android et iPhone')}</a>
  <p>${ios?tr('في Safari اضغط زر المشاركة ثم اختر «إضافة إلى الشاشة الرئيسية».','Dans Safari, touchez Partager puis « Sur l’écran d’accueil ».'):tr('إذا ظهر خيار «تثبيت التطبيق» في المتصفح استخدمه، أو اختر «إضافة إلى الشاشة الرئيسية».','Utilisez « Installer l’application » si votre navigateur le propose, sinon choisissez « Ajouter à l’écran d’accueil ».')}</p>
  <button class="primary professor-x-inline">${tr('فهمت','Compris')}</button>
 </div>`);q('.professor-x-inline',m.wrap).onclick=m.close
}

function professorShareUrl(){
 try{return new URL('/',window.location.href).href}catch{return window.location.href}
}
async function shareNataiji(){
 const url=professorShareUrl(),title='Nataiji | نتائجي',shareText=tr('جرّب تطبيق نتائجي لإدارة الأقسام والتلاميذ والدرجات والتقارير بسهولة.','Découvrez Nataiji pour gérer facilement les classes, les élèves, les notes et les rapports.');
 try{
  if(typeof navigator.share==='function'){
   await navigator.share({title,text:shareText,url});
   return
  }
 }catch(e){if(e?.name==='AbortError')return}
 try{
  if(navigator.clipboard?.writeText){
   await navigator.clipboard.writeText(shareText+'\n'+url);
   toast(tr('تم نسخ رابط نتائجي للمشاركة','Le lien Nataiji a été copié'));
   return
  }
 }catch{}
 const wa='https://wa.me/?text='+encodeURIComponent(shareText+'\n'+url);
 const m=modal(tr('مشاركة نتائجي','Partager Nataiji'),`<div class="prof-share-sheet">
  <span class="prof-info-icon share">${professorMoreIcon('share')}</span>
  <h3>${tr('شارك نتائجي','Partager Nataiji')}</h3>
  <p>${tr('أرسل رابط نتائجي إلى زملائك أو انسخه لمشاركته في أي تطبيق.','Envoyez le lien Nataiji à vos collègues ou copiez-le pour le partager dans toute application.')}</p>
  <label>${tr('رابط نتائجي','Lien Nataiji')}<input id="profShareUrl" readonly dir="ltr" value="${esc(url)}"></label>
  <div class="prof-share-actions"><a class="prof-support-link whatsapp" target="_blank" rel="noopener" href="${wa}">${tr('مشاركة عبر WhatsApp','Partager via WhatsApp')}</a><button class="primary" id="profCopyShareUrl">${tr('نسخ الرابط','Copier le lien')}</button></div>
  <p class="professor-msg"></p>
 </div>`);
 q('#profCopyShareUrl',m.wrap).onclick=async()=>{
  const input=q('#profShareUrl',m.wrap),msg=q('.professor-msg',m.wrap);
  try{
   if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(url);
   else{input.focus();input.select();document.execCommand('copy')}
   msg.textContent=tr('تم نسخ الرابط','Lien copié')
  }catch{input.focus();input.select();msg.textContent=tr('حدد الرابط وانسخه يدويًا','Sélectionnez le lien et copiez-le manuellement')}
 }
}

function openProfessorDeleteAccount(){
 const m=modal(tr('حذف الحساب','Supprimer le compte'),`<div class="prof-delete-sheet">
  <span class="prof-info-icon delete">${professorMoreIcon('trash')}</span>
  <h3>${tr('حذف الحساب نهائيًا','Supprimer définitivement le compte')}</h3>
  <p>${tr('سيتم حذف الحساب وبيانات الأستاذ المرتبطة به. هذا الإجراء لا يمكن التراجع عنه.','Le compte et les données professeur qui lui sont associées seront supprimés. Cette action est irréversible.')}</p>
  <label>${tr('كلمة المرور','Mot de passe')}<input id="profDeletePassword" type="password" autocomplete="current-password"></label>
  <label>${tr('اكتب «حذف» للتأكيد','Saisissez « DELETE » pour confirmer')}<input id="profDeleteConfirm" autocomplete="off" placeholder="${fr()?'DELETE':'حذف'}"></label>
  <button class="prof-delete-confirm" id="profDeleteAccountNow">${tr('حذف الحساب نهائيًا','Supprimer définitivement')}</button><p class="professor-msg"></p>
 </div>`);
 q('#profDeleteAccountNow',m.wrap).onclick=async()=>{
  const password=q('#profDeletePassword',m.wrap).value,confirm=q('#profDeleteConfirm',m.wrap).value.trim(),msg=q('.professor-msg',m.wrap),btn=q('#profDeleteAccountNow',m.wrap);
  if(!password||!confirm){msg.textContent=tr('أدخل كلمة المرور وكلمة التأكيد.','Saisissez le mot de passe et la confirmation.');return}
  btn.disabled=true;try{await api('/api/account',{method:'DELETE',body:JSON.stringify({password,confirm})});gradeJournal?.clear();await gradeJournal?.settled();await window.nataijiClearSchoolGradeDrafts?.(currentUser?.id);localStorage.removeItem('nataiji-data');localStorage.removeItem('nataiji-active-user');location.reload()}catch(e){msg.textContent=e.code==='bad_password'?tr('كلمة المرور غير صحيحة.','Mot de passe incorrect.'):tr('تعذر حذف الحساب. تحقق من كلمة التأكيد ثم أعد المحاولة.','Impossible de supprimer le compte. Vérifiez la confirmation puis réessayez.')}finally{btn.disabled=false}
 }
}

function renderMore(){
 currentView='more';const el=root();
 const row=(id,icon,title)=>`<button type="button" id="${id}" class="prof-more-compact-row">${professorMoreIcon(icon)}<span>${title}</span><span class="prof-more-compact-arrow" aria-hidden="true">${fr()?'›':'‹'}</span></button>`;
 const group=(id,title,rows)=>`<section class="prof-more-group" aria-labelledby="${id}"><h2 id="${id}">${title}</h2><div>${rows}</div></section>`;
 el.innerHTML=`<div class="professor-shell prof-more-compact">${topbar()}
  <h1>${tr('المزيد','Plus')}</h1>
  ${group('profMoreTeaching',tr('الأدوات التعليمية','Outils pédagogiques'),
   row('profMoreKoutoubi','books',tr('التحضير والكتب','Préparations et manuels'))+
   row('profMoreFamily','students',tr('التقييم اليومي وشهادات التكريم','Évaluation quotidienne et certificats')))}
  ${group('profMoreWork',tr('إدارة العمل','Gestion du travail'),
   row('profMoreClasses','class',tr('إدارة الأقسام','Gestion des classes'))+
   row('profMoreSettings','school',tr('إعدادات المؤسسة','Paramètres de l’établissement'))+
   row('profMoreInstitution','link',tr('ربط بمؤسسة','Rejoindre un établissement')))}
  ${group('profMoreData',tr('الحساب والبيانات','Compte et données'),
   row('profMoreAccount','account',tr('إعدادات الحساب','Paramètres du compte'))+
   row('profMoreBackup','shield',tr('النسخ الاحتياطي والمزامنة','Sauvegarde et synchronisation'))+
   row('profMoreLang','language',tr('اللغة','Langue')+' · '+(fr()?'Français':'العربية')))}
  ${group('profMoreHelp',tr('التطبيق والمساعدة','Application et aide'),
   row('profMoreAppUpdate','refresh',tr('تحديث التطبيق','Mettre à jour l’application'))+
   row('profMoreShare','share',tr('مشاركة نتائجي','Partager Nataiji'))+
   (professorIsWebsite()?row('profMoreInstall','install',tr('تحميل التطبيق','Installer l’application')):'')+
   row('profMoreSupport','chat',tr('الدعم والملاحظات','Support et commentaires'))+
   row('profMorePrivacy','shield',tr('سياسة الخصوصية والاستخدام','Confidentialité et conditions d’utilisation')))}
  ${row('profMoreLogout','logout',tr('تسجيل الخروج','Déconnexion'))}
  ${nav('more')}
 </div>`;
 bindTop(el);bindNav(el);
 q('#profMoreFamily',el).onclick=()=>window.NataijiFamily?.openProfessor(professorUser,profile);
  q('#profMoreBackup',el).onclick=()=>reviewGradeDrafts(true);
 q('#profMoreAccount',el).onclick=openProfessorAccountSettings;
 q('#profMoreSettings',el).onclick=openSettings;
 q('#profMoreInstitution',el).onclick=()=>window.NataijiDirector?.joinInstitution();
 q('#profMoreClasses',el).onclick=()=>openClassManagement();
 q('#profMoreAppUpdate',el).onclick=()=>{
  if(window.nataijiCanReloadApp?.()===false){toast(tr('احفظ عملك أولًا','Enregistrez votre travail d’abord'));return}
  location.assign('/refresh.html')
 };
 q('#profMoreLang',el).onclick=async()=>{await flushGradeAutosave();toggleLanguage()};
 q('#profMoreShare',el).onclick=shareNataiji;
 q('#profMorePrivacy',el).onclick=openProfessorPrivacy;
 q('#profMoreSupport',el).onclick=openProfessorSupport;
 q('#profMoreInstall',el)?.addEventListener('click',openProfessorInstall);
 q('#profMoreLogout',el).onclick=async()=>{await flushGradeAutosave();logout()};

}

function needsProfessorOnboarding(){return !profile.onboardingComplete&&!profile.classes.length&&!profile.assignments.length&&!profile.schoolName.trim()}
function profPlacePair(key){const ar=String(profile[key]||'').trim();return{ar,fr:String(profile[key+'Fr']||'').trim()||profTranslit(ar)}}
function openSettings(onboarding=false){
 onboarding=onboarding===true;
 const generatedSchoolFr=profile.schoolNameFr||profSchoolFrAuto(profile.schoolName);
 const m=modal(onboarding?tr('استكمال بيانات المؤسسة','Compléter les informations de l’établissement'):tr('إعدادات الأستاذ','Paramètres du professeur'),`<div class="prof-link-explain"><b>${tr('بيانات الكشوف الرسمية','Informations des relevés officiels')}</b><p>${tr('ستظهر هذه البيانات في كشف التلميذ ولائحة القسم. اسم المؤسسة بالفرنسية يُنشأ تلقائيًا: إعدادية = Collège، ثانوية = Lycée، مدرسة = École.','Ces informations apparaîtront sur les bulletins et listes. Le nom français est généré automatiquement : إعدادية = Collège, ثانوية = Lycée, مدرسة = École.')}</p></div><label>${tr('اسم المؤسسة','Établissement')}<input id="pv2School" value="${esc(profile.schoolName)}" maxlength="160"></label><label>${tr('اسم المؤسسة بالفرنسية','Établissement en français')}<input id="pv2SchoolFr" value="${esc(generatedSchoolFr)}" maxlength="160"><small>${tr('يُحدّث تلقائيًا ما لم تعدّله يدويًا.','Mis à jour automatiquement sauf modification manuelle.')}</small></label><label>${tr('الإدارة الجهوية للتربية بولاية (اكتب اسم الولاية فقط)','Direction régionale de l’Éducation (saisissez uniquement la wilaya)')}<input id="pv2Region" value="${esc(profile.region)}" maxlength="160"></label><label>${tr('الإدارة الجهوية بالفرنسية (اختياري — تُولد تلقائيًا إذا تُركت فارغة)','Direction régionale en français (facultatif — générée automatiquement si vide)')}<input id="pv2RegionFr" value="${esc(profile.regionFr)}" maxlength="160"></label><label>${tr('المقاطعة','Moughataa')}<input id="pv2District" value="${esc(profile.district)}" maxlength="160"></label><label>${tr('المقاطعة بالفرنسية (اختياري)','Moughataa en français (facultatif)')}<input id="pv2DistrictFr" value="${esc(profile.districtFr)}" maxlength="160"></label><label>${tr('الرقم المدرسي للمؤسسة (اختياري)','N° scolaire de l’établissement (facultatif)')}<input id="pv2SchoolNns" value="${esc(profile.schoolNns)}" maxlength="80" dir="ltr"></label><label>${tr('السنة الدراسية','Année scolaire')}<input id="pv2Year" value="${esc(profile.year)}" maxlength="40" dir="ltr" placeholder="2026-2027"></label><button type="button" id="pv2RegenerateFrench">${tr('إعادة التوليد من العربية','Régénérer le français depuis l’arabe')}</button><button class="primary" id="pv2SaveSettings">${tr('حفظ','Enregistrer')}</button><p class="professor-msg"></p>`);
 // Keep manually corrected French values; regenerating is always an explicit user action.
 const pairs=[['School','schoolName',profSchoolFrAuto],['Region','region',profTranslit],['District','district',profTranslit]].map(([id,key,generate])=>{
  const ar=q('#pv2'+id,m.wrap),frInput=q('#pv2'+id+'Fr',m.wrap),previous=String(profile[key+'Fr']||'').trim();
  let manual=!!previous&&previous!==generate(profile[key]);
  if(!previous)frInput.value=generate(ar.value);
  ar.addEventListener('input',()=>{if(!manual)frInput.value=generate(ar.value)});
  frInput.addEventListener('input',()=>{manual=!!frInput.value.trim()});
  return{ar,frInput,generate,reset(){manual=false;frInput.value=generate(ar.value)}}
 });
 q('#pv2RegenerateFrench',m.wrap).onclick=()=>{pairs.forEach(p=>p.reset());q('.professor-msg',m.wrap).textContent=tr('تم تحديث الاقتراحات دون حفظ؛ راجعها ثم احفظ.','Suggestions actualisées sans enregistrement ; vérifiez puis enregistrez.')};
 const schoolAr=pairs[0].ar,schoolFr=pairs[0].frInput;
 q('#pv2SaveSettings',m.wrap).onclick=async()=>{
  const b=q('#pv2SaveSettings',m.wrap),msg=q('.professor-msg',m.wrap);b.disabled=true;
  if(onboarding){const missing=['pv2School','pv2Region','pv2District'].map(id=>q('#'+id,m.wrap)).find(input=>!input.value.trim());if(missing){msg.textContent=tr('أكمل المؤسسة وولاية الإدارة الجهوية والمقاطعة.','Renseignez l’établissement, la wilaya de la direction régionale et la moughataa.');missing.focus();b.disabled=false;return}}
  const previous=structuredClone(profile);
  profile.schoolName=schoolAr.value.trim();profile.schoolNameFr=schoolFr.value.trim()||profSchoolFrAuto(profile.schoolName);
  profile.region=pairs[1].ar.value.trim();profile.regionFr=pairs[1].frInput.value.trim()||pairs[1].generate(profile.region);
  profile.district=pairs[2].ar.value.trim();profile.districtFr=pairs[2].frInput.value.trim()||pairs[2].generate(profile.district);
  if(onboarding)profile.onboardingComplete=true;
  profile.schoolNns=q('#pv2SchoolNns',m.wrap).value.trim();profile.year=q('#pv2Year',m.wrap).value.trim();
  try{await saveProfile(tr('تم حفظ الإعدادات','Paramètres enregistrés'));m.close();renderCurrent()}catch{profile=normalize(previous);msg.textContent=tr('تعذر الحفظ، أعد المحاولة.','Enregistrement impossible, réessayez.')}finally{b.disabled=false}
 }
}
function openAssignment(preselectClass='',forcedMode='',classOnly=false){
 if(typeof preselectClass!=='string')preselectClass='';const returnView=currentView,levels=academicCatalog.levels||[],classes=displayClasses();
 const opts=classes.map(c=>`<option value="${esc(c.id)}" ${preselectClass===c.id?'selected':''}>${linkFor(c.id)?esc(tr('مشترك · ','Partagée · ')):''}${esc(classDisplayName(c))}</option>`).join('');
 const levelOpts=levels.map(l=>`<option value="${esc(l.code)}">${esc(l.code)} — ${esc(fr()?l.fr:l.ar)}</option>`).join('');
 let mode=forcedMode==='new'?'new':forcedMode==='existing'?'existing':(preselectClass||classes.length?'existing':'new');
 const m=modal(classOnly?tr('إضافة قسم','Ajouter une classe'):preselectClass?tr('إضافة مادة إلى القسم','Ajouter une matière à la classe'):tr('إضافة مادة أو قسم','Ajouter une matière ou une classe'),`
 <div class="prof-assignment-mode" role="tablist" ${classOnly?'hidden':''}>
  <button type="button" data-assignment-mode="existing">${tr('إضافة مادة لقسم موجود','Ajouter à une classe')}</button>
  <button type="button" data-assignment-mode="new">${tr('إنشاء قسم جديد','Créer une classe')}</button>
 </div>
 <div class="prof-link-explain prof-assignment-help" ${classOnly?'hidden':''}><p>${tr('اختر المستوى ثم المادة. المواد الرسمية ومعاملاتها تظهر تلقائيًا، والمعامل اليدوي يظهر فقط عند إضافة مادة أخرى.','Choisissez le niveau puis la matière. Les matières officielles et leurs coefficients sont automatiques ; le coefficient manuel n’apparaît que pour une autre matière.')}</p></div>
 <label id="pv2ExistingClassLabel">${tr('القسم','Classe')}<select id="pv2Class">${opts}</select></label>
 <label id="pv2NewClassLabel">${tr('اسم القسم','Nom de la classe')}<input id="pv2NewClass" maxlength="100" placeholder="${tr('مثال: 5AS-C-A','Ex. 5AS-C-A')}"></label>
 <label id="pv2ManagementLabel">${tr('طريقة إدارة القسم','Gestion de la classe')}<select id="pv2Management">${modeOptions()}</select></label>
 <label id="pv2LevelLabel">${tr('المستوى','Niveau')}<select id="pv2Level"><option value="">${tr('اختر المستوى','Choisir le niveau')}</option>${levelOpts}</select><small>${tr('1AS، 2AS، 3AS، 5AS، 6AS، 7AS','1AS, 2AS, 3AS, 5AS, 6AS, 7AS')}</small></label>
 <label id="pv2BranchLabel" style="display:none">${tr('الشعبة','Filière')}<select id="pv2Branch"></select><small id="pv2BranchHint"></small></label>
 <label id="pv2SubjectLabel" ${classOnly?'hidden':''}>${tr('المادة','Matière')}<select id="pv2Subject"><option value="">${tr('اختر المادة','Choisir la matière')}</option></select></label>
 <label id="pv2CustomSubjectLabel" style="display:none">${tr('مادة أخرى','Autre matière')}<input id="pv2CustomSubject" maxlength="100"></label>
 <label id="pv2CoefficientLabel" style="display:none">${tr('المعامل','Coefficient')}<input id="pv2Coefficient" type="number" inputmode="decimal" min="0.25" max="20" step="0.25" value="1"><small id="pv2CoefficientHint"></small></label>
 <button class="primary" id="pv2SaveAssignment">${classOnly?tr('إنشاء القسم','Créer la classe'):tr('إضافة المادة','Ajouter la matière')}</button><p class="professor-msg"></p>`);
 m.wrap.classList.add('prof-assignment-modal');
 const sel=q('#pv2Class',m.wrap),existingLabel=q('#pv2ExistingClassLabel',m.wrap),newLabel=q('#pv2NewClassLabel',m.wrap),levelSel=q('#pv2Level',m.wrap),levelLabel=q('#pv2LevelLabel',m.wrap),branchLabel=q('#pv2BranchLabel',m.wrap),branchSel=q('#pv2Branch',m.wrap),branchHint=q('#pv2BranchHint',m.wrap),subjectSel=q('#pv2Subject',m.wrap),customLabel=q('#pv2CustomSubjectLabel',m.wrap),customInput=q('#pv2CustomSubject',m.wrap),coefLabel=q('#pv2CoefficientLabel',m.wrap),coef=q('#pv2Coefficient',m.wrap),coefHint=q('#pv2CoefficientHint',m.wrap);
 if(preselectClass)sel.value=preselectClass;else if(mode==='existing'&&!sel.value&&sel.options.length)sel.selectedIndex=0;
 const modeButtons=qa('[data-assignment-mode]',m.wrap);
 const currentClass=()=>mode==='existing'&&sel.value?classById(sel.value):null;
 const currentBranch=()=>{const cls=currentClass();return normalizedBranchCode(cls?.branchCode||branchSel.value||'')};
 const syncCoefficient=()=>{
  customLabel.style.display=subjectSel.value==='__other__'?'grid':'none';
  const cls=currentClass(),levelCode=cls?.levelCode||inferredLevelCode(cls?.name)||levelSel.value,branchCode=currentBranch(),spec=catalogSubject(levelCode,subjectSel.value,branchCode),manual=subjectSel.value==='__other__'||(subjectSel.value&&!spec?.official);
  if(spec?.official){coef.value=spec.coefficient;coef.readOnly=true;coefHint.textContent=tr('المعامل الرسمي يُطبق تلقائيًا.','Le coefficient officiel est appliqué automatiquement.')}
  else{coef.readOnly=false;if(!Number(coef.value)||Number(coef.value)<=0)coef.value='1';coefHint.textContent=manual?tr('اكتب معامل المادة غير الرسمية.','Saisissez le coefficient de la matière non officielle.') : ''}
  coefLabel.style.display=manual?'grid':'none'
 };
 const syncSubjects=()=>{
  const cls=currentClass(),knownLevel=cls?.levelCode||inferredLevelCode(cls?.name),levelCode=knownLevel||levelSel.value,level=catalogLevel(levelCode);
  existingLabel.style.display=mode==='existing'?'grid':'none';newLabel.style.display=mode==='new'?'grid':'none';
  q('#pv2ManagementLabel',m.wrap).hidden=mode!=='new';
  levelLabel.style.display=mode==='new'||!knownLevel?'grid':'none';levelSel.disabled=!!knownLevel;if(knownLevel)levelSel.value=knownLevel;
  const branches=Array.isArray(level?.branches)?level.branches:[],previousBranch=currentBranch(),knownBranch=normalizedBranchCode(cls?.branchCode||'');
  branchLabel.style.display=branches.length&&(mode==='new'||!knownBranch)?'grid':'none';
  if(branches.length){
   branchSel.innerHTML=branches.map(b=>`<option value="${esc(b.code)}">${esc(b.code)} — ${esc(fr()?b.fr:b.ar)}</option>`).join('');
   const desired=normalizedBranchCode(knownBranch||previousBranch||branches[0]?.code||'');
   if([...branchSel.options].some(o=>o.value===desired))branchSel.value=desired;
   branchSel.disabled=!!knownBranch;
   const selected=branches.find(b=>b.code===branchSel.value);branchHint.textContent=selected?.expectedCoefficientTotal?tr('مجموع المعاملات: ','Total des coefficients : ')+selected.expectedCoefficientTotal:''
  }else{branchSel.innerHTML='';branchSel.disabled=false;branchHint.textContent=''}
  const branchCode=branches.length?(knownBranch||branchSel.value):'',subjects=catalogSubjects(levelCode,branchCode),previous=subjectSel.value;
  subjectSel.innerHTML=`<option value="">${tr('اختر المادة','Choisir la matière')}</option>`+subjects.map(x=>`<option value="${esc(x.key)}">${esc(fr()?x.fr:x.ar)}${x.official?' · ×'+x.coefficient:''}</option>`).join('')+`<option value="__other__">${tr('مادة أخرى…','Autre matière…')}</option>`;
  if([...subjectSel.options].some(o=>o.value===previous))subjectSel.value=previous;
  syncCoefficient()
 };
 const setMode=next=>{
  if(next==='existing'&&!classes.length)next='new';mode=next;
  modeButtons.forEach(b=>b.classList.toggle('on',b.dataset.assignmentMode===mode));
  if(mode==='existing'&&!sel.value&&sel.options.length)sel.selectedIndex=0;
  syncSubjects()
 };
 modeButtons.forEach(b=>b.onclick=()=>setMode(b.dataset.assignmentMode));
 sel.onchange=syncSubjects;levelSel.onchange=syncSubjects;branchSel.onchange=syncSubjects;subjectSel.onchange=syncCoefficient;setMode(mode);
 q('#pv2SaveAssignment',m.wrap).onclick=async e=>{
  const management=q('#pv2Management',m.wrap).value;
  const msg=q('.professor-msg',m.wrap),className=q('#pv2NewClass',m.wrap).value.trim(),existing=currentClass(),levelCode=existing?.levelCode||inferredLevelCode(existing?.name)||levelSel.value,level=catalogLevel(levelCode),branches=Array.isArray(level?.branches)?level.branches:[],branchCode=normalizedBranchCode(existing?.branchCode||branchSel.value||''),spec=catalogSubject(levelCode,subjectSel.value,branchCode),custom=customInput.value.trim(),subjectKey=spec?.key||'',subject=spec?.ar||(subjectSel.value==='__other__'?custom:''),official=spec?.official?Number(spec.coefficient):null,coefficient=official??Number(coef.value);
  if(mode==='existing'&&!existing){msg.textContent=tr('اختر القسم أولًا','Choisissez d’abord la classe');return}
  if(!levelCode||!level){msg.textContent=tr('اختر المستوى أولًا','Choisissez d’abord le niveau');return}
  if(branches.length&&!branchCode){msg.textContent=tr('اختر الشعبة أولًا','Choisissez d’abord la filière');return}
  if(!classOnly&&!subject){msg.textContent=tr('اختر المادة أو اكتب مادة أخرى','Choisissez une matière ou saisissez une autre matière');return}
  if(mode==='new'&&!className){msg.textContent=tr('اكتب اسم القسم','Saisissez le nom de la classe');return}
  if(!classOnly&&(!Number.isFinite(coefficient)||coefficient<=0||coefficient>20)){msg.textContent=tr('أدخل معاملًا صحيحًا أكبر من 0','Saisissez un coefficient valide supérieur à 0');return}
  if(mode==='new'&&profile.classes.some(c=>c.name.trim().toLowerCase()===className.toLowerCase())){msg.textContent=tr('هذا الاسم مستخدم','Ce nom est déjà utilisé');return}
  if(classOnly){
   const id=uid(),button=q('#pv2SaveAssignment',m.wrap);button.disabled=true;
   profile.classes.push({id,name:className,levelCode,branchCode,students:[],sharedClassId:'',managementMode:management==='individual'?'individual':'own'});
   try{await saveProfile();m.close();if(returnView==='grades'||returnView.startsWith('grade:'))renderGrades(id);else openClass(id);if(management==='collective')await shareClass(id)}catch{profile.classes=profile.classes.filter(c=>c.id!==id);msg.textContent=tr('تعذر الحفظ','Enregistrement impossible');button.disabled=false}
   return
  }
  const snapshot=structuredClone(profile);let cls=existing,classId=existing?.id||'';
  if(!cls){
   classId=uid();cls={id:classId,name:className,levelCode,branchCode,students:[],sharedClassId:'',managementMode:management==='individual'?'individual':'own'};profile.classes.push(cls);
  }
  cls.levelCode=levelCode;if(branches.length)cls.branchCode=branchCode;else cls.branchCode='';
  if(profile.assignments.some(a=>!a.archived&&a.classId===classId&&((subjectKey&&a.subjectKey===subjectKey)||(!subjectKey&&a.subject.trim().toLowerCase()===subject.toLowerCase())))){msg.textContent=tr('هذه المادة موجودة في هذا القسم بالفعل','Cette matière existe déjà pour cette classe');return}
  const newAssignment={id:uid(),subject,classId,subjectKey,coefficient:Math.round(coefficient*100)/100,coefficientSource:official!=null?'official':'manual'};profile.assignments.push(newAssignment);e.currentTarget.disabled=true;const saveButton=e.currentTarget;
  try{await saveProfile(tr('تمت إضافة المادة للقسم','Matière ajoutée à la classe'));m.close();if(!existing&&management==='collective'){openGrades(newAssignment.id);await shareClass(classId);return}const gradeMatch=String(returnView||'').match(/^grade:[^:]+:([123])$/);if(gradeMatch)return openGrades(newAssignment.id,Number(gradeMatch[1]));if(returnView==='grades')return openGrades(newAssignment.id);if(preselectClass)return openClass(classId);if(returnView==='students'||returnView==='classes')return renderClasses();if(returnView==='more')return renderMore();renderHome()}catch(e){profile=normalize(snapshot);saveButton.disabled=false;msg.textContent=e.code==='shared_subject_taken'?tr('هذه المادة مسجلة بالفعل عند أستاذ آخر داخل نفس القسم الجماعي. لا يمكن تكرار مالك المادة.','Cette matière appartient déjà à un autre professeur dans la même classe collective. Un seul propriétaire est autorisé.'):tr('تعذر الحفظ','Enregistrement impossible')}
 }
}

function openJoinClass(){
 const opts=profile.classes.filter(c=>!c.sharedClassId&&!linkFor(c.id)).map(c=>`<option value="${esc(c.id)}">${esc(profClass(c.name))}</option>`).join('');
 const m=modal(tr('الانضمام إلى قسم جماعي','Rejoindre une classe collective'),`<div class="prof-link-explain"><b>🔗 ${tr('ما الذي تتم مشاركته؟','Qu’est-ce qui est partagé ?')}</b><p>${tr('الرمز يوحّد القسم وقائمة التلاميذ والنتائج النهائية. تبقى موادك ودرجاتك خاصة بحسابك ولا يستطيع أستاذ آخر تعديلها.','Le code unifie la classe, la liste des élèves et les résultats finaux. Vos matières et vos notes restent propres à votre compte et aucun autre professeur ne peut les modifier.')}</p></div><label>${tr('رمز القسم','Code de classe')}<input id="pv2JoinCode" dir="ltr" maxlength="35" placeholder="CL-••••••••••••••••••••••••••••••••"></label><label>${tr('اربطه بقسم موجود عندي (اختياري)','Le relier à une classe existante (facultatif)')}<select id="pv2JoinLocal"><option value="">${tr('إنشاء القسم تلقائيًا','Créer la classe automatiquement')}</option>${opts}</select></label><button class="primary" id="pv2JoinNow">${tr('الانضمام إلى القسم','Rejoindre la classe')}</button><p class="professor-msg"></p>`);
 q('#pv2JoinNow',m.wrap).onclick=async()=>{const b=q('#pv2JoinNow',m.wrap),msg=q('.professor-msg',m.wrap),code=q('#pv2JoinCode',m.wrap).value.trim().toUpperCase();if(!/^CL-(?:[A-F0-9]{8}|[A-F0-9]{32})$/.test(code)){msg.textContent=tr('اكتب رمز القسم كاملًا كما أرسله لك مالكه','Saisissez le code complet envoyé par le propriétaire');return}b.disabled=true;try{const r=await api('/api/professor/classes/join',{method:'POST',body:JSON.stringify({code,localClassId:q('#pv2JoinLocal',m.wrap).value})});profile=normalize(r.profile);links=r.classLinks||{};m.close();toast(tr('تم ربط القسم بنجاح','Classe liée avec succès'));currentView='students';renderClasses()}catch(e){msg.textContent=e.code==='invalid_class_code'?tr('الرمز غير صحيح أو لم يعد صالحًا','Code invalide ou indisponible'):e.code==='professor_class_already_linked'?tr('هذا القسم مرتبط بالفعل بقسم آخر','Cette classe est déjà liée à une autre classe'):e.code==='class_contains_records'?tr('تختلف لائحة هذا القسم عن اللائحة المشتركة. اختر قسمًا فارغًا أو انضم دون ربط القسم الحالي.','La liste de cette classe diffère de la liste partagée. Choisissez une classe vide ou rejoignez sans lier la classe actuelle.'):e.code==='shared_subject_taken'?tr('إحدى مواد هذا القسم يديرها بالفعل أستاذ آخر.','Un autre professeur gère déjà une des matières de cette classe.'):tr('تعذر ربط القسم','Impossible de lier la classe')}finally{b.disabled=false}}
}
async function shareClass(localClassId){
 const cls=classById(localClassId);if(!cls)return;const m=modal(tr('مشاركة القسم','Partager la classe'),`<div class="prof-code-loading">${tr('جاري إنشاء/تحميل رمز الربط…','Création/chargement du code…')}</div>`);
 try{const r=await api('/api/professor/classes/'+encodeURIComponent(localClassId)+'/share',{method:'POST',body:'{}'});profile=normalize(r.profile||profile);await refreshProfile();const code=r.code||linkFor(localClassId)?.joinCode||'';q('.professor-modal-body',m.wrap).innerHTML=`<div class="prof-share-success"><span>🔗</span><h3>${esc(profClass(cls.name))}</h3><p>${tr('أرسل هذا الرمز لكل أستاذ يدرّس نفس القسم. سيظهر لهم نفس التلاميذ، وتُجمع نتائج موادهم تلقائيًا في لائحة واحدة، مع بقاء درجات كل أستاذ مستقلة.','Envoyez ce code à chaque professeur de la même classe. Ils verront les mêmes élèves et les résultats de leurs matières seront regroupés automatiquement dans une seule liste, tout en gardant les notes de chacun indépendantes.')}</p><div class="prof-class-code" dir="ltr">${esc(code)}</div><button class="primary" id="pv2CopyCode">${tr('نسخ الرمز','Copier le code')}</button><small>${professorCount(Number(r.memberCount||1))}</small></div>`;q('#pv2CopyCode',m.wrap).onclick=async()=>{try{await navigator.clipboard.writeText(code);toast(tr('تم نسخ الرمز','Code copié'))}catch{toast(code)}};renderCurrent()}catch{q('.professor-modal-body',m.wrap).innerHTML=`<p class="professor-msg">${tr('تعذر إنشاء رمز الربط','Impossible de créer le code')}</p>`}
}
function openClass(id){
 const cls=classById(id);if(!cls)return;currentView='class:'+id;const el=root(),l=linkFor(id),canManageRoster=!l||l.role==='owner';
 const studentCards=(cls.students||[]).map((s,i)=>{const names=profStudentNamePair(s),call=Number(s.callNumber)||null,search=[names.ar,names.fr,s.nns,call].join(' ').toLowerCase(),primaryName=fr()?(names.fr||names.ar):(names.ar||names.fr),secondaryName=fr()?(names.ar||names.fr):(names.fr||names.ar),primaryDir=fr()?'ltr':'rtl',secondaryDir=fr()?'rtl':'ltr',nameMode=fr()?'is-fr':'is-ar';return `<article class="prof-student-row prof-student-card" data-prof-student-card data-call="${call??10000+i}" data-name="${esc(String(primaryName||'').toLowerCase())}" data-search="${esc(search)}" data-sex="${esc(s.sex||'')}">
  <div class="prof-student-card-main"><span class="prof-student-number">${esc(call??'—')}</span><div class="prof-student-names ${nameMode}"><b dir="${primaryDir}">${esc(primaryName||'—')}</b><small dir="${secondaryDir}">${esc(secondaryName||'—')}</small></div></div>
  ${canManageRoster?`<footer class="prof-student-actions"><button type="button" class="prof-student-edit" data-edit-student="${esc(s.id)}">${tr('تعديل','Modifier')}</button><button type="button" class="prof-student-delete" data-remove-student="${esc(s.id)}">${tr('حذف','Supprimer')}</button></footer>`:''}
 </article>`}).join('');
 const repeatedCalls=duplicatedProfessorCalls(cls),canCopy=!l&&profile.classes.some(c=>c.id!==id&&!c.sharedClassId&&!linkFor(c.id)),canRepair=!l&&repeatedCalls;
 el.innerHTML=`<div class="professor-shell compact-roster">${topbar()}
  <section class="compact-roster-head">
   <button type="button" id="pv2BackClasses" class="prof-back-inline">${fr()?'‹':'›'} ${tr('الأقسام','Classes')}</button>
   <h1><bdi>${esc(classDisplayName(cls))}</bdi></h1>
   <small id="profStudentCount">${(cls.students||[]).length} ${tr('تلميذ','élève(s)')}</small>
  </section>
  ${canManageRoster?`<div class="compact-roster-actions"><button type="button" class="primary" id="pv2AddStudent">+ ${tr('إضافة تلميذ','Ajouter un élève')}</button><button type="button" id="pv2ImportStudents">${tr('استيراد صورة أو PDF','Importer photo ou PDF')}</button></div>`:
  `<p class="compact-roster-lock">${tr('تعديل اللائحة متاح لمسؤول القسم.','Le responsable de la classe peut modifier la liste.')}</p>`}
  <div class="compact-roster-toolbar">
   <input id="profStudentSearch" type="search" autocomplete="off" aria-label="${tr('بحث بالاسم أو الرقم المدرسي','Rechercher par nom ou NNS')}" placeholder="${tr('بحث بالاسم أو الرقم المدرسي','Rechercher par nom ou NNS')}">
   <details class="compact-roster-filters"><summary>${tr('ترتيب وتصفية','Tri et filtre')}</summary><div>
    <label>${tr('ترتيب حسب','Trier par')}<select id="profStudentSort"><option value="call">${tr('رقم النداء','N° d’appel')}</option><option value="name">${tr('الاسم','Nom')}</option></select></label>
    <label>${tr('الجنس','Sexe')}<select id="profStudentSexFilter"><option value="">${tr('الجميع','Tous')}</option><option value="female">${tr('أنثى','Fille')}</option><option value="male">${tr('ذكر','Garçon')}</option></select></label>
    ${canRepair?`<button type="button" id="pv2RepairCalls">${tr('تصحيح رقم النداء','Corriger les numéros d’appel')}</button>`:''}
    ${canCopy?`<button type="button" id="pv2CopyPupils">${tr('نسخ أسماء من قسم آخر','Copier les élèves d’une autre classe')}</button>`:''}
   </div></details>
  </div>
  ${repeatedCalls?`<p class="compact-roster-lock" role="status">${tr('توجد أرقام نداء متكررة. راجعها دون حذف أي تلميذ.','Des numéros d’appel sont en double. Vérifiez-les sans supprimer d’élève.')}</p>`:''}
  <div class="prof-student-list">${studentCards}</div>
  <p id="profRosterEmpty" class="prof-muted" role="status" hidden>${tr('لا يوجد تلاميذ للعرض.','Aucun élève à afficher.')}</p>
  ${nav('students')}
 </div>`;
 bindTop(el);bindNav(el);
 q('#pv2BackClasses',el).onclick=renderClasses;
 if(canManageRoster){
  q('#pv2AddStudent',el).onclick=()=>addStudent(id,()=>openClass(id));
  q('#pv2ImportStudents',el).onclick=()=>importStudents(id);
  q('#pv2CopyPupils',el)?.addEventListener('click',()=>copyProfessorPupils(id));
  q('#pv2RepairCalls',el)?.addEventListener('click',()=>repairProfessorCalls(id));
 }
 const search=q('#profStudentSearch',el),sort=q('#profStudentSort',el),sex=q('#profStudentSexFilter',el),list=q('.prof-student-list',el);
 const applyRosterView=()=>{
  const cards=qa('[data-prof-student-card]',list),query=search.value.trim().toLowerCase();
  const compare=sort.value==='name'?(a,b)=>a.dataset.name.localeCompare(b.dataset.name,fr()?'fr':'ar',{sensitivity:'base'}):
   (a,b)=>Number(a.dataset.call)-Number(b.dataset.call);
  let shown=0;
  for(const card of cards.sort(compare)){
   card.hidden=!(card.dataset.search.includes(query)&&(!sex.value||card.dataset.sex===sex.value));
   if(!card.hidden)shown++;
   list.append(card);
  }
  q('#profStudentCount',el).textContent=`${shown===cards.length?shown:shown+' / '+cards.length} ${tr('تلميذ','élève(s)')}`;
  q('#profRosterEmpty',el).hidden=shown>0;
 };
 search.oninput=sort.onchange=sex.onchange=applyRosterView;applyRosterView();
 if(canManageRoster){qa('[data-edit-student]',el).forEach(b=>b.onclick=()=>editStudent(id,b.dataset.editStudent,()=>openClass(id)));qa('[data-remove-student]',el).forEach(button=>button.onclick=async()=>{
  const studentId=button.dataset.removeStudent;
  const confirmed=confirm(tr('حذف هذا التلميذ وإعادة ترقيم القائمة؟','Supprimer cet élève et renuméroter la liste ?'));
  if(!confirmed||!classById(id)?.students.some(student=>student.id===studentId))return;
  button.disabled=true;
  try{if(await enqueueProfessorRemoval(id,studentId)&&currentView==='class:'+id)openClass(id)}
  catch{button.disabled=false;toast(tr('تعذر حفظ الحذف على الجهاز. بقي التلميذ في القائمة.','La suppression locale a échoué. L’élève reste dans la liste.'))}
 })}
}
function duplicatedProfessorCalls(cls){
 const used=new Set();let repeated=0;
 for(const student of cls?.students||[]){
  const n=Number(student.callNumber);
  if(!Number.isInteger(n)||n<1)continue;
  if(used.has(n))repeated++;else used.add(n)
 }
 return repeated
}
async function repairProfessorCalls(classId){
 if(linkFor(classId)){toast(tr('لا يمكن تصحيح ترقيم القسم المشترك من هنا.','Cette action est désactivée pour les classes partagées.'));return}
 const cls=classById(classId),repeated=duplicatedProfessorCalls(cls);
 if(!cls||!repeated||!confirm(tr('تصحيح أرقام النداء المكررة دون تغيير الأسماء أو النتائج؟','Corriger les numéros en double sans toucher aux noms ni aux notes ?')))return;
 try{if(!await flushGradeAutosave())throw Error('drafts_pending');await refreshProfile()}catch{toast(tr('تعذر تحديث بيانات القسم؛ حاول بعد اتصال الإنترنت.','Impossible d’actualiser la classe. Réessayez avec Internet.'));return}
 const fresh=classById(classId);if(!fresh||linkFor(classId))return;
 const snapshot=structuredClone(profile),used=new Set(),broken=[];
 for(const student of fresh.students||[]){
  const n=Number(student.callNumber);
  if(Number.isInteger(n)&&n>0&&n<=9999&&!used.has(n))used.add(n);
  else broken.push(student)
 }
 for(const student of broken){let n=1;while(used.has(n))n++;student.callNumber=n;used.add(n)}
 try{await saveProfile(tr('تم تصحيح أرقام النداء','Numéros corrigés'));openClass(classId)}
 catch{profile=normalize(snapshot);toast(tr('تعذر تصحيح الترقيم؛ بقيت البيانات السابقة محفوظة.','Correction impossible. Les anciennes données restent intactes.'))}
}
async function copyProfessorPupils(classId){
 if(linkFor(classId))return;
 try{if(!await flushGradeAutosave())throw Error('drafts_pending');await refreshProfile()}catch{toast(tr('تحتاج إلى اتصال بالإنترنت قبل النقل.','Une connexion Internet est nécessaire pour la copie.'));return}
 const src=classById(classId),targets=(profile.classes||[]).filter(c=>c.id!==classId&&!c.sharedClassId&&!linkFor(c.id));
 if(!src||!targets.length){toast(tr('أنشئ القسم الجديد أولًا.','Créez d’abord la nouvelle classe.'));return}
 const m=modal(tr('ترحيل أسماء التلاميذ','Copier les élèves'),`<p>${tr('تُنسخ الأسماء فقط، وتبقى النتائج في القسم الأصلي. لا يُنشأ أرشيف لسنة جديدة؛ احتفظ بكشوف السنة السابقة قبل تغيير السنة.','Seules les identités sont copiées. Les notes restent dans la classe d’origine.')}</p>
 <label>${tr('القسم الجديد','Classe cible')}<select id="pv2CopyTarget">${targets.map(c=>`<option value="${esc(c.id)}">${esc(classDisplayName(c))}</option>`).join('')}</select></label>
 <label><input id="pv2CopyAll" type="checkbox" checked> ${tr('اختيار الجميع','Tout sélectionner')}</label>
 <div style="max-height:35vh;overflow:auto;display:grid;gap:7px;margin:12px 0">${(src.students||[]).map(student=>`<label><input type="checkbox" data-copy-student="${esc(student.id)}" checked> ${esc(profStudentNamePair(student).ar||student.name)}</label>`).join('')}</div>
 <button class="primary" id="pv2CopyGo">${tr('نسخ الأسماء','Copier les noms')}</button><p class="professor-msg" role="status"></p>`);
 const selections=qa('[data-copy-student]',m.wrap);
 q('#pv2CopyAll',m.wrap).onchange=e=>selections.forEach(input=>{input.checked=e.target.checked});
 q('#pv2CopyGo',m.wrap).onclick=async e=>{
  const selected=new Set(selections.filter(x=>x.checked).map(x=>x.dataset.copyStudent)),target=q('#pv2CopyTarget',m.wrap).value,msg=q('.professor-msg',m.wrap),dest=classById(target);
  if(!selected.size){msg.textContent=tr('اختر تلميذًا واحدًا على الأقل.','Sélectionnez au moins un élève.');return}
  if(!dest||dest.id===src.id||linkFor(dest.id)){msg.textContent=tr('القسم المستهدف غير متاح.','Classe cible indisponible.');return}
  const normalizeName=v=>String(v||'').trim().normalize('NFKC').toLowerCase();
  const names=new Set((dest.students||[]).map(st=>normalizeName(st.name))),nns=new Set((dest.students||[]).map(st=>String(st.nns||'')).filter(Boolean)),added=[];
  const snapshot=structuredClone(profile);
  for(const st of src.students||[]){
   if(!selected.has(st.id))continue;
   if(st.nns?nns.has(String(st.nns)):names.has(normalizeName(st.name)))continue;
   if((dest.students?.length||0)+added.length>=800){msg.textContent=tr('القسم الجديد مكتمل (800 تلميذ).','Classe complète (800 élèves).');return}
   added.push(st);names.add(normalizeName(st.name));if(st.nns)nns.add(String(st.nns))
  }
  if(!added.length){msg.textContent=tr('جميع الأسماء المحددة موجودة في القسم الجديد.','Les élèves sélectionnés sont déjà présents.');return}
  if(!confirm(tr('نسخ '+added.length+' اسمًا دون درجات، مع حفظ نتائج القسم الأصلي؟','Copier '+added.length+' élève(s) sans notes, en conservant les anciens résultats ?')))return;
  const button=e.currentTarget;button.disabled=true;msg.textContent=tr('جارٍ الحفظ…','Enregistrement…');
  for(const st of added){dest.students=dest.students||[];dest.students.push({...structuredClone(st),id:uid(),callNumber:nextProfessorCallNumber(dest)})}
  try{await saveProfile(tr('تم نسخ الأسماء دون درجات','Élèves copiés sans notes'));m.close();openClass(classId)}
  catch{profile=normalize(snapshot);msg.textContent=tr('فشل النسخ؛ بقيت النتائج والأسماء السابقة محفوظة.','Copie échouée. Les données initiales restent intactes.');button.disabled=false}
 };
}
function nextProfessorCallNumber(cls){
 return (cls?.students||[]).length+1
}
function importStudents(classId){
 const cls=classById(classId),link=linkFor(classId),userId=professorUser?.id;
 if(!cls||!userId||(link&&link.role!=='owner'))return;
 const scope=JSON.stringify(['professor',userId,classId]);
 window.nataijiStudentImport.open({scope,nextCall:()=>reserveImportCallNumbers(classById(classId)?.students.map(student=>student.callNumber)),onSave:async (rows,{batchId,remainder})=>{
  if(professorUser?.id!==userId||currentUser?.id!==userId)throw Error(tr('تحقق من الحساب أولًا','Vérifiez votre compte'));
  if(currentView!=='class:'+classId)throw Error(tr('أعد فتح القسم','Rouvrez la classe'));
  const existing=classById(classId).students;
  const usedNns=new Set(existing.map(s=>String(s.nns||'').trim()).filter(Boolean));
  const usedCalls=new Set(existing.map(s=>Number(s.callNumber)));
  if(existing.length+rows.length>800)throw Error(tr('الحد الأقصى للقسم 800 تلميذ','Maximum 800 élèves par classe'));
  const contacts=[],changes=[];
  let callNumber=1;
  for(const row of rows){
   const nns=String(row.nns||'').trim();
   if(nns&&usedNns.has(nns))throw Error(tr('هناك رقم مدرسي مكرر؛ راجعه قبل الاستيراد','Un identifiant scolaire est déjà utilisé. Vérifiez les données.'));
   if(nns)usedNns.add(nns);
   while(usedCalls.has(callNumber))callNumber++;
   const student={id:row.id,name:row.name,nameFr:row.nameFr,nns,sex:row.sex||'',birthDate:row.birthDate||'',callNumber,sourceName:row.sourceName};
   usedCalls.add(callNumber++);
   changes.push({student,expected:null,autoCall:true});
   if(row.phone&&row.guardianConsent)contacts.push({studentKey:student.id,phone:row.phone});
  }
  const key=rosterPrefix(userId)+batchId,count=rows.length;
  const operation={key,classId,count,ids:rows.map(row=>row.id),changes,contacts,createdAt:Math.max(Date.now(),(pendingRoster().at(-1)?.createdAt||0)+1)};
  const receipt=await window.NataijiImportStore.commit(scope,operation,remainder);
  if(professorUser?.id===userId&&currentUser?.id===userId){
   applyLocalRoster();updateSyncStatus();
   if(currentView==='class:'+classId)openClass(classId);
   void syncRoster().then(()=>flushGradeAutosave());
  }
  return receipt;
 }});
}

function addStudent(classId,onDone){return studentEditor(classId,'',onDone)}
function editStudent(classId,studentId,onDone){return studentEditor(classId,studentId,onDone)}
function studentEditor(classId,studentId,onDone){
 const cls=classById(classId);if(!cls)return;cls.students=Array.isArray(cls.students)?cls.students:[];const existing=studentId?cls.students.find(s=>String(s.id)===String(studentId)):null;
 const nextCall=existing?.callNumber||nextProfessorCallNumber(cls),names=profStudentNamePair(existing||{}),m=modal(existing?'Modifier l’élève / تعديل التلميذ':'Ajouter un élève / إضافة تلميذ',`<div class="prof-student-form">
  <label class="prof-student-field"><b>الاسم الكامل بالعربية</b><input id="pv2StudentName" maxlength="160" dir="rtl" autocomplete="off" value="${esc(names.ar||'')}"><small id="pv2StudentArHint">يمكنك البدء بالعربية أو الفرنسية؛ سيقترح التطبيق اللغة الأخرى تلقائيًا، ويمكن تعديل الاقتراح يدويًا.</small></label>
  <label class="prof-student-field"><b>Nom complet en français</b><input id="pv2StudentNameFr" maxlength="160" dir="ltr" autocomplete="off" value="${esc(names.fr||'')}"><small id="pv2StudentFrHint" dir="ltr">Commencez en arabe ou en français : l’autre langue est proposée automatiquement et reste modifiable.</small><button type="button" id="pv2StudentRegenFr">↻ تحديث الفرنسية من العربية / Régénérer le français</button></label>
  <section class="prof-student-family-panel" aria-labelledby="pv2GuardianHeading">
    <div class="prof-student-family-heading">
      <span class="prof-student-family-icon" aria-hidden="true">✉</span>
      <div><h3 id="pv2GuardianHeading">${tr('واتساب ولي الأمر','WhatsApp du parent')}</h3>
      <small>${tr('لإرسال النتائج وشهادات التكريم والملاحظات لهذا التلميذ','Pour transmettre les résultats, distinctions et remarques de cet élève')}</small></div>
    </div>
    <label class="prof-student-field"><b>${tr('رقم واتساب ولي الأمر (+222)','Numéro WhatsApp du parent (+222)')}</b><input id="pv2GuardianPhone" type="tel" inputmode="tel" autocomplete="off" placeholder="+222 34 12 34 56" dir="ltr"></label>
    <label class="prof-student-family-consent"><input id="pv2GuardianConsent" type="checkbox"><span>${tr('أؤكد موافقة ولي الأمر على تلقي النتائج والتكريمات والمراسلات المدرسية عبر واتساب.','Je confirme l’accord du parent pour recevoir les résultats, distinctions et messages scolaires par WhatsApp.')}</span></label>
    <small class="prof-student-family-note">${tr('سيظهر الرقم في قائمة أولياء الأمور بعد الحفظ، ويمكن فتح محادثته عند إعداد رسالة. لا يُرسل أي شيء تلقائيًا.','Le contact sera disponible dans la liste des parents après enregistrement. Aucun message n’est envoyé automatiquement.')}</small>
    <p id="pv2GuardianStatus" class="prof-student-family-status" role="status" aria-live="polite"></p>
  </section>
  <label class="prof-student-field"><b>NNS / الرقم المدرسي</b><span class="prof-field-optional">Facultatif / اختياري — يمكن تركه فارغًا</span><input id="pv2StudentNns" maxlength="80" dir="ltr" autocomplete="off" value="${esc(existing?.nns||'')}"></label>
  <label class="prof-student-field"><b>N° d’appel / رقم النداء</b><input id="pv2StudentCall" type="number" inputmode="numeric" min="1" max="9999" step="1" value="${esc(existing?.callNumber||'')}" placeholder="${esc(nextCall)}" dir="ltr"><small>اتركه فارغًا للإضافة في النهاية / Laisser vide pour ajouter à la fin. يحدد موضع التلميذ وتُزاح الأرقام الأخرى تلقائيًا / Position de l’élève, les autres numéros sont décalés automatiquement.</small></label>
  <label class="prof-student-field"><b>Sexe / الجنس</b><select id="pv2StudentSex"><option value="male" ${existing?.sex==='male'?'selected':''}>Garçon / ذكر</option><option value="female" ${existing?.sex==='female'?'selected':''}>Fille / أنثى</option></select></label>
  <label class="prof-student-field"><b>Date de naissance / تاريخ الميلاد</b><span class="prof-field-optional">Facultatif / اختياري — يمكن تركه فارغًا</span><input id="pv2StudentBirthDate" type="date" dir="ltr" value="${esc(existing?.birthDate||'')}"></label>
  <div class="prof-student-save-row"><button class="primary" id="pv2StudentSave">${existing?'Enregistrer les modifications / حفظ التعديلات':'Enregistrer / حفظ'}</button></div>
  <p class="professor-msg prof-student-msg"></p>
 </div>`);
 m.wrap.classList.add('prof-student-modal');
 const guardianPhone=q('#pv2GuardianPhone',m.wrap),guardianConsent=q('#pv2GuardianConsent',m.wrap),guardianStatus=q('#pv2GuardianStatus',m.wrap);
 let storedGuardianPhone='';
 guardianPhone.addEventListener('input',()=>{const typed=guardianPhone.value.replace(/[^0-9]/g,'').replace(/^00/,'');if(storedGuardianPhone&&typed!==storedGuardianPhone)guardianConsent.checked=false;guardianStatus.textContent=''});
 if(existing){
  guardianStatus.textContent=tr('جارٍ جلب رقم ولي الأمر المحفوظ…','Chargement du numéro du parent…');
  void api('/api/family/contacts?classId='+encodeURIComponent(classId)).then(r=>{
   if(!m.wrap.isConnected)return;
   const contact=(r.contacts||[]).find(x=>String(x.student_key)===String(existing.id));
   if(contact){storedGuardianPhone=contact.phone;if(!guardianPhone.value.trim()){guardianPhone.value='+'+contact.phone;guardianConsent.checked=!!contact.consent}guardianStatus.textContent=tr('رقم ولي الأمر مسجل ومربوط بالتلميذ.','Numéro enregistré et lié à cet élève.')}
   else guardianStatus.textContent=tr('لا يوجد رقم مسجل حتى الآن.','Aucun numéro enregistré pour cet élève.');
  }).catch(()=>{if(m.wrap.isConnected)guardianStatus.textContent=tr('تعذر جلب الرقم المحفوظ؛ تحقق من الاتصال قبل تعديله.','Impossible de charger le numéro enregistré. Vérifiez la connexion.')});
 }
 const ar=q('#pv2StudentName',m.wrap),frInput=q('#pv2StudentNameFr',m.wrap),arHint=q('#pv2StudentArHint',m.wrap),frHint=q('#pv2StudentFrHint',m.wrap);let arManual=!!existing?.name&&!!existing?.nameFr&&String(existing.name).trim()!==profNameAr(existing.nameFr),frenchManual=!!existing?.nameFr&&String(existing.nameFr).trim()!==profNameFr(existing.name),syncing=false;
 const fromArabic=()=>{if(frenchManual)return;syncing=true;frInput.value=profNameFr(ar.value);syncing=false};
 const fromFrench=()=>{if(arManual)return;syncing=true;ar.value=profNameAr(frInput.value);syncing=false};
 ar.addEventListener('input',()=>{if(syncing)return;arManual=!!ar.value.trim();fromArabic();arHint.textContent=arManual?'تم اعتماد الاسم العربي يدويًا / Nom arabe saisi manuellement':'يمكنك البدء بالعربية أو الفرنسية؛ سيقترح التطبيق اللغة الأخرى تلقائيًا.';arHint.classList.toggle('locked',arManual)});
 frInput.addEventListener('input',()=>{if(syncing)return;frenchManual=!!frInput.value.trim();fromFrench();frHint.textContent=frenchManual?'Nom français saisi manuellement / تم اعتماد الاسم الفرنسي يدويًا':'Commencez en arabe ou en français : l’autre langue est proposée automatiquement.';frHint.classList.toggle('locked',frenchManual)});
 q('#pv2StudentRegenFr',m.wrap).onclick=()=>{frenchManual=false;syncing=true;frInput.value=profNameFr(ar.value.trim());syncing=false;frHint.textContent='اقتراح فرنسي جديد؛ راجعه قبل الحفظ / Nouvelle suggestion française à vérifier.'};
 const resolvedNames=()=>{
  let name=ar.value.trim(),nameFr=frInput.value.trim();
  if(!arManual&&nameFr)name=profNameAr(nameFr);
  if(!frenchManual&&name)nameFr=profNameFr(name);
  if(!name&&nameFr)name=profNameAr(nameFr);
  if(!nameFr&&name)nameFr=profNameFr(name);
  if(name&&ar.value!==name)ar.value=name;if(nameFr&&frInput.value!==nameFr)frInput.value=nameFr;
  return{name,nameFr}
 };
 ar.addEventListener('blur',()=>{if(!frenchManual&&ar.value.trim()){syncing=true;frInput.value=profNameFr(ar.value);syncing=false}});
 frInput.addEventListener('blur',()=>{if(!arManual&&frInput.value.trim()){syncing=true;ar.value=profNameAr(frInput.value);syncing=false}});
 q('#pv2StudentSave',m.wrap).onclick=async()=>{
  let {name,nameFr}=resolvedNames();const nns=q('#pv2StudentNns',m.wrap).value.trim(),callNumber=Number(q('#pv2StudentCall',m.wrap).value.trim()||existing?.callNumber||nextProfessorCallNumber(cls)),sex=q('#pv2StudentSex',m.wrap).value,birthDate=q('#pv2StudentBirthDate',m.wrap).value.trim(),msg=q('.professor-msg',m.wrap);
  if(!name&&!nameFr){msg.textContent='اكتب الاسم الكامل بالعربية أو الفرنسية / Saisissez le nom complet en arabe ou en français';return}
  if(nns&&cls.students.some(s=>String(s.id)!==String(existing?.id||'')&&String(s.nns||'')===nns)){msg.textContent='هذا NNS موجود في القسم / Ce NNS existe déjà dans la classe';return}
  if(!Number.isInteger(callNumber)||callNumber<1||callNumber>9999){msg.textContent='رقم النداء غير صحيح / Numéro d’appel invalide';return}
  const phoneRaw=q('#pv2GuardianPhone',m.wrap).value.trim(),guardianConsent=q('#pv2GuardianConsent',m.wrap).checked;
  if(phoneRaw&&!guardianConsent){msg.textContent='يلزم تأكيد موافقة ولي الأمر / Accord du parent obligatoire';return}
  const phoneDigits=phoneRaw.replace(/[^0-9]/g,'').replace(/^00/,'');
  if(phoneRaw&&!/^[0-9]{8}$/.test(phoneDigits)&&!/^222[0-9]{8}$/.test(phoneDigits)){msg.textContent='رقم واتساب غير صحيح / Numéro WhatsApp invalide';return}
  const payload={id:existing?.id||uid(),name:name||profNameAr(nameFr),nameFr:nameFr||profNameFr(name),nns,callNumber,sex:['male','female'].includes(sex)?sex:'',birthDate};
  try{
   if(existing?.sourceName)payload.sourceName=existing.sourceName;
   await enqueueRoster(classId,[{student:payload,expected:existing||null,autoCall:!existing&&!q('#pv2StudentCall',m.wrap).value.trim()}],phoneRaw?[{studentKey:payload.id,phone:phoneDigits}]:[]);
  }catch{msg.textContent=tr('تعذر حفظ التعديل على الجهاز. راجع مساحة التخزين وأعد المحاولة.','Impossible d’enregistrer sur cet appareil. Vérifiez l’espace disponible.');return}
  m.close();onDone?.()
 }
}

function cleanGrade(v){const s=String(v??'').replace(',','.').trim();if(s==='')return'';if(professorIsAbsent(s))return'ABSENT';const n=Number(s);if(!Number.isFinite(n)||n<0||n>20)return null;return String(n)}
function validateProfessorGradeInput(inp){const value=cleanGrade(inp.value);inp.setAttribute('aria-invalid',value===null?'true':'false');if(value===null)gradeStatus(tr('الدرجة يجب أن تكون بين 0 و20 أو غائب. لم تُحفظ القيمة غير الصحيحة.','La note doit être entre 0 et 20, ou Absent. La valeur invalide n’est pas enregistrée.'));return value}
function editCoefficient(id){
 const a=profile.assignments.find(x=>x.id===id);if(!a)return;const cls=classById(a.classId),levelCode=cls?.levelCode||inferredLevelCode(cls?.name),spec=catalogSubject(levelCode,a.subjectKey||a.subject,cls?.branchCode),official=spec?.official?Number(spec.coefficient):null;
 if(official!=null){const m=modal(tr('معامل المادة','Coefficient de la matière'),`<div class="prof-link-explain"><b>${esc(profSubject(a.subject))} · ${esc(levelCode)}</b><p>${tr('المعامل الرسمي لهذه المادة يُطبق تلقائيًا في الدرجات والكشف والترتيب ولا يحتاج إلى تعديل يدوي.','Le coefficient officiel de cette matière est appliqué automatiquement aux notes, bulletins et classement.')}</p></div><div class="prof-official-coefficient">×${official}</div><button class="primary professor-x-inline">${tr('حسنًا','Fermer')}</button>`);q('.professor-x-inline',m.wrap).onclick=m.close;return}
 const m=modal(tr('تعديل معامل المادة','Modifier le coefficient'),`<label>${tr('المادة','Matière')}<input value="${esc(profSubject(a.subject))}" disabled></label><label>${tr('المعامل','Coefficient')}<input id="pv2EditCoefficient" type="number" inputmode="decimal" min="0.25" max="20" step="0.25" value="${coefficientOf(a)}"></label><small>${tr('هذا المعامل يدوي لأن الكتالوج الحالي لا يحتوي معاملًا رسميًا مثبتًا لهذه المادة/المستوى.','Coefficient manuel : le catalogue actuel ne contient pas encore de coefficient officiel confirmé pour cette matière/niveau.')}</small><button class="primary" id="pv2SaveCoefficient">${tr('حفظ المعامل','Enregistrer le coefficient')}</button><p class="professor-msg"></p>`);
 q('#pv2SaveCoefficient',m.wrap).onclick=async()=>{const n=Number(q('#pv2EditCoefficient',m.wrap).value),msg=q('.professor-msg',m.wrap);if(!Number.isFinite(n)||n<=0||n>20){msg.textContent=tr('أدخل معاملًا صحيحًا أكبر من 0','Saisissez un coefficient valide supérieur à 0');return}a.coefficient=Math.round(n*100)/100;a.coefficientSource='manual';try{await saveProfile(tr('تم حفظ المعامل','Coefficient enregistré'));m.close();openGrades(id)}catch{msg.textContent=tr('تعذر الحفظ','Enregistrement impossible')}}
}
function termFormula(term){
 const label=term===1?tr('الفصل الأول','1er trimestre'):term===2?tr('الفصل الثاني','2e trimestre'):tr('الفصل الثالث','3e trimestre');
 const base=tr('كل فصل: اختبار واحد /20 + امتحان واحد /20. معدل الفصل = (الاختبار + الامتحان) ÷ 2.','Chaque trimestre : une interrogation /20 + une composition /20. Moyenne du trimestre = (interrogation + composition) ÷ 2.');
 const annual=tr('المعدل العام للمادة = (معدل الفصل الأول ×1 + معدل الفصل الثاني ×2 + معدل الفصل الثالث ×3) ÷ 6.','Moyenne générale de la matière = (moyenne T1 ×1 + moyenne T2 ×2 + moyenne T3 ×3) ÷ 6.');
 return base+' · '+label+(term===3?' · '+annual:'')
}
function termAverageLabel(term){return term===1?tr('معدل الفصل الأول','Moyenne du 1er trimestre'):term===2?tr('معدل الفصل الثاني','Moyenne du 2e trimestre'):tr('معدل الفصل الثالث','Moyenne du 3e trimestre')}

function professorSubjectListRows(a,term){
 const cls=classById(a.classId),marks=marksFor(a.id),students=cls?.students||[],annual=term===3;
 return students.map((s,i)=>{if(hideProfessorAbsentees()&&localAbsentFromExams([a],s.id,term,annual))return '';const m=marks[s.id]||{},rec=termRecord(m,term),avg=termResult(m,term),annualAvg=annual?annualSubjectResult(m):null,name=profStudentNamePair(s);return`<tr><td>${esc(s.callNumber||i+1)}</td><td class="name">${dualReportLabel(name.ar||s.name,name.fr||s.name)}${s.nns?`<small dir="ltr">NNS: ${esc(s.nns)}</small>`:''}</td><td>${reportMark(rec.displayTest,s)}</td><td>${reportMark(rec.displayExam,s)}</td><td>${professorReportTermAverage(rec.displayTest,rec.displayExam,avg)}</td>${annual?`<td>${resultText(annualAvg)}</td>`:''}</tr>`}).join('')
}
function professorSubjectListTable(a,term){
 const annual=term===3,rows=professorSubjectListRows(a,term),avgLabel=term===1?['معدل الفصل الأول','Moyenne du 1er trimestre']:term===2?['معدل الفصل الثاني','Moyenne du 2e trimestre']:['معدل الفصل الثالث','Moyenne du 3e trimestre'];
 return`<table class="result-table professor-own-list-table" data-own-subject-list="${esc(a.id)}" data-term="${term}"><thead><tr><th>${dualReportLabel('رقم النداء','N° d’appel')}</th><th>${dualReportLabel('اسم التلميذ','Élève')}</th><th>${dualReportLabel('الاختبار /20','Interrogation /20')}</th><th>${dualReportLabel(term===3?'الامتحان النهائي /20':'امتحان الفصل /20',term===3?'Examen final /20':'Composition /20')}</th><th>${dualReportLabel(avgLabel[0],avgLabel[1])}</th>${annual?`<th>${dualReportLabel('المعدل العام للمادة','Moyenne générale de la matière')}</th>`:''}</tr></thead><tbody>${rows||`<tr><td colspan="${annual?6:5}">${dualReportLabel('لا يوجد تلاميذ','Aucun élève')}</td></tr>`}</tbody></table>`
}
function professorMySubjectsTable(classId,term,annual=term===3){
 const cls=classById(classId),assignments=assignmentsForClass(classId),students=cls?.students||[];
 const top=assignments.map(a=>{const subject=profSubjectPair(a.subject,a.subjectKey,cls?.levelCode);return `<th colspan="${annual?4:3}" class="own-subject-group">${dualReportLabel(subject.ar,subject.fr)}<small>×${coefficientOf(a)}</small></th>`}).join('');
 const sub=assignments.map(()=>`<th>${dualReportLabel('اختبار /20','Test /20')}</th><th>${dualReportLabel(term===3?'الامتحان النهائي /20':'الامتحان /20',term===3?'Examen final /20':'Composition /20')}</th><th>${dualReportLabel('معدل الفصل','Moy. trimestre')}</th>${annual?`<th>${dualReportLabel('المعدل العام','Moy. générale')}</th>`:''}`).join('');
 const rows=students.map((student,i)=>{if(hideProfessorAbsentees()&&localAbsentFromExams(assignments,student.id,term,annual))return '';const name=profStudentNamePair(student),cells=assignments.map(a=>{const mark=marksFor(a.id)?.[student.id]||{},rec=termRecord(mark,term),avg=termResult(mark,term),finalAvg=annual?annualSubjectResult(mark):null;return `<td>${reportMark(rec.displayTest,student)}</td><td>${reportMark(rec.displayExam,student)}</td><td>${professorReportTermAverage(rec.displayTest,rec.displayExam,avg)}</td>${annual?`<td>${resultText(finalAvg)}</td>`:''}`}).join('');return `<tr><td>${esc(student.callNumber||i+1)}</td><td class="name">${dualReportLabel(name.ar||student.name,name.fr||student.name)}</td>${cells}</tr>`}).join('');
 const colspan=2+(assignments.length*(annual?4:3));
 return `<table class="result-table professor-my-subjects-table" data-term="${term}"><thead><tr><th rowspan="2">${dualReportLabel('رقم النداء','N°')}</th><th rowspan="2">${dualReportLabel('التلميذ','Élève')}</th>${top}</tr><tr>${sub}</tr></thead><tbody>${rows||`<tr><td colspan="${colspan}">${dualReportLabel('لا يوجد تلاميذ','Aucun élève')}</td></tr>`}</tbody></table>`
}
function printProfessorMySubjectsList(classId,term,annual=term===3){
 const cls=classById(classId),assignments=assignmentsForClass(classId),t=professorTermPair(term),teacher=profNamePair(professorUser?.name||''),table=professorMySubjectsTable(classId,term,annual),landscape=professorOwnListLandscape(assignments.length),layoutClass=landscape?'professor-own-list-doc':'professor-own-list-doc professor-own-list-portrait professor-own-list-'+Math.min(assignments.length,2)+'-subject';
 const subjectNames=assignments.map(a=>profSubjectPair(a.subject,a.subjectKey,cls?.levelCode)),arNames=subjectNames.map(x=>x.ar).join('، '),frNames=subjectNames.map(x=>x.fr).join(', ');
 const titleAr='لائحة موادي – '+t.ar,titleFr='Liste de mes matières – '+t.fr;
 const body=`<div class="report-subtitle professor-own-list-meta"><div class="dual-line"><span dir="rtl"><b>الأستاذ(ة):</b> ${esc(teacher.ar||professorUser?.name||'—')} · <b>المواد:</b> ${esc(arNames||'—')}</span><span dir="ltr"><b>Professeur :</b> ${esc(teacher.fr||professorUser?.name||'—')} · <b>Matières :</b> ${esc(frNames||'—')}</span></div></div>${table}${annual?`<p class="own-list-annual-note">${dualReportLabel('المعدل العام لكل مادة محسوب تلقائيًا من معدلات الفصول الثلاثة بأوزان 1 و2 و3.','La moyenne générale de chaque matière est calculée automatiquement à partir des moyennes des trois trimestres pondérées 1, 2 et 3.')}</p>`:''}`;
 printProfessorDocument(fr()?titleFr:titleAr,body,{className:cls?.name||'',term,subjectCount:assignments.length,titleAr,titleFr,layoutClass,compact:true,landscape})
}
async function openMySubjectsList(classId,term=1,annual=term===3){
 if(navigator.onLine!==false&&!window.__nataijiOfflineActive)await flushGradeAutosave();
 term=Math.max(1,Math.min(3,Number(term)||1));const cls=classById(classId),assignments=assignmentsForClass(classId);if(!cls||!assignments.length)return;const t=professorTermPair(term),table=professorMySubjectsTable(classId,term,annual),title=tr('لائحة موادي','Liste de mes matières');
 const names=assignments.map(a=>profSubject(a.subject)).join(' · ');
 const m=modal(title,`<div class="prof-own-list-preview"><div class="prof-report-meta"><b>${esc(names)}</b><span>${esc(profClass(cls.name))} · ${esc(t.ar)} / ${esc(t.fr)}</span></div><div class="professor-table-wrap">${table}</div><button class="primary" id="pv2PrintMySubjects">🖨 ${tr('طباعة لائحة موادي / PDF','Imprimer mes matières / PDF')}</button></div>`);
 q('#pv2PrintMySubjects',m.wrap).onclick=()=>printProfessorMySubjectsList(classId,term,annual)
}

function printProfessorSubjectList(a,term){return printProfessorMySubjectsList(a.classId,term)}
async function openSubjectList(id,term=1){
 await flushGradeAutosave();try{await refreshProfile()}catch{toast(tr('تعذر تحديث النتائج من الخادم','Impossible d’actualiser les résultats depuis le serveur'));return}
 term=Math.max(1,Math.min(3,Number(term)||1));const a=profile.assignments.find(x=>x.id===id);if(!a)return;const cls=classById(a.classId),subject=profSubjectPair(a.subject,a.subjectKey,cls?.levelCode),t=professorTermPair(term),table=professorSubjectListTable(a,term),title=tr('لائحة مادتي','Liste de ma matière');
 const m=modal(title,`<div class="prof-own-list-preview"><div class="prof-report-meta"><b>${esc(subject.ar)} / ${esc(subject.fr)}</b><span>${esc(profClass(cls?.name||''))} · ${esc(t.ar)} / ${esc(t.fr)}</span></div><div class="professor-table-wrap">${table}</div><button class="primary" id="pv2PrintOwnSubject">🖨 ${tr('طباعة لائحة موادي / PDF','Imprimer mes matières / PDF')}</button></div>`);
 q('#pv2PrintOwnSubject',m.wrap).onclick=()=>printProfessorSubjectList(a,term)
}
function openGrades(id,term=1){
 term=Math.max(1,Math.min(3,Number(term)||1));const a=profile.assignments.find(x=>x.id===id);if(!a||a.archived)return;currentView='grade:'+id+':'+term;
 const cls=classById(a.classId),students=cls?.students||[],marks=marksFor(id),l=linkFor(a.classId),canManageRoster=!l||l.role==='owner',coefficient=coefficientOf(a),showAnnual=term===3,avgHead=termAverageLabel(term);
 const gradeClasses=displayClasses(),siblingSubjects=assignmentsForClass(a.classId);
 const classOptions=gradeClasses.map(c=>gradeClassOption(c,String(c.id)===String(a.classId))).join('')+`<option value="__add_class__">${tr('＋ إضافة قسم','＋ Ajouter une classe')}</option>`;
 const subjectOptions=siblingSubjects.map(subject=>`<option value="${esc(subject.id)}" ${String(subject.id)===String(a.id)?'selected':''}>${esc(profSubject(subject.subject))}</option>`).join('')+`<option value="__add_subject__">${tr('＋ إضافة مادة','＋ Ajouter une matière')}</option>`;
 const rows=students.map(s=>{
  const m=marks[s.id]||{},rec=ensureProfessorTerm(m,term),annualAvg=showAnnual?annualSubjectResult(m):null,names=profStudentNamePair(s),mainName=fr()?(names.fr||names.ar):(names.ar||names.fr),subName=fr()?(names.ar||names.fr):(names.fr||names.ar),mainDir=fr()?'ltr':'rtl',subDir=fr()?'rtl':'ltr';
  const testAbsent=professorIsAbsent(rec.tests[0]),examAbsent=professorIsAbsent(rec.exam),termDisplay=professorTermAverageDisplay(m,term);
  return `<tr data-prof-grade-card="${esc(s.id)}">
   <td class="prof-grade-table-call">${esc(s.callNumber??'—')}</td>
   <td class="prof-grade-table-name"><b dir="${mainDir}">${esc(mainName||'—')}</b><small dir="${subDir}">${esc(subName||'—')}</small></td>
   <td class="prof-grade-cell ${testAbsent?'is-absent':''}" data-grade-assessment="test"><input aria-label="${esc(tr('اختبار: ','Interrogation : ')+mainName)}" enterkeyhint="next" inputmode="decimal" data-test-index="0" data-sid="${esc(s.id)}" value="${esc(professorGradeDisplay(rec.tests[0],s))}" placeholder="—"><button type="button" class="prof-grade-absent" data-absent-kind="test" data-sid="${esc(s.id)}" aria-pressed="${testAbsent?'true':'false'}">${esc(professorAbsentLabel(s))}</button></td>
   <td class="prof-grade-cell ${examAbsent?'is-absent':''}" data-grade-assessment="exam"><input aria-label="${esc(tr('امتحان: ','Composition : ')+mainName)}" enterkeyhint="next" inputmode="decimal" data-exam="1" data-sid="${esc(s.id)}" value="${esc(professorGradeDisplay(rec.exam,s))}" placeholder="—"><button type="button" class="prof-grade-absent" data-absent-kind="exam" data-sid="${esc(s.id)}" aria-pressed="${examAbsent?'true':'false'}">${esc(professorAbsentLabel(s))}</button></td>
   <td class="prof-grade-table-average"><b data-avg="${esc(s.id)}">${esc(termDisplay)}</b>${showAnnual?`<small>${tr('العام','Annuel')}</small><strong data-annual="${esc(s.id)}">${annualAvg==null?'—':annualAvg.toFixed(2)+'/20'}</strong>`:''}</td>
  </tr>`
 }).join('');
 const termTabs=[1,2,3].map(t=>`<button class="${t===term?'on':''}" data-prof-term="${t}">${tr('الفصل '+t,'Trimestre '+t)}</button>`).join('');
 const el=root();el.innerHTML=`<div class="professor-shell prof-grade-reference">${topbar(tr('إدخال الدرجات','Saisie des notes'),l?tr('قسم مشترك','Classe partagée'):tr('موادي','Mes matières'))}
  <section class="prof-grade-simple-head">
   <button id="pv2BackGrade" class="prof-grade-back" aria-label="${tr('رجوع','Retour')}">‹</button>
   <h1>${tr('إدخال الدرجات','Saisie des notes')}</h1>
  </section>
  <section class="professor-content prof-grade-teacher-style">
   <div class="prof-grade-context-selectors">
    <label><span>${tr('القسم','Classe')}</span><select id="pv2GradeClassSelect">${classOptions}</select></label>
    <label><span>${tr('المادة','Matière')}</span><select id="pv2GradeSubjectSelect">${subjectOptions}</select></label>
   </div>
   <button type="button" id="pv2ManageSubjects">${tr('إدارة المواد','Gérer les matières')}</button>
   ${duplicatedProfessorCalls(cls)?`<p class="compact-roster-lock" role="status">${tr('توجد أرقام نداء متكررة. راجعها في تبويب التلاميذ.','Des numéros d’appel sont en double. Vérifiez-les dans l’onglet Élèves.')}</p>`:''}
   <div class="prof-grade-subject-line"><span class="prof-grade-subject-icon">${esc(iconFor(a.subject))}</span><div><b>${esc(profSubject(a.subject))}</b><small>${tr('المعامل','Coefficient')} ×${coefficient}</small></div></div>
   <p class="prof-current-term">${esc(classDisplayName(cls))} · ${esc(profSubject(a.subject))} · ${tr('الفصل الحالي: ','Trimestre actuel : ')}${term}</p><div class="prof-term-tabs">${termTabs}</div>
   <div class="prof-grade-absence-tip"><span>i</span><p>${tr('غائب = 0 في الحساب، وإذا غاب عن الاختبار والامتحان يظهر المعدل «غائب».','Absent = 0 dans le calcul ; absent aux deux épreuves = moyenne « Absent ».')}</p></div>
   <div class="prof-grade-table-wrap prof-grade-entry-list">
    <table class="prof-grade-compact-table">
     <thead><tr><th>#</th><th>${tr('اسم التلميذ','Élève')}</th><th>${tr('الاختبار','Interro.')}<small>/20</small></th><th>${term===3?tr('النهائي','Final'):tr('الامتحان','Compo.')}<small>/20</small></th><th>${tr('المعدل','Moyenne')}<small>/20</small></th></tr></thead>
     <tbody>${rows||`<tr><td colspan="5" class="prof-grade-empty">${canManageRoster?tr('أضف تلاميذ القسم أولًا.','Ajoutez d’abord les élèves de la classe.'):tr('قائمة القسم المشتركة فارغة حاليًا.','La liste de la classe partagée est vide.')}</td></tr>`}</tbody>
    </table>
   </div>
   <button class="primary prof-grade-save-main" id="pv2SaveGrades">${tr('حفظ الدرجات','Enregistrer les notes')}</button>
   <p id="pv2GradeFeedback" class="professor-msg" role="status"></p>
   <details class="prof-grade-tools"><summary>${tr('خيارات المادة','Options de la matière')}</summary><div><button id="pv2ArchiveAssignment">${tr('إزالة من موادي','Retirer de mes matières')}</button><button id="pv2OwnSubjectList">${tr('لائحة مادتي','Liste de ma matière')}</button><button id="pv2EditCoefficient">${tr('المعامل','Coefficient')} ×${coefficient}</button>${canManageRoster?`<button id="pv2AddStudentGrade">+ ${tr('إضافة تلميذ','Ajouter un élève')}</button>`:''}</div></details>${archivedAssignmentsPanel()}
  </section>${nav('grades')}</div>`;
 bindTop(el);bindNav(el);bindCollaborationActions(el);updateSyncStatus();
 if(gradeJournal?.durableFailed||professorRosterRestoreFailed){
  qa('.prof-grade-entry-list input,.prof-grade-entry-list button,#pv2SaveGrades',el).forEach(control=>control.disabled=true);
 }
 q('#pv2BackGrade',el).onclick=async()=>{await flushGradeAutosave();renderClasses()};
 q('#pv2GradeClassSelect',el).onchange=async e=>{const value=e.target.value;await flushGradeAutosave();if(value==='__add_class__'){e.target.value=a.classId;openAssignment('','new',true);return}const next=assignmentsForClass(value)[0];if(next)openGrades(next.id,term);else renderGrades(value,term)};
 q('#pv2GradeSubjectSelect',el).onchange=async e=>{const value=e.target.value;await flushGradeAutosave();if(value==='__add_subject__'){e.target.value=a.id;openAssignment(a.classId,'existing');return}openGrades(value,term)};
 q('#pv2ManageSubjects',el).onclick=async()=>{await flushGradeAutosave();openClassSubjects(a.classId)};
 q('#pv2ArchiveAssignment',el).onclick=()=>archiveAssignment(id);
 q('#pv2OwnSubjectList',el).onclick=()=>{void openSubjectList(id,term)};
 q('#pv2EditCoefficient',el).onclick=async()=>{await flushGradeAutosave();editCoefficient(id)};
 if(canManageRoster)q('#pv2AddStudentGrade',el).onclick=async()=>{await flushGradeAutosave();addStudent(a.classId,()=>openGrades(id,term))};
 qa('[data-prof-term]',el).forEach(b=>b.onclick=async()=>{await flushGradeAutosave();openGrades(id,Number(b.dataset.profTerm))});
 const studentFor=sid=>students.find(s=>String(s.id)===String(sid))||{};
 const recalc=sid=>{
  const m=marks[sid]||{},annualAvg=showAnnual?annualSubjectResult(m):null,avgEl=q(`[data-avg="${CSS.escape(sid)}"]`,el),annualEl=showAnnual?q(`[data-annual="${CSS.escape(sid)}"]`,el):null;
  if(avgEl)avgEl.textContent=professorTermAverageDisplay(m,term);if(annualEl)annualEl.textContent=annualAvg==null?'—':annualAvg.toFixed(2)+'/20'
 };
 const syncAssessment=(sid,kind)=>{
  const s=studentFor(sid),rec=ensureProfessorTerm(marks[sid]||(marks[sid]={terms:{}}),term),raw=kind==='test'?rec.tests[0]:rec.exam,box=q(`[data-prof-grade-card="${CSS.escape(sid)}"] [data-grade-assessment="${kind}"]`,el),inp=kind==='test'?q(`[data-test-index][data-sid="${CSS.escape(sid)}"]`,el):q(`[data-exam][data-sid="${CSS.escape(sid)}"]`,el),btn=q(`[data-absent-kind="${kind}"][data-sid="${CSS.escape(sid)}"]`,el),isAbsent=professorIsAbsent(raw);
  box?.classList.toggle('is-absent',isAbsent);if(btn){btn.textContent=professorAbsentLabel(s);btn.setAttribute('aria-pressed',isAbsent?'true':'false')}if(inp&&document.activeElement!==inp)inp.value=professorGradeDisplay(raw,s)
 };
 const commitVisibleGradeInputs=()=>{
  const invalid=qa('[data-test-index],[data-exam]',el).find(inp=>validateProfessorGradeInput(inp)===null);if(invalid){invalid.focus();return false}
  qa('[data-test-index]',el).forEach(inp=>{const sid=inp.dataset.sid,k=Number(inp.dataset.testIndex),value=validateProfessorGradeInput(inp);if(value===null)return;marks[sid]=marks[sid]||{terms:{}};ensureProfessorTerm(marks[sid],term).tests[k]=value;recalc(sid);syncAssessment(sid,'test')});
  qa('[data-exam]',el).forEach(inp=>{const sid=inp.dataset.sid,value=validateProfessorGradeInput(inp);if(value===null)return;marks[sid]=marks[sid]||{terms:{}};ensureProfessorTerm(marks[sid],term).exam=value;recalc(sid);syncAssessment(sid,'exam')});return true
 };
 qa('[data-test-index]',el).forEach(inp=>{
  inp.onfocus=()=>{const sid=inp.dataset.sid,rec=ensureProfessorTerm(marks[sid]||(marks[sid]={terms:{}}),term);if(professorIsAbsent(rec.tests[0]))inp.select()};
  inp.oninput=()=>{const sid=inp.dataset.sid,k=Number(inp.dataset.testIndex),value=validateProfessorGradeInput(inp);if(value===null)return;marks[sid]=marks[sid]||{terms:{}};const rec=ensureProfessorTerm(marks[sid],term);rec.tests[k]=value;inp.value=professorGradeDisplay(value,studentFor(sid));recalc(sid);syncAssessment(sid,'test');scheduleGradeAutosave(sid,'test')}
 });
 qa('[data-exam]',el).forEach(inp=>{
  inp.onfocus=()=>{const sid=inp.dataset.sid,rec=ensureProfessorTerm(marks[sid]||(marks[sid]={terms:{}}),term);if(professorIsAbsent(rec.exam))inp.select()};
  inp.oninput=()=>{const sid=inp.dataset.sid,value=validateProfessorGradeInput(inp);if(value===null)return;marks[sid]=marks[sid]||{terms:{}};const rec=ensureProfessorTerm(marks[sid],term);rec.exam=value;inp.value=professorGradeDisplay(value,studentFor(sid));recalc(sid);syncAssessment(sid,'exam');scheduleGradeAutosave(sid,'exam')}
 });
 qa('[data-absent-kind]',el).forEach(btn=>btn.onclick=()=>{
  const sid=btn.dataset.sid,kind=btn.dataset.absentKind;marks[sid]=marks[sid]||{terms:{}};const rec=ensureProfessorTerm(marks[sid],term),current=kind==='test'?rec.tests[0]:rec.exam,next=professorIsAbsent(current)?'':'ABSENT';
  if(kind==='test')rec.tests[0]=next;else rec.exam=next;const inp=kind==='test'?q(`[data-test-index][data-sid="${CSS.escape(sid)}"]`,el):q(`[data-exam][data-sid="${CSS.escape(sid)}"]`,el);if(inp){inp.value=professorGradeDisplay(next,studentFor(sid));inp.setAttribute('aria-invalid','false')}recalc(sid);syncAssessment(sid,kind);scheduleGradeAutosave(sid,kind)
 });
 const gradeInputs=qa('[data-test-index],[data-exam]',el);gradeInputs.forEach((inp,i)=>inp.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();if(validateProfessorGradeInput(inp)!==null)gradeInputs[i+1]?.focus()}}));
 q('#pv2SaveGrades',el).onclick=async()=>{const b=q('#pv2SaveGrades',el),fields=qa('.prof-grade-entry-list input,.prof-grade-entry-list button',el);if(!commitVisibleGradeInputs())return;gradeEditRevision++;b.disabled=true;fields.forEach(x=>x.disabled=true);try{const ok=await forceProfessorGradeSave();if(ok){gradeStatus('');toast(tr('تم حفظ جميع النتائج','Toutes les notes sont enregistrées'))}}finally{fields.forEach(x=>x.disabled=false);b.disabled=false}}
}

function resultText(v){return v==null?'—':Number(v).toFixed(2)}
function compactResultText(v){
 if(v==null||v==='')return'—';const n=Number(v);if(!Number.isFinite(n))return'—';return Number.isInteger(n)?String(n):n.toFixed(2).replace(/0+$/,'').replace(/\.$/,'')
}
function professorCollectiveSubjectCell(result,term){
 if(Number(term)!==3&&professorIsAbsent(result?.tests?.[0])&&professorIsAbsent(result?.exam))return '<span class="collective-absent"><b>غائب</b><small>Abs.</small></span>';
 return compactResultText(Number(term)===3?result?.annualAverage:result?.entered?result.average:null)
}
function professorRankPair(rank){
 const n=Number(rank);if(!Number.isFinite(n)||n<1)return{ar:'—',fr:'—'};
 const arMap=['','الأول','الثاني','الثالث','الرابع','الخامس','السادس','السابع','الثامن','التاسع','العاشر','الحادي عشر','الثاني عشر','الثالث عشر','الرابع عشر','الخامس عشر','السادس عشر','السابع عشر','الثامن عشر','التاسع عشر','العشرون'];
 return{ar:arMap[n]||('الرتبة '+n),fr:n===1?'1er':(n+'e')}
}
function professorRankLabel(rank){const n=Number(rank);return Number.isFinite(n)&&n>=1?esc(String(n)):'—'}
function curriculumProgressText(data){if(data?.curriculumComplete&&data?.expectedCoefficientTotal)return String(data.expectedCoefficientTotal);return data?.expectedCoefficientTotal?String(data.assignedCoefficientTotal??0)+' / '+String(data.expectedCoefficientTotal):String(data?.assignedCoefficientTotal??0)}
function curriculumNotice(data){if(data?.curriculumComplete)return'';return tr('النتيجة ما زالت مؤقتة: مجموع معاملات المواد المضافة هو ','Résultat provisoire : la somme des coefficients ajoutés est de ')+curriculumProgressText(data)+tr('. يثبت المعدل والترتيب الرسميان عند اكتمال معاملات مواد القسم.','. La moyenne et le rang deviennent officiels lorsque tous les coefficients de la classe sont complets.')}

function professorRemark(avg){
 if(avg==null)return'—';
 try{const v=window.nataijiRemark?.(avg);if(v)return v}catch{}
 if(avg>=16)return tr('ممتاز','Excellent');if(avg>=14)return tr('جيد جدا','Très bien');if(avg>=12)return tr('جيد','Bien');if(avg>=10)return tr('مقبول','Passable');return tr('ضعيف','Insuffisant')
}
function professorRemarkPair(avg){
 if(avg==null)return{ar:'—',fr:'—'};
 if(avg>=16)return{ar:'ممتاز',fr:'Excellent'};
 if(avg>=14)return{ar:'جيد جدا',fr:'Très bien'};
 if(avg>=12)return{ar:'جيد',fr:'Bien'};
 if(avg>=10)return{ar:'مقبول',fr:'Passable'};
 return{ar:'ضعيف',fr:'Insuffisant'}
}
function professorTermLabel(term){return fr()?'Trimestre '+term:'الفصل '+term}
function professorTermPair(term){return{ar:'الفصل '+term,fr:'Trimestre '+term}}
function professorBulletinTitlePair(term){
 const t=Math.max(1,Math.min(3,Number(term)||1));
 return t===1?{ar:'كشف درجات الفصل الأول',fr:'Bulletin de Notes du premier trimestre'}:t===2?{ar:'كشف درجات الفصل الثاني',fr:'Bulletin de Notes du deuxième trimestre'}:{ar:'كشف درجات الفصل الثالث',fr:'Bulletin de Notes du troisième trimestre'}
}
function professorOrdinalPair(i){
 const n=Number(i)||1;return n===1?{ar:'الأول',fr:'1ère'}:n===2?{ar:'الثاني',fr:'2ème'}:{ar:'الثالث',fr:'3ème'}
}
function reportMark(v,student=null){
 if(v==null||v==='')return'—';if(professorIsAbsent(v))return professorAbsentLabel(student);const n=Number(v);if(!Number.isFinite(n))return'—';return Number.isInteger(n)?String(n):n.toFixed(2).replace(/0+$/,'').replace(/\.$/,'')
}
function professorSecondaryBulletinTable(data,row){
 const term=Math.max(1,Math.min(3,Number(data?.term)||1)),subjects=Array.isArray(data?.subjects)?data.subjects:[],results=Array.isArray(row?.subjectResults)?row.subjectResults:[],annual=data.annual??term===3;
 const rows=subjects.map((s,i)=>{
  const r=results[i]||{},name=profSubjectPair(s.subject,s.subjectKey,data.levelCode,data.branchCode);
  const hasTermMarks=r.tests?.[0]!=null&&r.tests[0]!==''&&r.exam!=null&&r.exam!=='';
  const currentAverage=hasTermMarks?r.average:null;
  const hasAnyTermMark=r.tests?.[0]!=null&&r.tests[0]!==''||r.exam!=null&&r.exam!=='';
  const remark=professorRemarkPair(annual?r.annualAverage:currentAverage);
  return `<tr><td class="name">${dualReportLabel(name.ar,name.fr)}</td><td class="test-cell">${reportMark(r.tests?.[0],row.student)}</td><td class="assessment-cell">${reportMark(r.exam,row.student)}</td>${annual?`<td class="mean-cell historical-term-cell">${resultText(r.termAverages?.[0])}</td><td class="mean-cell historical-term-cell">${resultText(r.termAverages?.[1])}</td>`:''}<td class="mean-cell">${professorReportTermAverage(r.tests?.[0],r.exam,currentAverage)}</td>${annual?`<td class="mean-cell">${resultText(r.annualAverage)}</td>`:''}<td class="coef-cell">${s.coefficient}</td><td class="weighted-cell">${resultText(annual||hasAnyTermMark?r.weighted:null)}</td><td class="observation-cell">${dualReportLabel(remark.ar,remark.fr)}</td></tr>`
 }).join('');
 const colspan=annual?10:7,avgLabel=term===1?['معدل الفصل الأول','Moyenne du 1er trimestre']:term===2?['معدل الفصل الثاني','Moyenne du 2e trimestre']:['معدل الفصل الثالث','Moyenne du 3e trimestre'];
 return `<table class="result-table secondary-bulletin-table" data-term="${term}"><thead><tr><th class="discipline-head">${dualReportLabel('المواد الدراسية','Disciplines')}</th><th class="test-head">${dualReportLabel('الاختبار /20','Interrogation /20')}</th><th class="assessment-col">${dualReportLabel(term===3?'الامتحان النهائي /20':'امتحان الفصل /20',term===3?'Examen final /20':'Composition /20')}</th>${annual?`<th class="mean-head historical-term-head">${dualReportLabel('معدل الفصل الأول','Moyenne T1')}</th><th class="mean-head historical-term-head">${dualReportLabel('معدل الفصل الثاني','Moyenne T2')}</th>`:''}<th class="mean-head">${dualReportLabel(avgLabel[0],avgLabel[1])}</th>${annual?`<th class="mean-head">${dualReportLabel('المعدل العام للمادة','Moyenne générale de la matière')}</th>`:''}<th class="coef-head">${dualReportLabel('المعامل','Coef.')}</th><th class="weighted-head">${dualReportLabel('النقاط الموزونة','Points pondérés')}</th><th class="obs-head">${dualReportLabel('ملاحظات الأستاذ','Observations du professeur')}</th></tr></thead><tbody>${rows||`<tr><td colspan="${colspan}">${dualReportLabel('لا توجد مواد','Aucune matière')}</td></tr>`}</tbody></table>`
}
function professorCurriculumNoticePair(data){
 if(data?.curriculumComplete)return{ar:'',fr:''};
 const p=curriculumProgressText(data);
 return{ar:'النتيجة ما زالت مؤقتة: مجموع معاملات المواد المضافة هو '+p+'. يثبت المعدل والترتيب الرسميان عند اكتمال معاملات مواد القسم.',fr:'Résultat provisoire : la somme des coefficients ajoutés est de '+p+'. La moyenne et le rang deviennent officiels lorsque tous les coefficients de la classe sont complets.'}
}
function dualReportLabel(ar,fr){return `<span class="dual-ar" dir="rtl" lang="ar">${esc(ar)}</span><span class="dual-fr" dir="ltr" lang="fr">${esc(fr)}</span>`}
function professorOfficialHeader(className='',term=1){
 const school=profSchoolPair(),region=profRegionPair(),district=profPlacePair('district'),cls=profClassPair(className),t=professorTermPair(term);
 const nns=String(profile.schoolNns||'').trim(),year=String(profile.year||'').trim();
 return `<header class="official-head">
  <section class="official-side official-fr" dir="ltr" lang="fr">
   <b class="official-strong">République Islamique de Mauritanie</b>
   <strong>Honneur - Fraternité - Justice</strong>
   <span>Ministère de l’Éducation et de la Réforme du Système Éducatif</span>
   ${region.fr?`<span>Direction régionale de l’Éducation : <b>${esc(region.fr)}</b></span>`:''}
   ${district.fr?`<span>Moughataa : <b>${esc(district.fr)}</b></span>`:''}
   ${school.fr?`<span>Établissement : <b>${esc(school.fr)}</b></span>`:''}
   ${nns?`<span>N° scolaire : <b dir="ltr">${esc(nns)}</b></span>`:''}
   ${year?`<span>Année scolaire : <b dir="ltr">${esc(year)}</b></span>`:''}
   ${className?`<span>Classe : <b>${esc(cls.fr)}</b></span>`:''}
   <span>Trimestre : <b>${esc(t.fr)}</b></span>
  </section>
  <section class="official-center"><div class="basmala" lang="ar" dir="rtl">بسم الله الرحمن الرحيم</div><img src="${location.origin}/1280px-National_Seal_of_Mauritania.svg.png" alt="شعار الجمهورية الإسلامية الموريتانية"></section>
  <section class="official-side official-ar" dir="rtl" lang="ar">
   <b class="official-strong">الجمهورية الإسلامية الموريتانية</b>
   <strong>شرف - إخاء - عدل</strong>
   <span>وزارة التربية وإصلاح النظام التعليمي</span>
   ${region.ar?`<span>الإدارة الجهوية للتربية بولاية: <b>${esc(region.ar)}</b></span>`:''}
   ${district.ar?`<span>المقاطعة: <b>${esc(district.ar)}</b></span>`:''}
   ${school.ar?`<span>المؤسسة: <b>${esc(school.ar)}</b></span>`:''}
   ${nns?`<span>الرقم المدرسي: <b dir="ltr">${esc(nns)}</b></span>`:''}
   ${year?`<span>السنة الدراسية: <b dir="ltr">${esc(year)}</b></span>`:''}
   ${className?`<span>القسم: <b>${esc(cls.ar)}</b></span>`:''}
   <span>الفصل: <b>${esc(t.ar)}</b></span>
  </section>
 </header>`
}
function professorSignatures(){
 return `<div class="official-signatures school-signatures teacher-signatures">
  <div class="signature-zone"><b>الأستاذ(ة)</b><span dir="ltr">Le Professeur</span><small>التوقيع / Signature</small><i></i></div>
  <div class="official-date-line"><b>التاريخ / Date</b><span dir="ltr">.... / .... / ........</span></div>
 </div>`
}
function printProfessorDocument(title,body,opts={}){
 const frame=document.createElement('iframe');frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;document.body.appendChild(frame);
 const className=opts.className||'',term=Number(opts.term)||1,compact=opts.compact?' compact':'',subjectCount=Math.max(0,Number(opts.subjectCount)||0),studentCount=Math.max(0,Number(opts.studentCount)||0),density=subjectCount&&subjectCount<=3?' few':subjectCount<=7?' medium':subjectCount?' dense':'',studentDensity=studentCount&&studentCount<=10?' class-list-students-few':studentCount<=20?' class-list-students-medium':studentCount?' class-list-students-many':'',twoCopies=opts.twoCopies===true,copyBodies=Array.isArray(opts.copyBodies)?opts.copyBodies.filter(Boolean):[],singlePages=opts.singlePages===true,twoUp=twoCopies||(copyBodies.length>0&&!singlePages),landscape=opts.landscape===true,layoutClass=String(opts.layoutClass||'').trim();
 frame.style.cssText='position:fixed;left:-12000px;top:0;width:'+(landscape?'297mm':'210mm')+';height:'+(landscape?'210mm':'297mm')+';border:0;pointer-events:none;z-index:-1';
 const titleAr=String(opts.titleAr||(!fr()?title:'')),titleFr=String(opts.titleFr||(fr()?title:'')),windowTitle=[titleFr,titleAr].filter(Boolean).join(' | '),pageSize=landscape?'A4 landscape':'A4',paperWidth=landscape?'291mm':'202mm',pageMargin=String(opts.pageMargin||((layoutClass==='class-list-doc'&&landscape)?'3mm':(twoUp?'5mm':'7mm')));
 const html=`<!doctype html><html lang="ar" dir="ltr"><head><meta charset="utf-8"><title>${esc(windowTitle||title)}</title><style>
 @page{size:${pageSize};margin:${pageMargin}}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#111;font-family:Tahoma,Arial,sans-serif}html,body{width:${landscape?'297mm':'210mm'};min-height:${landscape?'210mm':'297mm'}}body{direction:ltr}.paper{width:100%;max-width:${paperWidth};margin:0 auto;padding:0 3mm;direction:ltr}.official-head{display:grid;grid-template-columns:minmax(0,1fr) 34mm minmax(0,1fr);grid-template-areas:"fr center ar";gap:5mm;align-items:start;width:100%;font-size:8.7pt;line-height:1.34;margin-bottom:3mm}.official-side{min-width:0;display:flex;flex-direction:column;gap:.35mm}.official-fr{grid-area:fr;text-align:left;direction:ltr}.official-ar{grid-area:ar;text-align:right;direction:rtl}.official-strong{font-weight:800}.official-center{grid-area:center;display:flex;flex-direction:column;align-items:center;text-align:center}.basmala{width:100%;font-size:8.7pt;font-weight:800;line-height:1.3;margin:0 0 .8mm;white-space:nowrap;text-align:center;direction:rtl}.official-center img{width:23mm;height:23mm;object-fit:contain}.report-title{display:flex;justify-content:center;align-items:center;gap:4mm;text-align:center;font-size:15.5pt;margin:2mm 0 1.2mm;font-weight:800}.report-title .dual-fr{font-size:.82em}.report-subtitle{text-align:center;font-size:8.5pt;margin:0 0 2mm;color:#333}.report-subtitle .dual-line{display:flex;justify-content:center;gap:3mm}.student-name{display:grid;grid-template-columns:1fr 1fr;gap:0;border:1.2px solid #111;padding:0;margin:.8mm 0 0;font-size:9.6pt}.student-name>span{padding:1.15mm 1.7mm}.student-name>span+span{border-left:1px solid #222}.student-name [dir=rtl]{text-align:right}.student-name [dir=ltr]{text-align:left}.student-info{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0;font-size:7.5pt;margin:0 0 1.2mm;border-left:1.2px solid #111;border-top:0}.student-info .dual-info{display:flex;justify-content:space-between;gap:2mm;border-right:1px solid #222;border-bottom:1px solid #222;padding:.75mm 1mm;min-height:5.2mm}.student-info .dual-info span:last-child{text-align:right}.result-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:7.4pt;direction:ltr;border:1.25px solid #111}.result-table th,.result-table td{border:1px solid #222;padding:.8mm .55mm;text-align:center;vertical-align:middle}.result-table th{font-weight:800;background:#fff}.result-table thead tr:first-child th{border-top:1.25px solid #111}.result-table tr>*:first-child{border-left:1.25px solid #111}.result-table tr>*:last-child{border-right:1.25px solid #111}.result-table tbody tr:last-child td{border-bottom:1.25px solid #111}.result-table .name{text-align:center;font-weight:700}.result-table .name .dual-ar,.result-table .name .dual-fr,.result-table th .dual-ar,.result-table th .dual-fr{display:block;line-height:1.15}.result-table .name .dual-fr,.result-table th .dual-fr{font-size:.84em;font-weight:600;margin-top:.35mm}.result-table small{font-size:6.4pt}.secondary-bulletin-table{font-size:6.7pt}.secondary-bulletin-table thead th{padding:.7mm .35mm;line-height:1.05}.secondary-bulletin-table .discipline-head{width:20%}.secondary-bulletin-table .assessment-col{width:5.5%}.secondary-bulletin-table .mean-head,.secondary-bulletin-table .coef-head,.secondary-bulletin-table .weighted-head{width:7%}.secondary-bulletin-table .obs-head{width:14%}.secondary-bulletin-table .group-head{font-size:7pt}.secondary-bulletin-table td{padding:.8mm .35mm;height:6.1mm}.secondary-bulletin-table .observation-cell .dual-fr,.secondary-bulletin-table .observation-cell .dual-ar{font-size:.78em}.secondary-bulletin-table[data-term="3"] .discipline-head{width:18%}.secondary-bulletin-table[data-term="3"] .obs-head{width:12%}.secondary-bulletin-table[data-term="3"] .historical-term-head{width:7%}.secondary-bulletin-table[data-term="3"] th,.secondary-bulletin-table[data-term="3"] td{font-size:6.2pt;padding:.65mm .28mm}.secondary-bulletin-table[data-term="3"] .historical-term-cell{font-weight:700;white-space:nowrap}.secondary-summary{display:grid;grid-template-columns:1fr 1.35fr .8fr;gap:0;margin-top:0;border:1.2px solid #111;border-top:0}.secondary-summary>div{display:grid;grid-template-columns:1fr auto;align-items:center;gap:1.5mm;padding:.9mm 1.3mm;border-inline-end:1px solid #222;font-size:7.4pt}.secondary-summary>div:last-child{border-inline-end:0}.secondary-summary b .dual-ar,.secondary-summary b .dual-fr{display:block}.secondary-summary strong{font-size:8.3pt}.secondary-observation{margin-top:0;border:1.2px solid #111;border-top:0;padding:1mm 1.3mm;display:grid;grid-template-columns:auto 1fr 1fr;align-items:center;gap:2mm;min-height:7mm;font-size:7.4pt}.secondary-observation b .dual-ar,.secondary-observation b .dual-fr{display:block}.dual-ar{direction:rtl}.dual-fr{direction:ltr}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:2mm;margin:2.5mm 0 0;font-size:8.8pt;font-weight:800;text-align:center}.summary span{display:block}.summary .dual-summary{border:1px solid #ddd;padding:1.2mm;border-radius:2mm}.summary .dual-summary .dual-fr{font-size:.82em;margin-top:.4mm}.incomplete{font-size:7.1pt;text-align:center;color:#111;margin:1mm 0;display:grid;gap:.35mm}.official-signatures{display:grid;grid-template-columns:1fr .72fr 1fr;gap:9mm;margin:3.5mm 8mm 0;text-align:center;break-inside:avoid;direction:rtl;align-items:end}.official-signatures>div{display:flex;flex-direction:column;align-items:center;gap:.35mm}.official-signatures b{font-size:8.2pt}.official-signatures span{font-size:6.9pt}.official-signatures small{font-size:6.1pt;font-weight:600}.official-signatures i{display:block;width:30mm;height:4.5mm;margin:auto;border-bottom:1px dotted #444}.official-date-line{align-self:start;padding-top:1.2mm}.official-date-line span{font-weight:700;letter-spacing:.25mm}.stamp-zone{width:22mm;height:9mm;border:1px dashed #777;display:grid!important;place-items:center;font-size:5.8pt;margin:.4mm 0;color:#333}.director-zone i{height:2.5mm}.compact .official-signatures{margin-top:5mm}.compact .report-title{font-size:14pt;margin-top:1.5mm}.few .result-table{font-size:8.8pt}.few .result-table th,.few .result-table td{padding:1.35mm .9mm;height:8mm}.few .official-signatures{margin-top:9mm}.medium .result-table{font-size:7.5pt}.medium .result-table th,.medium .result-table td{padding:.9mm .55mm;height:6.8mm}.dense .result-table{font-size:6.2pt}.dense .result-table th,.dense .result-table td{padding:.45mm .28mm;height:5.5mm}.dense .official-signatures{margin-top:3.5mm}.class-list-doc .result-table{font-size:9pt}.class-list-doc .result-table th,.class-list-doc .result-table td{padding:1.35mm .85mm}.class-list-doc .report-subtitle{font-size:9pt}.professor-own-list-doc .result-table{font-size:8.4pt}.professor-own-list-doc .result-table th,.professor-own-list-doc .result-table td{padding:1.15mm .65mm}.professor-own-list-doc .report-subtitle{font-size:8.6pt;margin-bottom:2mm}.professor-own-list-doc .own-list-annual-note{font-size:7.2pt;text-align:center;margin:2mm 0 0}.professor-own-list-portrait{padding:0 1.5mm}.professor-own-list-portrait .official-head{grid-template-columns:minmax(0,1fr) 31mm minmax(0,1fr);gap:4mm;font-size:9pt;line-height:1.3;margin-bottom:1.5mm}.professor-own-list-portrait .official-center img{width:24mm;height:24mm}.professor-own-list-portrait .basmala{font-size:9pt;margin-bottom:.45mm}.professor-own-list-portrait .report-title{font-size:16pt;margin:.8mm 0 .8mm}.professor-own-list-portrait .report-subtitle{font-size:9pt;margin-bottom:1.4mm}.professor-own-list-portrait .result-table{font-size:8.8pt}.professor-own-list-portrait .result-table th,.professor-own-list-portrait .result-table td{padding:1.35mm .7mm;height:7.6mm}.professor-own-list-portrait .result-table tr>*:first-child{width:7%}.professor-own-list-portrait .result-table tr>*:nth-child(2){width:19%}.professor-own-list-portrait.professor-own-list-1-subject .result-table{font-size:10pt}.professor-own-list-portrait.professor-own-list-1-subject .result-table th,.professor-own-list-portrait.professor-own-list-1-subject .result-table td{padding:1.7mm 1mm;height:8.8mm}.professor-own-list-portrait.professor-own-list-2-subject .result-table{font-size:8.7pt}.professor-own-list-portrait.professor-own-list-2-subject .result-table th,.professor-own-list-portrait.professor-own-list-2-subject .result-table td{padding:1.35mm .6mm}.professor-own-list-portrait .official-signatures{margin-top:7mm}.professor-own-list-portrait .official-signatures b{font-size:8.8pt}.professor-own-list-portrait .official-signatures span{font-size:7.5pt}.professor-own-list-portrait .official-signatures small{font-size:6.8pt}.professor-own-list-portrait .stamp-zone{width:25mm;height:10mm}.professor-own-list-portrait .own-list-annual-note{font-size:8pt;margin-top:2.5mm}.class-list-doc{padding:0 .5mm}.class-list-doc .official-head{grid-template-columns:minmax(0,1fr) 40mm minmax(0,1fr);gap:5.5mm;font-size:10.6pt;line-height:1.32;margin-bottom:2mm}.class-list-doc .official-side{gap:.5mm}.class-list-doc .official-fr{font-size:10.6pt}.class-list-doc .official-ar{font-size:11.5pt;line-height:1.34}.class-list-doc .official-fr .official-strong{font-size:11pt}.class-list-doc .official-ar .official-strong{font-size:11.8pt}.class-list-doc .official-strong{font-weight:800}.class-list-doc .official-center img{width:29mm;height:29mm}.class-list-doc .basmala{font-size:10.8pt}.class-list-doc .report-title{font-size:18.5pt;margin:1mm 0}.class-list-doc .report-subtitle{font-size:10.5pt;margin-bottom:2.2mm}.class-list-doc .collective-meta{display:grid;gap:.7mm}.class-list-doc .collective-meta-row{display:flex;justify-content:center;align-items:center;gap:5mm;flex-wrap:wrap}.class-list-doc .collective-meta-row.ar{font-size:10.8pt}.class-list-doc .collective-meta-row.fr{font-size:9.2pt}.class-list-doc .collective-meta-row span{white-space:nowrap}.class-list-doc .collective-meta-row b{font-weight:800}.class-list-doc .incomplete{font-size:8.4pt;margin:.8mm 0 1.2mm}.class-list-doc .result-table{font-size:10pt}.class-list-doc .result-table th,.class-list-doc .result-table td{padding:1.8mm .55mm;height:9mm}.class-list-doc .collective-class-table .rank-head,.class-list-doc .collective-class-table .rank-cell{width:5.5%;font-weight:800}.class-list-doc .collective-class-table .student-head,.class-list-doc .collective-class-table td.name:nth-child(2){width:21%}.class-list-doc .collective-class-table .average-head{width:8%}.class-list-doc .collective-class-table .appreciation-head,.class-list-doc .collective-class-table .appreciation-cell{width:11.5%}.class-list-doc .collective-class-table th.subject-head{height:39mm;padding:.7mm .15mm;vertical-align:middle}.class-list-doc .collective-class-table .subject-vertical{height:30mm;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;text-orientation:mixed;transform:rotate(180deg);font-size:9.2pt;font-weight:800;line-height:1.05;white-space:nowrap;margin:auto}.class-list-doc .collective-class-table th.subject-head b{display:block;font-size:8pt;margin-top:.45mm}.class-list-doc .collective-class-table th.subject-head small{display:block;font-size:6.8pt;margin-top:.25mm}.class-list-doc .collective-class-table{table-layout:fixed;width:100%}.class-list-doc .collective-class-table .student-head,.class-list-doc .collective-class-table td.name:nth-child(2){width:19.5%}.class-list-doc .collective-class-table .average-head{width:7.5%}.class-list-doc .collective-class-table .appreciation-head,.class-list-doc .collective-class-table .appreciation-cell{width:11.5%}.class-list-doc .collective-class-table .edge-vertical-head{height:39mm;padding:.7mm .15mm;vertical-align:middle;overflow:hidden}.class-list-doc .collective-class-table .edge-vertical-label{height:31mm;display:flex;align-items:center;justify-content:center;gap:1.2mm;writing-mode:vertical-rl;text-orientation:mixed;transform:rotate(180deg);margin:auto;white-space:nowrap;overflow:hidden}.class-list-doc .collective-class-table .edge-vertical-label b{font-size:9.3pt;line-height:1;font-weight:800}.class-list-doc .collective-class-table .edge-vertical-label small{font-size:6.7pt;line-height:1;font-weight:650}.class-list-doc .collective-class-table .appreciation-cell{padding-inline:.7mm;white-space:normal;overflow-wrap:anywhere;word-break:normal;line-height:1.12}.class-list-doc .collective-class-table .appreciation-cell .dual-ar,.class-list-doc .collective-class-table .appreciation-cell .dual-fr{white-space:normal;overflow-wrap:anywhere}.class-list-doc .collective-class-table td.subject-value{padding-inline:.22mm;font-size:9pt;font-weight:700;white-space:nowrap;overflow:hidden}.class-list-doc .collective-class-table td.general-value{font-weight:800;white-space:nowrap}.class-list-doc .collective-class-table .collective-absent{display:grid;place-items:center;gap:.15mm;line-height:1}.class-list-doc .collective-class-table .collective-absent b{font-size:7.8pt;line-height:1;font-weight:800}.class-list-doc .collective-class-table .collective-absent small{font-size:5.7pt;line-height:1;color:#444}.class-list-doc.class-list-students-few .collective-class-table td.subject-value{font-size:9.8pt}.class-list-doc.class-list-students-medium .collective-class-table td.subject-value{font-size:8.8pt}.class-list-doc.class-list-students-many .collective-class-table td.subject-value{font-size:7.7pt}.class-list-doc .official-signatures{margin-top:6mm}.class-list-doc .official-signatures b{font-size:11pt}.class-list-doc .official-signatures span{font-size:9.1pt}.class-list-doc .official-signatures small{font-size:8.2pt}.class-list-doc .official-signatures i{width:34mm;height:5.5mm}.class-list-doc .official-date-line{padding-top:.6mm}.class-list-doc .official-date-line span{font-size:9.3pt;letter-spacing:.15mm}.class-list-doc.class-list-students-few .result-table{font-size:12.5pt}.class-list-doc.class-list-students-few .result-table th,.class-list-doc.class-list-students-few .result-table td{padding:2.8mm .5mm;height:14mm}.class-list-doc.class-list-students-few .collective-class-table th:not(.subject-head) b{font-size:11.8pt}.class-list-doc.class-list-students-few .collective-class-table .subject-vertical{font-size:9.6pt}.class-list-doc.class-list-students-few .collective-class-table th.subject-head b{font-size:8.1pt}.class-list-doc.class-list-students-few .collective-class-table th.subject-head small{font-size:6.9pt}.class-list-doc.class-list-students-few .collective-class-table td.name{font-size:11.5pt;line-height:1.22}.class-list-doc.class-list-students-few .rank-cell{font-size:14pt}.class-list-doc.class-list-students-medium .result-table{font-size:9.7pt}.class-list-doc.class-list-students-medium .result-table th,.class-list-doc.class-list-students-medium .result-table td{padding:1.65mm .65mm;height:8mm}.class-list-doc.class-list-students-many .result-table{font-size:8.2pt}.class-list-doc.class-list-students-many .result-table th,.class-list-doc.class-list-students-many .result-table td{padding:1mm .45mm;height:6.2mm}.official-student-bulletin-doc{padding:0 .5mm}.official-student-bulletin-doc .official-head{grid-template-columns:minmax(0,1fr) 42mm minmax(0,1fr);gap:6mm;font-size:10.8pt;line-height:1.35;margin-bottom:2.8mm}.official-student-bulletin-doc .official-side{gap:.55mm}.official-student-bulletin-doc .official-fr{font-size:10.8pt}.official-student-bulletin-doc .official-ar{font-size:11.7pt;line-height:1.36}.official-student-bulletin-doc .official-fr .official-strong{font-size:11.4pt}.official-student-bulletin-doc .official-ar .official-strong{font-size:12pt}.official-student-bulletin-doc .official-strong{font-weight:800}.official-student-bulletin-doc .official-center img{width:31mm;height:31mm}.official-student-bulletin-doc .basmala{font-size:11pt;margin-bottom:.8mm}.official-student-bulletin-doc .report-title{font-size:19pt;margin:1.3mm 0 2mm}.official-student-bulletin-doc .student-name{font-size:12.2pt;margin-top:.8mm;font-weight:700}.official-student-bulletin-doc .student-name>span{padding:1.8mm 2mm}.official-student-bulletin-doc .student-name b{font-size:11pt}.official-student-bulletin-doc .student-info{font-size:9.3pt;margin-bottom:2mm}.official-student-bulletin-doc .student-info .dual-info{padding:1.15mm 1.35mm;min-height:6.8mm}.official-student-bulletin-doc .student-info b{font-size:9.5pt}.official-student-bulletin-doc .secondary-bulletin-table{font-size:9.5pt;border-width:1.35px}.official-student-bulletin-doc .secondary-bulletin-table th{padding:1.2mm .42mm;line-height:1.12}.official-student-bulletin-doc .secondary-bulletin-table td{padding:1.12mm .45mm;height:8.4mm;font-size:9.4pt}.official-student-bulletin-doc .secondary-bulletin-table td:not(.name):not(.observation-cell){font-size:10.1pt;font-weight:700}.official-student-bulletin-doc .secondary-bulletin-table .discipline-head{width:28%}.official-student-bulletin-doc .secondary-bulletin-table .test-head,.official-student-bulletin-doc .secondary-bulletin-table .test-cell{width:9%}.official-student-bulletin-doc .secondary-bulletin-table .assessment-col,.official-student-bulletin-doc .secondary-bulletin-table .assessment-cell{width:9%}.official-student-bulletin-doc .secondary-bulletin-table .mean-head,.official-student-bulletin-doc .secondary-bulletin-table .mean-cell{width:11%}.official-student-bulletin-doc .secondary-bulletin-table .coef-head,.official-student-bulletin-doc .secondary-bulletin-table .coef-cell{width:6%}.official-student-bulletin-doc .secondary-bulletin-table .weighted-head,.official-student-bulletin-doc .secondary-bulletin-table .weighted-cell{width:11%}.official-student-bulletin-doc .secondary-bulletin-table .obs-head,.official-student-bulletin-doc .secondary-bulletin-table .observation-cell{width:25%}.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .discipline-head{width:24%}.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .test-head,.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .test-cell{width:8%}.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .assessment-col,.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .assessment-cell{width:8%}.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .mean-head,.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .mean-cell{width:9%}.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .coef-head,.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .coef-cell{width:6%}.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .weighted-head,.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .weighted-cell{width:9%}.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .obs-head,.official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .observation-cell{width:26%}.official-student-bulletin-doc .secondary-bulletin-table .name .dual-ar{font-size:9.8pt;font-weight:800;line-height:1.14}.official-student-bulletin-doc .secondary-bulletin-table .name .dual-fr{font-size:8.4pt;font-weight:700;line-height:1.1}.official-student-bulletin-doc .secondary-bulletin-table th .dual-ar{font-size:8.7pt;font-weight:800;line-height:1.14}.official-student-bulletin-doc .secondary-bulletin-table th .dual-fr{font-size:7.4pt;font-weight:700;line-height:1.1;margin-top:.35mm}.official-student-bulletin-doc .secondary-bulletin-table .observation-cell{white-space:normal;overflow-wrap:anywhere;word-break:normal;line-height:1.16;padding:1mm .7mm}.official-student-bulletin-doc .secondary-bulletin-table .observation-cell .dual-ar{display:block;font-size:9.3pt;font-weight:800;line-height:1.16}.official-student-bulletin-doc .secondary-bulletin-table .observation-cell .dual-fr{display:block;font-size:8pt;font-weight:700;line-height:1.12;margin-top:.35mm}.official-student-bulletin-doc .official-bulletin-summary{display:grid;grid-template-columns:1fr 1.2fr .72fr 1.28fr;border:1.35px solid #111;border-top:0}.official-student-bulletin-doc .official-bulletin-summary>div{min-height:14mm;padding:1.7mm 1.2mm;border-inline-end:1px solid #222;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1mm;text-align:center;overflow:hidden}.official-student-bulletin-doc .official-bulletin-summary>div:last-child{border-inline-end:0}.official-student-bulletin-doc .official-bulletin-summary b{display:block;font-size:9.2pt;line-height:1.16;font-weight:800}.official-student-bulletin-doc .official-bulletin-summary b .dual-ar,.official-student-bulletin-doc .official-bulletin-summary b .dual-fr{display:block;line-height:1.14}.official-student-bulletin-doc .official-bulletin-summary b .dual-fr{font-size:.84em;margin-top:.35mm}.official-student-bulletin-doc .official-bulletin-summary strong{display:block;font-size:12.2pt;line-height:1.18;font-weight:800}.official-student-bulletin-doc .official-bulletin-summary strong .dual-ar,.official-student-bulletin-doc .official-bulletin-summary strong .dual-fr{display:block;line-height:1.16;white-space:normal}.official-student-bulletin-doc .official-bulletin-summary strong .dual-fr{font-size:.82em;margin-top:.55mm}.official-student-bulletin-doc .director-observations{border:1.35px solid #111;border-top:0;min-height:23mm;padding:2mm 2.5mm;display:grid;grid-template-columns:1fr 1fr;gap:6mm}.official-student-bulletin-doc .director-observations .obs-label{font-size:9.2pt;font-weight:800;line-height:1.15}.official-student-bulletin-doc .director-observations .obs-lines{border-bottom:1px dotted #555;height:6mm;margin-top:1.5mm}.official-student-bulletin-doc .official-signatures{margin:7mm 8mm 0;gap:12mm}.official-student-bulletin-doc .official-signatures b{font-size:9.5pt}.official-student-bulletin-doc .official-signatures span{font-size:8pt}.official-student-bulletin-doc .official-signatures small{font-size:7.2pt}.official-student-bulletin-doc .official-signatures i{width:36mm;height:7mm}.student-page{min-height:281mm;padding:0 1mm;break-after:page;page-break-after:always;break-inside:avoid;page-break-inside:avoid}.student-page:last-child{break-after:auto;page-break-after:auto}.two-up{padding:0 1.5mm}.student-copy{height:138.2mm;overflow:hidden;padding:0 1mm;break-inside:avoid;page-break-inside:avoid}.student-copy .official-head{grid-template-columns:minmax(0,1fr) 27mm minmax(0,1fr);gap:3.5mm;font-size:7.1pt;line-height:1.22;margin-bottom:1mm}.student-copy .basmala{font-size:7.2pt;margin-bottom:.35mm}.student-copy .official-center img{width:17.5mm;height:17.5mm}.student-copy .report-title{font-size:10.8pt;margin:.45mm 0 .6mm;gap:2.2mm}.student-copy .student-name{font-size:6.9pt;margin:.25mm 0 0}.student-copy .student-name>span{padding:.45mm .8mm}.student-copy .student-info{font-size:5.5pt;margin:0 0 .45mm;gap:0}.student-copy .student-info .dual-info{padding:.3mm .55mm;min-height:3.5mm}.student-copy .secondary-bulletin-table{font-size:5.6pt}.student-copy .secondary-bulletin-table thead th{padding:.28mm .15mm;line-height:1}.student-copy .secondary-bulletin-table .group-head{font-size:5.8pt}.student-copy .secondary-bulletin-table td{padding:.32mm .16mm;height:4.1mm}.student-copy .secondary-bulletin-table .name .dual-fr,.student-copy .secondary-bulletin-table th .dual-fr{font-size:.78em;margin-top:.15mm}.student-copy .secondary-summary{margin-top:.65mm}.student-copy .secondary-summary>div{gap:1mm;padding:.45mm .7mm;font-size:5.9pt}.student-copy .secondary-summary strong{font-size:6.8pt}.student-copy .secondary-observation{margin-top:.65mm;padding:.4mm .7mm;gap:1.5mm;font-size:5.8pt}.student-copy .incomplete{font-size:5.1pt;margin:.4mm 0;gap:.2mm}.student-copy .official-signatures{grid-template-columns:1fr .65fr 1fr;gap:5mm;margin:.8mm 5mm 0}.student-copy .official-signatures b{font-size:5.8pt}.student-copy .official-signatures span{font-size:5pt}.student-copy .official-signatures small{font-size:4.6pt}.student-copy .official-signatures i{width:22mm;height:2.4mm}.student-copy .official-date-line{padding-top:.4mm}.student-copy .stamp-zone{width:16mm;height:4.8mm;font-size:4.4pt;margin:.15mm 0}.student-copy .director-zone i{height:1.6mm}.cut-line{height:3.4mm;display:flex;align-items:center;gap:2mm;color:#666;font-size:6.4pt}.cut-line::before,.cut-line::after{content:"";flex:1;border-top:1px dashed #777}.cut-line span{white-space:nowrap}.student-pair{break-after:page;page-break-after:always}.student-pair:last-child{break-after:auto;page-break-after:auto}.landscape-doc .official-head{grid-template-columns:minmax(0,1fr) 30mm minmax(0,1fr);font-size:8pt}.landscape-doc .official-center img{width:20mm;height:20mm}.official-signatures.teacher-signatures{grid-template-columns:1fr 1fr!important}@media print{button{display:none}.paper{max-width:none}.result-table tr{break-inside:avoid}.official-head,.official-signatures,.student-name,.student-copy{break-inside:avoid}.two-up{page-break-after:avoid}}
 ${term===3&&layoutClass.includes('official-student-bulletin-doc')?`
 .official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] td{height:6.2mm;padding-block:.45mm}
 .official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .observation-cell{padding-block:.4mm}
 .official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .observation-cell .dual-ar,
 .official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .observation-cell .dual-fr{line-height:1.08}
 .official-student-bulletin-doc .secondary-bulletin-table[data-term="3"] .observation-cell .dual-fr{margin-top:.2mm}
 .official-student-bulletin-doc .official-bulletin-summary>div{min-height:13mm;padding-block:1mm;gap:.5mm}
 .official-student-bulletin-doc .final-term-absence{display:block;font-size:7.5pt;line-height:1.15;margin-top:.5mm}
 .official-student-bulletin-doc .director-observations{min-height:16mm;padding-block:1.5mm}
 .official-student-bulletin-doc .director-observations .obs-lines{height:5mm;margin-top:1mm}
 .official-student-bulletin-doc .official-signatures{margin-top:4mm}
 `:''}
 </style></head><body>${(()=>{const titleMarkup=`<h1 class="report-title"><span class="dual-fr" dir="ltr" lang="fr">${esc(titleFr||title)}</span><span class="dual-ar" dir="rtl" lang="ar">${esc(titleAr||title)}</span></h1>`,wrapCopy=(copyBody,n)=>`<section class="student-copy" data-copy="${n}">${professorOfficialHeader(className,term)}${titleMarkup}${copyBody}${professorSignatures()}</section>`,copy=`${professorOfficialHeader(className,term)}${titleMarkup}${body}${professorSignatures()}`,classes=['paper',compact.trim(),density.trim(),layoutClass,landscape?'landscape-doc':'',studentDensity.trim(),twoUp?'two-up':''].filter(Boolean).join(' ');if(copyBodies.length){if(singlePages){const pages=copyBodies.map((copyBody,i)=>`<section class="student-page" data-copy="${i+1}">${professorOfficialHeader(className,term)}${titleMarkup}${copyBody}${professorSignatures()}</section>`).join('');return`<main class="${classes}">${pages}</main>`}let pairs='';for(let i=0;i<copyBodies.length;i+=2){const first=wrapCopy(copyBodies[i],i+1),second=copyBodies[i+1]?wrapCopy(copyBodies[i+1],i+2):'';pairs+=`<section class="student-pair">${first}${second?`<div class="cut-line" aria-hidden="true"><span>✂ قص / Découper</span></div>${second}`:''}</section>`}return`<main class="${classes}">${pairs}</main>`}return twoCopies?`<main class="${classes}"><section class="student-copy" data-copy="1">${copy}</section><div class="cut-line" aria-hidden="true"><span>✂ قص / Découper</span></div><section class="student-copy" data-copy="2">${copy}</section></main>`:`<main class="${classes}">${copy}</main>`})()}</body></html>`;
 if(window.nataijiPrintDocument&&window.Capacitor?.isNativePlatform?.()){frame.remove();void window.nataijiPrintDocument({html,title:windowTitle||title,landscape});return}
 const doc=frame.contentDocument||frame.contentWindow?.document;if(!doc){frame.remove();toast(tr('تعذر فتح معاينة PDF','Impossible d’ouvrir l’aperçu PDF'));return}
 let printed=false;
 const run=async()=>{
  if(printed)return;
  printed=true;
  try{
   await window.nataijiWaitForOfficialSeal?.(doc);
   await doc.fonts?.ready;
   frame.contentWindow?.focus();frame.contentWindow?.print();
   setTimeout(()=>frame.remove(),1600);
  }catch{frame.remove();toast(tr('تعذر تجهيز رأسية PDF','Impossible de préparer l’en-tête du PDF'))}
 };
 frame.onload=()=>setTimeout(run,80);
 doc.open();doc.write(window.nataijiEmbedOfficialSeal?.(html)||html);doc.close();
 setTimeout(run,700)

}
function annualReportHasMarks(row){return (row.subjectResults||[]).some(result=>result.annualAverage!=null)}
function professorAnnualDecision(data,row){
 if(data.own)return professorRemarkPair(annualReportHasMarks(row)?row.general:null);
 if(!row.complete||!data.curriculumComplete||row.general==null)return{ar:'في انتظار اكتمال النتائج',fr:'Résultats en attente'};
 return row.general>=10?{ar:'ناجح',fr:'Admis'}:{ar:'راسب',fr:'Non admis'};
}
function finalTermAbsence(row){
 return professorStudentFullyAbsent(row)?`<small class="final-term-absence">${dualReportLabel('غائب في الفصل الثالث','Absent au 3e trimestre')}</small>`:'';
}
function professorStudentBulletinBody(data,row,preview=false){
 const annual=data.annual??data.term===3,hasMarks=!annual||annualReportHasMarks(row);
 const studentName=profStudentNamePair(row.student),className=profClassPair(data.className),term=professorTermPair(data.term);
 const remark=annual?professorAnnualDecision(data,row):professorRemarkPair(row.general),table=professorSecondaryBulletinTable(data,row);
 const weightedValues=(row.subjectResults||[]).filter(r=>annual?r.annualAverage!=null:r.tests?.[0]!=null||r.exam!=null).map(r=>r.weighted).filter(v=>v!=null);
 const weightedTotal=weightedValues.length?weightedValues.reduce((a,b)=>a+Number(b),0):null;
 const avgAr=annual?'المعدل العام السنوي':'معدل الفصل',avgFr=annual?'Moyenne générale annuelle':'Moyenne du trimestre';
 return`<div class="student-name"><span dir="ltr" lang="fr"><b>Nom complet :</b> ${esc(studentName.fr||row.student.name)}</span><span dir="rtl" lang="ar"><b>الاسم الكامل:</b> ${esc(studentName.ar||row.student.name)}</span></div><div class="student-info"><div class="dual-info"><span dir="ltr"><b>NNS :</b> ${esc(row.student.nns||'—')}</span><span dir="rtl"><b>الرقم المدرسي:</b> ${esc(row.student.nns||'—')}</span></div><div class="dual-info"><span dir="ltr"><b>Année scolaire :</b> ${esc(profile.year||'—')}</span><span dir="rtl"><b>السنة الدراسية:</b> ${esc(profile.year||'—')}</span></div><div class="dual-info"><span dir="ltr"><b>Classe :</b> ${esc(className.fr)}</span><span dir="rtl"><b>القسم:</b> ${esc(className.ar)}</span></div><div class="dual-info"><span dir="ltr"><b>Trimestre :</b> ${esc(term.fr)}</span><span dir="rtl"><b>الفصل:</b> ${esc(term.ar)}</span></div></div>${preview?`<div class="professor-table-wrap">${table}</div>`:table}<div class="official-bulletin-summary"><div><b>${dualReportLabel('المجموع','Total')}</b><strong>${weightedTotal==null?'—':Number(weightedTotal).toFixed(2)}</strong></div><div><b>${dualReportLabel(avgAr,avgFr)}</b><strong>${hasMarks&&row.general!=null?resultText(row.general)+' /20':'—'}</strong></div><div><b>${dualReportLabel(annual?'الترتيب النهائي':'الرتبة',annual?'Classement final':'Rang')}</b><strong>${hasMarks?professorRankLabel(row.rank):'—'}</strong></div><div><b>${dualReportLabel('القرار','Décision')}</b><strong>${dualReportLabel(remark.ar,remark.fr)}${annual?finalTermAbsence(row):''}</strong></div></div><div class="director-observations"><div dir="rtl"><div class="obs-label">ملاحظات الأستاذ</div><div class="obs-lines"></div><div class="obs-lines"></div></div><div dir="ltr"><div class="obs-label">Observations du professeur</div><div class="obs-lines"></div><div class="obs-lines"></div></div></div>`
}
function studentBulletin(data,row){
 if(hideProfessorAbsentees()&&row.absentFromExams)return;
 const studentName=profStudentNamePair(row.student),className=profClassPair(data.className),term=professorTermPair(data.term),notice=professorCurriculumNoticePair(data),titlePair=professorBulletinTitlePair(data.term),title=fr()?titlePair.fr:titlePair.ar,table=professorSecondaryBulletinTable(data,row),body=professorStudentBulletinBody(data,row);
 const previewName=`<span dir="rtl">${esc(studentName.ar||row.student.name)}</span><small dir="ltr">${esc(studentName.fr||row.student.name)}</small>`;
 const preview=`<div class="prof-bulletin-preview prof-bilingual-preview prof-secondary-preview"><div class="prof-report-meta"><b class="prof-bilingual-name">${previewName}</b><span>${esc(className.ar)} / ${esc(className.fr)} · ${esc(term.ar)} / ${esc(term.fr)}</span></div><div class="professor-table-wrap">${table}</div><div class="prof-report-summary"><b>${dualReportLabel((data.annual??data.term===3)?(data.curriculumComplete?'المعدل العام السنوي':'المعدل العام السنوي المؤقت'):(data.curriculumComplete?'معدل الفصل':'معدل الفصل المؤقت'),data.term===3?(data.curriculumComplete?'Moyenne générale annuelle':'Moyenne générale annuelle provisoire'):(data.curriculumComplete?'Moyenne du trimestre':'Moyenne du trimestre provisoire'))}<span> ${resultText(row.general)}</span></b><b>${dualReportLabel(data.curriculumComplete?'الترتيب':'الترتيب المؤقت',data.curriculumComplete?'Rang':'Rang provisoire')}<span> ${professorRankLabel(row.rank)}</span></b></div>${!data.curriculumComplete?`<p class="prof-report-warning"><span dir="rtl">${esc(notice.ar)}</span><br><span dir="ltr">${esc(notice.fr)}</span></p>`:''}${row.complete?'':`<p class="prof-report-warning"><span dir="rtl">${data.term===3?'الدرجات غير المدخلة تحتسب بصفر وتظهر بشرطة.':'المواد التي لم تُدخل درجاتها تظهر بقيمة 0 في الحساب الجماعي.'}</span><br><span dir="ltr">${data.term===3?'Les notes non saisies comptent pour zéro et sont affichées par un tiret.':'Les matières non saisies sont comptées à 0 dans le calcul collectif.'}</span></p>`}<button class="primary" id="pv2PrintStudent">🖨 ${tr('طباعة الكشف / PDF','Imprimer / PDF')}</button></div>`;
 const annual=data.annual??data.term===3;
 const m=modal(title,annual?`<div class="prof-bulletin-preview prof-bilingual-preview prof-secondary-preview prof-final-term-preview">
  ${professorStudentBulletinBody(data,row,true)}
  <button class="primary" id="pv2PrintStudent">${tr('طباعة الكشف / PDF','Imprimer / PDF')}</button>
 </div>`:preview);
 q('#pv2PrintStudent',m.wrap).onclick=()=>printProfessorDocument(title,body,{className:data.className,term:data.term,subjectCount:data.subjects.length,titleAr:titlePair.ar,titleFr:titlePair.fr,layoutClass:'student-bulletin-doc official-student-bulletin-doc',pageMargin:'7mm'})
}
function printAllStudentBulletins(data){
 const allRows=Array.isArray(data?.students)?data.students:[],rows=hideProfessorAbsentees()?allRows.filter(row=>!row.absentFromExams):allRows,skipped=allRows.length-rows.length;
 if(!allRows.length){toast(tr('لا يوجد تلاميذ للطباعة','Aucun élève à imprimer'));return}
 if(!rows.length){toast(tr('جميع التلاميذ غائبون عن الاختبار والامتحان في كل المواد؛ سيظهرون في اللائحة الجماعية فقط.','Tous les élèves sont absents à l’interrogation et à la composition dans toutes les matières ; ils apparaissent uniquement dans la liste collective.'));return}
 if(skipped>0)toast(tr('تم استبعاد '+skipped+' من الكشوف الفردية بسبب الغياب الكامل، مع بقائهم في اللائحة الجماعية.',''+skipped+' élève(s) absent(s) sont exclus des bulletins individuels et restent dans la liste collective.'));
 const titlePair=professorBulletinTitlePair(data.term),title=fr()?titlePair.fr:titlePair.ar,bodies=rows.map(row=>professorStudentBulletinBody(data,row));
 printProfessorDocument(title,'',{className:data.className,term:data.term,subjectCount:data.subjects.length,titleAr:titlePair.ar,titleFr:titlePair.fr,layoutClass:'student-bulletin-doc official-student-bulletin-doc',copyBodies:bodies,singlePages:true,pageMargin:'7mm'})
}

function professorOwnListLandscape(subjectCount){return Number(subjectCount)>=3}
function professorClassListLandscape(){return false}
function professorCollectiveSubjectArabic(subjectKey,name=''){
 const key=String(subjectKey||'').trim().toLowerCase(),map={
  islamic:'الإسلامية',arabic:'العربية',french:'الفرنسية',english:'الإنجليزية',
  history_geo:'التاريخ والجغرافيا',civic:'المدنية',math:'الرياضيات',
  natural_sciences:'العلوم الطبيعية',physical_sciences:'الفيزياء والكيمياء',
  technology_informatics:'التكنولوجيا والمعلوماتية',technology:'التكنولوجيا',
  informatics:'المعلوماتية',eps:'البدنية',philosophy:'الفلسفة',
  legislation_exegesis:'التشريع والتفسير',islamic_thought:'الفكر الإسلامي'
 };
 return map[key]||String(name||'').trim()
}
function printClassList(data){
 const className=profClassPair(data.className),term=professorTermPair(data.term),notice=professorCurriculumNoticePair(data);
 const subjectHeads=data.subjects.map(s=>{const name=profSubjectPair(s.subject,s.subjectKey,data.levelCode,data.branchCode),abbr=name.abbr||String(s.subjectKey||'').toUpperCase().slice(0,6),ar=professorCollectiveSubjectArabic(s.subjectKey,name.ar);return `<th class="subject-head" title="${esc(name.ar)} / ${esc(name.fr)}"><span class="subject-vertical" dir="rtl">${esc(ar)}</span><b dir="ltr">${esc(abbr)}</b><small>×${s.coefficient}</small></th>`}).join('');
 const orderedStudents=[...(data.students||[])].sort((a,b)=>(Number(a.rank)||9999)-(Number(b.rank)||9999)||String(a.student?.name||'').localeCompare(String(b.student?.name||''),'ar'));
 const annual=data.annual??data.term===3;
 const rows=orderedStudents.map(row=>{
  const studentName=profStudentNamePair(row.student),hasMarks=!annual||annualReportHasMarks(row),rank=Number(row.rank);
  const remark=annual?professorAnnualDecision(data,row):professorRemarkPair(row.general);
  return `<tr><td class="rank-cell">${hasMarks&&Number.isFinite(rank)&&rank>=1?esc(String(rank)):'—'}</td><td class="name">${dualReportLabel(studentName.ar||row.student.name,studentName.fr||row.student.name)}${row.student.nns?`<small dir="ltr">NNS: ${esc(row.student.nns)}</small>`:''}</td>${row.subjectResults.map(r=>`<td class="subject-value">${professorCollectiveSubjectCell(r,annual?3:data.term)}</td>`).join('')}<td class="general-value">${compactResultText(hasMarks?row.general:null)}</td><td class="name appreciation-cell">${dualReportLabel(remark.ar,remark.fr)}${annual?finalTermAbsence(row):''}</td></tr>`
 }).join('');
 const avgAr=(data.annual??data.term===3)?(data.curriculumComplete?'المعدل العام السنوي':'المعدل العام السنوي المؤقت'):(data.curriculumComplete?'معدل الفصل':'معدل الفصل المؤقت'),avgFr=(data.annual??data.term===3)?(data.curriculumComplete?'Moyenne générale annuelle':'Moyenne générale annuelle provisoire'):(data.curriculumComplete?'Moyenne du trimestre':'Moyenne provisoire du trimestre');
 const body=`<div class="report-subtitle collective-meta"><div class="collective-meta-row ar" dir="rtl"><span><b>القسم:</b> ${esc(className.ar)}</span><span><b>الفصل:</b> ${esc(term.ar)}</span><span><b>مجموع المعاملات:</b> ${curriculumProgressText(data)}</span></div><div class="collective-meta-row fr" dir="ltr"><span><b>Classe :</b> ${esc(className.fr)}</span><span><b>Trimestre :</b> ${esc(term.fr)}</span><span><b>Total coefficients :</b> ${curriculumProgressText(data)}</span></div></div>${!data.curriculumComplete?`<p class="incomplete"><span dir="rtl">${esc(notice.ar)}</span><span dir="ltr">${esc(notice.fr)}</span></p>`:''}<table class="result-table collective-class-table"><thead><tr><th class="rank-head edge-vertical-head"><span class="edge-vertical-label"><b dir="rtl">${esc(data.curriculumComplete?'الرتبة':'رتبة مؤقتة')}</b><small dir="ltr">${esc(data.curriculumComplete?'Rang':'Rang provisoire')}</small></span></th><th class="student-head">${dualReportLabel('التلميذ','Élève')}</th>${subjectHeads}<th class="average-head">${dualReportLabel(avgAr,avgFr)}</th><th class="appreciation-head edge-vertical-head"><span class="edge-vertical-label"><b dir="rtl">التقييم</b><small dir="ltr">Appréciation</small></span></th></tr></thead><tbody>${rows}</tbody></table>`;
 printProfessorDocument(tr('اللائحة العامة للقسم','Liste générale de la classe'),body,{className:data.className,term:data.term,compact:true,subjectCount:data.subjects.length,titleAr:'اللائحة العامة للقسم',titleFr:'Liste générale de la classe',layoutClass:'class-list-doc',landscape:false,studentCount:data.students?.length||0,pageMargin:'3mm'})
}

function reportClasses(mode,classes=displayClasses()){
 return classes.filter(cls=>mode==='own'?assignmentsForClass(cls.id).length>0:classManagementMode(cls)===mode);
}
function professorReportSwitcher(active,availability){
 const modes=[
  ['own','books',tr('لوائح وكشوف موادي.','Listes et bulletins de mes matières.')],
  ['individual','grades',tr('نتائج قسم أديره وحدي.','Résultats d’une classe que je gère seul.')],
  ['collective','students',tr('نتائج أقسام مشتركة.','Résultats des classes partagées.')]
 ];
 return `<div class="report-mode-cards">${modes.map(([mode,icon,description])=>`
  <button type="button" class="${active===mode?'on':''}" aria-pressed="${active===mode}" data-report-section="${mode}">
   <span class="report-mode-icon">${professorMoreIcon(icon)}</span>
   <span class="report-mode-copy"><b>${mode==='collective'?tr('النتائج الجماعية','Résultats collectifs'):modeLabel(mode)}</b>
    <small>${description}</small></span>
   <span class="report-mode-mark">${active===mode?professorMoreIcon('complete'):''}
    ${availability[mode]?'':`<small>${tr('غير متاح','Indisponible')}</small>`}</span>
  </button>`).join('')}</div>`;
}

function renderReportsHub(period=1){return renderResults('',period,'own')}

function showReportStatistics(data){
 const counts=data.students.reduce((result,row)=>{
  if(professorStudentFullyAbsent(row))result.absent++;
  else if(row.complete&&row.general!=null)result[row.general>=10?'passed':'failed']++;
  return result;
 },{passed:0,failed:0,absent:0});
 const summary=[
  [tr('المعدل','Moyenne'),resultText(data.classAverage)],
  [tr('النتائج المكتملة','Résultats complets'),data.completeStudents+'/'+data.totalStudents],
  [tr('ناجح','Admis'),counts.passed],
  [tr('راسب','Non admis'),counts.failed],
  [tr('غائب','Absent'),counts.absent]
 ];
 modal(tr('إحصائيات النتائج','Statistiques des résultats'),`<dl class="report-mode-statistics">
 ${summary.map(([name,value])=>`<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}
 </dl><h3>${tr('اكتمال الدرجات حسب المادة','Saisie par matière')}</h3>
 <ul class="report-mode-completion">${data.subjects.map(subject=>{
  const done=data.students.filter(row=>row.subjectResults.some(result=>result.key===subject.key&&result.entered)).length;
  return `<li><span>${esc(profSubject(subject.subject))}</span><b>${done}/${data.totalStudents}</b></li>`
 }).join('')}</ul>`);
}

function showReportBulletins(data){
 const m=modal(data.own?tr('كشف درجات موادي','Bulletins de mes matières'):tr('كشوف درجات التلاميذ','Bulletins des élèves'),`
  <button type="button" class="primary" id="pv2ReportPrintAll">${tr('طباعة جميع الكشوف / PDF','Imprimer tous les bulletins / PDF')}</button>
  <div class="report-mode-students">${data.students.map((row,index)=>`
   <button type="button" data-report-student="${index}">${esc(profStudentName(row.student))}</button>`).join('')||
   `<p>${tr('لا يوجد تلاميذ.','Aucun élève.')}</p>`}</div>`);
 q('#pv2ReportPrintAll',m.wrap).onclick=()=>printAllStudentBulletins(data);
 qa('[data-report-student]',m.wrap).forEach(button=>button.onclick=()=>{m.close();studentBulletin(data,data.students[Number(button.dataset.reportStudent)])});
}

function localProfessorReport(classId,term,own){
 const cls=classById(classId),assignments=assignmentsForClass(classId),annual=term===3;
 const specs=own?assignments:catalogSubjects(cls?.levelCode||inferredLevelCode(cls?.name),cls?.branchCode);
 if(!cls||!specs.length)return null;
 const subjects=specs.map(spec=>{
  const a=own?spec:assignments.find(row=>normalizedSubjectKey(row.subjectKey||row.subject)===normalizedSubjectKey(spec.key));
  return {key:a?.id||spec.key,subject:a?.subject||spec.ar,subjectKey:a?.subjectKey||spec.key,coefficient:own?coefficientOf(a):Number(spec.coefficient)||1,assigned:!!a};
 });
 const coefficientTotal=subjects.reduce((n,s)=>n+s.coefficient,0);
 const periods=annual?[1,2,3]:[term];
 const students=cls.students.map((student,index)=>{
  let weightedSum=0,completedSubjects=0,numeric=false,absentFromExams=true;
  const subjectResults=subjects.map(subject=>{
   const mark=profile.marks?.[subject.key]?.[student.id],rec=termRecord(mark,term);
   const records=periods.map(t=>termRecord(mark,t));
   numeric ||= records.some(record=>typeof record.displayTest==='number'||typeof record.displayExam==='number');
   absentFromExams &&= records.every(record=>professorIsAbsent(record.displayExam));
   const entered=periods.every(t=>termResult(mark,t)!=null);
   if(entered)completedSubjects++;
   const annualAverage=annual?annualSubjectResult(mark):null;
   const aggregateAverage=annual?(annualAverage??0):((rec.test??0)+(rec.exam??0))/2;
   const weighted=aggregateAverage*subject.coefficient;
   weightedSum+=weighted;
   return {key:subject.key,average:aggregateAverage,aggregateAverage,weighted:annual&&annualAverage==null?null:weighted,tests:[rec.displayTest],exam:rec.displayExam,testMean:rec.test,annualAverage,termAverages:annual?[1,2,3].map(t=>termResult(mark,t)):null,entered};
  });
  return {student,position:index+1,subjectResults,general:numeric?weightedSum/coefficientTotal:null,complete:completedSubjects===subjects.length,completedSubjects,totalSubjects:subjects.length,absentFromExams};
 });
 const ranked=students.filter(row=>row.general!=null).sort((a,b)=>b.general-a.general);
 ranked.forEach((row,index)=>{row.rank=index&&ranked[index-1].general===row.general?ranked[index-1].rank:index+1});
 const classAverage=ranked.length?ranked.reduce((sum,row)=>sum+row.general,0)/ranked.length:null;
 return {classId,className:cls.name,levelCode:cls.levelCode,branchCode:cls.branchCode,term,annual,own,subjects,students,classAverage,curriculumComplete:own||subjects.every(s=>s.assigned),expectedCoefficientTotal:coefficientTotal,officialCoefficientTotal:coefficientTotal,assignedCoefficientTotal:subjects.filter(s=>s.assigned).reduce((n,s)=>n+s.coefficient,0),completeStudents:students.filter(s=>s.complete).length,totalStudents:students.length,localReport:true};
}
function reportCacheKey(classId,term,mode){
 return 'nataiji-professor-report-v1:'+professorUser?.id+':'+classId+':'+term+':'+mode;
}
function collectiveReportFromCache(data,roster){
 if(!data||!roster)return data;
 const cached=new Map(data.students.map(row=>[row.student.id,row]));
 const students=roster.flatMap((student,index)=>{
  const row=cached.get(student.id);
  return row?[{...row,student,position:index+1}]:[];
 });
 if(students.length===data.students.length)return {...data,students};
 const ranked=students.filter(row=>Number.isFinite(row.general)).sort((a,b)=>b.general-a.general);
 ranked.forEach((row,index)=>{
  row.rank=index&&ranked[index-1].general===row.general?ranked[index-1].rank:index+1;
 });
 const official=ranked.filter(row=>row.officialReady);
 const average=rows=>rows.length?rows.reduce((sum,row)=>sum+row.general,0)/rows.length:null;
 return {...data,students,totalStudents:students.length,completeStudents:students.filter(row=>row.complete).length,
  officialCompleteStudents:official.length,classAverage:average(ranked),officialClassAverage:average(official)};
}
async function renderResults(classId='',period=1,mode='collective'){
 const requestedPeriod=Number(period);
 period=requestedPeriod===4?3:[1,2,3].includes(requestedPeriod)?requestedPeriod:1;
 const term=period,allClasses=displayClasses();
 const eligible=Object.fromEntries(['own','individual','collective'].map(type=>[type,reportClasses(type,allClasses)]));
 const classes=eligible[mode];
 if(!classes.some(cls=>cls.id===classId))classId=classes[0]?.id||'';
 currentView='results:'+mode+':'+classId+':'+period;
 const el=root(),own=mode==='own';
 const options=classes.map(cls=>`<option value="${esc(cls.id)}" ${cls.id===classId?'selected':''}>${esc(classDisplayName(cls))}</option>`).join('');
 const periodLabels=[tr('الفصل 1','Trimestre 1'),tr('الفصل 2','Trimestre 2'),tr('الفصل 3','Trimestre 3')];
 el.innerHTML=`<div class="professor-shell compact-reports compact-classes">${topbar()}
  <section class="report-mode-panel">
   <h1>${tr('التقارير','Rapports')}</h1>
   ${professorReportSwitcher(mode,Object.fromEntries(Object.entries(eligible).map(([type,list])=>[type,list.length>0])))}
   ${classId?`<label class="report-mode-class">${tr('القسم','Classe')}<select id="pv2ResultsClass">${options}</select></label>
    <div class="report-mode-periods">${periodLabels.map((label,i)=>`<button type="button" class="${period===i+1?'on':''}" aria-pressed="${period===i+1}" data-results-term="${i+1}">${label}</button>`).join('')}</div>
    <label><input type="checkbox" id="pv2HideAbsent" ${hideProfessorAbsentees()?'checked':''}> ${tr('إخفاء الغائبين عن جميع الامتحانات','Masquer les élèves absents à tous les examens')}</label>
    <div id="pv2ResultsBody" role="status">${tr('جاري تحميل النتائج…','Chargement des résultats…')}</div>`:
    `<p>${own?tr('أضف مادة من الدرجات أولًا.','Ajoutez une matière depuis Notes.'):mode==='individual'?tr('اختر إدارة جميع المواد في إعدادات قسم خاص.','Choisissez le mode individuel dans les paramètres d’une classe privée.'):tr('لا يوجد قسم مشترك بعد.','Aucune classe partagée pour le moment.')}</p>`}
  </section>${nav('reports')}</div>`;
 bindTop(el);bindNav(el);
 qa('[data-report-section]',el).forEach(button=>button.onclick=()=>void renderResults(classId,period,button.dataset.reportSection));
 if(!classId)return;
 q('#pv2HideAbsent',el).onchange=e=>localStorage.setItem('nataiji-professor-hide-absent:'+professorUser?.id,e.target.checked?'1':'0');
 q('#pv2ResultsClass',el).onchange=e=>void renderResults(e.target.value,period,mode);
 qa('[data-results-term]',el).forEach(button=>button.onclick=()=>void renderResults(classId,Number(button.dataset.resultsTerm),mode));
 const body=q('#pv2ResultsBody',el);
 const ownList=()=>{body.innerHTML=`<button type="button" class="primary" data-open-own-class-report="${esc(classId)}">${tr('لائحة نتائج موادي','Liste de mes matières')}</button>`;
  q('[data-open-own-class-report]',body).onclick=()=>void openMySubjectsList(classId,term)};
 if(own)ownList();
 try{
  const saved=await flushGradeAutosave();
  const offline=!saved||navigator.onLine===false||window.__nataijiOfflineActive;
  const key=reportCacheKey(classId,term,mode);
  let data;
  if(!offline)try{
   data=await api('/api/professor/classes/'+encodeURIComponent(classId)+'/results?term='+term+'&period='+(term===3?'annual':'term')+'&mode='+mode);
   if(mode==='collective')try{localStorage.setItem(key,JSON.stringify(data))}catch{}
  }catch(error){if(error.status&&error.status<500)throw error}
  if(!data){
   data=mode==='collective'?
    collectiveReportFromCache(JSON.parse(localStorage.getItem(key)||'null'),classById(classId)?.students):
    localProfessorReport(classId,term,own);
   if(!data)throw Error('report_offline');
   data={...data,localReport:true};
  }
  if(!body.isConnected)return;
  if(!own)body.innerHTML=`<div class="prof-collective-roster report-mode-result">
   <button type="button" class="primary" id="pv2PrintClass">${tr('لائحة النتائج العامة','Liste générale des résultats')}</button>
   <button type="button" id="pv2PrintAllStudents">${tr('كشوف التلاميذ الرسمية – طالب واحد لكل A4','Bulletins officiels – 1 élève par A4')}</button>
   <button type="button" id="pv2ReportStats">${tr('إحصائيات النتائج','Statistiques des résultats')}</button>
   <p>${tr('المعدل','Moyenne')} <b dir="ltr">${resultText(data.classAverage)}</b> · ${data.completeStudents}/${data.totalStudents} ${tr('نتائج مكتملة','résultats complets')}</p>
  </div>`;
  if(data.localReport)body.insertAdjacentHTML('beforeend',`<p>${tr('نتائج من البيانات المحفوظة على الجهاز','Résultats calculés ou conservés sur cet appareil')}</p>`);
  const listButton=q(own?'[data-open-own-class-report]':'#pv2PrintClass',body);
  listButton.insertAdjacentHTML('afterend',`<button type="button" class="report-bulletins-outline" id="pv2ReportBulletins">${own?tr('كشف درجات موادي','Bulletins de mes matières'):tr('كشوف درجات التلاميذ','Bulletins des élèves')}</button>`);
  q('#pv2ReportBulletins',body).onclick=()=>showReportBulletins(filterProfessorReport(data));
  if(!own){
   q('#pv2PrintClass',body).onclick=()=>printClassList(filterProfessorReport(data));
   q('#pv2PrintAllStudents',body).onclick=()=>printAllStudentBulletins(data);
   q('#pv2ReportStats',body).onclick=()=>showReportStatistics(data);
  }
 }catch{
  if(!body.isConnected)return;
  if(own)ownList();else body.textContent='';
  body.insertAdjacentHTML('beforeend',`<p>${tr('تعذر جلب النتائج المؤكدة. اتصل بالإنترنت وزامن الدرجات ثم أعد المحاولة.','Résultats confirmés indisponibles. Connectez-vous, synchronisez les notes puis réessayez.')}</p>`);
 }
}

function chooseAccountType(user){
 hideLegacy();const el=root();el.innerHTML=`<div class="professor-choice"><div class="professor-choice-card"><img src="/nataiji-brand-mark.png" width="76" height="76" alt=""><small>${tr('إعداد الحساب لأول مرة','Configuration initiale')}</small><h1>${tr('كيف ستستخدم نتائجي؟','Comment utiliserez-vous Nataiji ?')}</h1><p>${tr('اختر مرة واحدة نوع حسابك. نظام المعلمين الحالي يبقى كما هو.','Choisissez une seule fois votre type de compte. Le système actuel des enseignants reste inchangé.')}</p><div class="professor-choice-grid"><button data-profile-type="teacher"><span>👨‍🏫</span><b>${tr('معلم','Enseignant')}</b><small>${tr('النظام الحالي للأقسام والفصول والنتائج','Système actuel des classes, trimestres et résultats')}</small></button><button data-profile-type="professor" class="featured"><span>🎓</span><b>${tr('أستاذ','Professeur')}</b><small>${tr('عدة مواد وأقسام، اختبار واحد وامتحان واحد لكل فصل','Plusieurs matières/classes, une interrogation et une composition par trimestre')}</small></button><button data-profile-type="director"><span>🏫</span><b>${tr('مدير','Directeur')}</b><small>${tr('إدارة المؤسسات والسجلات مع ربط المعلمين اختيارياً','Gestion scolaire avec association facultative')}</small></button></div><p class="professor-choice-msg"></p></div></div>`;
 qa('[data-profile-type]',el).forEach(b=>b.onclick=async()=>{qa('[data-profile-type]',el).forEach(x=>x.disabled=true);const type=b.dataset.profileType,msg=q('.professor-choice-msg',el);try{const r=await api('/api/account/profile-type',{method:'POST',body:JSON.stringify({type})});currentUser=r.user;if(type==='director')return window.NataijiDirector?.activate?.(r.user);window.NataijiDirector?.staffLink?.(r.user);if(type==='professor')return renderProfessor(r.user);showLegacy();return startApp()}catch{msg.textContent=tr('تعذر حفظ الاختيار. أعد المحاولة.','Impossible d’enregistrer le choix. Réessayez.');qa('[data-profile-type]',el).forEach(x=>x.disabled=false)}});return true
}
async function renderProfessor(user,initialView='home'){
 if(professorUser?.id!==user.id){academicCatalog={version:'',levels:[]};profileRevision='';rosterError=null}
 const sameUser=professorUser?.id===user.id;
 professorUser=user;
 if(!sameUser)professorRosterRestoreFailed=false;
 if(!sameUser||!gradeJournal)gradeJournal=new NataijiGradeJournal(localStorage,user.id,
  window.Capacitor?.getPlatform?.()==='android'?window.indexedDB:undefined,updateSyncStatus);
 syncError=null;syncProfessorLanguage();hideLegacy();
 const el=root();
 el.innerHTML=`<div class="professor-loading"><img src="/nataiji-brand-mark.png" width="64" height="64" alt=""><p>${tr('جاري تجهيز فضاء الأستاذ…','Préparation de l’espace professeur…')}</p></div>`;
 function offlineProfile(){
  try{
   if(!window.NataijiOfflineResume?.read()||String(currentUser?.id)!==String(user.id))return false;
   const saved=JSON.parse(localStorage.getItem('nataiji-professor-profile-v1:'+user.id)||'null');
   if(!saved?.profile||!Array.isArray(saved.profile.classes))return false;
   confirmedProfile=normalize(saved.profile);profile=normalize(saved.profile);
   links=saved.classLinks||{};profileRevision=saved.revision||'';if(saved.catalog?.levels)academicCatalog=saved.catalog;
   applyLocalRoster();overlayDrafts();currentView=initialView;renderCurrent();updateSyncStatus();return true
  }catch{return false}
 }
 if(gradeJournal.ready||window.NataijiImportStore){
  await Promise.all([gradeJournal.ready,restoreProfessorRoster(user)]);
  if(professorUser!==user||currentUser?.id!==user.id)return;
 }
 if(window.__nataijiOfflineActive&&offlineProfile())return;
 try{
  await refreshProfile();if(professorUser!==user)return;currentView=initialView;renderCurrent();
  if(needsProfessorOnboarding())openSettings(true);
  void syncRoster().then(()=>{if(gradeJournal?.rows.size)void flushGradeAutosave()})
 }catch(error){
  if(professorUser!==user)return;
  if((!error?.status||[502,503,504].includes(error.status))&&offlineProfile()){window.__nataijiOfflineActive=true;updateSyncStatus();return}
  el.innerHTML=`<div class="professor-loading"><h2>${tr('تعذر تحميل حساب الأستاذ','Impossible de charger le compte professeur')}</h2><button class="primary" onclick="location.reload()">${tr('إعادة المحاولة','Réessayer')}</button></div>`
 }
}
async function logout(){
 if(gradeJournal?.rows.size&&!confirm(tr('توجد مسودات لم تصل للخادم. ستبقى على هذا الجهاز لحسابك حتى تسجل الدخول مجددًا. هل تريد الخروج؟','Des brouillons restent sur cet appareil pour ce compte jusqu’à votre prochaine connexion. Se déconnecter ?')))return;
 try{await api('/api/auth/logout',{method:'POST',body:'{}'})}catch(e){if(![401,403].includes(e.status)){toast(tr('تعذر إنهاء الجلسة. اتصل بالإنترنت ثم أعد المحاولة.','Impossible de fermer la session. Reconnectez-vous à Internet et réessayez.'));return}}
 window.NataijiOfflineResume?.clear();professorUser=null;currentUser=null;location.reload()
}
window.NataijiProfessor={activate(user){if(user?.needsProfileChoice===true)return chooseAccountType(user);if(user?.role==='professor'||user?.profileType==='professor')return renderProfessor(user);return false},
 openDirector(user,view,classId){
  if(user?.profileType!=='director'||user?.role!=='admin')return false;
  root().removeAttribute('hidden');
  const initialView=view==='students'&&classId?'class:'+classId:['students','grades','reports','backup'].includes(view)?view:'home';
  return renderProfessor(user,initialView)
 },
 leaveToDirector(){
  if(gradeJournal?.rows.size&&!confirm(tr('توجد مسودات نتائج لم تُزامن بعد. ستبقى محفوظة على هذا الجهاز عند العودة. هل تريد الرجوع للإدارة؟','Des brouillons de notes restent sur cet appareil. Retourner à la direction ?')))return false;
  const dialogs=qa('.professor-modal');
  if(dialogs.some(dialog=>dialog.dataset.directorDirty==='true')&&!confirm(tr('توجد تعديلات في النافذة المفتوحة لم تُحفظ. هل تريد الرجوع؟','La fenêtre ouverte contient des modifications non enregistrées. Revenir à la direction ?')))return false;
  dialogs.forEach(dialog=>dialog.remove());
  if(gradeSaveTimer){clearTimeout(gradeSaveTimer);gradeSaveTimer=null}
  professorUser=null;showLegacy();return true
 },
 _calculateTerm:termResult,_calculateAnnual:annualSubjectResult,_ownListLandscape:professorOwnListLandscape,_classListLandscape:professorClassListLandscape};
})();
