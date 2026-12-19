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
export async function detectRosterRows(image,{workerFactory=createWorker,workerOptions={},pixels,decodePixels=decodeRosterPixels}={}) {
  const pixelRows=detectPixelRows(pixels ?? await decodePixels(image));
  const worker=await workerFactory('ara+fra',1,workerOptions);
  try {
    await worker.setParameters({tessedit_pageseg_mode:PSM.SPARSE_TEXT});
    const {data}=await worker.recognize(image,{}, {blocks:true,text:true});
    if(!Array.isArray(data?.blocks)) throw new Error('roster_row_geometry_unavailable');
    const rows=mergePixelRows(pixelRows,collectRosterRows(data.blocks));
    if(!rows.length) throw new Error('roster_rows_not_detected');
    const counts=new Map();
    for(const row of rows) if(row.callNumber!==null) counts.set(row.callNumber,(counts.get(row.callNumber)??0)+1);
    for(const row of rows) if(counts.get(row.callNumber)>1){row.uncertain=true;row.reasons.push('duplicate_call_number');}
    return {rows,coverageVerified:false,method:'pixel-and-tesseract-row-geometry'};
  } finally {
    await worker.terminate();
  }
}

 // Independent raster analysis. Accepts decoded RGBA or grayscale pixels in source coordinates.
export function detectPixelRows({width:w,height:h,data}) {
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<16||h<16||w*h>25000000||!data||![w*h,w*h*4].includes(data.length)) throw new Error('invalid_roster_raster');
  const stride=data.length===w*h?1:4;
  const ink=new Uint8Array(w*h), columns=new Uint32Array(w), horizontal=new Uint32Array(h);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=y*w+x,j=i*stride;
    const dark=stride===1?data[j]<150:data[j+3]>127&&(data[j]*.299+data[j+1]*.587+data[j+2]*.114)<150;
    if(dark){ink[i]=1;columns[x]++;horizontal[y]++;}
  }
  const bands=(values,predicate)=>{
    const out=[];let start=-1;
    for(let i=0;i<=values.length;i++){
      if(i<values.length&&predicate(values[i])){if(start<0)start=i;}
      else if(start>=0){out.push([start,i]);start=-1;}
    }
    return out;
  };
  const rules=bands(horizontal,n=>n>=w*.55);
  const vertical=bands(columns,n=>n>=h*.55);
  const excluded=new Uint8Array(w);
  for(const [a,b] of vertical) for(let x=a;x<b;x++) excluded[x]=1;
  const projection=new Uint32Array(h);
  for(let y=0;y<h;y++) if(horizontal[y]<w*.55) for(let x=0;x<w;x++) if(!excluded[x]) projection[y]+=ink[y*w+x];
  const rows=[];
  const add=(y0,y1,source)=>{
    if(y1-y0<3)return;
    let count=0;for(let y=y0;y<y1;y++)count+=projection[y];
    rows.push({bbox:{x0:0,y0,x1:w,y1},source,inkPixels:count});
  };
  if(rules.length>=3){
    for(let i=1;i<rules.length;i++)add(rules[i-1][1],rules[i][0],'table_rules');
  }
  // Also retain content outside ruled intervals; merge nearby text bands conservatively.
  const textBands=bands(projection,n=>n>=Math.max(2,Math.ceil(w*.003)));
  const merged=[];
  for(const b of textBands){
    const last=merged[merged.length-1];
    if(last&&b[0]-last[1]<=Math.max(2,Math.round(h*.001)))last[1]=b[1];else merged.push([...b]);
  }
  for(const [a,b] of merged)if(!rows.some(r=>a<r.bbox.y1&&b>r.bbox.y0))add(a,b,'ink_projection');
  return rows.sort((a,b)=>a.bbox.y0-b.bbox.y0);
}

