import { createWorker, PSM } from 'tesseract.js';

const validBox = b => b && [b.x0,b.y0,b.x1,b.y1].every(Number.isFinite) && b.x1>b.x0 && b.y1>b.y0;
const union = (a,b) => ({x0:Math.min(a.x0,b.x0),y0:Math.min(a.y0,b.y0),x1:Math.max(a.x1,b.x1),y1:Math.max(a.y1,b.y1)});
const center = b => (b.y0+b.y1)/2;

// Group independently recognized text lines across table columns by vertical overlap.
// No Gemini output or inferred names are used.
export function collectRosterRows(blocks) {
  const lines = (blocks ?? []).flatMap(b => (b.paragraphs ?? []).flatMap(p => p.lines ?? []))
    .filter(l => validBox(l.bbox) && String(l.text ?? '').trim())
    .sort((a,b) => center(a.bbox)-center(b.bbox) || a.bbox.x0-b.bbox.x0);
  const groups = [];
  for (const line of lines) {
    const b = line.bbox;
    const candidates = groups.filter(g => {
      const a=g.bbox;
      const overlap=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0);
      return overlap >= 0.5*Math.min(a.y1-a.y0,b.y1-b.y0)
        && Math.abs(center(a)-center(b)) <= 0.5*Math.max(a.y1-a.y0,b.y1-b.y0);
    });
    if (candidates.length===1) {
      const g=candidates[0];
      g.bbox=union(g.bbox,b);
      g.lines.push(line);
    } else {
      groups.push({bbox:{...b},lines:[line],ambiguous:candidates.length>1});
      for(const g of candidates) g.ambiguous=true;
    }
  }
  return groups.sort((a,b)=>center(a.bbox)-center(b.bbox)||a.bbox.x0-b.bbox.x0).map(g=>{
    const fragments=g.lines.sort((a,b)=>a.bbox.x0-b.bbox.x0).map(l=>({bbox:l.bbox,text:String(l.text).trim(),confidence:Number.isFinite(l.confidence)?l.confidence:null}));
    const numbers=fragments.filter(f=>/^[0-9٠-٩۰-۹]{1,3}$/.test(f.text));
    const callNumber=numbers.length===1?Number(numbers[0].text.replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776))):null;
    const reasons=[];
    if(g.ambiguous) reasons.push('ambiguous_geometry');
    if(fragments.some(f=>f.confidence===null||f.confidence<70)) reasons.push('low_ocr_confidence');
    if(callNumber===null) reasons.push('unverified_call_number');
    if(!fragments.some(f=>/\p{L}/u.test(f.text))) reasons.push('no_readable_letters');
    const {x0,y0,x1,y1}=g.bbox;
    return {id:`row-${x0}-${y0}-${x1}-${y1}`,bbox:g.bbox,callNumber,fragments,uncertain:reasons.length>0,reasons};
  });
}

// Coordinates refer to the supplied image. OCR cannot certify blank or crossed-out
// rows, or rows missed entirely by OCR; callers must not treat this as proof of completeness.
export async function detectRosterRows(image,{workerFactory=createWorker,workerOptions={}}={}) {
  const worker=await workerFactory('ara+fra',1,workerOptions);
  try {
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
    const {data}=await worker.recognize(image,{}, {blocks:true,text:true});
    if(!Array.isArray(data?.blocks)) throw new Error('roster_row_geometry_unavailable');
    const rows=collectRosterRows(data.blocks);
    if(!rows.length) throw new Error('roster_rows_not_detected');
    const counts=new Map();
    for(const row of rows) if(row.callNumber!==null) counts.set(row.callNumber,(counts.get(row.callNumber)??0)+1);
    for(const row of rows) if(counts.get(row.callNumber)>1){row.uncertain=true;row.reasons.push('duplicate_call_number');}
    return {rows,coverageVerified:false,method:'tesseract-text-line-geometry'};
  } finally {
    await worker.terminate();
  }
}
