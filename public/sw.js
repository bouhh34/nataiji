const CACHE = "nataiji-shell-v240";
const ASSETS = [
  "/teacher-touchups-v1.css?v=1",
  "/teacher-account-sheet-v1.css?v=1",
  "/teacher-account-sheet-v1.js?v=2",
  "/teacher-three-finishing-touches-v1.css?v=2",
  "/school-year-modern-v1.css?v=1",
  "/native-report-print.js?v=8",
  "/koutoubi-resources.css?v=2",
  "/koutoubi-catalog.js?v=1",
  "/koutoubi-offline.js?v=1",
  "/koutoubi-resources.js?v=2",
  "/student-import-store.js?v=3",
  "/student-import.js?v=21",
  "/",
  "/privacy.html",
  "/delete-account.html",
  "/info-pages.css?v=1",
  "/terms.html",
  "/download.html",
  "/class-report-print-v2.js?v=3",
  "/1280px-National_Seal_of_Mauritania.svg.png",
  "/manifest.webmanifest?v=2",
  "/nataiji-brand-mark.png",
  "/style.css?v=4",
  "/auth.css?v=5",
  "/print-fixes.css?v=10",
  "/luxury-ui-v1.css?v=3",
  "/nataiji-design-system-v2.css?v=1",
  "/nataiji-visual-lab-v1.css?v=1",
  "/nataiji-refinement-v4.css?v=2",
  "/workflow-polish.css?v=2",
  "/release-100-v1.css?v=1",
  "/nataiji-final-visual-v1.css?v=2",
  "/nataiji-premium-v2.css?v=2",
  "/nataiji-home-reference-v1.css?v=4",
  "/more-page-v1.css?v=4",
  "/more-page-polish-v2.css?v=1",
  "/student-quick-import-v1.css?v=2",
  "/student-import-modal-v1.css?v=6",
  "/professor-v1.css?v=1",
  "/professor-v2.css?v=57",
  "/director-v1.css?v=12",
  "/family-engagement-v1.css?v=6",
  "/director-timetables-v1.css?v=1",
  "/accessibility.css?v=6",
  "/vendor/feather.min.js",
  "/luxury-ui-v1.js?v=6",
  "/offline-session-v1.js?v=3",
  "/school-grade-journal.js?v=2",
  "/app.js?v=59",
  "/app-stability-v1.js?v=7",
  "/teacher-timetable-v1.js?v=5",
  "/teacher-timetable-v1.css?v=4",
  "/structure-manager.js?v=24",
  "/onboarding-v1.js?v=8",
  "/professor-v1.js?v=1",
  "/official-seal-v1.js?v=1",
  "/grade-journal.js?v=4",
  "/professor-v2.js?v=117",
  "/director-outbox-v1.js?v=1",
  "/director-timetables-v1.js?v=2",
  "/director-v1.js?v=18",
  "/auth-access-v2.js?v=59",
  "/owner-staff-v1.js?v=7",
  "/family-engagement-v1.js?v=9",
  "/account-isolation.js?v=5",
  "/scoring-model-v2.js?v=8",
  "/annual-results-v1.js?v=25",
  "/final-grade-entry.js?v=12",
  "/bilingual-data-editor-v1.js?v=33",
  "/official-bilingual-v1.js?v=15",
  "/class-report-layout-v2.js?v=11",
  "/two-students-a4-v1.js?v=20",
  "/app-power-v1.js?v=19",
  "/student-mobile-cards-v1.js?v=3",
  "/pupil-roster-actions-v1.js?v=2",
  "/student-quick-import-v1.js?v=2",
  "/school-year-archive-v1.js?v=6",
  "/year-promotion-v1.js?v=2",
  "/grade-mobile-ui-v1.js?v=13",
  "/report-mobile-preview-v1.js?v=3",
  "/report-final-polish-v1.js?v=11",
  "/student-pdf-number-direction-v1.js?v=1",
  "/admin-ux-polish-v1.js?v=8",
  "/interface-language-fix.js?v=13",
  "/premium-subject-locale-v1.js?v=5",
  "/commercial-foundation-v1.js?v=4",
  "/workflow-polish.js?v=4",
  "/nataiji-premium-v2.js?v=5",
  "/nataiji-home-reference-v1.js?v=3",
  "/more-page-v1.js?v=10"
];
const shellPages = new Set(['/', '/index.html', '/privacy.html', '/delete-account.html', '/terms.html', '/download.html']);
const assetPaths = new Set(ASSETS.map(p=>new URL(p,location.origin).pathname));
self.addEventListener('install', event=>{
  // An incomplete release must not replace the working offline shell.
  // Activate a fully cached new release without waiting indefinitely for an
  // Android WebView left alive by the operating system. A running page is not
  // forcibly reloaded, preserving in-progress grades and offline drafts.
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys
    .filter(key=>key.startsWith('nataiji-shell-') && key!==CACHE)
    .map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', event=>{
  const request=event.request, url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==location.origin) return;
  if(url.pathname.startsWith('/api/')||url.pathname==='/health') return;
  const navigation=request.mode==='navigate' && shellPages.has(url.pathname);
  if(!navigation&&!assetPaths.has(url.pathname)&&!url.pathname.startsWith('/vendor/student-import/')) return;
  const cachePromise=caches.open(CACHE);
  const cachedPromise=cachePromise.then(cache=>cache.match(request));
  let networkPromise;
  function network(){
    return networkPromise ||= fetch(request).then(async response=>{
      const type=response.headers.get('Content-Type')||'';
      // Missing scripts must never be cached as the server's HTML fallback.
      if(response.ok&&response.type!=='opaque'&&
        (navigation||!type.includes('text/html'))){
        const cache=await cachePromise;
        await cache.put(request,response.clone()).catch(()=>{});
      }
      return response;
    });
  }
  const responsePromise=(async()=>{
    const cached=await cachedPromise;
    if(!navigation&&cached) return cached; // Exact release URL: zero network bytes.
    if(navigation&&cached){
      // Prefer current HTML when online; bounded fallback keeps offline startup fast.
      // Never clear user storage or force-reload a page containing unsaved work.
      let timer;
      try {
        return await Promise.race([
          network().then(r=>r.ok?r:cached).catch(()=>cached),
          new Promise(resolve=>{timer=setTimeout(()=>resolve(cached),1500)})
        ]);
      } finally {clearTimeout(timer)}
    }
    try {return await network()}
    catch {
      if(navigation&&['/','/index.html'].includes(url.pathname)){
        return await (await cachePromise).match('/')||Response.error();
      }
      return Response.error();
    }
  })();
  event.respondWith(responsePromise);
  event.waitUntil(responsePromise.then(()=>networkPromise).catch(()=>{}));
});
