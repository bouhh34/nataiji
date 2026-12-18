import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const base=process.env.NATAIJI_TEST_URL||'http://127.0.0.1:3222';
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,locale:'ar'});
const page=await context.newPage();
const failures=[];
const check=(name,ok,detail='')=>{console.log(`${ok?'PASS':'FAIL'}  ${name}${detail?' — '+detail:''}`);if(!ok)failures.push(name+(detail?': '+detail:''))};
async function storeScreenshot(name){
 if(process.env.NATAIJI_CAPTURE_PLAY_SCREENSHOTS!=='1')return;
 await page.waitForFunction(()=>!document.querySelector('.professor-toast.show')); 
 await fs.mkdir('artifacts/play',{recursive:true});
 await page.setViewportSize({width:360,height:640});
 await page.screenshot({path:`artifacts/play/${name}.png`,fullPage:false});
 await page.setViewportSize({width:390,height:844});
}

async function registerProfessor(name,email){
 await page.goto(base,{waitUntil:'domcontentloaded',timeout:30000});
 await page.locator('[data-auth2="register"]').waitFor({state:'visible',timeout:10000});
 await page.locator('[data-auth2="register"]').click();
 await page.locator('#auth2Form input[name="name"]').fill(name);
 await page.locator('#auth2Form input[name="identifier"]').fill(email);
 await page.locator('#auth2Form input[name="password"]').fill('ProfessorQA-9021');
 await page.locator('#auth2Form .auth-submit').click();
 await page.locator('[data-profile-type="professor"]').waitFor({state:'visible',timeout:12000});
 await page.locator('[data-profile-type="professor"]').click();
 await page.locator('.prof-reference-hero').waitFor({state:'visible',timeout:12000});
 await completeInstitutionSetup();
}
async function completeInstitutionSetup(){
 await page.locator('#pv2Region').waitFor({state:'visible'});
 check('new professor sees institution setup without inspection or duplicate wilaya',await page.locator('#pv2Inspection').count()===0&&await page.locator('#pv2Wilaya').count()===0);
 await page.locator('#pv2SaveSettings').click();
 check('onboarding requires institution details',await page.locator('.professor-modal .professor-msg').innerText()!=='');
 await page.locator('#pv2School').fill('مدرسة رقم ستة');
 check('school number is generated in French',await page.locator('#pv2SchoolFr').inputValue()==='École n° 6');
 await page.locator('#pv2SchoolFr').fill('École personnalisée');
 await page.locator('#pv2School').fill('مدرسة رقم سبعة');
 check('manual French school correction remains unchanged',await page.locator('#pv2SchoolFr').inputValue()==='École personnalisée');
 await page.locator('#pv2RegenerateFrench').click();
 check('explicit regeneration updates the French school name',await page.locator('#pv2SchoolFr').inputValue()==='École n° 7');
 await page.locator('#pv2School').fill('ثانوية الاختبار');
 await page.locator('#pv2Region').fill('لبراكنة');
 await page.locator('#pv2District').fill('مال');
 check('region and district generate automatically',await page.locator('#pv2RegionFr').inputValue()==='Brakna'&&await page.locator('#pv2DistrictFr').inputValue()==='Mâl');
 await page.locator('#pv2Year').fill('2026-2027');
 await page.locator('#pv2SaveSettings').click();
 await page.locator('.professor-modal').waitFor({state:'detached'});
 const settings=await page.evaluate(async()=> (await (await fetch('/api/professor/profile')).json()).profile);
 check('institution setup persists without overwriting legacy wilaya data',settings.onboardingComplete===true&&settings.schoolName==='ثانوية الاختبار'&&settings.district==='مال'&&settings.districtFr==='Mâl'&&settings.region==='لبراكنة'&&settings.regionFr==='Brakna');
 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('.prof-reference-hero').waitFor({state:'visible'});
 check('completed setup is not reopened after reload',await page.locator('#pv2Region').count()===0);

}
async function logout(){
 await page.locator('#profUtilityToggle').click();
 await page.locator('#profLogout').click();
 await page.locator('[data-auth2="login"]').waitFor({state:'visible',timeout:10000});
}
async function collectiveResult(term){
 const classId=await page.locator('#pv2ResultsClass').inputValue();
 return await page.evaluate(async({classId,term})=>{const r=await fetch('/api/professor/classes/'+encodeURIComponent(classId)+'/results?term='+term);if(!r.ok)throw new Error('Collective result failed: '+r.status);return r.json()},{classId,term});
}
async function capturePrint(selector){
 // Printing uses a temporary iframe. Capture its actual document before the
 // application removes it, so layout assertions do not race print cleanup.
 const attached=page.waitForEvent('frameattached',{timeout:10000});
 await page.locator(selector).click();
 const frame=await attached;
 await frame.locator('main.paper').waitFor({state:'attached',timeout:10000});
 const html=await frame.locator('html').evaluate(el=>'<!doctype html>'+el.outerHTML);
 const preview=await context.newPage();
 await preview.setContent(html,{waitUntil:'domcontentloaded'});
 return preview;
}
try{
 await registerProfessor('Professor One','professor.one@example.com');
 check('professor dashboard replaces legacy shell',await page.locator('#nataijiProfessorRoot .prof-v2-hero').count()===1 && await page.locator('.app-shell:visible').count()===0);
 check('professor navigation matches teacher mental model',await page.locator('[data-prof-nav]').count()===5 && await page.locator('[data-prof-nav="grades"]').count()===1 && await page.locator('[data-prof-nav="students"]').count()===1 && await page.locator('[data-prof-nav="reports"]').count()===1 && await page.locator('[data-prof-nav="more"]').count()===1);

 check('professor home follows teacher dashboard structure',await page.locator('.professor-reference-topbar').count()===1&&await page.locator('.prof-reference-stats article').count()===4&&await page.locator('.prof-home-status').count()===1);
 await page.locator('#profEmptyAdd').click();
 const levelOptions=await page.locator('#pv2Level option').allTextContents();
 check('current middle and secondary levels are offered', ['1AS','2AS','3AS','5AS','6AS','7AS'].every(code=>levelOptions.some(x=>x.includes(code)))&&!levelOptions.some(x=>x.includes('4AS')),levelOptions.join(' | '));
 await page.locator('#pv2Level').selectOption('2AS');
 await page.locator('#pv2Subject').selectOption('math');
 check('official math coefficient loads automatically',await page.locator('#pv2Coefficient').inputValue()==='6'&&await page.locator('#pv2Coefficient').getAttribute('readonly')!==null);
 await page.locator('#pv2NewClass').fill('2AS-A');
 await page.locator('#pv2SaveAssignment').click();
 await page.locator('.prof-home-subject-row').waitFor({state:'visible',timeout:8000});
 const homeSubjectText=await page.locator('.prof-home-subject-row').innerText();
 const homeClassText=await page.locator('#profHomeClass option:checked').innerText();
 check('professor class label is not duplicated',!homeClassText.includes('2AS · 2AS'),homeClassText);
 const homeAverageDir=await page.locator('.prof-reference-stats .average strong').getAttribute('dir');
 check('professor /20 averages are isolated left-to-right',homeAverageDir==='ltr',String(homeAverageDir));
 check('professor can create own subject and class',homeSubjectText.includes('الرياضيات'),homeSubjectText);
 await storeScreenshot('01-teacher-home-ar');
 await page.locator('[data-prof-nav="grades"]').click();
 await page.locator('#pv2GradeSubjectSelect').waitFor({state:'visible',timeout:8000});
 check('grades navigation opens entry directly',await page.locator('#pv2SaveGrades').count()===1&&await page.locator('.prof-v2-assignment').count()===0);
 const firstAssignmentText=await page.locator('.prof-grade-subject-line').innerText();
 check('official subject coefficient is shown on professor grade card',firstAssignmentText.includes('×6'),firstAssignmentText);

 await page.locator('[data-prof-nav="students"]').click();
 await page.locator('[data-manage-class]').first().click();
 await page.locator('#pv2AddStudent').click();
 check('professor add-student opens dedicated bilingual sheet',await page.locator('.prof-student-modal').count()===1&&(await page.locator('.prof-student-modal h2').innerText()).includes('Ajouter un élève')&&(await page.locator('.prof-student-modal h2').innerText()).includes('إضافة تلميذ'));
 await page.locator('#pv2StudentName').fill('محمد سالم');
 check('French student name is suggested automatically',(await page.locator('#pv2StudentNameFr').inputValue()).trim()==='Mohamed Salem');
 await page.locator('#pv2StudentNameFr').fill('Mohamed Salem Manuel');
 await page.locator('#pv2StudentName').fill('محمد سالم ولد');
 check('manual French student name is locked against later Arabic edits',(await page.locator('#pv2StudentNameFr').inputValue()).trim()==='Mohamed Salem Manuel');
 await page.locator('#pv2StudentName').fill('محمد سالم');
 await page.locator('#pv2StudentNameFr').fill('Mohamed Salem');
 await page.locator('#pv2StudentNns').fill('NNS-001');
 check('student call number is assigned automatically',await page.locator('#pv2StudentCall').inputValue()===''&&await page.locator('#pv2StudentCall').getAttribute('placeholder')==='1');
 await page.locator('#pv2StudentSex').selectOption('female');
 await page.locator('#pv2StudentBirthDate').fill('2010-05-03');
 await page.locator('#pv2StudentSave').click();
 await page.locator('.prof-student-row').waitFor({state:'visible',timeout:8000});
 check('class student is saved',await page.locator('.prof-student-row').count()===1);
 check('only student tools are rendered in the roster',await page.locator('#pv2ManageMembers,#pv2ShareClass,#pv2ManageSubjects,.prof-shared-banner').count()===0);
 for(const width of [320,360,390,430]){
  await page.setViewportSize({width,height:640});
  const fit=await page.locator('.prof-student-row').first().evaluate(row=>{
   const nav=document.querySelector('.professor-nav');
   const add=document.querySelector('#pv2AddStudent').getBoundingClientRect(),imp=document.querySelector('#pv2ImportStudents').getBoundingClientRect();
   return row.getBoundingClientRect().bottom<nav.getBoundingClientRect().top&&Math.abs(add.top-imp.top)<2;
  });
  check('first student fits above navigation and actions share a row at '+width+'px',fit);
 }
 await page.setViewportSize({width:390,height:844});
 await page.locator('#profStudentSearch').fill('NNS-001');
 check('NNS search finds the pupil',await page.locator('.prof-student-row:visible').count()===1);
 await page.locator('.compact-roster-filters summary').click();
 await page.locator('#profStudentSort').selectOption('name');
 await page.locator('#profStudentSexFilter').selectOption('male');
 check('gender filter excludes mismatching pupils',await page.locator('.prof-student-row:visible').count()===0&&await page.locator('#profRosterEmpty').isVisible());
 await page.locator('#profStudentSexFilter').selectOption('female');
 check('gender filter restores matching pupils',await page.locator('.prof-student-row:visible').count()===1);
 await page.locator('.compact-roster-filters summary').click();
 await page.locator('#profStudentSearch').fill('');
 const savedStudent=await page.evaluate(async()=>{const r=await fetch('/api/professor/profile');const j=await r.json();return j.profile?.classes?.[0]?.students?.[0]||null});
 check('extended professor student fields persist on server',savedStudent?.nameFr==='Mohamed Salem'&&savedStudent?.nns==='NNS-001'&&savedStudent?.callNumber===1&&savedStudent?.sex==='female'&&savedStudent?.birthDate==='2010-05-03',JSON.stringify(savedStudent));

 // Add and switch subjects from Notes while keeping one student roster.
 await page.locator('[data-prof-nav="grades"]').click();
 await page.locator('#pv2ManageSubjects').click();
 await page.locator('#pv2ManageAddSubject').click();
 await page.locator('#pv2Subject').selectOption('french');
 check('second subject in same class gets official coefficient',await page.locator('#pv2Coefficient').inputValue()==='4'&&await page.locator('#pv2Coefficient').getAttribute('readonly')!==null);
 await page.locator('#pv2SaveAssignment').click();
 await page.locator('#pv2GradeSubjectSelect option:not([value="__add_subject__"])').nth(1).waitFor({state:'attached'});
 check('same professor can own two subjects in one class',await page.locator('#pv2GradeSubjectSelect option:not([value="__add_subject__"])').count()===2);
 await page.locator('[data-prof-nav="students"]').click();
 await page.locator('[data-manage-class]').first().click();
 check('same class keeps one shared roster for both own subjects',await page.locator('.prof-student-row').count()===1);
 await page.locator('[data-prof-nav="grades"]').click();
 await page.locator('#pv2ManageSubjects').click();
 await page.locator('[data-class-grade]').filter({hasText:'اللغة الفرنسية'}).click();
 check('grade screen exposes direct switch between same-class subjects',await page.locator('#pv2GradeSubjectSelect option:not([value="__add_subject__"])').count()===2);
 let frenchTests=page.locator('[data-test-index]');
 await frenchTests.first().fill('15');
 await page.locator('[data-exam]').fill('15');
 await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 await page.locator('[data-prof-term="2"]').click();
 frenchTests=page.locator('[data-test-index]');await frenchTests.first().fill('15');
 await page.locator('[data-exam]').fill('15');await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 await page.locator('[data-prof-term="3"]').click();
 frenchTests=page.locator('[data-test-index]');await frenchTests.first().fill('15');
 await page.locator('[data-exam]').fill('15');await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 check('second own subject keeps independent trimester marks',(await page.locator('[data-avg]').first().innerText()).trim()==='15.00/20');
 check('annual subject average appears only in trimester 3',(await page.locator('[data-annual]').first().innerText()).trim()==='15.00/20');
 check('trimester 3 individual list includes annual subject column',await page.locator('#pv2OwnSubjectList').count()===1);
 // Individual mode has a subject list but no collective student bulletin.
 await page.locator('.prof-grade-tools > summary').click();
 await page.locator('#pv2OwnSubjectList').click();
 await page.locator('.professor-own-list-table').waitFor({state:'visible',timeout:10000});
 check('individual professor has bilingual one-test subject list',await page.locator('.professor-own-list-table').count()===1&&(await page.locator('.prof-own-list-preview').innerText()).includes('Interrogation /20'));
 check('trimester 3 subject list labels the annual subject average in both languages',(await page.locator('.prof-own-list-preview').innerText()).includes('Moyenne générale de la matière')&&(await page.locator('.prof-own-list-preview').innerText()).includes('المعدل العام للمادة'));
 const ownSubjectsPrint=await capturePrint('#pv2PrintOwnSubject');
 const ownSubjectsPrintText=await ownSubjectsPrint.locator('body').innerText();
 check('own-subject PDF combines all professor subjects in the class',ownSubjectsPrintText.includes('الرياضيات')&&ownSubjectsPrintText.includes('Mathématiques')&&ownSubjectsPrintText.includes('اللغة الفرنسية')&&ownSubjectsPrintText.includes('Français'),ownSubjectsPrintText);
 check('combined own-subject PDF uses one-test and annual-average columns',ownSubjectsPrintText.includes('Test /20')&&ownSubjectsPrintText.includes('Moy. générale')&&ownSubjectsPrintText.includes('المعدل العام'),ownSubjectsPrintText);
 check('two-subject own-list PDF stays portrait and uses the enlarged portrait layout',await ownSubjectsPrint.locator('main.professor-own-list-portrait.professor-own-list-2-subject').count()===1&&await ownSubjectsPrint.locator('main.landscape-doc').count()===0);
 const ownListFont=await ownSubjectsPrint.locator('.professor-my-subjects-table').evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
 check('portrait own-list PDF keeps readable table text',ownListFont>=11,String(ownListFont));
 check('own-list PDF changes to landscape only from three subjects',await page.evaluate(()=>window.NataijiProfessor?._ownListLandscape?.(1)===false&&window.NataijiProfessor?._ownListLandscape?.(2)===false&&window.NataijiProfessor?._ownListLandscape?.(3)===true));
 await ownSubjectsPrint.close();
 await page.locator('.professor-x').click();
 await page.locator('[data-prof-nav="more"]').click();
 await page.locator('#profMoreClasses').click();
 await page.locator('#profManageClassSettings').click();
 await page.locator('#pv2ChangeManagement').selectOption('individual');
 await page.locator('#pv2SaveClassName').click();
 await page.locator('.professor-modal').waitFor({state:'detached'});
 await page.locator('[data-prof-nav="reports"]').click();
 await page.locator('[data-report-section="individual"]').click();
 await page.locator('#pv2PrintClass').waitFor();
 await page.locator('#pv2ReportStats').click();
 check('individual statistics open separately from the report landing page',await page.locator('.report-mode-completion').isVisible());
 await page.locator('.professor-x').click();
 const individual=await page.evaluate(async()=>{
  const {profile}=await (await fetch('/api/professor/profile')).json();
  return (await fetch('/api/professor/classes/'+encodeURIComponent(profile.classes[0].id)+'/results?mode=individual&term=1')).json();
 });
 check('individual reports run before sharing',individual.ok===true&&individual.sharedClassId===''&&individual.subjects.length===11);
 check('report periods offer exactly three options',await page.locator('[data-results-term]').count()===3&&await page.locator('[data-results-term="4"]').count()===0);
 await page.locator('[data-results-term="3"]').click();
 await page.locator('#pv2PrintAllStudents').waitFor();
 const privateFinal=await capturePrint('#pv2PrintAllStudents');
 const privateFinalTable=await privateFinal.locator('.secondary-bulletin-table').evaluate(el=>el.outerHTML);
 await privateFinal.close();
 await page.locator('[data-report-section="own"]').click();
 await page.locator('#pv2ReportBulletins').click();
 await page.locator('[data-report-student]').first().click();
 check('own final-term bulletin is limited to the professor’s two subjects',await page.locator('.secondary-bulletin-table tbody>tr').count()===2&&await page.locator('.secondary-bulletin-table .historical-term-head').count()===2);
 check('final-term preview includes the same annual summary as the printable report',(await page.locator('.prof-final-term-preview .official-bulletin-summary').innerText()).includes('المعدل العام السنوي'));
 await page.locator('.professor-x').click();

 const unsharedCollective=await page.evaluate(async()=>{const p=await fetch('/api/professor/profile');const j=await p.json();const id=j.profile.classes[0].id;const r=await fetch('/api/professor/classes/'+encodeURIComponent(id)+'/results?term=1');return{status:r.status,body:await r.json()}});
 check('individual professor cannot open collective student bulletins before sharing',unsharedCollective.status===409&&unsharedCollective.body?.error==='collective_mode_required',JSON.stringify(unsharedCollective));
 await page.locator('[data-report-section="collective"]').click();
 check('unavailable collective mode explains why without offering ineligible classes',await page.locator('[data-report-section="collective"] .report-mode-mark small').isVisible()&&await page.locator('#pv2ResultsClass').count()===0);

 await page.locator('[data-prof-nav="more"]').click();
 await page.locator('#profMoreClasses').click();
 await page.locator('#pv2ShareClass').click();
 await page.locator('.prof-class-code').waitFor({state:'visible',timeout:8000});
 const code=(await page.locator('.prof-class-code').innerText()).trim();
 const collectiveBeforeJoin=await page.evaluate(async()=>{
  const {profile}=await (await fetch('/api/professor/profile')).json();
  return (await fetch('/api/professor/classes/'+encodeURIComponent(profile.classes[0].id)+'/results?term=1')).json();
 });
 const comparable=result=>({total:result.officialCoefficientTotal,rows:result.students.map(r=>[r.general,r.rank,r.subjectResults.map(s=>s.aggregateAverage)])});
 check('identical grades and coefficients produce identical individual and collective results',JSON.stringify(comparable(individual))===JSON.stringify(comparable(collectiveBeforeJoin)));
 check('shared class code has strong expected format',/^CL-[A-F0-9]{32}$/.test(code),code);
 await page.locator('.professor-x').click();
 await page.locator('[data-prof-nav="reports"]').click();
 await page.locator('[data-report-section="collective"]').click();
 await page.locator('[data-results-term="3"]').click();
 await page.locator('#pv2PrintAllStudents').waitFor();
 const sharedFinal=await capturePrint('#pv2PrintAllStudents');
 check('individual and collective annual bulletin tables are identical for the same grades',await sharedFinal.locator('.secondary-bulletin-table').evaluate(el=>el.outerHTML)===privateFinalTable);
 await sharedFinal.close();


 await page.locator('[data-prof-nav="grades"]').click();
 await page.locator('#pv2ManageSubjects').click();
 await page.locator('[data-class-grade]').filter({hasText:'الرياضيات'}).click();
 let delayedGradePut=false;
 await page.route('**/api/professor/assignments/*/grades',async route=>{
  if(route.request().method()==='PUT'&&!delayedGradePut){delayedGradePut=true;await new Promise(r=>setTimeout(r,900))}
  await route.continue()
 });
 let gradeTests=page.locator('[data-test-index]');
 await gradeTests.first().fill('10');
 await page.waitForTimeout(1000);
 await page.locator('[data-exam]').fill('13');
 await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 await page.unroute('**/api/professor/assignments/*/grades');
 check('autosave response cannot erase newer professor grade edits',(await page.locator('[data-avg]').first().innerText()).trim()==='11.50/20');
 await page.waitForFunction(async()=>{const r=await fetch('/api/professor/profile');const j=await r.json(),a=j.profile.assignments.find(x=>x.subjectKey==='math'||String(x.subject||'').includes('رياض')),sid=j.profile.classes.find(x=>x.id===a.classId)?.students?.[0]?.id,rec=j.profile.marks?.[a.id]?.[sid]?.terms?.['1'];return JSON.stringify(rec?.tests)===JSON.stringify(['10'])&&rec?.exam==='13'},null,{timeout:8000});
 const persistedRaceMarks=await page.evaluate(async()=>{const r=await fetch('/api/professor/profile');const j=await r.json();const a=j.profile.assignments.find(x=>x.subjectKey==='math'||String(x.subject||'').includes('رياض'));const sid=j.profile.classes.find(x=>x.id===a.classId)?.students?.[0]?.id;return j.profile.marks?.[a.id]?.[sid]?.terms?.['1']||null});
 check('raced professor grades are durably saved',JSON.stringify(persistedRaceMarks?.tests)===JSON.stringify(['10'])&&persistedRaceMarks?.exam==='13',JSON.stringify(persistedRaceMarks));
 await page.locator('[data-prof-term="2"]').click();
 await page.locator('[data-prof-term="2"].on').waitFor({state:'visible',timeout:8000});
 gradeTests=page.locator('[data-test-index]');await gradeTests.first().fill('14');
 await page.locator('[data-exam]').fill('17');await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 check('math trimester 2 is independent from trimester 1',(await page.locator('[data-avg]').first().innerText()).trim()==='15.50/20');
 await page.locator('[data-prof-term="3"]').click();
 await page.locator('[data-prof-term="3"].on').waitFor({state:'visible',timeout:8000});
 gradeTests=page.locator('[data-test-index]');await gradeTests.first().fill('16');
 await page.locator('[data-exam]').fill('19');await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 check('math trimester 3 uses its own test and final exam',(await page.locator('[data-avg]').first().innerText()).trim()==='17.50/20');
 check('math annual subject average weights trimesters 1, 2 and 3',(await page.locator('[data-annual]').first().innerText()).trim()===(95/6).toFixed(2)+'/20');
 await storeScreenshot('02-teacher-grades-ar');
 await page.locator('#pv2BackGrade').click();

 await logout();
 await page.locator('[data-auth2="register"]').click();
 await page.locator('#auth2Form input[name="name"]').fill('Professor Two');
 await page.locator('#auth2Form input[name="identifier"]').fill('professor.two@example.com');
 await page.locator('#auth2Form input[name="password"]').fill('ProfessorQA-9021');
 await page.locator('#auth2Form .auth-submit').click();
 await page.locator('[data-profile-type="professor"]').waitFor({state:'visible',timeout:12000});
 await page.locator('[data-profile-type="professor"]').click();
 await page.locator('#profJoinClass').waitFor({state:'visible',timeout:12000});
 await completeInstitutionSetup();

 await page.locator('#profJoinClass').click();
 await page.locator('#pv2JoinCode').fill(code);
 await page.locator('#pv2JoinNow').click();
 await page.locator('.prof-class-card').waitFor({state:'visible',timeout:10000});
 const cardText=await page.locator('.prof-class-card').first().innerText();
 check('joined class card shows the name without collaboration details',cardText.includes('2AS-A')&&!/أستاذان|2\s+أساتذة|2\s+professeurs/.test(cardText),cardText);
 await page.locator('[data-class-options]').first().click();
 check('shared member sees separate participants and leave actions with no mode change',await page.locator('#pv2ManageMembers').isVisible()&&await page.locator('#profLeaveClass').isVisible()&&await page.locator('#profManageClassSettings').count()===0);
 await page.locator('#pv2ManageMembers').click();
 await page.locator('.prof-member-row').nth(1).waitFor();
 check('second professor joins same class and participants view has no leave action',await page.locator('.prof-member-row').count()===2&&await page.locator('#profLeaveClass').count()===0);
 await page.locator('.professor-x').click();

 await page.locator('[data-prof-nav="students"]').click();
 await page.locator('[data-manage-class]').first().click();
 check('shared roster is visible to second professor',await page.locator('.prof-student-row').count()===1,await page.locator('.prof-student-row').first().innerText());
 const joinedStudent=await page.evaluate(async()=>{const r=await fetch('/api/professor/profile');const j=await r.json();return j.profile?.classes?.[0]?.students?.[0]||null});
 check('shared roster preserves French name and student metadata',joinedStudent?.nameFr==='Mohamed Salem'&&joinedStudent?.callNumber===1&&joinedStudent?.sex==='female'&&joinedStudent?.birthDate==='2010-05-03',JSON.stringify(joinedStudent));

 check('linked professor cannot edit the shared roster from UI',await page.locator('#pv2AddStudent').count()===0&&await page.locator('[data-remove-student]').count()===0);
 const rosterGuard=await page.evaluate(async()=>{
  const get=await fetch('/api/professor/profile',{headers:{Accept:'application/json'}}),data=await get.json(),shared=data.profile.classes.find(c=>c.sharedClassId);
  shared.students.push({id:'member-must-not-add',name:'Should Not Persist',nns:'BLOCKED'});
  const put=await fetch('/api/professor/profile',{method:'PUT',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({profile:data.profile})});
  const body=await put.json();
  const saved=body.profile.classes.find(c=>c.sharedClassId);
  return{status:put.status,count:saved.students.length,blocked:!saved.students.some(s=>s.id==='member-must-not-add')}
 });
 check('server keeps shared roster under code creator control',rosterGuard.status===200&&rosterGuard.count===1&&rosterGuard.blocked,JSON.stringify(rosterGuard));

 await page.locator('[data-prof-nav="grades"]').click();
 await page.locator('#pv2EmptySubject').click();
 await page.locator('#pv2Subject').selectOption('math');
 await page.locator('#pv2SaveAssignment').click();
 await page.waitForTimeout(250);
 check('second professor cannot claim a subject already owned in shared class',(await page.locator('.professor-msg').innerText()).includes('مسجلة بالفعل')||(await page.locator('.professor-msg').innerText()).includes('appartient déjà'));
 await page.locator('#pv2Subject').selectOption('physical_sciences');
 check('physical sciences coefficient is official and automatic',await page.locator('#pv2Coefficient').inputValue()==='1'&&await page.locator('#pv2Coefficient').getAttribute('readonly')!==null);
 await page.locator('#pv2SaveAssignment').click();
 await page.locator('#pv2GradeSubjectSelect').waitFor({state:'visible',timeout:8000});
 check('second professor can add private subject to shared class',(await page.locator('#pv2GradeSubjectSelect').innerText()).includes('الفيزياء والكيمياء'));
 const zeroCollective=await page.evaluate(async()=>{const p=await fetch('/api/professor/profile');const j=await p.json();const id=j.profile.classes.find(c=>c.sharedClassId)?.id;const r=await fetch('/api/professor/classes/'+encodeURIComponent(id)+'/results?term=1');return{status:r.status,body:await r.json()}});
 const zeroPhysicsIndex=zeroCollective.body?.subjects?.findIndex(s=>s.subjectKey==='physical_sciences'||String(s.subject||'').includes('الفيزياء والكيمياء'));
 const zeroPhysicsResult=zeroPhysicsIndex>=0?zeroCollective.body?.students?.[0]?.subjectResults?.[zeroPhysicsIndex]:null;
 check('linked subject with no grades remains in collective results as zero',zeroCollective.status===200&&zeroPhysicsIndex>=0&&zeroPhysicsResult?.average===0&&zeroPhysicsResult?.weighted===0,JSON.stringify(zeroCollective.body));
 check('collective average includes the zero-valued linked subject',Math.abs(Number(zeroCollective.body?.students?.[0]?.general)-129/28)<0.001,String(zeroCollective.body?.students?.[0]?.general));

 let physicsTests=page.locator('[data-test-index]');
 await physicsTests.first().fill('14');
 await page.locator('[data-exam]').fill('18');
 check('one test and exam compute trimester average',(await page.locator('[data-avg]').first().innerText()).trim()==='16.00/20');
 await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 await page.locator('[data-prof-term="2"]').click();
 physicsTests=page.locator('[data-test-index]');await physicsTests.first().fill('12');
 await page.locator('[data-exam]').fill('16');await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 check('second professor trimester 2 is independent',(await page.locator('[data-avg]').first().innerText()).trim()==='14.00/20');
 await page.locator('[data-prof-term="3"]').click();
 physicsTests=page.locator('[data-test-index]');await physicsTests.first().fill('13');
 await page.locator('[data-exam]').fill('17');await page.locator('#pv2SaveGrades').click();
 await page.waitForFunction(()=>document.querySelector('#profSyncStatus')?.dataset.state==='saved'&&!document.querySelector('#pv2SaveGrades')?.disabled,null,{timeout:8000});
 check('second professor trimester 3 is independent',(await page.locator('[data-avg]').first().innerText()).trim()==='15.00/20');
 check('second professor annual subject average weights trimesters 1, 2 and 3',(await page.locator('[data-annual]').first().innerText()).trim()===(89/6).toFixed(2)+'/20');
 await page.locator('[data-prof-nav="reports"]').click();
 await page.locator('.report-mode-cards').waitFor({state:'visible',timeout:10000});
 check('reports automatically select the shared class mode when arriving from its grades',await page.locator('[data-report-section="collective"].on').count()===1);
 await page.locator('[data-report-section="own"]').click();
 check('reports opens with combined subject lists separated from collective results',await page.locator('[data-report-section="own"].on').count()===1&&await page.locator('[data-open-own-class-report]').count()>=1);
 check('collective reports explicitly expose bulletin and list',(await page.locator('[data-report-section]').count())===3);
 await page.locator('[data-report-section="collective"]').first().click();
 await page.locator('#pv2ResultsBody .prof-collective-roster').waitFor({state:'visible',timeout:10000});
 const autosavedResults=await page.locator('#pv2ResultsBody').innerText();
 check('leaving grade page auto-saves professor grades',autosavedResults.includes((145/28).toFixed(2)),autosavedResults);
 const allCurriculum=await collectiveResult(1);
 check('collective results include the full official curriculum and missing marks as zero',allCurriculum.subjects.length===11&&allCurriculum.officialCoefficientTotal===28&&allCurriculum.assignedCoefficientTotal===11&&allCurriculum.students[0].complete===false&&allCurriculum.subjects.filter(s=>!s.assigned).every(s=>allCurriculum.students[0].subjectResults.find(r=>r.key===s.key)?.aggregateAverage===0),JSON.stringify({total:allCurriculum.officialCoefficientTotal,assigned:allCurriculum.assignedCoefficientTotal,subjects:allCurriculum.subjects.length}));
 await page.locator('[data-results-term="3"]').click();
 await page.locator('#pv2ResultsBody .prof-collective-roster').waitFor({state:'visible',timeout:10000});
 const term3Results=await page.locator('#pv2ResultsBody').innerText();
 const annualCollective=((95/6)*6+15*4+(89/6))/28;
 check('shared annual result combines both professors with official coefficients',term3Results.includes(annualCollective.toFixed(2)),term3Results);
 const finalPrint=await capturePrint('#pv2PrintAllStudents');
 const finalTable=finalPrint.locator('.secondary-bulletin-table'),finalHeader=await finalTable.locator('thead').innerText();
 check('final bulletin retains all ten columns and the three trimester averages',await finalTable.locator('th').count()===10&&['الاختبار /20','الامتحان النهائي','معدل الفصل الأول','معدل الفصل الثاني','معدل الفصل الثالث','المعدل العام للمادة','المعامل','النقاط الموزونة','ملاحظات الأستاذ'].every(label=>finalHeader.includes(label)));
 const missingCells=await finalTable.locator('tbody tr').filter({hasText:'Éducation islamique'}).locator('td').allTextContents();
 check('unentered annual grades and weighted marks print as dashes',missingCells.length===10&&[1,2,3,4,5,6,8].every(index=>missingCells[index]==='—'));
 const annualPages=await finalPrint.locator('.student-page').count(),finalPdf=await finalPrint.pdf({format:'A4',preferCSSPageSize:true,printBackground:true});
 const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
 const parsed=await getDocument({data:new Uint8Array(finalPdf),useSystemFonts:true}).promise;
 const finalPdfPage=await parsed.getPage(1),bounds=finalPdfPage.getViewport({scale:1});
 check('actual final-term PDF has one portrait A4 page per student',parsed.numPages===annualPages&&Math.abs(bounds.width-595.3)<3&&Math.abs(bounds.height-841.9)<3,JSON.stringify({pages:parsed.numPages,annualPages,width:bounds.width,height:bounds.height}));
 check('final-term print retains the emblem, date, signature and annual average',await finalPrint.locator('.official-head img').count()===annualPages&&await finalPrint.locator('.official-date-line').count()===annualPages&&await finalPrint.locator('.signature-zone').count()===annualPages&&(await finalPrint.locator('.official-bulletin-summary').innerText()).includes(annualCollective.toFixed(2)));
 await parsed.destroy();await finalPrint.close();
 const finalList=await capturePrint('#pv2PrintClass');
 check('third-term general list prints the annual total instead of the third trimester only',(await finalList.locator('.average-head').innerText()).includes('المعدل العام السنوي')&&(await finalList.locator('.general-value').first().innerText())===annualCollective.toFixed(2));
 await finalList.close();


 await page.reload({waitUntil:'domcontentloaded'});
 await page.locator('.prof-reference-hero').waitFor({state:'visible',timeout:12000});
 await page.locator('[data-prof-nav="grades"]').click();
 await page.locator('#pv2GradeSubjectSelect').waitFor();
 check('professor grades persist after reload',(await page.locator('[data-avg]').first().innerText()).trim()==='16.00/20');
 const reloadedCoefficient=await page.evaluate(async()=>{const r=await fetch('/api/professor/profile');const j=await r.json();return j.profile?.assignments?.find(a=>a.subjectKey==='physical_sciences')?.coefficient});
 check('official coefficient persists after reload',Number(reloadedCoefficient)===1,String(reloadedCoefficient));
 await page.locator('[data-prof-term="3"]').click();
 await page.locator('[data-test-index="0"]').waitFor({state:'visible',timeout:8000});
 check('term 3 professor grades persist after reload',(await page.locator('[data-avg]').first().innerText()).trim()==='15.00/20');

 await page.locator('[data-prof-nav="reports"]').click();
 await page.locator('.report-mode-cards').waitFor({state:'visible',timeout:10000});
 await page.locator('[data-report-section="collective"]').first().click();
 await page.locator('#pv2ResultsBody .prof-collective-roster').waitFor({state:'visible',timeout:10000});
 const resultsText=await page.locator('#pv2ResultsBody').innerText();
 const sharedData=await collectiveResult(1);
 const orderedSubjects=sharedData.subjects.map(s=>s.subjectKey);
 check('shared results include both professors in curriculum order',JSON.stringify(orderedSubjects)===JSON.stringify(['islamic','arabic','french','english','history_geo','civic','math','natural_sciences','physical_sciences','technology_informatics','eps']),JSON.stringify(orderedSubjects));
 check('shared general average uses subject coefficients',Math.abs(sharedData.students[0].general-145/28)<0.00001&&resultsText.includes((145/28).toFixed(2)),resultsText);
 await page.locator('#pv2ReportStats').click();
 check('report uses the complete official coefficient total',sharedData.officialCoefficientTotal===28&&sharedData.curriculumComplete===true&&await page.locator('.report-mode-completion li').count()===11,String(sharedData.officialCoefficientTotal));
 await page.locator('.professor-x').click();
 await storeScreenshot('03-teacher-reports-ar');
 check('collective results expose official student bulletin printing',await page.locator('#pv2PrintAllStudents').count()===1);
 const studentPrint=await capturePrint('#pv2PrintAllStudents');
 const studentPrintText=await studentPrint.locator('body').innerText();
 check('printed student bulletin has bilingual Mauritanian official header',studentPrintText.includes('الجمهورية الإسلامية الموريتانية')&&studentPrintText.includes('République Islamique de Mauritanie')&&studentPrintText.includes('وزارة التربية وإصلاح النظام التعليمي')&&studentPrintText.includes('Ministère de l’Éducation et de la Réforme du Système Éducatif'),studentPrintText);
 check('professor header uses regional direction, moughataa and school without duplicate wilaya',studentPrintText.includes('الإدارة الجهوية للتربية بولاية')&&studentPrintText.includes('لبراكنة')&&studentPrintText.includes('المقاطعة')&&studentPrintText.includes('مال')&&studentPrintText.includes('Direction régionale de l’Éducation')&&studentPrintText.includes('Moughataa')&&!studentPrintText.includes('Wilaya :')&&!studentPrintText.includes('المفتشية')&&!studentPrintText.includes('Inspection'));
 check('printed bulletin contains all shared subjects in both languages',studentPrintText.includes('الرياضيات')&&studentPrintText.includes('Mathématiques')&&studentPrintText.includes('اللغة الفرنسية')&&studentPrintText.includes('Français')&&studentPrintText.includes('الفيزياء والكيمياء')&&studentPrintText.includes('Physique-Chimie'),studentPrintText);
 check('printed bulletin keeps both student names',studentPrintText.includes('محمد سالم')&&studentPrintText.includes('Mohamed Salem'),studentPrintText);
 check('bulk bulletin output uses one official A4 page per student',await studentPrint.locator('.student-page').count()===sharedData.students.length&&await studentPrint.locator('.official-head').count()===sharedData.students.length&&await studentPrint.locator('.student-pair').count()===0);
 check('student bulletin keeps date and the professor signature',await studentPrint.locator('.school-signatures.teacher-signatures').count()===1&&await studentPrint.locator('.official-date-line').count()===1&&await studentPrint.locator('.signature-zone').count()===1&&(await studentPrint.locator('.signature-zone').innerText()).includes('Le Professeur'));
 const schoolGridStyle=await studentPrint.locator('.official-bulletin-summary').evaluate(el=>({left:getComputedStyle(el).borderLeftStyle,bottom:getComputedStyle(el).borderBottomStyle}));
 check('student bulletin uses formal bordered school-record blocks',schoolGridStyle.left==='solid'&&schoolGridStyle.bottom==='solid',JSON.stringify(schoolGridStyle));
 check('first trimester bulletin has one bilingual test column',(await studentPrint.locator('.secondary-bulletin-table[data-term="1"] thead').innerText()).includes('الاختبار /20')&&(await studentPrint.locator('.secondary-bulletin-table[data-term="1"] thead').innerText()).includes('Interrogation /20'));
 await studentPrint.close();

 const classPrint=await capturePrint('#pv2PrintClass');
 const classPrintText=await classPrint.locator('body').innerText();
 check('collective class list keeps bilingual identity and compact curriculum columns',classPrintText.includes('اللائحة العامة للقسم')&&classPrintText.includes('Liste générale de la classe')&&classPrintText.includes('الفيزياء والكيمياء')&&await classPrint.locator('.subject-head[title*="Physique-Chimie"]').count()===1&&await classPrint.locator('.subject-head').count()===11,classPrintText);
 check('collective class list uses its dedicated layout',await classPrint.locator('main.class-list-doc').count()===1);
 check('collective class list keeps date and the professor signature',await classPrint.locator('.school-signatures.teacher-signatures').count()===1&&await classPrint.locator('.official-date-line').count()===1&&await classPrint.locator('.signature-zone').count()===1&&(await classPrint.locator('.signature-zone').innerText()).includes('Le Professeur'));
 check('class list keeps its portrait layout for dense subject lists',await classPrint.locator('main.landscape-doc').count()===0&&await page.evaluate(()=>window.NataijiProfessor?._classListLandscape?.(5)===false&&window.NataijiProfessor?._classListLandscape?.(6)===false));
 await classPrint.close();

 await page.locator('[data-results-term="2"]').click();
 await page.locator('#pv2ResultsBody .prof-collective-roster').waitFor({state:'visible',timeout:10000});
 const term2Print=await capturePrint('#pv2PrintAllStudents');
 const term2Bulletin=await term2Print.locator('body').innerText();
 check('second trimester bulletin has one bilingual test column',(await term2Print.locator('.secondary-bulletin-table[data-term="2"] thead').innerText()).includes('الاختبار /20')&&(await term2Print.locator('.secondary-bulletin-table[data-term="2"] thead').innerText()).includes('Interrogation /20'));
 check('second trimester bulletin shows bilingual test and composition',term2Bulletin.includes('الاختبار /20')&&term2Bulletin.includes('Interrogation /20')&&term2Bulletin.includes('امتحان الفصل /20')&&term2Bulletin.includes('Composition /20'),term2Bulletin);
 const physicsTerm2=await term2Print.locator('.secondary-bulletin-table tbody tr').filter({hasText:'الفيزياء والكيمياء'}).innerText();
 check('second trimester bulletin prints that trimester marks',physicsTerm2.includes('12')&&physicsTerm2.includes('16'),physicsTerm2);
 await term2Print.close();

 await page.locator('#profUtilityToggle').click();
 await page.locator('#profLang').click();
 await page.locator('#pv2ResultsBody .prof-collective-roster').waitFor({state:'visible',timeout:10000});
 const frenchResults=await page.locator('#pv2ResultsBody').innerText();
 const frenchClassPrint=await capturePrint('#pv2PrintClass');
 check('French mode keeps translated subject titles and official abbreviations',await frenchClassPrint.locator('.subject-head[title*="Mathématiques"]').count()===1&&(await frenchClassPrint.locator('.subject-head[title*="Mathématiques"] b').innerText()).trim()==='MATS');
 await frenchClassPrint.close();
 await page.locator('#pv2ReportBulletins').click();
 const names=await page.locator('.report-mode-students').innerText();
 check('French mode transliterates student names automatically',names.includes('Mohamed Salem'),names);
 await page.locator('.professor-x').click();
 const frenchMeta=await page.evaluate(()=>({lang:document.documentElement.lang,dir:document.documentElement.dir,htmlFr:document.documentElement.classList.contains('lang-fr')}));
 check('professor French mode applies LTR metadata consistently',frenchMeta.lang==='fr'&&frenchMeta.dir==='ltr'&&frenchMeta.htmlFr,JSON.stringify(frenchMeta));
 check('collective results body is fully localized in French',!/[\u0600-\u06ff]/u.test(frenchResults),frenchResults);
 await storeScreenshot('04-teacher-reports-fr');
 await page.locator('#profUtilityToggle').click();
 check('language switch clearly offers Arabic from French mode',(await page.locator('#profLang').innerText()).trim()==='العربية');

 await page.locator('[data-prof-nav="students"]').click();
 const list=page.locator('.compact-classes');
 await list.waitFor();
 check('French roster landing page has two primary actions and no placement outside More',await list.locator('.compact-classes-head button').count()===2&&!(await page.locator('#directorStaffJoin').isVisible())&&(await list.locator('h1').innerText())==='Élèves');
 for(const width of [320,360,390,430]){
  await page.setViewportSize({width,height:844});
  const inViewport=await list.locator('.compact-class').first().evaluate(el=>{
   const rect=el.getBoundingClientRect();return rect.left>=0&&rect.right<=window.innerWidth&&rect.height<=90;
  });
  check('compact class card fits '+width+'px viewport',inViewport);
 }
 await page.locator('#profClassAdd').click();
 check('class can be created without a subject',!(await page.locator('#pv2SubjectLabel').isVisible()));
 check('update guard protects open editor',await page.evaluate(()=>window.nataijiCanReloadApp?.()===false));
 await page.locator('#pv2NewClass').fill('2AS-Compact QA');
 await page.locator('#pv2Management').selectOption('individual');
 await page.locator('#pv2Level').selectOption('2AS');
 await page.locator('#pv2SaveAssignment').click();
 await page.locator('#pv2AddStudent').waitFor();
 check('new empty class opens directly to roster with student import',await page.locator('#pv2ImportStudents').isVisible());
 await page.locator('#pv2BackClasses').click();
 const compactCard=list.locator('.compact-class').filter({hasText:'2AS-Compact QA'});
 await compactCard.locator('[data-class-options]').click();
 check('card opens selected class details without a picker',(await page.locator('#profManageDetails').innerText()).includes('2AS-Compact QA')&&(await page.locator('#profManageMode').innerText()).includes('0 élève')&&await page.locator('#profManageClassSelect').count()===0);
 check('private class offers share and change mode only',await page.locator('#pv2ShareClass').isVisible()&&await page.locator('#profManageClassSettings').isVisible()&&await page.locator('#pv2ManageMembers,#profLeaveClass').count()===0);
 await page.locator('#profManageClassSettings').click();
 await page.locator('#pv2RenameClass').fill('2AS-Renamed QA');
 await page.locator('#pv2SaveClassName').click();
 await page.locator('.professor-modal').waitFor({state:'detached'});
 await page.locator('[data-prof-nav="more"]').click();
 await page.locator('#profMoreClasses').click();
 check('private class settings save a new name from More',(await page.locator('#profManageClassSelect').innerText()).includes('2AS-Renamed QA'));
 await page.locator('.professor-x').click();
 check('institution linking is accessible in More',await page.locator('#profMoreInstitution').isVisible());
 check('More has four compact groups with no hero',(await page.locator('.prof-more-group h2').allTextContents()).join('|')==='Outils pédagogiques|Gestion du travail|Compte et données|Application et aide'&&await page.locator('.prof-more-reference-hero').count()===0);
 check('More keeps logout last and moves deletion and refresh into their own views',await page.locator('.prof-more-compact-row').last().getAttribute('id')==='profMoreLogout'&&await page.locator('#profMoreDelete,#profMoreRefresh').count()===0);
 await page.locator('#profMoreAccount').click();
 await page.locator('#profMoreDelete').click();
 await page.locator('#profDeleteAccountNow').click();
 check('account deletion remains protected by password and confirmation',await page.locator('#profDeletePassword,#profDeleteConfirm').count()===2&&(await page.locator('.professor-modal .professor-msg').innerText()).includes('mot de passe'));
 await page.locator('.professor-x').click();
 await page.locator('#profMoreBackup').click();
 check('backup page provides refresh, export and restore',await page.locator('#profMoreRefresh').isVisible()&&await page.locator('#profExportDrafts').isVisible()&&await page.locator('#profImportDrafts').isVisible());
 const refreshResponse=page.waitForResponse(response=>response.url().endsWith('/api/professor/profile')&&response.request().method()==='GET');
 await page.locator('#profMoreRefresh').click();
 check('refresh in backup fetches the verified profile',(await refreshResponse).ok());
 await page.locator('#profMoreRefresh:enabled').waitFor();
 await page.locator('#profBackupBack').click();

 await page.locator('[data-prof-nav="grades"]').click();
 const newClassId=await page.locator('#pv2GradeClassSelect option').filter({hasText:'2AS-Renamed QA'}).getAttribute('value');
 await page.locator('#pv2GradeClassSelect').selectOption(newClassId);
 await page.locator('#pv2AddCurriculum').click();
 await page.locator('#pv2GradeSubjectSelect').waitFor();
 check('bulk registration adds all eleven official 2AS subjects',await page.locator('#pv2GradeSubjectSelect option:not([value="__add_subject__"])').count()===11);
 const repeatedBulk=await page.evaluate(async id=>{
  const result=await fetch('/api/professor/classes/'+encodeURIComponent(id)+'/official-subjects',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  return result.json();
 },newClassId);
 check('bulk registration is idempotent',repeatedBulk.ok===true&&repeatedBulk.added===0);
 check('grade class picker labels individual and collective classes',await page.locator('#pv2GradeClassSelect option:checked').innerText().then(text=>text.includes('Toutes les matières'))&&await page.locator('#pv2GradeClassSelect option').allTextContents().then(labels=>labels.some(label=>label.includes('Classe collective'))));
 const seededNumbers=await page.evaluate(async id=>{
  const data=await (await fetch('/api/professor/profile')).json(),cls=data.profile.classes.find(item=>item.id===id);
  cls.students=[{id:'call-a',name:'A',callNumber:2},{id:'call-b',name:'B',callNumber:2},{id:'call-c',name:'C'}];
  for(const assignment of data.profile.assignments.filter(item=>item.classId===id)){
   const record=value=>({tests:[value],exam:value});
   data.profile.marks[assignment.id]={
    'call-a':{terms:{1:record('12'),2:record('12'),3:record('12')}},
    'call-b':{terms:{1:record('8'),2:record('8'),3:record('ABSENT')}}
   };
  }
  const result=await fetch('/api/professor/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:data.profile})});
  return result.ok;
 },newClassId);
 check('duplicate-call fixture was stored',seededNumbers===true);
 await page.reload();
 await page.locator('[data-prof-nav="grades"]').click();
 await page.locator('#pv2GradeClassSelect').selectOption(newClassId);
 await page.locator('.prof-grade-table-call').first().waitFor();
 check('grade display flags real duplicates and leaves missing call numbers blank',(await page.locator('.prof-grade-table-call').allTextContents()).join(',')==='2,2,—'&&await page.locator('.compact-roster-lock').isVisible());
 await page.locator('[data-prof-nav="reports"]').click();
 await page.locator('#pv2PrintClass').waitFor();
 for(const width of [320,390]){
  await page.setViewportSize({width,height:844});
  const cards=await page.locator('.report-mode-cards>button').evaluateAll(buttons=>buttons.map(button=>({height:button.offsetHeight,icon:!!button.querySelector('.report-mode-icon svg'),titleY:button.querySelector('b').getBoundingClientRect().top,descriptionY:button.querySelector('.report-mode-copy small').getBoundingClientRect().top})));
  check('report mode cards have equal height with separate descriptions at '+width+'px',cards.length===3&&cards.every(card=>card.height===cards[0].height&&card.icon&&card.descriptionY>card.titleY));
 }
 check('individual reports only list individual classes',await page.locator('#pv2ResultsClass option').count()===1&&await page.locator('#pv2ResultsClass').inputValue()===newClassId);
 check('active report has a checkmark and actions use primary and outline styles',await page.locator('[aria-pressed="true"][data-report-section] .report-mode-mark svg').count()===1&&await page.locator('#pv2PrintClass.primary').isVisible()&&await page.locator('#pv2ReportBulletins.report-bulletins-outline').isVisible());
 await page.locator('[data-results-term="3"]').click();
 await page.locator('#pv2PrintAllStudents').waitFor();
 const decisions=await capturePrint('#pv2PrintAllStudents');
 const decisionTexts=await decisions.locator('.official-bulletin-summary').allTextContents();
 check('annual decisions show pass, fail with third-term absence, and pending without marks',decisionTexts.length===3&&decisionTexts[0].includes('ناجح')&&decisionTexts[1].includes('راسب')&&decisionTexts[1].includes('غائب في الفصل الثالث')&&decisionTexts[2].includes('في انتظار اكتمال النتائج'),decisionTexts.join(' | '));
 const multiPdf=await decisions.pdf({format:'A4',preferCSSPageSize:true,printBackground:true});
 const multiDoc=await getDocument({data:new Uint8Array(multiPdf),useSystemFonts:true}).promise;
 check('bulk annual PDF dedicates one page each to three pupils including the absent pupil',multiDoc.numPages===3,String(multiDoc.numPages));
 const pdfPages=await Promise.all(Array.from({length:multiDoc.numPages},async(_,index)=>{
  const pdfPage=await multiDoc.getPage(index+1),text=await pdfPage.getTextContent();
  return text.items.map(item=>item.str||'').join(' ').replace(/\s+/g,' ');
 }));
 check('each annual PDF page preserves its date and signature, with absence on the correct page',pdfPages.length===3&&pdfPages.every(text=>text.includes('Le Professeur')&&text.includes('Date'))&&pdfPages[1].includes('Absent au 3e trimestre'));

 await multiDoc.destroy();await decisions.close();

 await page.locator('[data-report-section="collective"]').click();
 await page.locator('#pv2PrintClass').waitFor();
 check('collective reports exclude individual classes',!(await page.locator('#pv2ResultsClass option').allTextContents()).some(label=>label.includes('2AS-Renamed QA')));
 await page.locator('[data-report-section="own"]').click();
 await page.locator('#pv2ReportBulletins').waitFor();
 check('own reports keep the green list and outlined bulletin actions',await page.locator('[data-open-own-class-report].primary').isVisible()&&await page.locator('#pv2ReportBulletins.report-bulletins-outline').isVisible());
 const persisted=await page.evaluate(async id=>(await (await fetch('/api/professor/profile')).json()).profile.classes.find(item=>item.id===id).students.map(st=>st.callNumber),newClassId);
 check('checking call numbers does not write any changes',JSON.stringify(persisted)===JSON.stringify([2,2,null]));

 await page.locator('[data-prof-nav="more"]').click();
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));navigator.serviceWorker.dispatchEvent(new Event('controllerchange'))});
 const update=page.locator('#nataijiUpdateNotice');
 check('update prompt is written only in French',await update.getAttribute('lang')==='fr'&&!/[\u0600-\u06ff]/u.test(await update.innerText()));
 await page.locator('#profMoreLang').click();
 check('an existing update prompt follows the app language and direction',await update.getAttribute('dir')==='rtl'&&(await update.innerText()).includes('تحديث متاح')&&!(await update.innerText()).includes('Actualiser'));
 await update.getByRole('button',{name:'لاحقًا'}).click();

 // Exercise the actual roster-save path with a synthetic image and provider response.
 let uploads=0;
 await page.route('**/api/student-document/status',route=>route.fulfill({json:{available:true,provider:'Gemini'}}));
 await page.route('**/api/student-document/recognize',route=>{
  uploads++;
  return route.fulfill({json:{students:[{text:'Test Import',nns:'QA-IMPORT-001',uncertain:false}]}});
 });
 await page.locator('[data-prof-nav="students"]').click();
 await page.locator('.compact-class').filter({hasText:'2AS-Renamed QA'}).locator('[data-manage-class]').click();
 await page.locator('#pv2ImportStudents').click();
 const importer=page.locator('.nataiji-student-import-modal');
 const image=await fs.readFile(new URL('../public/nataiji-brand-mark.png',import.meta.url));
 await importer.locator('[data-file]').setInputFiles({name:'synthetic-roster.png',mimeType:'image/png',buffer:image});
 await importer.locator('[data-read-smart]').waitFor();
 check('file selection does not send pupils to Gemini automatically',uploads===0);
 await importer.locator('[data-read-smart]').click();
 await page.waitForFunction(()=>document.querySelector('.nataiji-student-import-modal [data-text]')?.value.includes('Test Import'));
 await importer.locator('[data-row]').waitFor();
 check('review hides the duplicate review button and raw names',!(await importer.locator('[data-review]').isVisible())&&!(await importer.locator('[data-text]').isVisible()));
 await context.setOffline(true);
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await importer.locator('[data-save]').click();
 await page.waitForFunction(()=>document.querySelector('[data-receipt]')?.textContent.includes('بانتظار المزامنة'));
 await importer.locator('[data-done]').click();
 check('professor image import saves the reviewed pupil while offline',uploads===1&&await page.locator('.prof-student-row').filter({hasText:'Test Import'}).count()===1);
 await context.setOffline(false);
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await page.waitForFunction(async id=>{try{return (await (await fetch('/api/professor/profile')).json()).profile.classes.find(cls=>cls.id===id).students.filter(st=>st.nns==='QA-IMPORT-001').length===1}catch{return false}},newClassId);

 if(failures.length)throw new Error(failures.join('\n'));
 console.log('Professor v2 acceptance passed');
}finally{
 await browser.close();
}
