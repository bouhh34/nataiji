import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const exists = p => fs.existsSync(path.join(root,p));
const failures = [];
const checks = [];
function assert(name, ok, detail=''){
  checks.push({name,ok,detail});
  if(!ok) failures.push(name + (detail ? ': '+detail : ''));
}

const required = [
  'public/index.html','public/manifest.webmanifest','public/sw.js',
  'public/privacy.html','public/terms.html','public/release-100-v1.css','public/nataiji-final-visual-v1.css','public/nataiji-premium-v2.css','public/nataiji-premium-v2.js','public/nataiji-home-reference-v1.css','public/nataiji-home-reference-v1.js',
  'public/nataiji-brand-mark.png','capacitor.config.ts',
  'public/school-grade-journal.js','src/postgres-ssl.js',
  '.github/workflows/mobile-android-release.yml',
  '.github/workflows/mobile-ios-appstore.yml',
  '.github/workflows/mobile-production-smoke.yml',
  'scripts/server-smoke.mjs'
];
for (const file of required) assert('required:'+file, exists(file));

const index = read('public/index.html');
const sw = read('public/sw.js');
const server = read('src/server.js');
const appJs = read('public/app.js');
const gradeJournal = read('public/school-grade-journal.js');
const postgresSsl = read('src/postgres-ssl.js');
const capacitor = read('capacitor.config.ts');
const pkg = JSON.parse(read('package.json'));
const lockPkg = JSON.parse(read('package-lock.json'));
const manifest = JSON.parse(read('public/manifest.webmanifest'));
assert('RC package version', pkg.version === '1.0.0-rc.6');
assert('lockfile matches RC package version', lockPkg.version === pkg.version && lockPkg.packages?.['']?.version === pkg.version);
assert('PWA stable app identity', manifest.id === '/' && manifest.name === 'نتائجي | Nataiji' && manifest.display === 'standalone');
assert('release freeze document exists', exists('RELEASE.md') && /Nataiji v1\.0\.0 RC3/.test(read('RELEASE.md')));
const androidRelease=read('.github/workflows/mobile-android-release.yml');
assert('Android RC version is wired from package.json', /Apply RC version metadata/.test(androidRelease) && /versionCode \$ANDROID_VERSION_CODE/.test(androidRelease));
assert('Android bundle validates Play API and signing', /target>=36/.test(androidRelease) && /Validate signing configuration/.test(androidRelease) && /npm run release:check/.test(androidRelease));
assert('iOS RC version metadata is explicit', /Apply RC version metadata/.test(read('.github/workflows/mobile-ios-appstore.yml')) && /CURRENT_PROJECT_VERSION = 1/.test(read('.github/workflows/mobile-ios-appstore.yml')));
const directDownload = read('.github/workflows/mobile-download.yml');
const downloadPage = read('public/download.html');
assert('direct Android download uses RC version metadata', /Apply RC version metadata/.test(directDownload) && /versionCode 2/.test(directDownload));
assert('direct Android package remains installable APK', /assembleDebug/.test(directDownload) && /app-debug\.apk/.test(directDownload));
assert('official download page identifies RC2 and Android sideloading', /Nataiji v1\.0\.0 RC2/.test(downloadPage) && /خارج Google Play/.test(downloadPage));
assert('download page links privacy and terms', /\/privacy\.html/.test(downloadPage) && /\/terms\.html/.test(downloadPage));

assert('brand title', /نتائجي\s*\|\s*Nataiji/.test(index));
assert('viewport safe area', /viewport-fit=cover/.test(index));
assert('rtl-ltr boot direction', /document\.documentElement\.dir/.test(index));
assert('final mobile css loaded', /release-100-v1\.css/.test(index));
assert('final visual polish loaded', /nataiji-final-visual-v1\.css/.test(index));
assert('premium v2 visual layer loaded', /nataiji-premium-v2\.css/.test(index) && /nataiji-premium-v2\.js/.test(index));
assert('approved home reference layer loaded last', /nataiji-home-reference-v1\.css/.test(index) && /nataiji-home-reference-v1\.js/.test(index));
assert('privacy page exists', exists('public/privacy.html'));
assert('terms page exists', exists('public/terms.html'));
assert('account deletion web resource exists', exists('public/delete-account.html'));
assert('PWA caches account deletion help', /\/delete-account\.html/.test(sw) && /\/info-pages\.css\?v=1/.test(sw));
assert('privacy has public support and deletion links', /mailto:bahmedou596@gmail\.com/.test(read('public/privacy.html')) && /\/delete-account\.html/.test(read('public/privacy.html')));
const studentShortcutJs=read('public/student-quick-import-v1.js');
const studentShortcutCss=read('public/student-quick-import-v1.css');
const studentImportModalJs=read('public/student-import.js');
const studentImportModalCss=read('public/student-import-modal-v1.css');
assert('teacher import modal visual layer is cached in Android and loaded on web',
  /student-import-modal-v1\.css\?v=5/.test(index) &&
  /student-import-modal-v1\.css\?v=5/.test(sw) &&
  /student-import\.js\?v=16/.test(index) &&
  /student-import\.js\?v=16/.test(sw));