export function mergePixelRows(pixelRows,ocrRows){
  const used=new Set();
  const rows=pixelRows.map(p=>{
    const matches=ocrRows.filter(r=>center(r.bbox)>=p.bbox.y0&&center(r.bbox)<p.bbox.y1);
    matches.forEach(r=>used.add(r));
    const reasons=[...new Set(matches.flatMap(r=>r.reasons))];
    if(matches.length===0)reasons.push(p.inkPixels?'unreadable_pixel_row':'possibly_blank_table_row');
    if(matches.length>1)reasons.push('multiple_ocr_lines_in_pixel_row');
    const bbox=p.bbox;
    return {id:`row-${bbox.x0}-${bbox.y0}-${bbox.x1}-${bbox.y1}`,bbox,source:p.source,inkPixels:p.inkPixels,fragments:matches.flatMap(r=>r.fragments),callNumber:matches.length===1?matches[0].callNumber:null,uncertain:reasons.length>0,reasons};
  });
  for(const r of ocrRows)if(!used.has(r))rows.push({...r,uncertain:true,reasons:[...r.reasons,'no_pixel_row_match']});
  return rows.sort((a,b)=>center(a.bbox)-center(b.bbox));
}

// Decode source pixels in Node or the browser without rescaling.
export async function decodeRosterPixels(image){
  if(image?.data&&image?.width&&image?.height)return image;
  if(typeof process!=='undefined'&&process.versions?.node){
    let canvasModule;
    try { canvasModule=await import('@napi-rs/canvas'); }
    catch(cause){throw new Error('roster_pixel_decoder_unavailable',{cause});}
    let bytes;
    if(typeof image==='string'){
      const match=/^data:image\/(?:jpeg|png);base64,([A-Za-z0-9+/=\s]+)$/i.exec(image);
      if(!match)throw new Error('invalid_roster_image_data_url');
      bytes=Buffer.from(match[1],'base64');
    }else if(image instanceof Uint8Array)bytes=Buffer.from(image);
    else if(image instanceof ArrayBuffer)bytes=Buffer.from(image);
    else if(typeof Blob!=='undefined'&&image instanceof Blob)bytes=Buffer.from(await image.arrayBuffer());
    else throw new Error('invalid_roster_image_input');
    if(bytes.length>25*1024*1024)throw new Error('roster_image_too_large');
    let width,height;
    if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString('ascii',12,16)==='IHDR'){
      width=bytes.readUInt32BE(16);height=bytes.readUInt32BE(20);
    }else if(bytes[0]===255&&bytes[1]===216){
      let i=2;
      while(i+4<=bytes.length){
        if(bytes[i++]!==255)break;
        while(bytes[i]===255)i++;
        const marker=bytes[i++];
        if(marker===217||marker===218)break;
        if(marker===1||(marker>=208&&marker<=215))continue;
        if(i+2>bytes.length)break;
        const length=bytes.readUInt16BE(i);
        if(length<2||i+length>bytes.length)break;
        if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=8){
          height=bytes.readUInt16BE(i+3);width=bytes.readUInt16BE(i+5);break;
        }
        i+=length;
      }
    }
    if(!width||!height)throw new Error('invalid_roster_image_dimensions');
    if(width*height>25000000)throw new Error('roster_raster_too_large');
    const decoded=await canvasModule.loadImage(bytes);
    if(decoded.width!==width||decoded.height!==height)throw new Error('roster_image_coordinate_mismatch');
    const canvas=canvasModule.createCanvas(width,height);
    const ctx=canvas.getContext('2d');
    ctx.drawImage(decoded,0,0);
    return ctx.getImageData(0,0,width,height);
  }
  if(typeof createImageBitmap!=='function'||typeof OffscreenCanvas!=='function')throw new Error('roster_pixel_decoder_unavailable');
  const blob=image instanceof Blob?image:await (await fetch(image)).blob();
  const bitmap=await createImageBitmap(blob);
  try{
    if(bitmap.width*bitmap.height>25000000)throw new Error('roster_raster_too_large');
    const canvas=new OffscreenCanvas(bitmap.width,bitmap.height);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    return ctx.getImageData(0,0,bitmap.width,bitmap.height);
  }finally{bitmap.close();}
}
