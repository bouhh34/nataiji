(()=>{
'use strict';

const q=(s,r=document)=>r.querySelector(s);
const qa=(s,r=document)=>[...r.querySelectorAll(s)];
const fr=()=>localStorage.getItem('nataiji-lang')==='fr';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const TERMS_DEFAULT=['الفصل الأول','الفصل الثاني','الفصل الثالث'];
const terms=()=>{const a=Array.isArray(state?.terms)?state.terms.filter(Boolean):[];return [a[0]||TERMS_DEFAULT[0],a[1]||TERMS_DEFAULT[1],a[2]||TERMS_DEFAULT[2]]};
const WEIGHTS=[1,2,3];
const fmt=n=>n===''||n==null||!Number.isFinite(Number(n))?'—':Number(n).toFixed(1);

function totalMax(){
  const sum=(state?.subjects||[]).reduce((a,s)=>{const n=Number(s?.[3]);return a+(Number.isFinite(n)&&n>0?n:20)},0);
  return sum>0?sum:200;
}
function termRows(term){return term===state?.term?(state?.marks||[]):(state?.marksByTerm?.[term]||[])}
function isAbsent(v){return /^(غائب|غائبة|absent|absente|a)$/i.test(String(v??'').trim())}
function female(i){const p=state?.pupils?.[i]||[],g=String(p?.[2]??p?.[6]??p?.gender??'').trim().toLowerCase();return /أنثى|انثى|female|féminin|feminin|fille/.test(g)}
function absenceLabel(i,frLabel=false){return female(i)?(frLabel?'Absente':'غائبة'):(frLabel?'Absent':'غائب')}
function termAbsent(i,term){
  const row=termRows(term)?.[i]||[],subjects=state?.subjects||[];
  if(!subjects.length)return false;
  const recorded=subjects.map((_,j)=>row[j]).filter(v=>v!==''&&v!=null);
  return recorded.length>0&&recorded.every(isAbsent);
}
function termAverage(i,term){
  const row=termRows(term)?.[i]||[],subjects=state?.subjects||[];
  if(!subjects.length||termAbsent(i,term))return null;
  /* Keep trimester averages consistent with the normal class/result calculation:
     entered marks contribute their value, blanks/absences contribute 0, and the
     result is normalized by the configured total maximum. Requiring every
     subject to be filled hid T1/T2 averages for pupils whose trimester already
     had a valid partial result in the ordinary class report. */
  const hasRecorded=subjects.some((_,j)=>{const v=row[j];return v!==''&&v!=null&&(isAbsent(v)||Number.isFinite(Number(v)))});
  if(!hasRecorded)return null;
  const sum=subjects.reduce((a,_,j)=>{const v=row[j];return a+(v===''||v==null||isAbsent(v)||!Number.isFinite(Number(v))?0:Number(v))},0);
  return sum*20/totalMax();
}
function annualAverage(i){
  const ts=terms();
  /* Final annual average required for the 3rd-trimester report:
     (T1×1 + T2×2 + T3×3) / 6.
     A missing or absent trimester contributes 0, matching the established
     school-report behaviour and keeping the annual average/rank visible. */
  const avgs=ts.map(t=>{
    if(termAbsent(i,t))return 0;
    const v=termAverage(i,t);
    return v==null?0:v;
  });
  return (avgs[0]+2*avgs[1]+3*avgs[2])/6;
}
function ranksFromValues(vals){
  return vals.map(v=>v==null?null:1+vals.filter(x=>x!=null&&x>v).length);
}
function annualRanks(){
  /* Final-trimester rank is based only on the weighted annual average:
     (T1×1 + T2×2 + T3×3) / 6.
     A zero annual average follows the app's absence rule and receives no rank. */
  const vals=(state?.pupils||[]).map((_,i)=>{const v=annualAverage(i);return Number(v)>0?v:null});
  return ranksFromValues(vals);
}
function callNo(p,i){return String(p?.[5]??'').trim()||String(i+1)}
function currentStudentIndex(){return Math.max(0,q('#student')?.selectedIndex??0)}
function finalTerm(){const t=terms();return state?.term===t[2]||/الثالث|3e|3ème|3/i.test(String(state?.term||''))}
function rowByLabel(body,re){return [...body.rows].find(r=>re.test(String(r.cells?.[0]?.textContent||'').trim()))}
function makeRow(ar,frLabel,value){const tr=document.createElement('tr');tr.className='annual-summary-row nr-stat';tr.innerHTML=`<th dir="rtl" class="report-black-label report-summary-label">${esc(ar)}</th><td><strong dir="ltr">${esc(value)}</strong></td><th dir="ltr" class="report-black-label report-summary-label">${esc(frLabel)}</th>`;return tr}
function removeAnnualRows(body){qa('tr.annual-summary-row',body).forEach(r=>r.remove())}


/* The annual bulletin uses the subject grades already saved for each trimester.
   Convert configured per-subject maxima to /20 for display; never rewrite grades
   or silently manufacture a missing trimester score. */
function annualSubjectMax(j){
  const n=Number(state?.subjects?.[j]?.[3]);return Number.isFinite(n)&&n>0?n:20;
}
function annualSubjectMark(i,j,term){
  const raw=termRows(term)?.[i]?.[j];
  if(raw===''||raw==null||isAbsent(raw))return null;
  const value=Number(raw);
  return Number.isFinite(value)?value*20/annualSubjectMax(j):null;
}
function annualSubjectValue(i,j,term){
  const raw=termRows(term)?.[i]?.[j];
  if(isAbsent(raw))return absenceLabel(i);
  const n=annualSubjectMark(i,j,term);
  return n==null?'—':n.toFixed(2);
}
function annualSubjectResult(i,j){
  const ts=terms(),values=ts.map(t=>annualSubjectMark(i,j,t));
  if(values.some(v=>v==null))return '—';
  return ((values[0]+2*values[1]+3*values[2])/6).toFixed(2);
}
function applyAnnualSubjectColumns(root,i){
  if(!finalTerm()||!root)return;
  const table=q('table.sheet',root);if(!table)return;
  const body=q('tbody',table),head=q('thead',table),subjects=state?.subjects||[];
  if(!body||!head||!subjects.length)return;
  table.classList.add('annual-subject-matrix');
  head.innerHTML=`<tr><th dir="rtl">المادة</th><th>معدل الأول<small>T1 /20</small></th><th>معدل الثاني<small>T2 /20</small></th><th>معدل الثالث<small>T3 /20</small></th><th>المعدل السنوي<small>Moy. annuelle /20</small></th><th dir="ltr">Matière</th></tr>`;
  const ts=terms();
  subjects.forEach((subject,j)=>{
    const row=body.rows[j];if(!row)return;
    row.classList.add('annual-subject-line');
    row.innerHTML=`<td dir="rtl">${esc(subject?.[0]||'')}</td>${ts.map(t=>`<td class="annual-subject-mark" dir="ltr">${esc(annualSubjectValue(i,j,t))}</td>`).join('')}<td class="annual-subject-mark annual-subject-final" dir="ltr"><strong>${esc(annualSubjectResult(i,j))}</strong></td><td dir="ltr">${esc(subject?.[2]||subject?.[0]||'')}</td>`;
  });
  [...body.rows].slice(subjects.length).forEach(row=>{
    if(row.cells.length===3)row.cells[1].colSpan=4;
  });
}

function ensureSwipeWrapper(){
  const sheet=q('#officialSheet');if(!sheet||sheet.parentElement?.classList.contains('student-sheet-scroll'))return;
  const wrap=document.createElement('div');wrap.className='student-sheet-scroll';sheet.parentNode.insertBefore(wrap,sheet);wrap.appendChild(sheet);
}
function markBoldLabels(root=q('#officialSheet')){
  if(!root)return;
  qa('.sheet th',root).forEach(x=>x.classList.add('report-black-label'));
  qa('.info span',root).forEach(x=>x.classList.add('report-black-label'));
  qa('.sheet tbody tr',root).forEach(r=>{const label=String(r.cells?.[0]?.textContent||'').trim();if(/^(المجموع|المعدل|معدل الفصل|المعدل العام|الرتبة|Total|Moyenne|Rang)/i.test(label))r.cells?.[0]?.classList.add('report-black-label','report-summary-label')});
}

function patchFinalStudent(){
  const root=q('#officialSheet'),body=q('#sheet');if(!root||!body||!state?.pupils?.length)return;
  removeAnnualRows(body);
  const i=currentStudentIndex(),baseAvg=[...body.rows].find(r=>/^(المعدل(?: العام)?|Moyenne(?: générale)?|معدل الفصل الثالث|Moyenne du 3e trimestre)/i.test(String(r.cells?.[0]?.textContent||'').trim())),rankRow=rowByLabel(body,/^(الرتبة|Rang|الرتبة العامة|Rang général)$/i),totalRow=rowByLabel(body,/^(المجموع|Total)$/i);
  if(!finalTerm()){
    if(baseAvg)baseAvg.cells[0].textContent=fr()?'Moyenne':'المعدل';
    if(rankRow)rankRow.cells[0].textContent=fr()?'Rang':'الرتبة';
    markBoldLabels(root);return;
  }
  const ts=terms(),a1=termAverage(i,ts[0]),a2=termAverage(i,ts[1]),a3=termAverage(i,ts[2]),annual=annualAverage(i),rank=annualRanks()[i];
  const absent3=termAbsent(i,ts[2]);if(totalRow?.cells?.[1]&&absent3)totalRow.cells[1].innerHTML='<strong>—</strong>';if(baseAvg){if(baseAvg.cells[0])baseAvg.cells[0].textContent='معدل الفصل الثالث';if(baseAvg.cells[2])baseAvg.cells[2].textContent='Moyenne du 3e trimestre';baseAvg.cells[1].innerHTML=absent3?`<strong>${absenceLabel(i)} / ${absenceLabel(i,true)}</strong>`:`<strong dir="ltr">${fmt(a3)} / 20</strong>`}
  const anchor=rankRow||null;
  body.insertBefore(makeRow('معدل الفصل الثاني','Moyenne du 2e trimestre',`${fmt(a2)} / 20`),anchor);
  body.insertBefore(makeRow('معدل الفصل الأول','Moyenne du 1er trimestre',`${fmt(a1)} / 20`),anchor);
  const annualAbsent=annual==null||Number(annual)===0;
  body.insertBefore(makeRow('المعدل العام','Moyenne générale',annualAbsent?`${absenceLabel(i)} / ${absenceLabel(i,true)}`:`${fmt(annual)} / 20`),anchor);
  if(rankRow){rankRow.cells[0].textContent='الرتبة';rankRow.cells[2].textContent='Rang';rankRow.cells[1].innerHTML=`<strong>${rank==null?'—':rank+' / '+(state.pupils||[]).length}</strong>`;rankRow.cells[0].classList.add('report-black-label','report-summary-label');rankRow.cells[2].classList.add('report-black-label','report-summary-label')}
  const obsRow=rowByLabel(body,/^(الملاحظة|Observation)$/i);if(obsRow){const ok=annual!=null&&annual>=10;obsRow.cells[0].textContent='الملاحظة';obsRow.cells[2].textContent='Observation';obsRow.cells[1].innerHTML=annualAbsent?`<strong>${absenceLabel(i)} / ${absenceLabel(i,true)}</strong>`:`<strong>${ok?'ناجح / Admis':'راسب / Non admis'}</strong>`}
  applyAnnualSubjectColumns(root,i);
  markBoldLabels(root);
}

function fillFinalTable(table){
  if(!finalTerm()||!table||!state?.pupils?.length)return;
  const ts=terms(),subjects=state.subjects||[];
  const subjectMax=s=>{const n=Number(s?.[3]);return Number.isFinite(n)&&n>0?n:20};
  const annualRankValues=annualRanks();
  const ordered=(state.pupils||[]).map((p,i)=>({p,i,annual:annualAverage(i),rank:annualRankValues[i]})).sort((a,b)=>{
    /* Display order follows the annual rank. Unranked pupils stay after ranked
       pupils; ties keep the same rank and are ordered by name only. */
    if(a.rank==null&&b.rank==null)return String(a.p?.[1]||'').localeCompare(String(b.p?.[1]||''),'ar');
    if(a.rank==null)return 1;
    if(b.rank==null)return -1;
    if(a.rank!==b.rank)return a.rank-b.rank;
    return String(a.p?.[1]||'').localeCompare(String(b.p?.[1]||''),'ar');
  });
  table.className='nr-table nr-class-table nr-final-class';
  table.setAttribute('dir','rtl');
  table.innerHTML=`<thead><tr>
    <th class="final-rank"><span>الرتبة</span><small>Rang</small></th>
    <th class="final-name"><span>الاسم الكامل</span><small>Nom complet</small></th>
    ${subjects.map(s=>`<th class="final-sub"><div class="final-vertical"><span dir="rtl">${esc(s?.[0]||'')}</span>${s?.[2]?`<em dir="ltr">${esc(s[2])}</em>`:''}<small dir="ltr">/${subjectMax(s)}</small></div></th>`).join('')}
    <th class="final-avg"><div class="final-vertical"><span>معدل الثالث</span><small dir="ltr">T3 /20</small></div></th>
    <th class="final-avg"><div class="final-vertical"><span>معدل الثاني</span><small dir="ltr">T2 /20</small></div></th>
    <th class="final-avg"><div class="final-vertical"><span>معدل الأول</span><small dir="ltr">T1 /20</small></div></th>
    <th class="final-avg"><div class="final-vertical"><span>المعدل العام</span><small dir="ltr">Moy. /20</small></div></th>
    <th class="final-obs"><span>الملاحظة</span><small>Observation</small></th>
  </tr></thead><tbody>${ordered.map((o,pos)=>{
    const p=o.p,i=o.i,row=termRows(ts[2])?.[i]||[],absent3=termAbsent(i,ts[2]),absent2=termAbsent(i,ts[1]),absent1=termAbsent(i,ts[0]),a3=termAverage(i,ts[2]),a2=termAverage(i,ts[1]),a1=termAverage(i,ts[0]),annual=o.annual,annualAbsent=annual==null||Number(annual)===0,remark=annualAbsent?absenceLabel(i):(annual>=10?'ناجح':'راسب');
    return `<tr><td class="final-rank-cell"><b>${o.rank==null?'—':o.rank}</b></td><td class="final-name-cell"><span dir="rtl">${esc(p?.[1]||'')}</span>${p?.[4]?`<small dir="ltr">${esc(p[4])}</small>`:''}</td>${subjects.map((sub,j)=>`<td class="final-mark">${isAbsent(row[j])?esc(absenceLabel(i)):row[j]===''||row[j]==null?'':esc(row[j])}</td>`).join('')}<td class="final-num">${absent3?esc(absenceLabel(i)):fmt(a3)}</td><td class="final-num">${absent2?esc(absenceLabel(i)):fmt(a2)}</td><td class="final-num">${absent1?esc(absenceLabel(i)):fmt(a1)}</td><td class="final-num final-general"><b>${annualAbsent?esc(absenceLabel(i)):fmt(annual)}</b></td><td class="final-obs-cell"><span>${esc(remark)}</span><small>${annualAbsent?esc(absenceLabel(i,true)):(annual>=10?'Admis':'Non admis')}</small></td></tr>`
  }).join('')}</tbody>`;
}
function buildFinalClassTable(){
  if(!finalTerm())return;fillFinalTable(q('#paperResults'));
  const title=q('#classReportTitle');if(title)title.innerHTML='<span dir="ltr">Résultats du 3e trimestre</span> | <span dir="rtl">نتائج الفصل الثالث</span>';
  if(document.body.dataset.print==='portal'&&document.body.dataset.portalType==='class')fillFinalTable(q('#printPortal table'));
}

function patchBatchFinal(){
  if(!finalTerm())return;const ranks=annualRanks();
  qa('#printBatch .batch-sheet').forEach((root,i)=>{
    const body=q('.sheet tbody',root);if(!body||!state?.pupils?.[i])return;removeAnnualRows(body);
    const baseAvg=rowByLabel(body,/^(المعدل|Moyenne|Moyenne du 3e trimestre|معدل الفصل الثالث)$/i),rankRow=rowByLabel(body,/^(الرتبة|Rang|الرتبة العامة|Rang général)$/i);
    const ts=terms(),a1=termAverage(i,ts[0]),a2=termAverage(i,ts[1]),a3=termAverage(i,ts[2]),annual=annualAverage(i),absent3=termAbsent(i,ts[2]);
    if(baseAvg){baseAvg.cells[0].textContent=fr()?'Moyenne du 3e trimestre':'معدل الفصل الثالث';baseAvg.cells[1].innerHTML=absent3?`<strong>${absenceLabel(i)} / ${absenceLabel(i,true)}</strong>`:`<strong dir="ltr">${fmt(a3)} / 20</strong>`}
    body.insertBefore(makeRow('معدل الفصل الثاني','Moyenne du 2e trimestre',`${fmt(a2)} / 20`),rankRow||null);
    body.insertBefore(makeRow('معدل الفصل الأول','Moyenne du 1er trimestre',`${fmt(a1)} / 20`),rankRow||null);
    const annualAbsent=annual==null||Number(annual)===0;
    body.insertBefore(makeRow('المعدل العام','Moyenne générale',annualAbsent?`${absenceLabel(i)} / ${absenceLabel(i,true)}`:`${fmt(annual)} / 20`),rankRow||null);
    if(rankRow){rankRow.cells[0].textContent='الرتبة';if(rankRow.cells[2])rankRow.cells[2].textContent='Rang';rankRow.cells[1].innerHTML=`<strong>${ranks[i]==null?'—':ranks[i]+' / '+(state.pupils||[]).length}</strong>`}
    const obsRow=rowByLabel(body,/^(الملاحظة|Observation)$/i);if(obsRow){const ok=annual!=null&&annual>=10;if(obsRow.cells[0])obsRow.cells[0].textContent='الملاحظة';if(obsRow.cells[2])obsRow.cells[2].textContent='Observation';obsRow.cells[1].innerHTML=annualAbsent?`<strong>${absenceLabel(i)} / ${absenceLabel(i,true)}</strong>`:`<strong>${ok?'ناجح / Admis':'راسب / Non admis'}</strong>`}
    applyAnnualSubjectColumns(root,i);
    markBoldLabels(root);
  });
}

let timer,busy=false;
function patchAll(){if(busy)return;busy=true;try{ensureSwipeWrapper();patchFinalStudent();buildFinalClassTable();patchBatchFinal();markBoldLabels()}finally{busy=false}}
function schedule(ms=70){clearTimeout(timer);timer=setTimeout(patchAll,ms)}

const css=document.createElement('style');css.id='annual-results-v1-style';css.textContent=`
.student-sheet-scroll{width:100%;max-width:100%;overflow-x:auto;overflow-y:hidden;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y;padding:4px 0 10px;scrollbar-width:thin}
.report-black-label{color:#000!important;font-weight:900!important}.report-summary-label{font-size:1.04em!important}
#officialSheet .sheet th{color:#000!important;font-weight:900!important;background:#f5f5f5!important}#officialSheet .info{color:#000!important}#officialSheet .info b{color:#000!important;font-weight:900!important}
#officialSheet .annual-summary-row td{border-top:1.5px solid #111!important}
@media screen and (max-width:800px){.student-sheet-scroll #officialSheet{box-sizing:border-box!important;width:760px!important;min-width:760px!important;max-width:none!important;font-size:15px!important;margin:0!important;padding:24px!important}.student-sheet-scroll #officialSheet h1{font-size:28px!important;color:#000!important;font-weight:900!important}.student-sheet-scroll #officialSheet h3{font-size:18px!important;color:#000!important;font-weight:900!important}.student-sheet-scroll #officialSheet .sheet{font-size:15px!important}.student-sheet-scroll #officialSheet .sheet th,.student-sheet-scroll #officialSheet .sheet td{padding:8px 10px!important;height:38px!important}}
@media print{.student-sheet-scroll{display:contents!important;overflow:visible!important;padding:0!important}#officialSheet .sheet th,#officialSheet .report-black-label,.batch-sheet .report-black-label{color:#000!important;font-weight:900!important}#officialSheet .annual-summary-row td,.batch-sheet .annual-summary-row td{font-weight:800!important}body[data-print=portal][data-portal-type=class] #printPortal table th{color:#000!important;font-weight:900!important;background:#f2f2f2!important}}
`;
css.textContent+="\n@media print{\n body[data-print=portal][data-portal-type=class] #printPortal table{font-size:9.2pt!important;table-layout:fixed!important}\n body[data-print=portal][data-portal-type=class] #printPortal table th,\n body[data-print=portal][data-portal-type=class] #printPortal table td{padding:3px 2px!important;line-height:1.12!important}\n body[data-print=portal][data-portal-type=class] #printPortal .sub-head small,\n body[data-print=portal][data-portal-type=class] #printPortal .avg-head small{display:block!important;font-size:.82em!important;font-weight:800!important;direction:ltr!important}\n body[data-print=portal][data-portal-type=class] #printPortal .mark-only{font-size:9.5pt!important;font-weight:700!important}\n}\n#paperResults{table-layout:fixed!important}\n#paperResults th,#paperResults td{padding:5px 3px!important}\n#paperResults .sub-head span,#paperResults .avg-head span{display:block!important}\n";css.textContent+="\n#paperResults .sub-head small,#paperResults .avg-head small{display:block!important;font-size:.78em!important;font-weight:800!important;direction:ltr!important;margin-top:2px!important}\n#paperResults .mark-only{direction:ltr!important;font-weight:700!important}\n";css.textContent+="#paperResults.nr-final-class{width:100%!important;table-layout:fixed!important;border-collapse:collapse!important}\n#paperResults.nr-final-class th,#paperResults.nr-final-class td{border:1px solid #222!important;text-align:center!important;vertical-align:middle!important;padding:3px 2px!important}\n#paperResults.nr-final-class .final-rank{width:6%!important}.nr-final-class .final-name{width:18%!important}.nr-final-class .final-obs{width:8%!important}\n.nr-final-class .final-sub,.nr-final-class .final-avg{width:auto!important;height:118px!important;padding:0!important}\n.nr-final-class .final-vertical{height:114px!important;display:flex!important;flex-direction:column!important;justify-content:center!important;align-items:center!important;gap:3px!important;writing-mode:vertical-rl!important;transform:rotate(180deg)!important;white-space:nowrap!important}\n.nr-final-class .final-vertical span{font-weight:800!important}.nr-final-class .final-vertical em{font-style:normal!important;font-size:.72em!important;font-weight:700!important;opacity:.92!important}.nr-final-class .final-vertical small{font-size:.76em!important;font-weight:800!important}\n.nr-final-class .final-name span,.nr-final-class .final-name small,.nr-final-class .final-name-cell span,.nr-final-class .final-name-cell small,.nr-final-class .final-obs span,.nr-final-class .final-obs small,.nr-final-class .final-obs-cell span,.nr-final-class .final-obs-cell small{display:block!important}\n.nr-final-class .final-name-cell{text-align:right!important;font-weight:700!important}.nr-final-class .final-name-cell small{font-size:.74em!important;text-align:left!important;margin-top:2px!important}\n.nr-final-class .final-mark,.nr-final-class .final-num{direction:ltr!important;font-weight:700!important}.nr-final-class .final-general{font-weight:900!important}\n.nr-final-class .final-obs-cell small{font-size:.72em!important}\n@media print{#paperResults.nr-final-class{font-size:8.8pt!important}.nr-final-class .final-sub,.nr-final-class .final-avg{height:27mm!important}.nr-final-class .final-vertical{height:26mm!important}.nr-final-class td{height:7.5mm!important;font-size:8.8pt!important}.nr-final-class .final-name-cell{font-size:9.1pt!important}.nr-final-class .final-mark,.nr-final-class .final-num{font-size:9pt!important}}";
css.textContent+=`
/* Keep the official report's header, signatures and page geometry unchanged. */
#officialSheet .sheet.annual-subject-matrix{width:100%!important;table-layout:fixed!important;font-size:10px!important}
#officialSheet .annual-subject-matrix th,#officialSheet .annual-subject-matrix td{padding:5px 3px!important;text-align:center!important;vertical-align:middle!important;overflow-wrap:anywhere!important}
#officialSheet .annual-subject-matrix th:first-child,#officialSheet .annual-subject-matrix th:last-child{width:21%!important}
#officialSheet .annual-subject-matrix th small{display:block!important;font-size:.8em!important;font-weight:600!important;line-height:1.15!important}
#officialSheet .annual-subject-matrix .annual-subject-mark{white-space:nowrap!important;font-variant-numeric:tabular-nums!important}
#officialSheet .annual-subject-matrix .annual-subject-final{font-weight:900!important;background:#f1f1f1!important}
.batch-sheet .sheet.annual-subject-matrix{width:100%!important;table-layout:fixed!important;font-size:7.5pt!important}
.batch-sheet .annual-subject-matrix th,.batch-sheet .annual-subject-matrix td{padding:1mm .4mm!important;overflow-wrap:anywhere!important}
.batch-sheet .annual-subject-matrix th small{display:block!important;font-size:.7em!important}
@media screen and (max-width:800px){.student-sheet-scroll #officialSheet .annual-subject-matrix th,.student-sheet-scroll #officialSheet .annual-subject-matrix td{padding:5px 3px!important;height:auto!important;font-size:12px!important}}
@media print{
body[data-print=student] #officialSheet .sheet.annual-subject-matrix{font-size:8.5pt!important}
body[data-print=student] #officialSheet .sheet.annual-subject-matrix th,body[data-print=student] #officialSheet .sheet.annual-subject-matrix td{padding:1.1mm .5mm!important;height:auto!important}
body[data-print=batch] .batch-sheet .sheet.annual-subject-matrix th,body[data-print=batch] .batch-sheet .sheet.annual-subject-matrix td{padding:.5mm .3mm!important;height:auto!important}
}
`;
document.head.appendChild(css);

const previousAnnualRenderReports=typeof renderReports==='function'?renderReports:null;if(previousAnnualRenderReports){renderReports=function(){previousAnnualRenderReports();setTimeout(patchAll,0)}}
document.addEventListener('change',e=>{if(e.target.matches?.('#term,#student,#classTop'))schedule(80)},true);
document.addEventListener('click',e=>{if(e.target.closest?.('#showResult,[data-report],#printResult,.report-print'))schedule(60)},true);
window.addEventListener('beforeprint',()=>patchAll());
window.addEventListener('DOMContentLoaded',()=>schedule(900));
setTimeout(()=>schedule(0),0);setTimeout(()=>schedule(1200),1200);
window.nataijiApplyAnnualReports=patchAll;window.nataijiTermAverage=termAverage;window.nataijiAnnualAverage=annualAverage;window.nataijiAnnualRanks=annualRanks;window.nataijiAnnualSubjectValue=annualSubjectValue;window.nataijiAnnualSubjectResult=annualSubjectResult;
})();