assert('student import modal preserves original parser, OCR and class save action',
  /window\.nataijiStudentImport=\{parse,open/.test(studentImportModalJs) &&
  /await onSave\(rows\)/.test(studentImportModalJs) &&
  /await extract\(file/.test(studentImportModalJs) &&
  /data-camera/.test(studentImportModalJs) &&
  /data-rows/.test(studentImportModalJs));
assert('Gemini is the only teacher automated name-reading option with explicit consent',
  /data-read-smart/.test(studentImportModalJs) &&
  /data-smart-disclosure/.test(studentImportModalJs) &&
  /processFile\(pendingFile\)/.test(studentImportModalJs) &&
  /'both',true/.test(studentImportModalJs) &&
  !/data-read-local/.test(studentImportModalJs) &&
  !/data-cloud-consent/.test(studentImportModalJs));
assert('unavailable Gemini never silently invokes local OCR',
  /info.available===true&&info.provider==='Gemini'/.test(studentImportModalJs) &&
  /if\(!cloud\)/.test(studentImportModalJs) &&
  /pendingFile=null/.test(studentImportModalJs) &&
  /output.push\(await ocr\(canvas\)\)/.test(studentImportModalJs) &&
  /if\(visionProvider\(\)!=='Gemini'\)/.test(read('src/server.js')));
assert('student importer is scoped to both teacher and professor routes with safe touch targets',
  /nataiji-student-import-modal/.test(studentImportModalCss) &&
  /@media screen/.test(studentImportModalCss) &&
  !/@media print/.test(studentImportModalCss) &&
  /html \.nataiji-student-import-modal/.test(studentImportModalCss) &&
  !/html:not\(\.nataiji-professor-mode\)/.test(studentImportModalCss) &&
  /nti-upload-grid/.test(studentImportModalCss) &&
  /nti-steps/.test(studentImportModalCss));
assert('student import shortcut is bundled and offline cached',
 /student-quick-import-v1\.js\?v=1/.test(index) &&
 /student-quick-import-v1\.css\?v=2/.test(index) &&
 /student-quick-import-v1\.js\?v=1/.test(sw) &&
 /student-quick-import-v1\.css\?v=2/.test(sw));
assert('student Add button retains geometry while regaining visual elevation only',
  /section-head\.student-quick-import-ready > #addStudent/.test(studentShortcutCss) &&
  /box-shadow:0 10px 22px rgba\(4,100,79,\.25\)/.test(studentShortcutCss) &&
  !/section-head\.student-quick-import-ready > #addStudent\s*\{[^}]*?(?:background|padding|height|border-radius|font-size|transform):/s.test(studentShortcutCss));
assert('student Add button keeps its existing ID, class, markup and icon',
 /<button id="addStudent" class="primary">\+ إضافة تلميذ<\/button>/.test(index) &&
 /icon\(add,'user-plus','npv2-button-icon'\)/.test(read('public/nataiji-premium-v2.js')) &&
 !studentShortcutJs.includes("add.innerHTML") &&
 !studentShortcutJs.includes("add.className"));
assert('student shortcut reuses both existing import actions and keeps print',
 /#importDocumentBtn/.test(studentShortcutJs) &&
 /#importBtn/.test(studentShortcutJs) &&
 /target\.click\(\)/.test(studentShortcutJs) &&
 /id="printList"/.test(index));
assert('student import menu is teacher-only and safe for print and no edit rights',
 /nataiji-professor-mode/.test(studentShortcutJs) &&
 /currentUser\.permissions\?\.includes\('pupils'\)/.test(studentShortcutJs) &&
 /@media screen/.test(studentShortcutCss) &&
 !/@media print/.test(studentShortcutCss) &&
 /student-quick-import-ready/.test(studentShortcutCss));
const safeRefreshPage=read('public/refresh.html');
assert('student editor provides native UI refresh control distinct from data sync',
  /profMoreAppUpdate/.test(read('public/professor-v2.js')) &&
  /location\.assign\('\/refresh\.html'\)/.test(read('public/professor-v2.js')));
assert('safe refresh page verifies guardian editor and preserves durable/local drafts',
  /pv2GuardianPhone/.test(safeRefreshPage) &&
  /location\.replace\('\/live-students\?refresh_ui='\+token\)/.test(safeRefreshPage) &&
  !/live-students/.test(sw) &&
  /serviceWorker\.getRegistration/.test(safeRefreshPage) &&
  /nataiji-shell-/.test(safeRefreshPage) &&
  !/localStorage\.(?:clear|removeItem)/.test(safeRefreshPage) &&
  !/indexedDB\.(?:deleteDatabase)/.test(safeRefreshPage) &&
  !/\/api\//.test(safeRefreshPage));
assert('PWA cache version current', /nataiji-shell-v\d+/.test(sw));
const commercialPlan = read('public/commercial-foundation-v1.js');
assert('plan card script version is present in web and Android cache',
  /commercial-foundation-v1\.js\?v=4/.test(index) &&
  /commercial-foundation-v1\.js\?v=4/.test(sw));
assert('plan card is mounted after login without mutation starvation',
  /if\(mountTimer!==null\)return/.test(commercialPlan) &&
  /\[data-view="more"\]/.test(commercialPlan) &&
  /window\.addEventListener\('pageshow'/.test(commercialPlan) &&
  /window\.addEventListener\('focus'/.test(commercialPlan) &&
  /btn\.dataset\.planBound/.test(commercialPlan) &&
  /\.settings-grid/.test(commercialPlan));
assert('free plan card is informational, stable, and bilingual',
  /مجاني طوال 2026–2027/.test(commercialPlan) &&
  /Offre et abonnement/.test(commercialPlan) &&
  /GRATUIT/.test(commercialPlan) &&
  /script/.test(index));
assert('new Play tester shell installs atomically and activates after complete precache',
  /cache=>cache.addAll\(ASSETS\)\)\.then\(\(\)=>self.skipWaiting\(\)\)/.test(sw) &&
  /navigate/.test(sw) &&
  /nataiji-shell-v\d+/.test(sw));
assert('native and web release check the newest SW URL on every start',
  /sw\.js\?v=5/.test(read('public/app-power-v1.js')) &&
  /app-power-v1\.js\?v=16/.test(index) &&
  /app-power-v1\.js\?v=16/.test(sw));
assert('teacher restores pre-redesign dashboard', !/teacher-visual-v3\.(?:css|js)/.test(index) && /teacher-touchups-v1\.css\?v=1/.test(index));
assert('teacher visual polish is cached and never targets professor or print', /teacher-touchups-v1\.css\?v=1/.test(sw) && !/teacher-visual-v3\.(?:css|js)/.test(sw) && /html:not\(\.nataiji-professor-mode\)/.test(read('public/teacher-touchups-v1.css')) && /@media screen/.test(read('public/teacher-touchups-v1.css')) && !/@media print/.test(read('public/teacher-touchups-v1.css')));
assert('PWA loads and caches school grade journal', /school-grade-journal\.js\?v=1/.test(index) && /school-grade-journal\.js\?v=1/.test(sw));
assert('offline school grade journal is account scoped and conflict aware', /nataiji-school-grade-drafts-v1:/.test(gradeJournal) && /setConflict\(/.test(gradeJournal) && /rebase\(/.test(gradeJournal));
assert('school grade changes compare server value before overwrite', /expectedValue/.test(appJs) && /mark_conflict/.test(server) && /pg_advisory_xact_lock/.test(server));
assert('remote PostgreSQL certificate validation is enabled', /rejectUnauthorized:\s*true/.test(postgresSsl) && /DATABASE_SSL_CA/.test(postgresSsl) && /postgresConnectionString\(databaseUrl\)/.test(server));
assert('school state save uses verified response without a second read', /r\.state\.saveRevision!==r\.revision/.test(appJs) && !/const check=await api\('\/api\/state'\)/.test(appJs.slice(appJs.indexOf('async function save('),appJs.indexOf('\n\nfunction calc'))));
assert('PWA caches final mobile css', /release-100-v1\.css/.test(sw));
assert('PWA caches final visual polish', /nataiji-final-visual-v1\.css/.test(sw));
assert('PWA caches premium v2 layer', /nataiji-premium-v2\.css/.test(sw) && /nataiji-premium-v2\.js/.test(sw));
assert('PWA caches approved home reference layer', /nataiji-home-reference-v1\.css/.test(sw) && /nataiji-home-reference-v1\.js/.test(sw));
assert('PWA excludes API cache', /pathname\.startsWith\(['"]\/api\/['"]\)/.test(sw));
assert('auth copy avoids ambiguous temporary storage', !/وضع تخزين مؤقت|Mode de stockage temporaire/.test(read('public/auth-access-v2.js')));
assert('French auth direction is explicit', /lang-fr \.auth-gate/.test(read('public/auth-access-v2.js')) || /lang-fr \.auth-gate/.test(read('public/interface-language-fix.js')));
const authAccess = read('public/auth-access-v2.js');
const professorV2 = read('public/professor-v2.js');
assert('account setup offers teacher, professor and director paths', /data-profile-type=\"teacher\"/.test(professorV2) && /data-profile-type=\"professor\"/.test(professorV2) && /data-profile-type=\"director\"/.test(professorV2) && !/data-profile-type=\"(?:admin|manager)\"/.test(professorV2));
assert('teacher UI and reports do not present a school director role', !/مدير \/ صلاحيات كاملة|ملاحظات المدير|Observations du Directeur|<b>المدير<\/b>/.test(appJs + professorV2 + read('public/official-bilingual-v1.js') + read('public/two-students-a4-v1.js')));
assert('teacher workspaces are not labeled as principal managed schools', /مساحاتي الدراسية/.test(authAccess) && !/مدارسي/.test(authAccess));
assert('auth exposes Arabic French language switch', /data-auth-lang="ar"/.test(authAccess) && /data-auth-lang="fr"/.test(authAccess));
assert('auth language switch updates direction immediately', /document\.documentElement\.dir=next==='fr'\?'ltr':'rtl'/.test(authAccess));
const bilingualEditor = read('public/bilingual-data-editor-v1.js');
assert('paired Arabic French fields sync live both ways and respect manual French', /const fromAr=\(\)=>/.test(bilingualEditor) && /f\.value=generate\(a\.value\)/.test(bilingualEditor) && /const fromFr=\(\)=>/.test(bilingualEditor) && /a\.value=frToAr\(f\.value\)/.test(bilingualEditor) && /a\.addEventListener\('input'.*fromAr\(\)/.test(bilingualEditor) && /f\.addEventListener\('input'.*fromFr\(\)/.test(bilingualEditor) && /frManual/.test(bilingualEditor));
assert('new subject starts with blank bilingual names and max score', /draft\.push\(\['',1,'','',''\]\)/.test(bilingualEditor));
const adminUxPolish = read('public/admin-ux-polish-v1.js');
assert('new blank subject opens immediately', /const isNew=!String\(ar\?\.value\|\|''\)\.trim\(\)/.test(adminUxPolish));
assert('subject header uses compact edit delete guide', /السهم لفتح المادة وتعديلها/.test(bilingualEditor) && /لحذف المادة/.test(bilingualEditor) && !/المعامل ثابت/.test(bilingualEditor));
const structureManager = read('public/structure-manager.js');
const annualResults = read('public/annual-results-v1.js');
const twoA4 = read('public/two-students-a4-v1.js');
assert('third trimester annual average uses 1-2-3 weighting', /return \(avgs\[0\]\+2\*avgs\[1\]\+3\*avgs\[2\]\)\/6/.test(annualResults) && /\(\(a1\?\?0\)\+2\*\(a2\?\?0\)\+3\*\(a3\?\?0\)\)\/6/.test(twoA4));
assert('third trimester rank uses annual average', /const vals=\(state\?\.pupils\|\|\[\]\)\.map\(\(_,i\)=>\{const v=annualAverage\(i\)/.test(annualResults) && /annualRank=third\?annualRankData\.ranks\[i\]/.test(twoA4));
assert('third trimester bulletin keeps earlier-term results', /A pupil who has any positive result in T1\/T2\/T3 must keep their bulletin/.test(appJs) && /if\(isThird\(s\)\)\{const annual=annualFor\(s,i\);return annual!=null&&Number\(annual\)>0\}/.test(twoA4));
assert('school structure uses exactly three fixed trimesters', /const FIXED_TERMS=\['الفصل الأول','الفصل الثاني','الفصل الثالث'\]/.test(structureManager) && !/id="addTerm"/.test(structureManager) && !/data-term-del/.test(structureManager));
assert('structure modal localizes trimesters and standard classes', /TERM_FR/.test(structureManager) && /CLASS_FR/.test(structureManager) && /Trimestres et classes/.test(structureManager));
const onboarding = read('public/onboarding-v1.js');
assert('school form uses precise French school label', /Nom de l’établissement en français/.test(authAccess) && /Nom de l’école en français/.test(onboarding) && /Nom de l’école en français/.test(bilingualEditor));
assert('My Schools keeps Arabic and French school names synchronized', /schoolAr\.addEventListener\('input'.*schoolFr\.value=toFr/s.test(authAccess) && /schoolFr\.addEventListener\('input'.*schoolAr\.value=toAr/s.test(authAccess));
assert('school create action is full width', /#auth2AddSchool\{width:100%!important/.test(adminUxPolish));
assert('teacher invite labels grade access clearly', /الوصول إلى الدرجات/.test(authAccess) && /اختر «تعديل» أمام المواد/.test(authAccess));
assert('teacher invite warns when no subject is editable', /لم تمنح المعلم تعديل أي مادة/.test(adminUxPolish) && /اختر «تعديل» أمام مادة واحدة على الأقل/.test(adminUxPolish));
assert('teacher invite permissions are compact on mobile', /\.auth2-invite \.auth2-perms label\{margin:0!important;padding:6px 4px!important/.test(adminUxPolish));
const interfaceLanguage = read('public/interface-language-fix.js');
assert('institution academic year stays LTR', /id="by" class="bi-year-input" dir="ltr"/.test(bilingualEditor) && /\.bi-year-input\{direction:ltr!important/.test(bilingualEditor));
assert('institution AR FR marker is a compact badge', /bi-title-badge/.test(bilingualEditor) && /بيانات المؤسسة<\/span><span class="bi-title-badge"/.test(bilingualEditor));
assert('language card has only one icon source', !/<svg viewBox="0 0 24 24"[^>]*aria-hidden="true"[^>]*focusable="false"/.test(interfaceLanguage) && /langSwitch:'globe'/.test(read('public/luxury-ui-v1.js')));
assert('shared class attach action is full width', /\.auth2-join-modal \.action\{width:100%!important/.test(adminUxPolish));
const morePageJs = read('public/more-page-v1.js');
const morePageCss = read('public/more-page-v1.css');
assert('More page is grouped without moving cards out of settings grid', /GROUPS=\[/.test(morePageJs) && /Compte et école/.test(morePageJs) && /Paramètres académiques/.test(morePageJs) && /Collaboration et partage/.test(morePageJs));
assert('More page keeps cards compact for mobile', /\.nataiji-more-grid>\.menu-card\.more-row-card/.test(morePageCss) && /@media\(max-width:390px\)/.test(morePageCss));
assert('More page preserves RTL LTR chevron direction', /inset-inline-end:17px/.test(morePageCss) && /\.lang-fr \.nataiji-more-grid>\.menu-card\.more-row-card:after\{content:"›"\}/.test(morePageCss));
const morePolishCss = read('public/more-page-polish-v2.css');
assert('More page finishing polish is loaded and cached',
  /more-page-polish-v2\.css\?v=1/.test(index) && /more-page-polish-v2\.css\?v=1/.test(sw) &&
  /more-page-v1\.js\?v=10/.test(index) && /more-page-v1\.js\?v=10/.test(sw));
assert('More page icons cover teacher archive timetable and books',
  /schoolYearArchiveBtn:'archive'/.test(morePageJs) &&
  /teacherTimetableMoreBtn:'calendar'/.test(morePageJs) &&
  /koutoubiResourcesBtn:'book-open'/.test(morePageJs) &&
  /ensureCardIcon\(card\)/.test(morePageJs));
assert('More page polish is screen-only, bilingual and professor-isolated',
  /@media screen/.test(morePolishCss) && !/@media print/.test(morePolishCss) &&
  /html:not\(\.nataiji-professor-mode\)/.test(morePolishCss) &&
  /\[dir="ltr"\]/.test(morePolishCss) &&
  /:focus-visible/.test(morePolishCss));
assert('More page suppresses only rapid duplicate non-destructive taps',
  /lastMoreOpenAt<500/.test(morePageJs) &&
  /event\.detail===0/.test(morePageJs) &&
  /nataiji-professor-mode/.test(morePageJs));
const teacherFinalCss = read('public/teacher-three-finishing-touches-v1.css');
assert('teacher final three-touch layer is loaded and offline-cached',
  /teacher-three-finishing-touches-v1\.css\?v=2/.test(index) &&
  /teacher-three-finishing-touches-v1\.css\?v=2/.test(sw));
assert('teacher final three-touch layer leaves professor and print unchanged',
  /@media screen/.test(teacherFinalCss) && !/@media print/.test(teacherFinalCss) &&
  /html:not\(\.nataiji-professor-mode\)/.test(teacherFinalCss));
assert('teacher welcome CTA uses only its real pencil icon',
  /\.np-home-cta::before[\s\S]{0,80}content:none!important/.test(teacherFinalCss) &&
  /npv2-button-icon/.test(read('public/nataiji-premium-v2.js')));
assert('teacher statistics separate icon and numeric values',
  /inset-inline-end:13px!important/.test(teacherFinalCss) &&
  /margin-top:38px!important/.test(teacherFinalCss) &&
  /min-height:120px!important/.test(teacherFinalCss));
assert('teacher bilingual timetable title uses explicit isolated language spans',
  /organizeTimetableTitle\(card\)/.test(morePageJs) &&
  /label\.append\(ar,sep,french\)/.test(morePageJs) &&
  /label\.dir!==direction/.test(morePageJs) &&
  /nt-more-timetable-label/.test(teacherFinalCss));
const accountSheetJs=read('public/teacher-account-sheet-v1.js');
const accountSheetCss=read('public/teacher-account-sheet-v1.css');
assert('teacher account sheet scripts and styles versioned in offline bundle',
  /teacher-account-sheet-v1\.js\?v=2/.test(index) &&
  /teacher-account-sheet-v1\.css\?v=1/.test(index) &&
  /teacher-account-sheet-v1\.js\?v=2/.test(sw) &&
  /teacher-account-sheet-v1\.css\?v=1/.test(sw));
assert('account sheet reuses actual school password logout controls without changing data',
  /main > header \.profile/.test(accountSheetJs) &&
  /#changePasswordBtn/.test(accountSheetJs) &&
  /#logoutBtn/.test(accountSheetJs) &&
  /#settingsBtn/.test(accountSheetJs) &&
  /data-account-action/.test(accountSheetJs) &&
  !/await save\(/.test(accountSheetJs) &&
  !/\/api\/account\/password/.test(accountSheetJs));
assert('account sheet remains teacher-only and does not affect PDF/print',
  /nataiji-professor-mode/.test(accountSheetJs) &&
  /@media screen/.test(accountSheetCss) &&
  /@media print/.test(accountSheetCss) &&
  /nataiji-account-sheet\{display:none!important\}/.test(accountSheetCss));
const teacherHeaderJs = read('public/nataiji-home-reference-v1.js');
assert('teacher language and class reveal assets are exact-version cached',
  /interface-language-fix\.js\?v=13/.test(index) &&
  /interface-language-fix\.js\?v=13/.test(sw) &&
  /nataiji-home-reference-v1\.js\?v=3/.test(index) &&
  /nataiji-home-reference-v1\.js\?v=3/.test(sw));
assert('full selected class label accessible without replacing native selector',
  /enhanceClassNameReveal\(cls/.test(teacherHeaderJs) &&
  /select\.selectedOptions\?\.\[0\]\?\.textContent/.test(teacherHeaderJs) &&
  /addEventListener\('pointerdown',reveal\)/.test(teacherHeaderJs) &&
  /addEventListener\('change',reveal\)/.test(teacherHeaderJs) &&
  /setAttribute\('aria-live','polite'\)/.test(teacherHeaderJs) &&
  /nt-class-name-revealed/.test(teacherFinalCss) &&
  /html:not\(\.nataiji-professor-mode\)/.test(teacherFinalCss));
assert('teacher timetable description localized with other More labels',
  /الجدول الرسمي وتخصيص حصص القسم • طباعة PDF/.test(interfaceLanguage) &&
  /Emploi du temps officiel et personnalisation des séances • Impression PDF/.test(interfaceLanguage) &&
  /حفظ النتائج السابقة وتنزيلها دون تغييرها/.test(interfaceLanguage) &&
  /حماية حسابك وإنهاء الجلسات الأخرى/.test(interfaceLanguage) &&
  /const PROTECTED=/.test(interfaceLanguage));
assert('More page assets are loaded', /more-page-v1\.css\?v=4/.test(index) && /more-page-v1\.js\?v=10/.test(index));
assert('legacy danger reorder yields to grouped More page', /grid\.classList\.contains\('nataiji-more-grid'\)/.test(read('public/app-power-v1.js')));
assert('account danger actions stay in account group', /termsPolicyBtn','logoutBtn','deleteAccountBtn'/.test(morePageJs));
assert('account management is the last More page section', /key:'academic'[\s\S]*key:'collaboration'[\s\S]*key:'account'/.test(morePageJs));
assert('language card keeps a single globe icon', /card\.id==='langSwitch'/.test(morePageJs) && /icon\.dataset\.feather='globe'/.test(morePageJs));
assert('More page leaves room above bottom navigation', /padding-bottom:calc\(140px \+ env\(safe-area-inset-bottom,0px\)\)/.test(morePageCss));
assert('dashboard shows provisional average before completion', /partialAvgs=state\.pupils\.map/.test(appJs) && /مؤقت حسب الدرجات المدخلة/.test(appJs));
assert('dashboard below-ten count uses entered marks provisionally', /needsEl\.textContent=finalAvgs\.length\?finalAvgs\.filter\(x=>x<10\)\.length:'—'/.test(appJs));
const appPowerJs = read('public/app-power-v1.js');
assert('More page exposes app share action', /id='shareAppBtn'/.test(appPowerJs) && /navigator\.share/.test(appPowerJs));
assert('install action hides after app installation', /isAppInstalled/.test(appPowerJs) && /appinstalled/.test(appPowerJs));
assert('share/install cards do not rewrite after feather rendering', /dataset\.uiLang===uiLang/.test(appPowerJs) && !/b\.innerHTML!==html/.test(appPowerJs));
assert('install and share precede support', /installAppBtn','shareAppBtn','supportBtn'/.test(morePageJs));
assert('Super Admin card overrides generic More row styling', /menu-card\.owner-card\.more-row-card/.test(morePageCss) && /background:linear-gradient\(120deg,#071f38/.test(morePageCss));
assert('subject save requires explicit maximum score', /الدرجة القصوى/.test(bilingualEditor) && /bi-field-invalid/.test(bilingualEditor) && /data-sm/.test(bilingualEditor));
assert('focused invalid subject fields remain red', /input\.bi-field-invalid:focus/.test(bilingualEditor));
assert('subject validation summarizes all missing fields', /أكمل الحقول المطلوبة/.test(bilingualEditor) && /الاسم بالعربية/.test(bilingualEditor) && /الاسم بالفرنسية/.test(bilingualEditor) && /الدرجة القصوى/.test(bilingualEditor));
assert('all report print actions are primary green', /#printResult,[\s\S]*\.report-print\{[\s\S]*color:#fff!important[\s\S]*background:linear-gradient\(135deg,#078b70,#086f61\)!important/.test(read('public/nataiji-premium-v2.css')));
const reportEnhancements = read('public/report-enhancements.js');
const printDocuments = read('public/print-documents.js');
assert('zero-result pupil cannot print individual report', /zeroResultPupil/.test(appJs) && /type==='student'/.test(appJs) && /مجموعه ومعدله صفر/.test(appJs));
assert('zero-result pupils are excluded from batch reports', /allOptions=\[\.\.\.s\.options\]/.test(reportEnhancements) && /sum===0&&Number\(c\?\.avg\)===0/.test(reportEnhancements));
assert('zero-result pupils stay in class result list as absent', /absent=Number\(c\?\.sum\)===0&&Number\(c\?\.avg\)===0/.test(printDocuments) && /absent\?'غائب'/.test(printDocuments));
assert('install card has no legacy text glyph', !/[⬇↓↔]/u.test(read('public/app-power-v1.js')));
const appPower = read('public/app-power-v1.js');
assert('More menu ordering avoids mutation loop', /del&&del!==grid\.lastElementChild/.test(appPower) && /logout&&logout\.nextElementSibling!==del/.test(appPower));
assert('dynamic sharing cards use canonical icons', /data-feather=\"share-2\"/.test(read('public/auth-access-v2.js')) && /data-feather=\"link\"/.test(read('public/auth-access-v2.js')));
assert('grade enhancer scoped to real grade inputs', /input\.mark\[data-i\]\[data-j\],input\.mobile-mark\[data-i\]\[data-j\]/.test(read('public/final-grade-entry.js')));
assert('absence button exposes explicit selected state', /aria-pressed/.test(read('public/final-grade-entry.js')) && /aria-pressed/.test(read('public/grade-mobile-ui-v1.js')));
const gradeMobileUi = read('public/grade-mobile-ui-v1.js');
assert('grade entry renders current subject icon host', /grade-current-subject-icon/.test(gradeMobileUi));
assert('grade entry keeps inactive absence control visually neutral until selected', /border:1px solid #d8e1e8/.test(gradeMobileUi) && /background:#fff!important;color:#667784/.test(gradeMobileUi) && /absent-btn::before/.test(gradeMobileUi) && /is-absent \.absent-btn\{background:#f2b51d/.test(gradeMobileUi));
assert('grade entry compacts filters and rows', /padding:11px!important;border-radius:15px/.test(gradeMobileUi) && /height:58px!important;min-height:58px!important;max-height:58px/.test(gradeMobileUi));
assert('bulk grade save persists validated values', /normalizedMarks/.test(server));
assert('manual grade save flushes autosave queue', /await markCellSaveTail\.catch/.test(appJs) && /pendingGradeSaves\.get\(key\)/.test(appJs));
assert('manual grade save does not bulk-overwrite marks', !/\$\('#saveGrades'\)[\s\S]{0,2200}api\('\/api\/marks'/.test(appJs));
const professorV2Css = read('public/professor-v2.css');
const professorCatalogSrc = read('src/professor-academic-catalog.js');
assert('official Mauritanian professor catalog is wired', /MR-SECONDARY-OFFICIAL-2026-V4/.test(professorCatalogSrc) && /code:'7AS'/.test(professorCatalogSrc) && /technology_informatics/.test(professorCatalogSrc) && /branch\('A',29/.test(professorCatalogSrc) && /branch\('C',30/.test(professorCatalogSrc));
assert('collective professor list uses official subject abbreviations', /name\.abbr\|\|String\(s\.subjectKey/.test(professorV2) && /<b dir="ltr">\$\{esc\(abbr\)\}<\/b>/.test(professorV2));
assert('collective subject headers use vertical Arabic labels', /professorCollectiveSubjectArabic/.test(professorV2) && /subject-vertical/.test(professorV2) && /writing-mode:vertical-rl/.test(professorV2));
assert('collective rank and appreciation headers are vertical and wider', /class="rank-head edge-vertical-head"/.test(professorV2) && /class="appreciation-head edge-vertical-head"/.test(professorV2) && /edge-vertical-label/.test(professorV2) && /appreciation-cell/.test(professorV2) && /width:11\.5%/.test(professorV2));
assert('collective appreciation cells wrap safely', /appreciation-cell\{padding-inline:\.7mm;white-space:normal;overflow-wrap:anywhere/.test(professorV2));
assert('collective vertical Arabic subject labels are enlarged', /subject-vertical\{height:30mm[^}]*font-size:9\.2pt/.test(professorV2));
assert('collective list is ranked and readable on Android print', /function professorClassListLandscape\(\)\{return false\}/.test(professorV2) && /orderedStudents=/.test(professorV2) && /collective-class-table/.test(professorV2));
assert('collective list omits class average footer', !/class=\"summary\"><div class=\"dual-summary\"/.test(professorV2.slice(professorV2.indexOf('function printClassList'),professorV2.indexOf('function professorReportSwitcher'))));
assert('collective metadata is arranged in bilingual rows', /collective-meta-row ar/.test(professorV2) && /collective-meta-row fr/.test(professorV2) && /مجموع المعاملات:/.test(professorV2));
assert('collective signatures are enlarged', /class-list-doc \.official-signatures b\{font-size:11pt/.test(professorV2) && /official-date-line span\{font-size:9\.3pt/.test(professorV2));
assert('collective PDF uses numeric ranks and no stamp box', /class-list-students-few/.test(professorV2) && /studentCount:data\.students\?\.length\|\|0/.test(professorV2) && !/الختم \/ Cachet/.test(professorV2) && /التوقيع \/ Signature/.test(professorV2));
assert('collective professor results include every official curriculum subject', /const officialSubjects=orderedSubjects\.map/.test(server) && /assigned:false,marks:\{\}/.test(server) && /officialCoefficientTotal=subjects\.reduce/.test(server) && /Math\.abs\(officialCoefficientTotal-expectedCoefficientTotal\)/.test(server));
assert('linked professor marks use canonical shared class metadata', /canonicalLevelCode/.test(server) && /canonicalBranchCode/.test(server) && /mergeMarks=/.test(server));
assert('collective official results are not labelled provisional', /if\(data\?\.curriculumComplete&&data\?\.expectedCoefficientTotal\)return String\(data\.expectedCoefficientTotal\)/.test(professorV2) && /officialReady=general!=null&&curriculumComplete/.test(server));
assert('professor grades use dedicated verified batch endpoint', professorV2.includes("encodeURIComponent(first.assignmentId)+'/grades'") && /r\.verified!==true/.test(professorV2) && /professor_grade_verification_failed/.test(server));
assert('structural professor save requires successful draft synchronization', /if\(!await flushGradeAutosave\(\)\)/.test(professorV2));
assert('professor recovery snapshots retain 200 versions', /ORDER BY id DESC LIMIT 200/.test(server));
assert('professor grades have append-only server history', /nataiji_professor_grade_history/.test(server) && /appendProfessorGradeHistory/.test(server));
assert('structural professor saves preserve surviving grades', /function preserveProfessorMarks\(/.test(server) && /preserveProfessorMarks\(before,incoming\)/.test(server));
assert('opening professor profile never rewrites stored grades', /profile=cleanProfessorProfile\(profile\);\s*res\.json\(\{ok:true,profile,classLinks\}\)/.test(server) && !/profile=cleanProfessorProfile\(profile\);await saveProfessorProfile\(req\.user\.id,profile,\{syncShared:false\}\)/.test(server));
assert('professor draft batches are locked, compared and verified', /async function forceProfessorGradeSave\(\)/.test(professorV2) && /professor_grade_conflict/.test(server) && /FOR UPDATE/.test(server) && /JSON.stringify\(draftPair\(record\)\)/.test(professorV2));
assert('manual professor save commits every visible grade input before request', /const commitVisibleGradeInputs=\(\)=>/.test(professorV2) && /if\(!commitVisibleGradeInputs\(\)\)return;gradeEditRevision\+\+/.test(professorV2));
assert('professor absence is independent and counts as zero', /data-absent-kind="test"/.test(professorV2) && /data-absent-kind="exam"/.test(professorV2) && /if\(professorIsAbsent\(v\)\)return 0/.test(professorV2) && /if\(professorResultAbsent\(v\)\)return 0/.test(server));
assert('professor grade entry uses class and subject selectors', /id="pv2GradeClassSelect"/.test(professorV2) && /id="pv2GradeSubjectSelect"/.test(professorV2) && /const next=assignmentsForClass\(value\)\[0\]/.test(professorV2));
assert('professor grade selectors include quick add actions', /value="__add_class__"/.test(professorV2) && /value="__add_subject__"/.test(professorV2) && /openAssignment\('','new'\)/.test(professorV2) && /openAssignment\(a\.classId,'existing'\)/.test(professorV2));
assert('professor quick add returns to new subject grade entry', /gradeMatch=.*\^grade:/.test(professorV2) && /openGrades\(newAssignment\.id,Number\(gradeMatch\[1\]\)\)/.test(professorV2));
assert('shared professor classes are explicitly labelled in selector', /مشترك · /.test(professorV2) && /Partagée · /.test(professorV2));
assert('professor full absence displays absent while calculation stays zero', /function professorTermFullyAbsent/.test(professorV2) && /professorTermFullyAbsent\(m,term\)\?tr\('غائب','Absent'\)/.test(professorV2) && /if\(professorIsAbsent\(v\)\)return 0/.test(professorV2));
assert('fully absent students stay only in collective list', /function professorStudentFullyAbsent/.test(professorV2) && /allRows\.filter\(row=>!professorStudentFullyAbsent\(row\)\)/.test(professorV2) && /const orderedStudents=\[\.\.\.\(data\.students\|\|\[\]\)\]/.test(professorV2));
assert('final-term bulletins retain absent pupils while ordinary term bulletins preserve the absence filter',
 /if\(!\(data\.annual\?\?data\.term===3\)&&professorStudentFullyAbsent\(row\)\)/.test(professorV2) &&
 /rows=\(data\.annual\?\?data\.term===3\)\?allRows:allRows\.filter/.test(professorV2) &&
 /غائب في الفصل الثالث/.test(professorV2));
assert('professor compact grade table is scoped to professor workspace', /prof-grade-compact-table/.test(professorV2) && /\.nataiji-professor-mode \.prof-grade-reference \.prof-grade-compact-table/.test(professorV2Css));
assert('professor compact grade entry keeps verified save path', /forceProfessorGradeSave\(\)/.test(professorV2) && /professor_grade_verification_failed/.test(professorV2));
assert('professor assignment dialog separates existing and new class flows', /data-assignment-mode="existing"/.test(professorV2) && /data-assignment-mode="new"/.test(professorV2) && /id="pv2ExistingClassLabel"/.test(professorV2) && /id="pv2NewClassLabel"/.test(professorV2));
assert('official professor coefficient field is hidden unless manual', /id="pv2CoefficientLabel" style="display:none"/.test(professorV2) && /coefLabel\.style\.display=manual\?'grid':'none'/.test(professorV2));
assert('grade class picker identifies each class management mode without a repeated banner', /function gradeClassOption/.test(professorV2) && /modeLabel\(classManagementMode\(cls\)\)/.test(professorV2) && !/prof-grade-shared-note/.test(professorV2));
assert('official professor coefficient stays automatic and manual coefficient is custom-only', /if\(spec\?\.official\)\{coef\.value=spec\.coefficient;coef\.readOnly=true/.test(professorV2) && /const .*manual=subjectSel\.value==='__other__'\|\|\(subjectSel\.value&&!spec\?\.official\)/.test(professorV2) && /coefLabel\.style\.display=manual\?'grid':'none'/.test(professorV2));
assert('professor grade cards are compact with grade entry as primary action', /prof-compact-subject-card/.test(professorV2) && /primary-card-action/.test(professorV2) && /Professor workflow simplification v47/.test(professorV2Css));
assert('professor reports remove duplicate collective entry and term icons', /report-mode-cards/.test(professorV2) && !/prof-collective-entry prof-collective-entry-premium/.test(professorV2.slice(professorV2.indexOf('function renderReportsHub'),professorV2.indexOf('async function renderResults'))) && !/data-own-report-term="\$\{t\}"[^>]*><span/.test(professorV2));
assert('collective PDF uses compact values and compact absence labels', /function compactResultText/.test(professorV2) && /class="collective-absent"/.test(professorV2) && /td class="subject-value"/.test(professorV2));

assert('professor absence stays labelled in documents', /if\(professorIsAbsent\(v\)\)return professorAbsentLabel\(student\)/.test(professorV2) && /professorReportTermAverage/.test(professorV2));
assert('professor own lists refresh from server before display', /async function openMySubjectsList[\s\S]{0,240}await refreshProfile\(\)/.test(professorV2) && /async function openSubjectList[\s\S]{0,240}await refreshProfile\(\)/.test(professorV2));
assert('professor PDF avoids visible about blank window', !/window\.open\('',\s*'_blank'\)/.test(professorV2) && /document\.createElement\('iframe'\)/.test(professorV2) && /contentWindow\?\.print/.test(professorV2));
assert('professor official bulletin prints one student per A4 page', /official-student-bulletin-doc/.test(professorV2) && /singlePages:true/.test(professorV2) && /class=\"student-page\"/.test(professorV2) && /Observations du professeur/.test(professorV2));
assert('official bulletin enlarges header and student identity', /official-student-bulletin-doc \.official-head\{[^}]*font-size:10\.8pt/.test(professorV2) && /official-student-bulletin-doc \.student-name\{[^}]*font-size:12\.2pt/.test(professorV2));
assert('student bulletin rebalances columns for readability', /test-head/.test(professorV2) && /test-cell/.test(professorV2) && /obs-head,.official-student-bulletin-doc \.secondary-bulletin-table \.observation-cell\{width:25%\}/.test(professorV2) && /discipline-head\{width:28%\}/.test(professorV2));
assert('student bulletin text is enlarged throughout', /secondary-bulletin-table\{font-size:9\.5pt/.test(professorV2) && /td:not\(\.name\):not\(\.observation-cell\)\{font-size:10\.1pt/.test(professorV2) && /observation-cell \.dual-ar\{display:block;font-size:9\.3pt/.test(professorV2));
assert('student bulletin decision and signatures are easy to read', /official-bulletin-summary b\{display:block;font-size:9\.2pt/.test(professorV2) && /official-bulletin-summary strong\{display:block;font-size:12\.2pt/.test(professorV2) && /official-student-bulletin-doc \.official-signatures b\{font-size:9\.5pt/.test(professorV2));
assert('bulletin summary has more vertical space', /official-bulletin-summary>div\{min-height:14mm/.test(professorV2));
assert('Arabic official header is balanced against French', /official-student-bulletin-doc \.official-ar\{font-size:11\.7pt/.test(professorV2) && /class-list-doc \.official-ar\{font-size:11\.5pt/.test(professorV2));
assert('professor batch bulletin label says one student per A4', /كشوف التلاميذ الرسمية – طالب واحد لكل A4/.test(professorV2) && /Bulletins officiels – 1 élève par A4/.test(professorV2));
assert('professor v2 cache-busted asset is current', /professor-v2\.js\?v=100/.test(index));
assert('professor v2 stylesheet cache-busted asset is current', /professor-v2\.css\?v=57/.test(index));
const ownerStaff = read('public/owner-staff-v1.js');
assert('owner professor tools support official branches', /staffClassBranch/.test(ownerStaff) && /data-branch/.test(ownerStaff) && /subjectOptions\(catalog,level,branch\)/.test(ownerStaff));
assert('owner staff cache-busted asset is current', /owner-staff-v1\.js\?v=7/.test(index));
assert('secure cookie enabled', /httpOnly:true/.test(server) && /sameSite:'lax'/.test(server));
assert('origin protection enabled', /cross_site_request_blocked/.test(server));
assert('CSP enabled', /Content-Security-Policy/.test(server));
assert('HSTS enabled', /Strict-Transport-Security/.test(server));
assert('password hashing is scrypt', /scryptSync/.test(server));
assert('account password change exists', /\/api\/account\/password/.test(server));
assert('account deletion exists', /app\.delete\('\/api\/account'/.test(server));
assert('health endpoint exists', /app\.get\('\/health'/.test(server));
assert('durable storage health reporting', /storage/.test(server) && /databaseOk/.test(server));
assert('professor shared-class codes use 128-bit random values', /crypto\.randomBytes\(16\)\.toString\('hex'\)\.toUpperCase\(\)/.test(server) && /CL-\(\?:\[A-F0-9\]\{8\}\|\[A-F0-9\]\{32\}\)/.test(server));
assert('professor class joining is rate limited', /app\.post\('\/api\/professor\/classes\/join',classJoinRate,auth/.test(server) && /classJoinRate=rateLimit\('class-join',10,15\*60\*1000\)/.test(server));
assert('Capacitor package id', /appId:\s*'mr\.nataiji\.app'/.test(capacitor));
assert('Capacitor HTTPS production url', /https:\/\/nataiji\.onrender\.com/.test(capacitor));
assert('Android dependency present', Boolean(pkg.dependencies?.['@capacitor/android']));
assert('iOS dependency present', Boolean(pkg.dependencies?.['@capacitor/ios']));

const css = read('public/release-100-v1.css');
const premiumV2 = read('public/nataiji-premium-v2.css');
const subjectLocale = read('public/premium-subject-locale-v1.js');
const homeReference = read('public/nataiji-home-reference-v1.css');
assert('home CTA normal-flow guard', /welcome button[\s\S]*position:static!important/.test(css));
assert('subject wrapping guard', /subject-progress-name[\s\S]*word-break:normal!important/.test(css));
assert('mobile report controls guard', /report-tabs[\s\S]*grid-template-columns:repeat\(3/.test(css));
assert('safe-area bottom nav', /safe-area-inset-bottom/.test(css));
assert('premium v2 is screen-scoped and print-safe', /@media screen/.test(premiumV2) && /@media print/.test(premiumV2));
assert('premium v2 keeps official report content untouched', !/official-sheet[^\n]*display:none/.test(premiumV2));
assert('semantic subject icon set present', /islamic:/.test(subjectLocale) && /arabic:/.test(subjectLocale) && /math:/.test(subjectLocale) && /civic:/.test(subjectLocale) && /art:/.test(subjectLocale) && /french:/.test(subjectLocale) && /sport:/.test(subjectLocale));
assert('premium icon helper deduplicates direct icons', /direct\.slice\(1\)\.forEach/.test(read('public/nataiji-premium-v2.js')));
assert('home reference is screen-only and report-safe', /@media screen/.test(homeReference) && !/official-sheet|report-preview-stage|data-page=\"reports\"/.test(homeReference));
assert('home reference compacts progress list', /#subjectProgress>div/.test(homeReference) && /np-home-show-all/.test(homeReference));

console.log('\nNataiji final release audit');
for (const c of checks) console.log(`${c.ok?'PASS':'FAIL'}  ${c.name}${c.detail?' — '+c.detail:''}`);
if (failures.length){
  console.error(`\n${failures.length} release gate check(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${checks.length} release gate checks passed.`);

assert('unified registration supports local phone or email plus password',/name="identifier"/.test(authAccess)&&/phoneSignInEnabled:!!phone,phoneVerified:false/.test(read('src/server.js')));

assert('registration checks identifier syntax locally and offers safe existing-account sign-in', /authIdentifierCheck/.test(authAccess) && /data-auth2-id-feedback/.test(authAccess) && /data-auth2-existing-login/.test(authAccess));
