import {applyRosterChanges,removeAndRenumberProfessorPupil,retainLegacyRoster,requireExplicitRosterRemoval} from './professor-roster-integrity.js';
import {parsePupilGuardian,backupPupil,savePupilGuardian} from './pupil-guardian.js';
import {preserveArchivedAssignments,snapshotDepartingResults} from './professor-collaboration.js';
import {initFamilySchema,mountFamilyRoutes} from './family-engagement.js';
import {initDirectorSchema,mountDirectorRoutes} from './director-workspace.js';
import {initDirectorTimetableSchema,mountDirectorTimetableRoutes} from './director-timetables.js';
import {visionProvider,recognizeStudentDocument} from './student-document-vision.js';
import {importedPupilRows} from './student-roster-import.js';
import {nextFreeCall,repairCalls,planPupilCopy,removedProfessorPupilKey,removedSchoolPupilKey,recordRemovedPupil,removedPupilKeys} from './pupil-roster-tools.js';
import {academicYearNext,normalizeAcademicYear,planNextYearRoster} from './year-promotion-tools.js';
import express from 'express';
import {staticDelivery} from './static-delivery.js';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from 'redis';
import pg from 'pg';
import {ownedSchoolIdsForDeletion} from './account-ownership.js';
import {postgresConnectionString, postgresSslOptions} from './postgres-ssl.js';
import {professorCatalog, inferProfessorLevelCode, normalizeProfessorBranchCode, normalizeProfessorSubjectKey, officialProfessorCoefficient, professorSubjectFor, expectedProfessorCoefficientTotal} from './professor-academic-catalog.js';

const {Pool}=pg;
const app=express();
const __dirname=path.dirname(fileURLToPath(import.meta.url));
app.disable('x-powered-by');
app.set('trust proxy',1);
app.use((req,res,next)=>req.path==='/api/student-document/recognize'?next():express.json({limit:req.path==='/api/family/certificate-links'?'3mb':'1mb'})(req,res,next));
app.use('/api',(req,res,next)=>{res.setHeader('Cache-Control','no-store, no-cache, must-revalidate, proxy-revalidate');res.setHeader('Pragma','no-cache');res.setHeader('Expires','0');next()});
app.use('/api',(req,res,next)=>{if(['GET','HEAD','OPTIONS'].includes(req.method))return next();const origin=req.get('origin');if(origin){try{const o=new URL(origin),h=req.get('host');if(o.host!==h)return res.status(403).json({error:'cross_site_request_blocked'})}catch{return res.status(403).json({error:'cross_site_request_blocked'})}}next()});
app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('X-DNS-Prefetch-Control','off');res.setHeader('X-Permitted-Cross-Domain-Policies','none');res.setHeader('Referrer-Policy','same-origin');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; manifest-src 'self'");if(process.env.NODE_ENV==='production')res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains');next()});

const memory=new Map();
let redis=null,pool=null,storage='memory';
const SESSION_TTL=60*60*12,INVITE_TTL=60*60*24*7,RESET_TTL=60*30;
const rateBuckets=new Map();
setInterval(()=>{const now=Date.now();for(const [key,bucket] of rateBuckets)if(bucket.until<=now)rateBuckets.delete(key);for(const [key,row] of memory)if(row.exp&&row.exp<=now)memory.delete(key)},60_000).unref();
function rateLimit(name,limit,windowMs){return(req,res,next)=>{const ip=String(req.ip||req.socket?.remoteAddress||'unknown'),key=name+':'+crypto.createHash('sha256').update(ip).digest('hex'),now=Date.now();let b=rateBuckets.get(key);if(!b||b.until<=now)b={n:0,until:now+windowMs};b.n++;rateBuckets.set(key,b);if(b.n>limit){res.setHeader('Retry-After',String(Math.max(1,Math.ceil((b.until-now)/1000))));return res.status(429).json({error:'too_many_requests'})}next()}}const loginRate=rateLimit('login',12,15*60*1000),registerRate=rateLimit('register',8,60*60*1000),inviteAttachRate=rateLimit('attach',20,15*60*1000),classJoinRate=rateLimit('class-join',10,15*60*1000),forgotPasswordRate=rateLimit('forgot-password',8,15*60*1000),resetPasswordRate=rateLimit('reset-password',12,15*60*1000);
function memGet(key){const row=memory.get(key);if(!row)return null;if(row.exp&&row.exp<Date.now()){memory.delete(key);return null}return row.value}
async function pgGet(key){const r=await pool.query('SELECT value FROM kv_store WHERE key=$1 AND (expires_at IS NULL OR expires_at>now())',[key]);return r.rows[0]?.value??null}
async function pgSet(key,value,ttl){await pool.query(`INSERT INTO kv_store(key,value,expires_at,updated_at) VALUES($1,$2,CASE WHEN $3::int IS NULL THEN NULL ELSE now()+($3::int*interval '1 second') END,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,expires_at=EXCLUDED.expires_at,updated_at=now()`,[key,value,ttl??null])}
async function storeGet(key){if(pool){let v=await pgGet(key);if(v!==null)return v;if(redis){v=await redis.get(key);if(v!==null){const ttl=await redis.ttl(key);await pgSet(key,v,ttl>0?ttl:null);return v}}return null}return redis?redis.get(key):memGet(key)}
async function storeSet(key,value,ttl){if(pool)return pgSet(key,value,ttl);if(redis){if(ttl)return redis.set(key,value,{EX:ttl});return redis.set(key,value)}memory.set(key,{value,exp:ttl?Date.now()+ttl*1000:0})}
async function storeDel(key){if(pool)await pool.query('DELETE FROM kv_store WHERE key=$1',[key]);if(redis)await redis.del(key);else memory.delete(key)}
async function initStore(){
 if(process.env.DATABASE_URL){try{const databaseUrl=String(process.env.DATABASE_URL);pool=new Pool({connectionString:postgresConnectionString(databaseUrl),ssl:postgresSslOptions(databaseUrl),max:5,connectionTimeoutMillis:10000});await pool.query('SELECT 1');await pool.query('CREATE TABLE IF NOT EXISTS kv_store (key text PRIMARY KEY,value text NOT NULL,expires_at timestamptz,updated_at timestamptz NOT NULL DEFAULT now())');await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_pupils (school_id text NOT NULL,class_id text NOT NULL,nns text NOT NULL,data jsonb NOT NULL,position integer NOT NULL DEFAULT 0,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(school_id,class_id,nns))`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_school_settings (school_id text PRIMARY KEY,data jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now())`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_class_settings (school_id text NOT NULL,class_id text NOT NULL,data jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(school_id,class_id))`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_subjects (school_id text NOT NULL,class_id text NOT NULL,subject_id text NOT NULL,data jsonb NOT NULL,position integer NOT NULL DEFAULT 0,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(school_id,class_id,subject_id))`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_structure (school_id text PRIMARY KEY,data jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now())`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_migrations (school_id text NOT NULL,class_id text NOT NULL,resource text NOT NULL,migrated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(school_id,class_id,resource))`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_marks (school_id text NOT NULL,class_id text NOT NULL,term text NOT NULL,pupil_key text NOT NULL,subject_id text NOT NULL,value text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(school_id,class_id,term,pupil_key,subject_id))`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_school_year_archives (id uuid PRIMARY KEY,school_id text NOT NULL,academic_year text NOT NULL,created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),snapshot jsonb NOT NULL,counts jsonb NOT NULL)`);await pool.query('CREATE INDEX IF NOT EXISTS nataiji_school_year_archives_lookup_idx ON nataiji_school_year_archives(school_id,created_at DESC)');await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_next_year_rosters (school_id text NOT NULL,target_year text NOT NULL,target_class_code text NOT NULL,source_archive_id uuid NOT NULL,source_year text NOT NULL,pupils jsonb NOT NULL DEFAULT '[]'::jsonb,created_by text NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(school_id,target_year,target_class_code))`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_professor_profiles (user_id text PRIMARY KEY,data jsonb NOT NULL DEFAULT '{}'::jsonb,updated_at timestamptz NOT NULL DEFAULT now())`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_professor_profile_versions (id bigserial PRIMARY KEY,user_id text NOT NULL,data jsonb NOT NULL,reason text NOT NULL DEFAULT 'save',created_at timestamptz NOT NULL DEFAULT now())`);await pool.query(`CREATE INDEX IF NOT EXISTS nataiji_professor_profile_versions_user_idx ON nataiji_professor_profile_versions(user_id,created_at DESC)`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_professor_grade_history (id bigserial PRIMARY KEY,user_id text NOT NULL,assignment_id text NOT NULL,student_id text NOT NULL,term integer NOT NULL,record jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now())`);await pool.query(`CREATE INDEX IF NOT EXISTS nataiji_professor_grade_history_lookup_idx ON nataiji_professor_grade_history(user_id,assignment_id,student_id,term,created_at DESC)`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_professor_classrooms (class_id text PRIMARY KEY,owner_user_id text NOT NULL,join_code text UNIQUE NOT NULL,data jsonb NOT NULL DEFAULT '{}'::jsonb,updated_at timestamptz NOT NULL DEFAULT now())`);await pool.query(`CREATE TABLE IF NOT EXISTS nataiji_professor_class_members (class_id text NOT NULL,user_id text NOT NULL,role text NOT NULL DEFAULT 'member',joined_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(class_id,user_id))`);await initFamilySchema(pool);await initDirectorSchema(pool);await initDirectorTimetableSchema(pool);storage='postgres'}catch(e){console.error('Postgres unavailable:',e.message);if(pool)await pool.end().catch(()=>{});pool=null;if(process.env.NODE_ENV==='production')throw new Error('Persistent database unavailable; refusing temporary storage')}}
 if(process.env.REDIS_URL){try{const client=createClient({url:process.env.REDIS_URL,socket:{connectTimeout:5000,reconnectStrategy:false}});client.on('error',e=>console.error('Redis:',e.message));await client.connect();redis=client;if(!pool)storage='redis'}catch(e){console.error('Redis unavailable:',e.message)}}
}

const decodeCookie=value=>{try{return decodeURIComponent(value)}catch{return ''}};
const parseCookies=req=>Object.fromEntries((req.headers.cookie||'').split(';').map(v=>v.trim()).filter(Boolean).map(v=>{const i=v.indexOf('=');return i<0?[v,'']:[v.slice(0,i),decodeCookie(v.slice(i+1))]}));
const digest=v=>crypto.createHash('sha256').update(String(v)).digest('hex');
const sessionKey=t=>'nataiji:session:'+digest(t),userKey=id=>'nataiji:user:'+id,schoolKey=id=>'nataiji:school:'+id+':state',inviteKey=code=>'nataiji:invite:'+code,accessCodeKey=code=>'nataiji:access-code:'+digest(code),resetKey=t=>'nataiji:reset:'+digest(t),resetCodeKey=code=>'nataiji:reset-code:'+digest(String(code).toUpperCase()),resetRateKey=email=>'nataiji:reset-rate:'+digest(email),grantKey=id=>'nataiji:grant:'+id,ownerGrantsKey=id=>'nataiji:owner-grants:'+id,usersIndexKey='nataiji:users:index';
const normEmail=v=>String(v||'').trim().toLowerCase();
const validEmail=v=>String(v).length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const localLoginPhone=v=>{
 const digits=String(v??'').trim().replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776));
 return /^[0-9]{8}$/.test(digits)?digits:'';
};

const configuredOwnerEmail=()=>normEmail(process.env.SUPER_ADMIN_EMAIL);
const isOwnerRole=v=>['owner','admin'].includes(String(v||''));
const cleanPermissions=v=>{const out=[...new Set((Array.isArray(v)?v:[]).filter(x=>['grades','pupils','reports'].includes(x)))];if(out.length&&!out.includes('reports'))out.push('reports');return out};
const emptyProfessorProfile=()=>({schoolName:'',year:'',classes:[],assignments:[],marks:{}});
function professorStudentData(st,generateId=false){
 const id=String(st?.id||(generateId?crypto.randomUUID():'')).trim().slice(0,120),name=String(st?.name||'').trim().slice(0,160),nameFr=String(st?.nameFr||'').trim().slice(0,160),nns=String(st?.nns||'').trim().slice(0,80);
 const rawCall=Number(st?.callNumber),callNumber=Number.isInteger(rawCall)&&rawCall>0&&rawCall<=9999?rawCall:null,sex=['male','female'].includes(String(st?.sex||''))?String(st.sex):'',rawBirth=String(st?.birthDate||'').trim(),birthDate=/^\d{4}-\d{2}-\d{2}$/.test(rawBirth)?rawBirth:'';
 const sourceName=String(st?.sourceName||'').trim().slice(0,160);
 return{id,name,nameFr,nns,callNumber,sex,birthDate,...(sourceName?{sourceName}:{})}
}
function cleanProfessorProfile(input){
 const src=input&&typeof input==='object'?input:{},classes=[],classIds=new Set();
 for(const raw of (Array.isArray(src.classes)?src.classes:[]).slice(0,80)){
  const id=String(raw?.id||crypto.randomUUID()).trim().slice(0,120),name=String(raw?.name||'').trim().slice(0,120),sharedClassId=String(raw?.sharedClassId||'').trim().slice(0,120);if(!id||!name||classIds.has(id))continue;
  const inferred=inferProfessorLevelCode(name),requestedLevel=String(raw?.levelCode||'').trim().toUpperCase(),levelCode=['1AS','2AS','3AS','5AS','6AS','7AS'].includes(requestedLevel)?requestedLevel:inferred,branchCode=normalizeProfessorBranchCode(String(raw?.branchCode||'').trim().slice(0,40));
  const students=[],studentIds=new Set();
  for(const st of (Array.isArray(raw?.students)?raw.students:[]).slice(0,800)){const student=professorStudentData(st,true);if(!student.id||!student.name||studentIds.has(student.id))continue;studentIds.add(student.id);students.push(student)}
  classIds.add(id);classes.push({id,name,levelCode,branchCode,students,sharedClassId,managementMode:raw?.managementMode==='individual'?'individual':'own'})
 }
 const classById=new Map(classes.map(x=>[x.id,x])),assignments=[],assignmentIds=new Set();
 for(const raw of (Array.isArray(src.assignments)?src.assignments:[]).slice(0,160)){
  const id=String(raw?.id||crypto.randomUUID()).trim().slice(0,120),subject=String(raw?.subject||'').trim().slice(0,120),classId=String(raw?.classId||'').trim().slice(0,120),subjectKey=normalizeProfessorSubjectKey(raw?.subjectKey||subject),rawCoefficient=Number(raw?.coefficient),manualCoefficient=Number.isFinite(rawCoefficient)&&rawCoefficient>0&&rawCoefficient<=20?Math.round(rawCoefficient*100)/100:1;if(!id||!subject||!classIds.has(classId)||assignmentIds.has(id))continue;
  const cls=classById.get(classId),official=officialProfessorCoefficient(cls?.levelCode,subjectKey||subject,cls?.branchCode),coefficient=official??manualCoefficient,coefficientSource=official!=null?'official':String(raw?.coefficientSource||'manual')==='official'?'manual':'manual';
  assignmentIds.add(id);assignments.push({id,subject,classId,subjectKey,coefficient,coefficientSource,...(raw.archived===true?{archived:true}:{})})
 }
 const marks={},srcMarks=src.marks&&typeof src.marks==='object'?src.marks:{},classMap=new Map(classes.map(x=>[x.id,new Set(x.students.map(s=>s.id))]));
 const cleanMark=v=>{const raw=String(v??'').trim(),s=raw.replace(',','.');if(s==='')return'';if(/^(ABSENT|غائب|غائبة|absent|absente|a)$/i.test(raw))return'ABSENT';const n=Number(s);return Number.isFinite(n)?String(Math.max(0,Math.min(20,n))):''};
 const cleanProfessorTerm=(row,term)=>{
  const raw=row?.terms?.[String(term)]||row?.terms?.[term]||{},tests=Array.isArray(raw?.tests)?raw.tests:[],legacyTest=term===1?(row?.test1==null?row?.test:row?.test1):row?.['test'+term],legacyExam=term===1?(row?.exam1==null?row?.exam:row?.exam1):row?.['exam'+term];
  return{tests:[cleanMark(tests[0]??legacyTest)],exam:cleanMark(raw?.exam??legacyExam)}
 };
 for(const a of assignments){
  const rows=srcMarks[a.id]&&typeof srcMarks[a.id]==='object'?srcMarks[a.id]:{},validStudents=classMap.get(a.classId)||new Set(),out={};
  for(const [studentId,row] of Object.entries(rows)){
   if(!validStudents.has(String(studentId)))continue;
   out[String(studentId)]={terms:{'1':cleanProfessorTerm(row,1),'2':cleanProfessorTerm(row,2),'3':cleanProfessorTerm(row,3)}}
  }
  marks[a.id]=out
 }
 return{wilaya:String(src.wilaya||'').trim().slice(0,160),wilayaFr:String(src.wilayaFr||'').trim().slice(0,160),district:String(src.district||'').trim().slice(0,160),districtFr:String(src.districtFr||'').trim().slice(0,160),onboardingComplete:src.onboardingComplete===true,schoolName:String(src.schoolName||'').trim().slice(0,160),schoolNameFr:String(src.schoolNameFr||'').trim().slice(0,160),region:String(src.region||'').trim().slice(0,160),regionFr:String(src.regionFr||'').trim().slice(0,160),inspection:String(src.inspection||'').trim().slice(0,160),inspectionFr:String(src.inspectionFr||'').trim().slice(0,160),schoolNns:String(src.schoolNns||'').trim().slice(0,80),year:String(src.year||'').trim().slice(0,40),classes,assignments,marks}
}
function preserveProfessorMarks(beforeInput,candidateInput){
 const before=cleanProfessorProfile(beforeInput),candidate=cleanProfessorProfile(candidateInput),beforeAssignments=new Map(before.assignments.map(a=>[String(a.id),a])),classStudents=new Map(candidate.classes.map(c=>[String(c.id),new Set((c.students||[]).map(st=>String(st.id)))]));
 candidate.marks=candidate.marks&&typeof candidate.marks==='object'?candidate.marks:{};
 for(const a of candidate.assignments){
  const id=String(a.id),old=beforeAssignments.get(id);if(!old||String(old.classId)!==String(a.classId))continue;
  const valid=classStudents.get(String(a.classId))||new Set(),oldRows=before.marks?.[id]&&typeof before.marks[id]==='object'?before.marks[id]:{},out=candidate.marks[id]&&typeof candidate.marks[id]==='object'?candidate.marks[id]:{};
  for(const [studentId,row] of Object.entries(oldRows))if(valid.has(String(studentId)))out[String(studentId)]=structuredClone(row);
  candidate.marks[id]=out
 }
 return cleanProfessorProfile(candidate)
}
async function appendProfessorGradeHistory(client,userId,assignmentId,studentId,term,record){
 await client.query('INSERT INTO nataiji_professor_grade_history(user_id,assignment_id,student_id,term,record,created_at) VALUES($1,$2,$3,$4,$5::jsonb,now())',[userId,assignmentId,studentId,term,JSON.stringify(record||{})])
}
const professorJoinCode=()=>('CL-'+crypto.randomBytes(16).toString('hex').toUpperCase());
async function archiveProfessorProfileVersion(userId,client,reason='save',data=null){
 const runner=client||pool;if(!runner)return;
 let snapshot=data;
 if(snapshot==null){const q=await runner.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1',[userId]);if(!q.rowCount)return;snapshot=q.rows[0].data}
 await runner.query('INSERT INTO nataiji_professor_profile_versions(user_id,data,reason,created_at) VALUES($1,$2::jsonb,$3,now())',[userId,JSON.stringify(cleanProfessorProfile(snapshot)),String(reason||'save').slice(0,80)]);
 await runner.query('DELETE FROM nataiji_professor_profile_versions WHERE user_id=$1 AND id NOT IN (SELECT id FROM nataiji_professor_profile_versions WHERE user_id=$1 ORDER BY id DESC LIMIT 200)',[userId]);
}
async function schoolHasDurableContent(schoolId,client=null){
 const runner=client||pool;if(!runner||!schoolId)return false;
 const st=await runner.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[schoolId]),data=st.rows[0]?.data||{};
 if(Array.isArray(data.classes)&&data.classes.length)return true;
 for(const table of ['nataiji_pupils','nataiji_subjects','nataiji_marks','nataiji_class_settings']){
  const q=await runner.query('SELECT 1 FROM '+table+' WHERE school_id=$1 LIMIT 1',[schoolId]);if(q.rowCount)return true
 }
 const legacy=await runner.query('SELECT value FROM kv_store WHERE key=$1',[schoolKey(schoolId)]);
 if(legacy.rowCount){try{const s=JSON.parse(legacy.rows[0].value),classData=s?.classData&&typeof s.classData==='object'?s.classData:{};if((Array.isArray(s?.classes)&&s.classes.length)||(Array.isArray(s?.pupils)&&s.pupils.length)||(Array.isArray(s?.subjects)&&s.subjects.length))return true;for(const d of Object.values(classData))if((Array.isArray(d?.pupils)&&d.pupils.length)||(Array.isArray(d?.subjects)&&d.subjects.length)||Object.values(d?.marksByTerm||{}).some(m=>Array.isArray(m)&&m.some(r=>Array.isArray(r)&&r.some(v=>v!==''&&v!=null))))return true}catch{}}
 return false
}
async function loadProfessorProfile(userId){
 if(!pool)return emptyProfessorProfile();
 let q=await pool.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1',[userId]);
 if(!q.rowCount){const fresh=emptyProfessorProfile();await pool.query('INSERT INTO nataiji_professor_profiles(user_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(user_id) DO NOTHING',[userId,JSON.stringify(fresh)]);q=await pool.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1',[userId])}
 return cleanProfessorProfile(q.rows[0]?.data||{})
}
function professorResultAbsent(v){return /^(ABSENT|غائب|غائبة|absent|absente|a)$/i.test(String(v??'').trim())}
function professorResultNumber(v){if(v===''||v==null)return null;if(professorResultAbsent(v))return 0;const n=Number(v);return Number.isFinite(n)?n:null}
function professorTermRecord(row,term){
 const raw=row?.terms?.[String(term)]||row?.terms?.[term]||{},tests=Array.isArray(raw?.tests)?raw.tests:[],rawTest=tests[0]??'',rawExam=raw?.exam??'',test=professorResultNumber(rawTest),exam=professorResultNumber(rawExam);
 return{test,tests:[professorResultAbsent(rawTest)?'ABSENT':test],exam,displayExam:professorResultAbsent(rawExam)?'ABSENT':exam}
}
function professorTermAverage(row,term){
 const rec=professorTermRecord(row,term);if(rec.test==null||rec.exam==null)return null;
 return(rec.test+rec.exam)/2
}
function professorAnnualAverage(row){
 const values=[1,2,3].map(t=>professorTermRecord(row,t));
 if(values.every(r=>r.test==null&&r.exam==null))return null;
 return values.reduce((sum,r,i)=>sum+(i+1)*((r.test??0)+(r.exam??0))/2,0)/6
}
function professorSubjectIdentity(a){const key=normalizeProfessorSubjectKey(a?.subjectKey||a?.subject);return key?'key:'+key:'name:'+String(a?.subject||'').trim().toLowerCase()}
async function professorSharedSubjectConflict(userId,beforeInput,nextInput,db=pool){
 if(!pool)return null;
 const before=cleanProfessorProfile(beforeInput),next=cleanProfessorProfile(nextInput),beforeById=new Map((before.assignments||[]).map(a=>[String(a.id),a]));
 const candidateByShared=new Map();
 for(const cls of next.classes||[]){
  const sharedClassId=String(cls.sharedClassId||'');if(!sharedClassId)continue;
  for(const a of (next.assignments||[]).filter(x=>!x.archived&&String(x.classId)===String(cls.id))){
   const old=beforeById.get(String(a.id)),oldClass=old?before.classes.find(x=>String(x.id)===String(old.classId)):null;
   const unchanged=old&&String(old.classId)===String(a.classId)&&String(oldClass?.sharedClassId||'')===sharedClassId&&professorSubjectIdentity(old)===professorSubjectIdentity(a);
   if(unchanged)continue;
   if(!candidateByShared.has(sharedClassId))candidateByShared.set(sharedClassId,[]);
   candidateByShared.get(sharedClassId).push({classId:cls.id,assignment:a,identity:professorSubjectIdentity(a)})
  }
 }
 for(const [sharedClassId,candidates] of candidateByShared){
  const memberRows=(await db.query(`SELECT p.user_id,p.data FROM nataiji_professor_class_members m JOIN nataiji_professor_profiles p ON p.user_id=m.user_id WHERE m.class_id=$1 AND m.user_id<>$2`,[sharedClassId,userId])).rows;
  for(const member of memberRows){
   const other=cleanProfessorProfile(member.data||{}),otherClassIds=new Set((other.classes||[]).filter(x=>String(x.sharedClassId||'')===sharedClassId).map(x=>String(x.id)));
   const taken=new Set((other.assignments||[]).filter(a=>!a.archived&&otherClassIds.has(String(a.classId))).map(professorSubjectIdentity));
   for(const candidate of candidates)if(taken.has(candidate.identity))return{sharedClassId,classId:String(candidate.classId),subject:String(candidate.assignment.subject||''),subjectKey:String(candidate.assignment.subjectKey||''),ownerUserId:String(member.user_id)}
  }
 }
 return null
}
async function professorAggregatedResults(userId,localClassId,term,{annual=term===3,own=false}={}){
 const requester=await loadProfessorProfile(userId),local=requester.classes.find(x=>String(x.id)===String(localClassId));if(!local)return null;
 const sharedClassId=String(local.sharedClassId||''),members=[];let roomArchives=[];
 let className=String(local.name||''),students=Array.isArray(local.students)?structuredClone(local.students):[],canonicalLevelCode=String(local.levelCode||inferProfessorLevelCode(local.name)||'').toUpperCase(),canonicalBranchCode=normalizeProfessorBranchCode(local.branchCode||'');
 if(sharedClassId){
  const membership=await pool.query('SELECT 1 FROM nataiji_professor_class_members WHERE class_id=$1 AND user_id=$2',[sharedClassId,userId]);if(!membership.rowCount)return null;
  const room=await pool.query('SELECT data FROM nataiji_professor_classrooms WHERE class_id=$1',[sharedClassId]);if(room.rowCount){const d=room.rows[0].data||{};roomArchives=Array.isArray(d.resultArchives)?d.resultArchives:[];className=String(d.name||className);students=Array.isArray(d.students)?d.students.map(s=>professorStudentData(s)).filter(s=>s.id&&s.name):students;canonicalLevelCode=String(d.levelCode||canonicalLevelCode||inferProfessorLevelCode(className)||'').toUpperCase();canonicalBranchCode=normalizeProfessorBranchCode(d.branchCode||canonicalBranchCode||'')}
  const rows=(await pool.query('SELECT user_id FROM nataiji_professor_class_members WHERE class_id=$1 ORDER BY joined_at,user_id',[sharedClassId])).rows;for(const row of rows)if(!own||String(row.user_id)===String(userId))members.push(String(row.user_id));if(own)roomArchives=[]
 }else members.push(String(userId));
 const subjects=[],levelCode=canonicalLevelCode,branchCode=canonicalBranchCode;
 const expectedCoefficientTotal=expectedProfessorCoefficientTotal(levelCode,branchCode);
 for(const memberId of members){
  const p=await loadProfessorProfile(memberId),classes=sharedClassId?p.classes.filter(x=>String(x.sharedClassId||'')===sharedClassId):p.classes.filter(x=>String(x.id)===String(localClassId));
  for(const cls of classes)for(const a of p.assignments.filter(x=>String(x.classId)===String(cls.id))){
   let normalizedKey=normalizeProfessorSubjectKey(a.subjectKey||a.subject);
   if((normalizedKey==='technology'||normalizedKey==='informatics')&&professorSubjectFor(levelCode,'technology_informatics',branchCode))normalizedKey='technology_informatics';
   const spec=professorSubjectFor(levelCode,normalizedKey||a.subject,branchCode);
   if(!spec?.official&&!own)continue;
   if(own&&a.archived)continue;
   const coefficient=own?Number(a.coefficient):Number(spec.coefficient),marks=p.marks?.[a.id]&&typeof p.marks[a.id]==='object'?p.marks[a.id]:{};
   subjects.push({key:memberId+':'+a.id,subject:String(spec?.ar||a.subject||''),subjectKey:String(spec?.key||normalizedKey||a.subjectKey||''),coefficient,coefficientSource:a.coefficientSource,ownerUserId:memberId,own:memberId===String(userId),archived:!!a.archived,marks})
  }
 }
 for(const entry of roomArchives){
  const a=entry.assignment||{},spec=professorSubjectFor(canonicalLevelCode,a.subjectKey||a.subject,canonicalBranchCode);if(!spec?.official)continue;
  subjects.push({key:'archive:'+entry.key,subject:spec.ar,subjectKey:spec.key,coefficient:Number(spec.coefficient),coefficientSource:'official',ownerUserId:String(entry.userId),own:false,archived:true,marks:entry.marks||{}})
 }
 const levelCatalog=professorCatalog().levels.find(x=>String(x.code)===levelCode),branchCatalog=(levelCatalog?.branches||[]).find(x=>String(x.code)===branchCode),orderedSubjects=branchCatalog?.subjects?.length?branchCatalog.subjects:(levelCatalog?.subjects||[]),subjectOrder=new Map(orderedSubjects.map((s,i)=>[String(s.key),i]));
 const mergeMarks=(primary={},secondary={})=>{
  const out=structuredClone(primary&&typeof primary==='object'?primary:{});
  const isEmpty=v=>v===''||v==null;
  for(const [studentId,row] of Object.entries(secondary&&typeof secondary==='object'?secondary:{})){
   if(!out[studentId]){out[studentId]=structuredClone(row);continue}
   const target=out[studentId],source=row&&typeof row==='object'?row:{},targetTerms=target.terms&&typeof target.terms==='object'?target.terms:(target.terms={}),sourceTerms=source.terms&&typeof source.terms==='object'?source.terms:{};
   for(const [termKey,sourceTermRaw] of Object.entries(sourceTerms)){
    const sourceTerm=sourceTermRaw&&typeof sourceTermRaw==='object'?sourceTermRaw:{},targetTerm=targetTerms[termKey]&&typeof targetTerms[termKey]==='object'?targetTerms[termKey]:(targetTerms[termKey]={tests:[],exam:''}),sourceTests=Array.isArray(sourceTerm.tests)?sourceTerm.tests:[],targetTests=Array.isArray(targetTerm.tests)?targetTerm.tests:(targetTerm.tests=[]);
    if(isEmpty(targetTests[0])&&!isEmpty(sourceTests[0]))targetTests[0]=sourceTests[0];
    if(isEmpty(targetTerm.exam)&&!isEmpty(sourceTerm.exam))targetTerm.exam=sourceTerm.exam
   }
  }
  return out
 };
 const collectedByKey=new Map();
 for(const subject of subjects){
  const key=normalizeProfessorSubjectKey(subject.subjectKey||subject.subject);if(!key)continue;
  const previous=collectedByKey.get(key),count=x=>Object.keys(x?.marks||{}).length;
  if(!previous){collectedByKey.set(key,subject);continue}
  const preferred=!!subject.archived!==!!previous.archived?(subject.archived?previous:subject):(count(subject)>count(previous)?subject:previous),other=preferred===subject?previous:subject;
  collectedByKey.set(key,{...preferred,marks:mergeMarks(preferred.marks,other.marks)})
 }
 const officialSubjects=orderedSubjects.map(spec=>{
  const found=collectedByKey.get(String(spec.key));
  if(found)return{...found,subject:String(spec.ar||found.subject||''),subjectKey:String(spec.key),coefficient:Number(spec.coefficient)||1,coefficientSource:'official',assigned:true};
  return{key:'catalog:'+String(spec.key),subject:String(spec.ar||''),subjectKey:String(spec.key),coefficient:Number(spec.coefficient)||1,coefficientSource:'official',ownerUserId:'',own:false,assigned:false,marks:{}}
 });
 if(!own){subjects.length=0;subjects.push(...officialSubjects)}else for(const subject of subjects)subject.assigned=true;
 subjects.sort((a,b)=>{
  const ak=normalizeProfessorSubjectKey(a.subjectKey||a.subject),bk=normalizeProfessorSubjectKey(b.subjectKey||b.subject),ai=subjectOrder.has(ak)?subjectOrder.get(ak):999,bi=subjectOrder.has(bk)?subjectOrder.get(bk):999;
  return ai-bi||String(a.subject).localeCompare(String(b.subject),'fr',{sensitivity:'base'})
 });
 const assignedCoefficientTotal=subjects.filter(s=>s.assigned).reduce((sum,s)=>sum+(Number(s.coefficient)||0),0),officialCoefficientTotal=subjects.reduce((sum,s)=>sum+(Number(s.coefficient)||0),0),curriculumComplete=own|| (expectedCoefficientTotal!=null?subjects.length>0&&Math.abs(officialCoefficientTotal-expectedCoefficientTotal)<0.001:false);
 const rows=students.map((student,index)=>{
  let weightedSum=0,coefficientSum=0,complete=true,completedSubjects=0;
  const subjectResults=subjects.map(subject=>{const markRow=subject.marks?.[student.id]||{},rec=professorTermRecord(markRow,term),rawAverage=professorTermAverage(markRow,term),rawAnnualAverage=term===3?professorAnnualAverage(markRow):null,hasResult=annual?[1,2,3].every(t=>professorTermAverage(markRow,t)!=null):rawAverage!=null,aggregateAverage=annual?(rawAnnualAverage??0):((rec.test??0)+(rec.exam??0))/2,weighted=aggregateAverage*subject.coefficient;if(!hasResult)complete=false;else completedSubjects++;weightedSum+=weighted;coefficientSum+=subject.coefficient;return{key:subject.key,average:rec.test==null&&rec.exam==null?0:((rec.test??0)+(rec.exam??0))/2,aggregateAverage,weighted:annual&&rawAnnualAverage==null?null:weighted,tests:rec.tests,exam:rec.displayExam,testMean:rec.test,annualAverage:term===3?rawAnnualAverage:null,termAverages:term===3?[1,2,3].map(t=>professorTermAverage(markRow,t)):null,entered:hasResult}});
  const terms=annual?[1,2,3]:[term];
  const expectedRecords=subjects.flatMap(subject=>terms.map(period=>professorTermRecord(subject.marks?.[student.id],period)));
  const absentFromExams=expectedRecords.length>0&&expectedRecords.every(record=>record.displayExam==='ABSENT');
  const hasNumeric=expectedRecords.some(record=>typeof record.tests[0]==='number'||typeof record.displayExam==='number');
  const general=hasNumeric&&coefficientSum>0?weightedSum/coefficientSum:null;
  const officialReady=general!=null&&curriculumComplete&&complete;
  return{student:professorStudentData(student),position:index+1,subjectResults,general,absentFromExams,complete:subjects.length>0&&complete,officialReady,completedSubjects,totalSubjects:subjects.length}
 });
 const ranked=rows.filter(x=>x.general!=null).sort((a,b)=>b.general-a.general);
 for(let i=0;i<ranked.length;i++)ranked[i].rank=i>0&&ranked[i].general===ranked[i-1].general?ranked[i-1].rank:i+1;
 for(const row of rows)if(row.general==null)row.rank=null;
 const classValues=rows.map(x=>x.general).filter(x=>x!=null),classAverage=classValues.length?classValues.reduce((a,b)=>a+b,0)/classValues.length:null,officialClassValues=rows.filter(x=>x.officialReady).map(x=>x.general),officialClassAverage=officialClassValues.length?officialClassValues.reduce((a,b)=>a+b,0)/officialClassValues.length:null;
 return{classId:String(local.id),sharedClassId:sharedClassId||'',className,levelCode,branchCode,term,annual,own,memberCount:members.length,students:rows,subjects:subjects.map(({marks,...s})=>s),assignedCoefficientTotal,officialCoefficientTotal,expectedCoefficientTotal,curriculumComplete,classAverage,officialClassAverage,completeStudents:rows.filter(x=>x.complete).length,officialCompleteStudents:officialClassValues.length,totalStudents:rows.length}
}
async function professorClassLinks(profile,userId){
 const links={};if(!pool)return links;
 for(const cls of profile.classes||[]){
  const sharedClassId=String(cls.sharedClassId||'');if(!sharedClassId)continue;
  const q=await pool.query(`SELECT c.class_id,c.owner_user_id,c.join_code,c.data,m.role,(SELECT count(*)::int FROM nataiji_professor_class_members mm WHERE mm.class_id=c.class_id) AS member_count FROM nataiji_professor_classrooms c JOIN nataiji_professor_class_members m ON m.class_id=c.class_id AND m.user_id=$2 WHERE c.class_id=$1`,[sharedClassId,userId]);
  if(!q.rowCount){cls.sharedClassId='';continue}
  const row=q.rows[0],data=row.data&&typeof row.data==='object'?row.data:{},students=Array.isArray(data.students)?data.students:[];
  cls.name=String(data.name||cls.name||'').trim().slice(0,120)||cls.name;cls.levelCode=['1AS','2AS','3AS','5AS','6AS','7AS'].includes(String(data.levelCode||'').toUpperCase())?String(data.levelCode).toUpperCase():(cls.levelCode||inferProfessorLevelCode(cls.name));cls.branchCode=normalizeProfessorBranchCode(String(data.branchCode||cls.branchCode||'').trim().slice(0,40));cls.students=students.map(s=>professorStudentData(s)).filter(s=>s.id&&s.name);
  links[cls.id]={sharedClassId:row.class_id,role:row.role||'member',memberCount:Number(row.member_count)||1,joinCode:row.join_code||'',ownerUserId:row.owner_user_id||''}
 }
 return links
}
function professorSharedClassData(cls){
 const name=String(cls?.name||'').trim().slice(0,120),levelCode=['1AS','2AS','3AS','5AS','6AS','7AS'].includes(String(cls?.levelCode||'').toUpperCase())?String(cls.levelCode).toUpperCase():inferProfessorLevelCode(name),branchCode=normalizeProfessorBranchCode(String(cls?.branchCode||'').trim().slice(0,40));
 const students=(Array.isArray(cls?.students)?cls.students:[]).map(s=>professorStudentData(s)).filter(s=>s.id&&s.name);
 return{name,levelCode,branchCode,students}
}
function professorSharedClassSame(a,b){return JSON.stringify(professorSharedClassData(a))===JSON.stringify(professorSharedClassData(b))}
function applyProfessorSharedClassData(cls,data){
 const shared=professorSharedClassData(data);cls.name=shared.name||cls.name;cls.levelCode=shared.levelCode||cls.levelCode||inferProfessorLevelCode(cls.name);cls.branchCode=shared.branchCode;cls.students=shared.students;return cls
}
function professorProfileRevision(profile){
 const {marks,...structure}=cleanProfessorProfile(profile);
 return crypto.createHash('sha256').update(JSON.stringify(structure)).digest('hex');
}
async function saveProfessorProfile(userId,input,{syncShared=true,webWrite=false,revision,removal}={}){
 let profile=cleanProfessorProfile(input);if(!pool)return profile;
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const previous=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[userId]),before=previous.rowCount?cleanProfessorProfile(previous.rows[0].data||{}):emptyProfessorProfile();
  if(syncShared){
   const previousClasses=new Map(before.classes.map(c=>[c.id,c]));
   if(before.classes.some(c=>c.sharedClassId&&!profile.classes.some(next=>next.id===c.id)))throw Object.assign(Error('use_collaboration_actions'),{status:409});
   for(const cls of profile.classes)cls.sharedClassId=previousClasses.get(cls.id)?.sharedClassId||'';
  }
  if(webWrite){
   const existing=new Map(before.classes.map(cls=>[cls.id,new Set(cls.students.map(student=>student.id))]));
   const keys=profile.classes.flatMap(cls=>cls.students.filter(student=>!existing.get(cls.id)?.has(student.id)).map(student=>removedProfessorPupilKey(userId,cls,student.id)));
   const removed=await removedPupilKeys(client,keys);
   if(removed.size){
    if(revision)throw Object.assign(Error('professor_roster_conflict'),{status:409});
    for(const cls of profile.classes)cls.students=cls.students.filter(student=>!removed.has(removedProfessorPupilKey(userId,cls,student.id)));
   }
   if(revision && revision!==professorProfileRevision(before))throw Object.assign(Error('professor_profile_conflict'),{status:409});
   if(!revision)profile=retainLegacyRoster(before,profile);
   else{
    requireExplicitRosterRemoval(before,preserveArchivedAssignments(before,profile),removal);
    const old=before.classes.find(cls=>cls.id===removal?.classId);
    const next=profile.classes.find(cls=>cls.id===old?.id);
    if(old?.students.some(student=>student.id===removal.studentId)&&!next.students.some(student=>student.id===removal.studentId)){
     next.students=removeAndRenumberProfessorPupil(old.students,removal.studentId).students;
     if(!old.sharedClassId)await recordRemovedPupil(client,removedProfessorPupilKey(userId,old,removal.studentId));
    }
   }
   if(profile.classes.length>80||profile.assignments.length>160||profile.classes.some(c=>c.students.length>800))throw Object.assign(Error('professor_roster_capacity'),{status:409});
  }
  profile=preserveArchivedAssignments(before,profile);
  if(previous.rowCount){
   const beforeJson=JSON.stringify(before),nextJson=JSON.stringify(profile);
   if(beforeJson!==nextJson)await archiveProfessorProfileVersion(userId,client,'before-save',before)
  }
  if(syncShared)for(const cls of [...profile.classes].sort((a,b)=>a.sharedClassId.localeCompare(b.sharedClassId))){
   const sharedClassId=String(cls.sharedClassId||'');if(!sharedClassId)continue;
   const membership=await client.query(`SELECT c.data,m.role FROM nataiji_professor_classrooms c JOIN nataiji_professor_class_members m ON m.class_id=c.class_id AND m.user_id=$2 WHERE c.class_id=$1 FOR UPDATE OF c`,[sharedClassId,userId]);
   if(!membership.rowCount){cls.sharedClassId='';continue}
   const row=membership.rows[0],roomData=row.data&&typeof row.data==='object'?row.data:{},beforeClass=(before.classes||[]).find(x=>String(x.id)===String(cls.id)&&String(x.sharedClassId||'')===sharedClassId),sharedChanged=beforeClass?!professorSharedClassSame(beforeClass,cls):false;
   // The professor who created the code owns the canonical roster. Other linked
   // professors keep independent subjects/marks and can never overwrite it,
   // even when their device still has an older local copy of the class.
   if(row.role==='owner'&&sharedChanged){
    const sharedData=professorSharedClassData(cls);
    if(removal?.classId===cls.id&&roomData.students?.some(student=>student.id===removal.studentId)&&!sharedData.students.some(student=>student.id===removal.studentId)){
     await recordRemovedPupil(client,removedProfessorPupilKey(userId,cls,removal.studentId));
    }
    await client.query('UPDATE nataiji_professor_classrooms SET data=$2::jsonb,updated_at=now() WHERE class_id=$1',[sharedClassId,JSON.stringify({...roomData,...sharedData})])
   }else applyProfessorSharedClassData(cls,roomData)
  }
  if(syncShared){
   const conflict=await professorSharedSubjectConflict(userId,before,profile,client);
   if(conflict)throw Object.assign(Error('shared_subject_taken'),{status:409,professorConflict:conflict});
  }
  // Restore surviving marks after the authoritative shared roster has been applied.
  // A stale former owner must not drop grades by sending an empty local roster.
  profile=preserveProfessorMarks(before,profile);
  await client.query('INSERT INTO nataiji_professor_profiles(user_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(user_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()',[userId,JSON.stringify(profile)]);
  await client.query('COMMIT')
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 return profile
}
async function cleanupProfessorSharing(userId,client){
 const memberships=(await client.query('SELECT class_id FROM nataiji_professor_class_members WHERE user_id=$1',[userId])).rows;
 for(const row of memberships){
  const classId=String(row.class_id),cq=await client.query('SELECT owner_user_id FROM nataiji_professor_classrooms WHERE class_id=$1',[classId]);
  if(cq.rows[0]?.owner_user_id===userId){
   const next=(await client.query('SELECT user_id FROM nataiji_professor_class_members WHERE class_id=$1 AND user_id<>$2 ORDER BY joined_at LIMIT 1',[classId,userId])).rows[0]?.user_id;
   if(next){await client.query('UPDATE nataiji_professor_classrooms SET owner_user_id=$2,updated_at=now() WHERE class_id=$1',[classId,next]);await client.query("UPDATE nataiji_professor_class_members SET role='owner' WHERE class_id=$1 AND user_id=$2",[classId,next])}
   else{await client.query('DELETE FROM nataiji_professor_class_members WHERE class_id=$1',[classId]);await client.query('DELETE FROM nataiji_professor_classrooms WHERE class_id=$1',[classId]);continue}
  }
  await client.query('DELETE FROM nataiji_professor_class_members WHERE class_id=$1 AND user_id=$2',[classId,userId])
 }
 await client.query('DELETE FROM nataiji_professor_grade_history WHERE user_id=$1',[userId]);
 await client.query('DELETE FROM nataiji_professor_profile_versions WHERE user_id=$1',[userId]);
 await client.query('DELETE FROM nataiji_professor_profiles WHERE user_id=$1',[userId])
}
const workspaceSelectionKey=u=>u?.activeSharedGrant?`shared:${u.activeSharedGrant}`:`school:${u?.schoolId||''}`;
const safeUser=u=>{
 const grants=u.sharedGrants&&typeof u.sharedGrants==='object'?u.sharedGrants:{},g=u.activeSharedGrant?grants[u.activeSharedGrant]:null,baseRole=u.baseRole||u.role,owned=Array.isArray(u.ownedSchoolIds)?u.ownedSchoolIds:(isOwnerRole(baseRole)&&u.schoolId?[u.schoolId]:[]),selections=u.workspaceSelections&&typeof u.workspaceSelections==='object'?u.workspaceSelections:{},selection=selections[workspaceSelectionKey(u)]||{};
 return{id:u.id,name:u.name,email:u.email||'',phone:u.phone||'',phoneVerified:u.phoneVerified===true,baseRole:baseRole==='owner'?'admin':baseRole,accountRole:baseRole,role:g?'teacher':(baseRole==='owner'?'admin':baseRole),profileType:String(u.profileType||''),needsProfileChoice:u.needsProfileChoice===true,isSuperAdmin:baseRole==='owner',suspended:!!u.suspended,plan:u.plan||'free',schoolId:g?.schoolId||u.schoolId,ownedSchoolIds:owned,activeSharedGrant:g?u.activeSharedGrant:'',sharedGrants:structuredClone(grants),permissions:g?cleanPermissions(g.permissions):(u.permissions||[]),classIds:g?Object.keys(g.classAccess||{}):(Array.isArray(u.classIds)?u.classIds:[]),classAccess:g?structuredClone(g.classAccess||{}):(u.classAccess&&typeof u.classAccess==='object'?structuredClone(u.classAccess):{}),subjectIds:g?[]:(Array.isArray(u.subjectIds)?u.subjectIds:[]),allSubjects:g?false:u.allSubjects!==false,preferredClassId:String(selection.classId||''),preferredTerm:String(selection.term||''),sessionVersion:Number(u.sessionVersion)||0}
};
const hashPassword=(password,salt=crypto.randomBytes(16).toString('hex'))=>({salt,hash:crypto.scryptSync(password,salt,64).toString('hex')});
function verifyPassword(password,u){try{const got=crypto.scryptSync(password,u.salt,64),exp=Buffer.from(u.passwordHash,'hex');return got.length===exp.length&&crypto.timingSafeEqual(got,exp)}catch{return false}}
const normalizeDeleteConfirmation=v=>String(v??'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[إأآ]/g,'ا').replace(/ى/g,'ي').replace(/\s+/g,' ').trim();
async function getIndex(){try{return JSON.parse(await storeGet(usersIndexKey)||'{}')}catch{return {}}}
async function setIndex(x){await storeSet(usersIndexKey,JSON.stringify(x))}
async function ensureConfiguredOwner(user){
 if(!user||!configuredOwnerEmail()||normEmail(user.email)!==configuredOwnerEmail())return user;
 let changed=false;
 if(user.baseRole!=='owner'||user.role!=='owner'){user.baseRole='owner';user.role='owner';changed=true}
 if(process.env.SUPER_ADMIN_NAME&&user.name!==process.env.SUPER_ADMIN_NAME){user.name=String(process.env.SUPER_ADMIN_NAME).trim();changed=true}
 if(!Array.isArray(user.permissions)||!user.permissions.includes('all')){user.permissions=['all'];changed=true}
 user.ownedSchoolIds=Array.isArray(user.ownedSchoolIds)?user.ownedSchoolIds:[];
 if(user.schoolId&&!user.ownedSchoolIds.includes(user.schoolId)){user.ownedSchoolIds.push(user.schoolId);changed=true}
 if(changed)await storeSet(userKey(user.id),JSON.stringify(user));
 return user
}
async function reconcileConfiguredOwner(){const email=configuredOwnerEmail();if(!email)return false;const idx=await getIndex(),id=idx[email];if(!id)return false;const raw=await storeGet(userKey(id));if(!raw)return false;await ensureConfiguredOwner(JSON.parse(raw));console.log('Configured super admin reconciled');return true}
function newSchoolState(name,school=''){return{teacher:name,school,region:'',inspection:'',year:'',term:'',className:'',classNameFr:'',classCode:'',subjects:[],pupils:[],marks:[],terms:[],marksByTerm:{},classes:[],activeClassId:'',classData:{}}}
function ensureSchoolModel(input){const s=structuredClone(input&&typeof input==='object'?input:{}),hasClasses=Array.isArray(s.classes),hasTerms=Array.isArray(s.terms);s.classes=hasClasses?s.classes:[{id:'class-1',name:s.className||'1AF - السنة الأولى ابتدائية',code:s.classCode||'1AF'}];s.terms=hasTerms?s.terms:['الفصل الأول','الفصل الثاني','الفصل الثالث'];s.activeClassId=s.activeClassId&&s.classes.some(c=>c.id===s.activeClassId)?s.activeClassId:(s.classes[0]?.id||'');s.term=s.terms.includes(s.term)?s.term:(s.terms[0]||'');s.classData=s.classData&&typeof s.classData==='object'?s.classData:{};for(const cls of s.classes){const d=s.classData[cls.id]||(s.classData[cls.id]={pupils:[],subjects:[],marksByTerm:{}});d.pupils=Array.isArray(d.pupils)?d.pupils:[];d.subjects=Array.isArray(d.subjects)?d.subjects:[];d.marksByTerm=d.marksByTerm&&typeof d.marksByTerm==='object'?d.marksByTerm:{};if(s.term&&!Array.isArray(d.marksByTerm[s.term]))d.marksByTerm[s.term]=d.pupils.map(()=>d.subjects.map(()=>''))}if(s.activeClassId){const d=s.classData[s.activeClassId]||(s.classData[s.activeClassId]={pupils:[],subjects:[],marksByTerm:{}});s.pupils=structuredClone(d.pupils||[]);s.subjects=structuredClone(d.subjects||[]);s.marksByTerm=structuredClone(d.marksByTerm||{});s.marks=structuredClone((s.term&&d.marksByTerm?.[s.term])||[]);const cls=s.classes.find(x=>x.id===s.activeClassId);s.className=cls?.name||s.className||'';s.classNameFr=cls?.nameFr||s.classNameFr||'';s.classCode=cls?.code||s.classCode||''}else{s.pupils=[];s.subjects=[];s.marksByTerm={};s.marks=[];s.className='';s.classNameFr='';s.classCode=''}return s}
async function repairStructureIfNeeded(schoolId,legacyRaw=null){
 if(!pool)return{classes:Array.isArray(legacyRaw?.classes)?structuredClone(legacyRaw.classes):[],terms:Array.isArray(legacyRaw?.terms)?structuredClone(legacyRaw.terms):[],activeClassId:legacyRaw?.activeClassId||'',term:legacyRaw?.term||''};
 const q=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[schoolId]),original=q.rows[0]?.data||{},legacyClasses=Array.isArray(legacyRaw?.classes)?structuredClone(legacyRaw.classes):[],legacyTerms=Array.isArray(legacyRaw?.terms)?structuredClone(legacyRaw.terms):[],legacyData=legacyRaw?.classData&&typeof legacyRaw.classData==='object'?legacyRaw.classData:{};
 let classes=Array.isArray(original.classes)?structuredClone(original.classes):[],terms=Array.isArray(original.terms)?structuredClone(original.terms):[],changed=!q.rowCount;
 if(!classes.length&&legacyClasses.length){classes=legacyClasses;changed=true}
 if(!classes.length){
  const dbIds=(await pool.query(`SELECT class_id FROM nataiji_class_settings WHERE school_id=$1 UNION SELECT class_id FROM nataiji_pupils WHERE school_id=$1 UNION SELECT class_id FROM nataiji_subjects WHERE school_id=$1 UNION SELECT class_id FROM nataiji_marks WHERE school_id=$1`,[schoolId])).rows.map(x=>String(x.class_id||'')).filter(Boolean),legacyIds=Object.keys(legacyData).map(String).filter(Boolean),fallbackId=String(legacyRaw?.activeClassId||'').trim(),ids=[...new Set([...dbIds,...legacyIds,...(fallbackId?[fallbackId]:[])])];
  if(ids.length){const settings=(await pool.query('SELECT class_id,data FROM nataiji_class_settings WHERE school_id=$1',[schoolId])).rows,map=new Map(settings.map(x=>[String(x.class_id),x.data||{}])),legacyMap=new Map(legacyClasses.map(x=>[String(x.id),x]));classes=ids.map(id=>{const m=map.get(id)||{},old=legacyMap.get(id)||{},isActive=id===String(legacyRaw?.activeClassId||''),code=String(m.classCode||old.code||(isActive?legacyRaw?.classCode:'')||'').trim(),name=String(m.className||old.name||(isActive?legacyRaw?.className:'')||code||'قسم').trim();return{id,name,nameFr:String(m.classNameFr??old.nameFr??(isActive?legacyRaw?.classNameFr:'')??'').trim(),code}});changed=true}
 }
 if(!terms.length&&legacyTerms.length){terms=legacyTerms;changed=true}
 if(!terms.length){
  const fromLegacy=new Set();
  for(const d of Object.values(legacyData)){if(d?.marksByTerm&&typeof d.marksByTerm==='object')for(const t of Object.keys(d.marksByTerm))if(String(t).trim())fromLegacy.add(String(t).trim())}
  if(legacyRaw?.marksByTerm&&typeof legacyRaw.marksByTerm==='object')for(const t of Object.keys(legacyRaw.marksByTerm))if(String(t).trim())fromLegacy.add(String(t).trim());
  const rows=(await pool.query("SELECT DISTINCT term FROM nataiji_marks WHERE school_id=$1 AND COALESCE(term,'')<>'' ORDER BY term",[schoolId])).rows;
  terms=[...new Set([...fromLegacy,...rows.map(x=>String(x.term||'').trim()).filter(Boolean)])];
  if(!terms.length&&classes.length)terms=['الفصل الأول','الفصل الثاني','الفصل الثالث'];
  if(terms.length)changed=true
 }
 const activeClassId=classes.some(x=>x.id===original.activeClassId)?original.activeClassId:(classes.some(x=>x.id===legacyRaw?.activeClassId)?legacyRaw.activeClassId:(classes[0]?.id||'')),term=terms.includes(original.term)?original.term:(terms.includes(legacyRaw?.term)?legacyRaw.term:(terms[0]||'')),fixed={...original,classes,terms,activeClassId,term};
 if(activeClassId!==original.activeClassId||term!==original.term)changed=true;
 if(changed){await pool.query('INSERT INTO nataiji_structure(school_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(school_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()',[schoolId,JSON.stringify(fixed)]);console.log('nataiji structure repaired',schoolId,classes.length,terms.length)}
 return fixed
}
async function loadDurableSchoolStructure(schoolId){
 let legacy=null;
 try{const raw=await storeGet(schoolKey(schoolId));if(raw)legacy=JSON.parse(raw)}catch{}
 return repairStructureIfNeeded(schoolId,legacy)
}
async function ensureUsableWorkspace(user){
 if(!user||typeof user!=='object')return user;
 user.sharedGrants=user.sharedGrants&&typeof user.sharedGrants==='object'?user.sharedGrants:{};
 user.workspaceSelections=user.workspaceSelections&&typeof user.workspaceSelections==='object'?user.workspaceSelections:{};
 let changed=false;
 if(user.activeSharedGrant){
  const local=user.sharedGrants[user.activeSharedGrant],raw=local?await storeGet(grantKey(user.activeSharedGrant)):null;
  let revoked=false;try{revoked=!raw||JSON.parse(raw).revoked===true}catch{revoked=true}
  if(!local||revoked){if(local)delete user.sharedGrants[user.activeSharedGrant];user.activeSharedGrant='';changed=true}
 }
 if(!user.activeSharedGrant&&user.workspaceMode!=='owned'&&Object.keys(user.sharedGrants).length){
  let ownHasClasses=false;
  try{
   if(isOwnerRole(user.baseRole||user.role)&&user.schoolId){
    const legacyRaw=await storeGet(schoolKey(user.schoolId)),legacy=legacyRaw?JSON.parse(legacyRaw):null;
    if(pool){const st=await repairStructureIfNeeded(user.schoolId,legacy);ownHasClasses=Array.isArray(st.classes)&&st.classes.length>0}
    else{const s=ensureSchoolModel(legacy||{});ownHasClasses=Array.isArray(s.classes)&&s.classes.length>0}
   }
  }catch(e){console.error('workspace fallback inspection failed',user.id,e);ownHasClasses=true}
  if(!ownHasClasses){
   for(const g of Object.values(user.sharedGrants)){
    if(!g?.grantId||!Object.keys(g.classAccess||{}).length)continue;
    const raw=await storeGet(grantKey(g.grantId));if(!raw)continue;
    let live;try{live=JSON.parse(raw)}catch{continue}if(live.revoked)continue;
    user.activeSharedGrant=g.grantId;user.workspaceMode='shared';
    const k='shared:'+g.grantId;if(!user.workspaceSelections[k])user.workspaceSelections[k]={classId:Object.keys(g.classAccess||{})[0]||'',term:''};
    changed=true;break
   }
  }
 }
 if(changed)await storeSet(userKey(user.id),JSON.stringify(user));
 return user
}
function canonicalIncoming(input){const s=ensureSchoolModel(input),id=s.activeClassId;if(!id){s.savedAt=new Date().toISOString();return s}const d=s.classData[id]||(s.classData[id]={pupils:[],subjects:[],marksByTerm:{}});if(Array.isArray(input.pupils))d.pupils=structuredClone(input.pupils);if(Array.isArray(input.subjects))d.subjects=structuredClone(input.subjects);d.marksByTerm=d.marksByTerm&&typeof d.marksByTerm==='object'?d.marksByTerm:{};if(input.marksByTerm&&typeof input.marksByTerm==='object')d.marksByTerm={...d.marksByTerm,...structuredClone(input.marksByTerm)};if(Array.isArray(input.marks))d.marksByTerm[s.term]=structuredClone(input.marks);s.classData[id]=d;s.pupils=structuredClone(d.pupils);s.subjects=structuredClone(d.subjects);s.marksByTerm=structuredClone(d.marksByTerm);s.marks=structuredClone(d.marksByTerm[s.term]||d.pupils.map(()=>d.subjects.map(()=>'')));const c=s.classes.find(x=>x.id===id);if(c){if(s.className)c.name=s.className;if(s.classNameFr)c.nameFr=s.classNameFr;if(s.classCode)c.code=s.classCode}s.savedAt=new Date().toISOString();return s}
function classAccessMap(user){
 const out={};
 if(user?.classAccess&&typeof user.classAccess==='object'){
  for(const [classId,scope] of Object.entries(user.classAccess)){if(!classId)continue;out[classId]={allSubjects:scope?.allSubjects===true,subjectIds:[...new Set((Array.isArray(scope?.subjectIds)?scope.subjectIds:[]).map(String))],hiddenSubjectIds:[...new Set((Array.isArray(scope?.hiddenSubjectIds)?scope.hiddenSubjectIds:[]).map(String))],fullClass:scope?.fullClass===true}}
 }
 if(!Object.keys(out).length){
  for(const classId of Array.isArray(user?.classIds)?user.classIds:[])out[classId]={allSubjects:user?.allSubjects!==false,subjectIds:[...new Set((Array.isArray(user?.subjectIds)?user.subjectIds:[]).map(String))]}
 }
 return out
}
function assignedClassIds(user,s){const access=classAccessMap(user),requested=Object.keys(access),existing=requested.filter(id=>s.classes.some(c=>c.id===id));return existing.length?existing:(Array.isArray(user.classIds)?user.classIds:[]).filter(id=>s.classes.some(c=>c.id===id))}
function resolveTeacherMutationClass(user,structure,requestedClassId=''){
 const classes=Array.isArray(structure?.classes)?structure.classes:[],requested=String(requestedClassId||'').trim(),allowed=(user?.role==='admin'?classes.map(x=>String(x.id)):assignedClassIds(user,{classes}).map(String)),existing=new Set(classes.map(x=>String(x.id)));
 if(requested&&allowed.includes(requested))return{ok:true,classId:requested,allowed};
 if(requested&&existing.has(requested))return{ok:false,error:user?.role==='teacher'?'forbidden_class':'invalid_class',allowed};
 if(user?.role==='teacher'){
  const preferred=String(user?.preferredClassId||'').trim();
  if(preferred&&allowed.includes(preferred))return{ok:true,classId:preferred,allowed,recoveredStaleClass:!!requested};
  if(allowed.length===1)return{ok:true,classId:allowed[0],allowed,recoveredStaleClass:!!requested}
 }
 if(!requested){
  const active=String(structure?.activeClassId||'').trim();
  if(active&&allowed.includes(active))return{ok:true,classId:active,allowed};
  if(allowed.length===1)return{ok:true,classId:allowed[0],allowed}
 }
 return{ok:false,error:user?.role==='teacher'?'forbidden_class':'invalid_class',allowed}
}
function subjectScopeFor(user,classId){const map=classAccessMap(user);return map[classId]||null}
function subjectAllowed(user,classId,subjectId){if(user?.role==='admin')return true;const scope=subjectScopeFor(user,classId);return !!scope&&(scope.allSubjects!==false||new Set(scope.subjectIds||[]).has(String(subjectId)))}
function teacherView(full,user,requestedClassId='',requestedTerm=''){
 const s=ensureSchoolModel(full),ids=assignedClassIds(user,s),wantedClass=String(requestedClassId||user?.preferredClassId||''),id=ids.includes(wantedClass)?wantedClass:ids[0]||'',cls=s.classes.find(x=>x.id===id),d=id?s.classData[id]:null,wantedTerm=String(requestedTerm||user?.preferredTerm||''),term=s.terms.includes(wantedTerm)?wantedTerm:s.term;
 const scope=subjectScopeFor(user,id)||{allSubjects:false,subjectIds:[],hiddenSubjectIds:[]},editable=new Set(scope.subjectIds||[]),hidden=new Set(scope.hiddenSubjectIds||[]),allSubjects=Array.isArray(d?.subjects)?d.subjects:[],subjectIndexes=[];
 allSubjects.forEach((sub,i)=>{if(!hidden.has(String(sub?.[4]||'')))subjectIndexes.push(i)});
 const subjects=subjectIndexes.map(i=>allSubjects[i]),marksByTerm={};
 for(const [t,matrix] of Object.entries(d?.marksByTerm||{}))marksByTerm[t]=(Array.isArray(matrix)?matrix:[]).map(row=>subjectIndexes.map(j=>row?.[j]??''));
 const visibleSubjectIds=subjects.map(x=>String(x?.[4]||'')),editableSubjectIds=scope.allSubjects!==false?visibleSubjectIds:visibleSubjectIds.filter(x=>editable.has(x));
 return{...s,teacher:user.name,classes:s.classes.filter(x=>ids.includes(x.id)),activeClassId:id,term,className:cls?.name||'',classNameFr:cls?.nameFr||'',classCode:cls?.code||'',classData:id?{[id]:{...(d||{}),subjects,marksByTerm}}:{},pupils:d?.pupils||[],subjects,marksByTerm,marks:marksByTerm[term]||[],accessMeta:{shared:true,editableSubjectIds,hiddenSubjectIds:[...hidden],fullClass:!!scope.fullClass}}
}
async function createSession(res,user){const token=crypto.randomBytes(32).toString('hex');await storeSet(sessionKey(token),JSON.stringify(safeUser(user)),SESSION_TTL);res.cookie('nataiji_session',token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',maxAge:SESSION_TTL*1000,path:'/'});return safeUser(user)}
async function auth(req,res,next){const token=parseCookies(req).nataiji_session;if(!token)return res.status(401).json({error:'unauthorized'});const raw=await storeGet(sessionKey(token));if(!raw)return res.status(401).json({error:'session_expired'});let session;try{session=JSON.parse(raw)}catch{return res.status(401).json({error:'session_expired'})}const userRaw=await storeGet(userKey(session.id));if(!userRaw){await storeDel(sessionKey(token));return res.status(401).json({error:'session_expired'})}let user=JSON.parse(userRaw);if(user.suspended){await storeDel(sessionKey(token));return res.status(403).json({error:'account_suspended'})}if((Number(user.sessionVersion)||0)!==(Number(session.sessionVersion)||0)){await storeDel(sessionKey(token));return res.status(401).json({error:'session_expired'})}user=await ensureConfiguredOwner(user);user=await ensureUsableWorkspace(user);req.user=safeUser(user);await storeSet(sessionKey(token),JSON.stringify(req.user),SESSION_TTL);next()}
const adminOnly=(req,res,next)=>req.user?.role==='admin'?next():res.status(403).json({error:'forbidden'});
const ownerOnly=(req,res,next)=>req.user?.isSuperAdmin?next():res.status(403).json({error:'forbidden'});
async function migrateTeacherAssignment(user){if(user.role!=='teacher'||(Array.isArray(user.classIds)&&user.classIds.length))return user;const raw=await storeGet(schoolKey(user.schoolId));const s=ensureSchoolModel(raw?JSON.parse(raw):{});user.classIds=[s.activeClassId||s.classes[0]?.id].filter(Boolean);await storeSet(userKey(user.id),JSON.stringify(user));return user}
const htmlEscape=v=>String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function sendResetEmail(user,link,lang){const key=process.env.RESEND_API_KEY,from=process.env.RESET_FROM_EMAIL;if(!key||!from)throw Object.assign(new Error('email_service_unconfigured'),{code:'email_service_unconfigured'});const fr=lang==='fr',subject=fr?'Réinitialisation de votre mot de passe Nataiji':'استعادة كلمة مرور نتائجي',hello=fr?`Bonjour ${htmlEscape(user.name)},`:`مرحبًا ${htmlEscape(user.name)}،`,intro=fr?'Une demande de réinitialisation du mot de passe de votre compte Nataiji a été reçue.':'تم استلام طلب لاستعادة كلمة مرور حسابك في نتائجي.',cta=fr?'Réinitialiser le mot de passe':'استعادة كلمة المرور',ignore=fr?'Ce lien expire dans 30 minutes. Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail.':'تنتهي صلاحية هذا الرابط خلال 30 دقيقة. إذا لم تطلب ذلك، تجاهل هذه الرسالة.';const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({from,to:[user.email],subject,html:`<div style="font-family:Arial,sans-serif;line-height:1.7;max-width:560px;margin:auto"><h2>Nataiji | نتائجي</h2><p>${hello}</p><p>${intro}</p><p><a href="${htmlEscape(link)}" style="display:inline-block;background:#1288dd;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none">${cta}</a></p><p>${ignore}</p></div>`})});if(!r.ok)throw Object.assign(new Error('email_delivery_failed'),{code:'email_delivery_failed',status:r.status})}

app.get('/health',async(_req,res)=>{let databaseOk=false;if(pool){try{await pool.query('SELECT 1');databaseOk=true}catch{databaseOk=false}}const durable=storage==='postgres'||storage==='redis',ok=process.env.NODE_ENV==='production'?durable&&databaseOk:durable||storage==='memory';res.status(ok?200:503).json({ok,app:'نتائجي',storage,databaseOk,emailConfigured:Boolean(process.env.RESEND_API_KEY&&process.env.RESET_FROM_EMAIL),superAdminConfigured:Boolean(configuredOwnerEmail())})});
app.get('/api/auth/status',async(req,res)=>{const idx=await getIndex(),token=parseCookies(req).nataiji_session;let user=null;if(token){const raw=await storeGet(sessionKey(token));if(raw){try{const session=JSON.parse(raw),uRaw=await storeGet(userKey(session.id));if(uRaw){let u=JSON.parse(uRaw);if(!u.suspended&&(Number(u.sessionVersion)||0)===(Number(session.sessionVersion)||0)){u=await ensureConfiguredOwner(u);u=await ensureUsableWorkspace(u);user=safeUser(u)}}}catch{}}}res.json({initialized:Object.keys(idx).length>0,canRegister:true,user,storage,emailConfigured:Boolean(process.env.RESEND_API_KEY&&process.env.RESET_FROM_EMAIL)})});
app.post('/api/auth/register',registerRate,async(req,res)=>{
 const idx=await getIndex(),name=String(req.body?.name||'').trim(),identifier=String(req.body?.identifier??req.body?.email??'').trim(),phone=localLoginPhone(identifier),email=phone?'':normEmail(identifier),password=String(req.body?.password||''),school=String(req.body?.school||'').trim();
 if(!name||name.length>160||(!phone&&!validEmail(email))||password.length<8||password.length>256)return res.status(400).json({error:'invalid_input'});
 const loginKey=phone?'phone:'+phone:email;
 if(idx[loginKey])return res.status(409).json({error:phone?'phone_exists':'email_exists'});
 const id=crypto.randomUUID(),schoolId=crypto.randomUUID(),hp=hashPassword(password);
 // A phone-only registration uses the number as an unverified sign-in identifier.
 // Ownership is NOT asserted; SMS recovery and verified-phone actions stay disabled.
 const owner=Boolean(email&&configuredOwnerEmail()&&email===configuredOwnerEmail());
 const user={id,name:owner&&process.env.SUPER_ADMIN_NAME?String(process.env.SUPER_ADMIN_NAME).trim():name,email,phone:phone||'',phoneSignInEnabled:!!phone,phoneVerified:false,role:owner?'owner':'admin',baseRole:owner?'owner':'admin',profileType:owner?'owner':'',needsProfileChoice:!owner,schoolId,ownedSchoolIds:[schoolId],sharedGrants:{},activeSharedGrant:'',permissions:['all'],classIds:[],sessionVersion:0,salt:hp.salt,passwordHash:hp.hash};
 const fresh=newSchoolState(name,school);
 await storeSet(userKey(id),JSON.stringify(user));idx[loginKey]=id;await setIndex(idx);await storeSet(schoolKey(schoolId),JSON.stringify(fresh));
 if(pool){
  await pool.query('INSERT INTO nataiji_school_settings(school_id,data) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING',[schoolId,JSON.stringify({school,schoolFr:'',region:'',regionFr:'',inspection:'',inspectionFr:'',year:'',onboardingComplete:false})]);
  await pool.query('INSERT INTO nataiji_structure(school_id,data) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING',[schoolId,JSON.stringify({classes:[],terms:[],activeClassId:'',term:''})])
 }
 res.status(201).json({user:await createSession(res,user)})
});
app.post('/api/auth/login',loginRate,async(req,res)=>{
 const identifier=String(req.body?.identifier??req.body?.email??'').trim(),phone=localLoginPhone(identifier),email=phone?'':normEmail(identifier),password=String(req.body?.password||''),idx=await getIndex(),id=phone?idx['phone:'+phone]:validEmail(email)?idx[email]:null;
 if(!id||password.length>256)return res.status(401).json({error:'bad_credentials'});
 const raw=await storeGet(userKey(id));if(!raw)return res.status(401).json({error:'bad_credentials'});
 let user=JSON.parse(raw);
 // Verified aliases and phone-only usernames are distinct; never treat an unverified username as proof of ownership.
 if(phone&&(localLoginPhone(user.phone)!==phone||(user.phoneVerified!==true&&user.phoneSignInEnabled!==true)))return res.status(401).json({error:'bad_credentials'});
 if(!verifyPassword(password,user))return res.status(401).json({error:'bad_credentials'});
 if(user.suspended)return res.status(403).json({error:'account_suspended'});
 user=await ensureConfiguredOwner(user);user=await migrateTeacherAssignment(user);user=await ensureUsableWorkspace(user);
 res.json({user:await createSession(res,user)})
});
app.get('/api/schools',auth,async(req,res)=>{
 const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});const u=JSON.parse(raw),ids=[...new Set(Array.isArray(u.ownedSchoolIds)?u.ownedSchoolIds:(u.role==='admin'&&u.schoolId?[u.schoolId]:[]))],schools=[];
 if(pool)for(const id of ids){const q=await pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[id]),d=q.rows[0]?.data||{};schools.push({id,name:d.school||'مدرسة بدون اسم',nameFr:d.schoolFr||'',active:id===u.schoolId,owned:true})}
 res.json({ok:true,schools})
});
app.post('/api/schools',auth,async(req,res)=>{
 const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});const u=JSON.parse(raw);if(u.role!=='admin')return res.status(403).json({error:'forbidden'});
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const name=String(req.body?.name||'').trim(),nameFr=String(req.body?.nameFr||'').trim();if(!name)return res.status(400).json({error:'school_name_required'});
 const id=crypto.randomUUID(),fresh=newSchoolState(u.name,name),client=await pool.connect();
 try{await client.query('BEGIN');await client.query('INSERT INTO nataiji_school_settings(school_id,data) VALUES($1,$2::jsonb)',[id,JSON.stringify({school:name,schoolFr:nameFr,region:'',regionFr:'',inspectionFr:'',inspection:'',year:'',onboardingComplete:true})]);await client.query('INSERT INTO nataiji_structure(school_id,data) VALUES($1,$2::jsonb)',[id,JSON.stringify({classes:[],terms:[],activeClassId:'',term:''})]);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 await storeSet(schoolKey(id),JSON.stringify(fresh));u.ownedSchoolIds=[...new Set([...(u.ownedSchoolIds||[u.schoolId]),id])];u.schoolId=id;await storeSet(userKey(u.id),JSON.stringify(u));res.status(201).json({ok:true,school:{id,name,nameFr,active:true},user:safeUser(u)})
});
app.post('/api/schools/switch',auth,async(req,res)=>{
 const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});const u=JSON.parse(raw),id=String(req.body?.schoolId||''),baseRole=u.baseRole||u.role,ownedIds=Array.isArray(u.ownedSchoolIds)&&u.ownedSchoolIds.length?u.ownedSchoolIds:(isOwnerRole(baseRole)&&u.schoolId?[u.schoolId]:[]),owned=new Set(ownedIds);
 if(!owned.has(id))return res.status(403).json({error:'forbidden_school'});u.schoolId=id;u.activeSharedGrant='';u.workspaceMode='owned';await storeSet(userKey(u.id),JSON.stringify(u));res.json({ok:true,user:safeUser(u)})
});
app.post('/api/auth/logout',auth,async(req,res)=>{await storeDel(sessionKey(parseCookies(req).nataiji_session));res.clearCookie('nataiji_session',{path:'/'});res.json({ok:true})});
app.post('/api/account/profile-type',auth,async(req,res)=>{
 const type=String(req.body?.type||'').trim();if(!['teacher','professor','director'].includes(type))return res.status(400).json({error:'invalid_profile_type'});
 const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});const user=JSON.parse(raw),base=user.baseRole||user.role;
 if(base==='owner')return res.status(403).json({error:'forbidden'});
 if(user.profileType===type&&user.needsProfileChoice!==true)return res.json({ok:true,user:safeUser(user)});
 if(user.needsProfileChoice!==true)return res.status(409).json({error:'profile_type_locked'});
 if(type==='teacher'){user.profileType='teacher';user.needsProfileChoice=false}
 else if(type==='director'){user.profileType='director';user.needsProfileChoice=false;user.role='admin';user.baseRole='admin';user.permissions=['all'];user.classIds=[];user.classAccess={};user.subjectIds=[];user.sharedGrants={};user.activeSharedGrant='';user.workspaceMode='owned'}
 else{
  const seeded=[...new Set((Array.isArray(user.ownedSchoolIds)?user.ownedSchoolIds:(user.schoolId?[user.schoolId]:[])).map(String).filter(Boolean))];
  if(pool)for(const schoolId of seeded)if(await schoolHasDurableContent(schoolId))return res.status(409).json({error:'profile_type_school_has_data'});
  user.profileType='professor';user.needsProfileChoice=false;user.role='professor';user.baseRole='professor';user.permissions=['professor'];user.classIds=[];user.classAccess={};user.subjectIds=[];user.sharedGrants={};user.activeSharedGrant='';user.workspaceMode='professor';
  if(pool)await pool.query('INSERT INTO nataiji_professor_profiles(user_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(user_id) DO NOTHING',[user.id,JSON.stringify(emptyProfessorProfile())]);
  // Never delete school rows during profile selection. Empty registration shells
  // may be orphaned, but preserving data is safer than any destructive cleanup.
  user.ownedSchoolIds=[];user.schoolId=''
 }
 await storeSet(userKey(user.id),JSON.stringify(user));res.json({ok:true,user:await createSession(res,user)})
});
// Only a director of an established collège or lycée can open their own
// professor workspace. The session remains a director/admin elsewhere.
async function professorSpaceActor(req,res,next){
 try{
  if(req.user?.role==='professor')return next();
  if(req.user?.role!=='admin'||req.user?.profileType!=='director'||req.user?.activeSharedGrant||!pool||!req.user?.schoolId)return next();
  const access=await pool.query("SELECT id FROM nataiji_director_institutions WHERE director_user_id=$1 AND id=$2 AND level IN ('middle','secondary') LIMIT 1",[req.user.id,req.user.schoolId]);
  if(access.rowCount)req.user={...req.user,role:'professor'};
  next();
 }catch(error){next(error)}
}
app.get('/api/professor/catalog',auth,professorSpaceActor,(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});
 res.json({ok:true,catalog:professorCatalog()})
});
app.get('/api/professor/profile',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 let profile=await loadProfessorProfile(req.user.id),revision=professorProfileRevision(profile),classLinks=await professorClassLinks(profile,req.user.id);profile=cleanProfessorProfile(profile);
 res.json({ok:true,profile,classLinks,revision})
});
app.put('/api/professor/profile',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const before=await loadProfessorProfile(req.user.id),incoming={...(req.body?.profile||{})};
 // Older cached clients do not know these fields; preserve them when omitted.
 for(const key of ['wilaya','wilayaFr','district','districtFr','onboardingComplete'])if(!Object.hasOwn(incoming,key))incoming[key]=before[key];
 if(Array.isArray(incoming.classes)){
  const modes=new Map(before.classes.map(c=>[c.id,c.managementMode]));
  incoming.classes=incoming.classes.map(c=>c&&!Object.hasOwn(c,'managementMode')&&modes.has(c.id)?{...c,managementMode:modes.get(c.id)}:c);
 }
 if(Array.isArray(incoming.assignments)&&incoming.assignments.length>160)return res.status(400).json({error:'professor_assignment_limit'});
 if(incoming.classes?.length>80||Array.isArray(incoming.classes)&&incoming.classes.some(cls=>cls?.students?.length>800))return res.status(409).json({error:'professor_roster_capacity'});
 const candidate=preserveArchivedAssignments(before,cleanProfessorProfile(incoming));
 if(before.classes.some(c=>c.sharedClassId&&!candidate.classes.some(n=>n.id===c.id))||before.assignments.some(a=>before.classes.some(c=>c.id===a.classId&&c.sharedClassId)&&!candidate.assignments.some(n=>n.id===a.id)))return res.status(409).json({error:'use_collaboration_actions'});
 const conflict=await professorSharedSubjectConflict(req.user.id,before,candidate);
 if(conflict)return res.status(409).json({error:'shared_subject_taken',subject:conflict.subject,subjectKey:conflict.subjectKey,sharedClassId:conflict.sharedClassId});
 try{
  const profile=await saveProfessorProfile(req.user.id,candidate,{webWrite:true,revision:req.body?.revision,removal:req.body?.removal}),revision=professorProfileRevision(profile),classLinks=await professorClassLinks(profile,req.user.id);
  res.json({ok:true,profile:cleanProfessorProfile(profile),classLinks,revision});
 }catch(err){
  if(err.professorConflict)return res.status(409).json({error:'shared_subject_taken',...err.professorConflict});
  if(err.status===409)return res.status(409).json({error:err.message});
  throw err;
 }
});
app.put('/api/professor/classes/:classId/roster',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const raw=req.body?.changes??[],removeStudentId=req.body?.removeStudentId,operationId=req.body?.operationId;
 if(operationId!==undefined&&(typeof operationId!=='string'||!operationId.trim()||operationId.length>512))return res.status(400).json({error:'invalid_roster_operation_id'});
 const removing=typeof removeStudentId==='string'&&removeStudentId.length>0&&removeStudentId.length<=120;
 if(!Array.isArray(raw)||(!raw.length&&!removing)||raw.length&&removeStudentId!==undefined||raw.length>800||raw.some(x=>!x?.student||!Object.hasOwn(x,'expected')))return res.status(400).json({error:'invalid_professor_roster'});
 const changes=raw.map(row=>({student:professorStudentData(row.student),expected:row.expected==null?null:professorStudentData(row.expected),autoCall:row.autoCall===true}));
 if(changes.some(({student,expected})=>!student.id||!student.name||!student.callNumber||expected&&expected.id!==student.id)||new Set(changes.map(x=>x.student.id)).size!==changes.length)return res.status(400).json({error:'invalid_professor_roster'});
 const userId=req.user.id,client=await pool.connect();
 try{
  await client.query('BEGIN');
  const locked=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[userId]);
  const profile=cleanProfessorProfile(locked.rows[0]?.data),cls=profile.classes.find(c=>c.id===req.params.classId);
  if(!cls)throw Object.assign(Error('professor_class_not_found'),{status:404});
  const before=structuredClone(profile),previousRevision=professorProfileRevision(profile);
  let room;
  if(cls.sharedClassId){
   const result=await client.query('SELECT c.data,m.role FROM nataiji_professor_classrooms c JOIN nataiji_professor_class_members m ON m.class_id=c.class_id AND m.user_id=$2 WHERE c.class_id=$1 FOR UPDATE OF c',[cls.sharedClassId,userId]);
   room=result.rows[0];
   if(room?.role!=='owner')throw Object.assign(Error('forbidden'),{status:403});
   applyProfessorSharedClassData(cls,room.data);
  }
  // Profile and shared-room locks serialize writes before checking the durable receipt.
  // Scope by authenticated actor and class; never trust the client key as a database key.
  const receiptKey=operationId===undefined?null:'professor-roster-operation:'+digest(JSON.stringify([userId,cls.id,cls.sharedClassId||null,operationId]));
  const fingerprint=digest(JSON.stringify({changes,removeStudentId}));
  if(receiptKey){
   const receiptRow=await client.query('SELECT value FROM kv_store WHERE key=$1',[receiptKey]);
   if(receiptRow.rowCount){
    const receipt=JSON.parse(receiptRow.rows[0].value);
    if(receipt.fingerprint!==fingerprint)throw Object.assign(Error('professor_roster_operation_conflict'),{status:409});
    // Return the original acknowledgement, but force the client to refresh
    // authoritative state rather than overlay an obsolete roster revision.
    await client.query('COMMIT');
    return res.json({...receipt.response,previousRevision:null,replayed:true});
   }
  }
  const existingIds=new Set(cls.students.map(student=>student.id));
  const removed=await removedPupilKeys(client,changes.filter(({student})=>!existingIds.has(student.id)).map(({student})=>removedProfessorPupilKey(userId,cls,student.id)));
  if(removed.size)throw Object.assign(Error('professor_roster_conflict'),{status:409});
  const result=removing?removeAndRenumberProfessorPupil(cls.students,removeStudentId):applyRosterChanges(cls.students,changes);
  if(JSON.stringify(cls.students)!==JSON.stringify(result.students)){
   cls.students=result.students;
   if(removing){
    await recordRemovedPupil(client,removedProfessorPupilKey(userId,cls,removeStudentId));
    for(const assignment of profile.assignments)if(assignment.classId===cls.id)delete profile.marks[assignment.id]?.[removeStudentId];
   }
   await archiveProfessorProfileVersion(userId,client,'before-roster-save',before);
   if(room)await client.query('UPDATE nataiji_professor_classrooms SET data=$2::jsonb,updated_at=now() WHERE class_id=$1',[cls.sharedClassId,JSON.stringify({...room.data,...professorSharedClassData(cls)})]);
   await client.query('UPDATE nataiji_professor_profiles SET data=$2::jsonb,updated_at=now() WHERE user_id=$1',[userId,JSON.stringify(profile)]);
  }
  const response={ok:true,classId:cls.id,count:result.students.length,studentIds:result.students.map(x=>x.id),changed:result.changed,...(removing?{removedStudentId:removeStudentId}:{}),previousRevision,revision:professorProfileRevision(profile)};
  if(receiptKey)await client.query('INSERT INTO kv_store(key,value) VALUES($1,$2)',[receiptKey,JSON.stringify({fingerprint,response})]);
  await client.query('COMMIT');
  res.json(response);
 }catch(error){
  await client.query('ROLLBACK');
  if(error.status)return res.status(error.status).json({error:error.message});
  throw error;
 }finally{client.release()}
});
app.get('/api/professor/integrity',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const profile=await loadProfessorProfile(req.user.id),assignments=(profile.assignments||[]).length,students=(profile.classes||[]).reduce((n,c)=>n+(c.students||[]).length,0);
 let gradeRecords=0,enteredValues=0;for(const rows of Object.values(profile.marks||{}))for(const row of Object.values(rows||{}))for(const rec of Object.values(row?.terms||{})){gradeRecords++;const tests=Array.isArray(rec?.tests)?rec.tests:[];if(String(tests[0]??'')!=='')enteredValues++;if(String(rec?.exam??'')!=='')enteredValues++}
 const history=(await pool.query('SELECT count(*)::int AS n,max(created_at) AS latest FROM nataiji_professor_grade_history WHERE user_id=$1',[req.user.id])).rows[0]||{};
 const versions=(await pool.query('SELECT count(*)::int AS n,max(created_at) AS latest FROM nataiji_professor_profile_versions WHERE user_id=$1',[req.user.id])).rows[0]||{};
 res.json({ok:true,assignments,students,gradeRecords,enteredValues,gradeHistoryCount:Number(history.n)||0,latestGradeHistory:history.latest||null,profileVersionCount:Number(versions.n)||0,latestProfileVersion:versions.latest||null})
});
app.put('/api/professor/assignments/:assignmentId/grades',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const assignmentId=String(req.params.assignmentId||'').trim(),term=Number(req.body?.term),rows=Array.isArray(req.body?.rows)&&req.body.rows.length<=800?req.body.rows:null;
 if(!assignmentId||![1,2,3].includes(term)||!rows)return res.status(400).json({error:'invalid_professor_grades'});
 const cleanGrade=v=>{const raw=String(v??'').trim(),n=Number(raw.replace(',','.'));if(raw==='')return'';if(professorResultAbsent(raw))return'ABSENT';return Number.isFinite(n)?String(Math.max(0,Math.min(20,n))):''};
 const validGrade=v=>{const raw=String(v??'').trim(),n=Number(raw.replace(',','.'));return raw===''||professorResultAbsent(raw)||(Number.isFinite(n)&&n>=0&&n<=20)};
 if(rows.some(r=>!r||!validGrade(r.test)||!validGrade(r.exam)||(r.expected&&(!validGrade(r.expected.test)||!validGrade(r.expected.exam)))))return res.status(400).json({error:'invalid_professor_grades'});
 if(new Set(rows.map(r=>String(r.studentId))).size!==rows.length)return res.status(400).json({error:'duplicate_professor_student'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const locked=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[req.user.id]);
  if(!locked.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'professor_profile_not_found'})}
  const before=cleanProfessorProfile(locked.rows[0].data||{}),assignment=before.assignments.find(x=>String(x.id)===assignmentId);
  if(!assignment||assignment.archived){await client.query('ROLLBACK');return res.status(404).json({error:'professor_assignment_not_found'})}
  const cls=before.classes.find(x=>String(x.id)===String(assignment.classId));
  if(!cls){await client.query('ROLLBACK');return res.status(404).json({error:'professor_class_not_found'})}
  if(String(cls.sharedClassId||'')){
   const room=await client.query('SELECT data FROM nataiji_professor_classrooms WHERE class_id=$1',[String(cls.sharedClassId)]);
   if(room.rowCount)applyProfessorSharedClassData(cls,room.rows[0].data||{})
  }
  const allowed=new Set((cls.students||[]).map(x=>String(x.id))),invalid=rows.find(x=>!allowed.has(String(x?.studentId||'')));
  if(invalid){await client.query('ROLLBACK');return res.status(400).json({error:'professor_student_not_found'})}
  // Compare under the same row lock as the write. A lost response can be
  // retried safely; a newer change from another device is never overwritten.
  const conflicts=[];
  for(const row of rows){
   if(!row.expected)continue;
   const record=before.marks?.[assignmentId]?.[String(row.studentId)]?.terms?.[String(term)]||{};
   const current={test:cleanGrade(record.tests?.[0]),exam:cleanGrade(record.exam)};
   const same=(a,b)=>a.test===cleanGrade(b.test)&&a.exam===cleanGrade(b.exam);
   if(!same(current,row.expected)&&!same(current,row))conflicts.push({studentId:String(row.studentId),current});
  }
  if(conflicts.length){await client.query('ROLLBACK');return res.status(409).json({error:'professor_grade_conflict',conflicts})}
  const next=structuredClone(before);next.classes=before.classes;next.marks=next.marks&&typeof next.marks==='object'?next.marks:{};
  const assignmentMarks=next.marks[assignmentId]&&typeof next.marks[assignmentId]==='object'?next.marks[assignmentId]:{};
  for(const row of rows){
   const studentId=String(row.studentId),current=assignmentMarks[studentId]&&typeof assignmentMarks[studentId]==='object'?assignmentMarks[studentId]:{};
   current.terms=current.terms&&typeof current.terms==='object'?current.terms:{};
   current.terms[String(term)]={tests:[cleanGrade(row.test)],exam:cleanGrade(row.exam)};
   assignmentMarks[studentId]=current
  }
  next.marks[assignmentId]=assignmentMarks;
  const saved=cleanProfessorProfile(next);
  if(JSON.stringify(before)!==JSON.stringify(saved)){
   await archiveProfessorProfileVersion(req.user.id,client,'before-grade-save',before);
  await client.query('UPDATE nataiji_professor_profiles SET data=$2::jsonb,updated_at=now() WHERE user_id=$1',[req.user.id,JSON.stringify(saved)]);
  for(const row of rows){const studentId=String(row.studentId),record=saved.marks?.[assignmentId]?.[studentId]?.terms?.[String(term)]||{};await appendProfessorGradeHistory(client,req.user.id,assignmentId,studentId,term,record)}
  }
  await client.query('COMMIT');
  const verify=await pool.query('SELECT data,updated_at FROM nataiji_professor_profiles WHERE user_id=$1',[req.user.id]),confirmed=cleanProfessorProfile(verify.rows[0]?.data||{});
  const confirmedMarks=confirmed.marks?.[assignmentId]||{},verified=rows.every(row=>{
   const rec=confirmedMarks?.[String(row.studentId)]?.terms?.[String(term)]||{},tests=Array.isArray(rec.tests)?rec.tests:[];
   return String(tests[0]??'')===cleanGrade(row.test)&&String(rec.exam??'')===cleanGrade(row.exam)
  });
  if(!verified)return res.status(409).json({error:'professor_grade_verification_failed'});
  res.json({ok:true,verified:true,rowCount:rows.length,assignmentId,term,marks:req.body?.compact===true?Object.fromEntries(rows.map(row=>[row.studentId,confirmedMarks[row.studentId]])):confirmedMarks,savedAt:verify.rows[0]?.updated_at||new Date().toISOString()})
 }catch(e){try{await client.query('ROLLBACK')}catch{}throw e}finally{client.release()}
});
app.put('/api/professor/assignments/:assignmentId/students/:studentId/grades',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const assignmentId=String(req.params.assignmentId||'').trim(),studentId=String(req.params.studentId||'').trim(),term=Number(req.body?.term);
 if(!assignmentId||!studentId||![1,2,3].includes(term))return res.status(400).json({error:'invalid_professor_grades'});
 const cleanGrade=v=>{const raw=String(v??'').trim(),n=Number(raw.replace(',','.'));if(raw==='')return'';if(professorResultAbsent(raw))return'ABSENT';return Number.isFinite(n)?String(Math.max(0,Math.min(20,n))):''};
 const expected={tests:[cleanGrade(req.body?.test)],exam:cleanGrade(req.body?.exam)},client=await pool.connect();
 try{
  await client.query('BEGIN');
  const locked=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[req.user.id]);
  if(!locked.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'professor_profile_not_found'})}
  const before=cleanProfessorProfile(locked.rows[0].data||{}),assignment=before.assignments.find(x=>String(x.id)===assignmentId);
  if(!assignment||assignment.archived){await client.query('ROLLBACK');return res.status(404).json({error:'professor_assignment_not_found'})}
  const cls=before.classes.find(x=>String(x.id)===String(assignment.classId));
  if(!cls){await client.query('ROLLBACK');return res.status(404).json({error:'professor_class_not_found'})}
  if(String(cls.sharedClassId||'')){
   const room=await client.query('SELECT data FROM nataiji_professor_classrooms WHERE class_id=$1',[String(cls.sharedClassId)]);
   if(room.rowCount)applyProfessorSharedClassData(cls,room.rows[0].data||{})
  }
  if(!(cls.students||[]).some(x=>String(x.id)===studentId)){await client.query('ROLLBACK');return res.status(404).json({error:'professor_student_not_found'})}
  const next=structuredClone(before);next.classes=before.classes;next.marks=next.marks&&typeof next.marks==='object'?next.marks:{};
  const assignmentMarks=next.marks[assignmentId]&&typeof next.marks[assignmentId]==='object'?next.marks[assignmentId]:{},current=assignmentMarks[studentId]&&typeof assignmentMarks[studentId]==='object'?assignmentMarks[studentId]:{};
  current.terms=current.terms&&typeof current.terms==='object'?current.terms:{};
  current.terms[String(term)]=expected;assignmentMarks[studentId]=current;next.marks[assignmentId]=assignmentMarks;
  const saved=cleanProfessorProfile(next);
  if(JSON.stringify(before)!==JSON.stringify(saved))await archiveProfessorProfileVersion(req.user.id,client,'before-student-grade-save',before);
  await client.query('UPDATE nataiji_professor_profiles SET data=$2::jsonb,updated_at=now() WHERE user_id=$1',[req.user.id,JSON.stringify(saved)]);
  await appendProfessorGradeHistory(client,req.user.id,assignmentId,studentId,term,saved.marks?.[assignmentId]?.[studentId]?.terms?.[String(term)]||{});
  await client.query('COMMIT');
  const verify=await pool.query('SELECT data,updated_at FROM nataiji_professor_profiles WHERE user_id=$1',[req.user.id]),confirmed=cleanProfessorProfile(verify.rows[0]?.data||{}),rec=confirmed.marks?.[assignmentId]?.[studentId]?.terms?.[String(term)]||{},tests=Array.isArray(rec.tests)?rec.tests:[];
  const verified=String(tests[0]??'')===String(expected.tests[0]??'')&&String(rec.exam??'')===String(expected.exam??'');
  if(!verified)return res.status(409).json({error:'professor_grade_verification_failed'});
  res.json({ok:true,verified:true,assignmentId,studentId,term,record:rec,savedAt:verify.rows[0]?.updated_at||new Date().toISOString()})
 }catch(e){try{await client.query('ROLLBACK')}catch{}throw e}finally{client.release()}
});
app.post('/api/professor/classes/:localClassId/official-subjects',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const locked=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[req.user.id]);
  const profile=cleanProfessorProfile(locked.rows[0]?.data||{}),cls=profile.classes.find(c=>c.id===req.params.localClassId);
  if(!cls){await client.query('ROLLBACK');return res.status(404).json({error:'professor_class_not_found'})}
  if(cls.sharedClassId||cls.managementMode!=='individual'){
   await client.query('ROLLBACK');return res.status(409).json({error:'individual_mode_required'});
  }
  const level=professorCatalog().levels.find(x=>x.code===cls.levelCode);
  const branch=level?.branches?.find(x=>x.code===cls.branchCode);
  const curriculum=level?.branches?.length?branch?.subjects:level?.subjects;
  if(!curriculum?.length){await client.query('ROLLBACK');return res.status(409).json({error:'professor_curriculum_required'})}
  const existing=new Set(profile.assignments.filter(a=>a.classId===cls.id).map(a=>a.subjectKey));
  if(existing.has('technology')||existing.has('informatics'))existing.add('technology_informatics');
  const additions=curriculum.filter(x=>x.official&&!existing.has(x.key)).map(x=>({
   id:crypto.randomUUID(),classId:cls.id,subject:x.ar,subjectKey:x.key,coefficient:x.coefficient,coefficientSource:'official'
  }));
  if(profile.assignments.length+additions.length>160){
   await client.query('ROLLBACK');return res.status(409).json({error:'professor_assignment_limit'});
  }
  if(additions.length){
   await archiveProfessorProfileVersion(req.user.id,client,'before-add-official-subjects',profile);
   profile.assignments.push(...additions);
   await client.query('UPDATE nataiji_professor_profiles SET data=$2::jsonb,updated_at=now() WHERE user_id=$1',[req.user.id,JSON.stringify(profile)]);
  }
  await client.query('COMMIT');res.json({ok:true,added:additions.length});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
});
app.get('/api/professor/classes/:localClassId/results',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const localClassId=String(req.params.localClassId||''),profile=await loadProfessorProfile(req.user.id),local=profile.classes.find(x=>String(x.id)===localClassId);
 if(!local)return res.status(404).json({error:'professor_class_not_found'});
 const mode=String(req.query.mode||'collective');
 if(!['individual','collective','own'].includes(mode))return res.status(400).json({error:'invalid_report_mode'});
 if(mode==='collective'&&!local.sharedClassId)return res.status(409).json({error:'collective_mode_required'});
 if(mode==='individual'&&(local.sharedClassId||local.managementMode!=='individual'))return res.status(409).json({error:'individual_mode_required'});
 const term=Math.max(1,Math.min(3,Number(req.query.term)||1)),annual=term===3&&req.query.period!=='term';
 const result=await professorAggregatedResults(req.user.id,localClassId,term,{annual,own:mode==='own'});
 if(!result)return res.status(404).json({error:'professor_class_not_found'});
 res.json({ok:true,...result})
});
app.post('/api/professor/classes/:localClassId/share',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const localClassId=String(req.params.localClassId||'');await loadProfessorProfile(req.user.id);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const locked=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[req.user.id]);
  const profile=cleanProfessorProfile(locked.rows[0]?.data||{}),cls=profile.classes.find(x=>x.id===localClassId);
  if(!cls){await client.query('ROLLBACK');return res.status(404).json({error:'professor_class_not_found'})}
  if(cls.sharedClassId){
   const q=await client.query(`SELECT c.class_id,c.join_code,(SELECT count(*)::int FROM nataiji_professor_class_members mm WHERE mm.class_id=c.class_id) AS member_count FROM nataiji_professor_classrooms c JOIN nataiji_professor_class_members m ON m.class_id=c.class_id AND m.user_id=$2 WHERE c.class_id=$1`,[cls.sharedClassId,req.user.id]);
   await client.query('COMMIT');
   if(!q.rowCount)return res.status(409).json({error:'shared_membership_removed'});
   return res.json({ok:true,localClassId,sharedClassId:q.rows[0].class_id,code:q.rows[0].join_code,memberCount:Number(q.rows[0].member_count)||1,profile})
  }
  const sharedClassId=crypto.randomUUID();let code='';
  for(let attempt=0;attempt<8&&!code;attempt++){
   const candidate=professorJoinCode();
   const result=await client.query('INSERT INTO nataiji_professor_classrooms(class_id,owner_user_id,join_code,data) VALUES($1,$2,$3,$4::jsonb) ON CONFLICT (join_code) DO NOTHING RETURNING class_id',[sharedClassId,req.user.id,candidate,JSON.stringify(professorSharedClassData(cls))]);
   if(result.rowCount)code=candidate;
  }
  if(!code){await client.query('ROLLBACK');return res.status(500).json({error:'class_code_generation_failed'})}
  await client.query('INSERT INTO nataiji_professor_class_members(class_id,user_id,role) VALUES($1,$2,$3)',[sharedClassId,req.user.id,'owner']);
  cls.sharedClassId=sharedClassId;
  await client.query('UPDATE nataiji_professor_profiles SET data=$2::jsonb,updated_at=now() WHERE user_id=$1',[req.user.id,JSON.stringify(profile)]);
  await client.query('COMMIT');res.status(201).json({ok:true,localClassId,sharedClassId,code,memberCount:1,profile})
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
});
app.post('/api/professor/classes/join',classJoinRate,auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const code=String(req.body?.code||'').trim().toUpperCase(),requestedLocalId=String(req.body?.localClassId||'').trim();if(!/^CL-(?:[A-F0-9]{8}|[A-F0-9]{32})$/.test(code))return res.status(400).json({error:'invalid_class_code'});
 await loadProfessorProfile(req.user.id);const client=await pool.connect();let profile,cls,shared;
 try{
  await client.query('BEGIN');
  const locked=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[req.user.id]);profile=cleanProfessorProfile(locked.rows[0]?.data||{});
  const cq=await client.query('SELECT class_id,owner_user_id,data FROM nataiji_professor_classrooms WHERE join_code=$1 FOR UPDATE',[code]);
  if(!cq.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'invalid_class_code'})}
  shared=cq.rows[0];const data=shared.data&&typeof shared.data==='object'?shared.data:{};
  if((data.removedUserIds||[]).includes(String(req.user.id))){await client.query('ROLLBACK');return res.status(403).json({error:'shared_membership_removed'})}
  cls=requestedLocalId?profile.classes.find(x=>x.id===requestedLocalId):null;
  const existing=profile.classes.find(x=>x.sharedClassId===shared.class_id);if(existing)cls=existing;
  if(cls&&!cls.sharedClassId&&(cls.students.length||profile.assignments.some(a=>a.classId===cls.id))&&!professorSharedClassSame(cls,data)){await client.query('ROLLBACK');return res.status(409).json({error:'class_contains_records'})}
  if(cls?.sharedClassId&&cls.sharedClassId!==shared.class_id){await client.query('ROLLBACK');return res.status(409).json({error:'professor_class_already_linked'})}
  await archiveProfessorProfileVersion(req.user.id,client,'before-join',profile);
  if(!cls){cls={id:crypto.randomUUID(),name:'قسم',students:[],sharedClassId:shared.class_id};profile.classes.push(cls)}
  const beforeJoin=structuredClone(profile);
  applyProfessorSharedClassData(cls,data);cls.sharedClassId=shared.class_id;
  const conflict=await professorSharedSubjectConflict(req.user.id,beforeJoin,profile,client);
  if(conflict){await client.query('ROLLBACK');return res.status(409).json({error:'shared_subject_taken',...conflict})}
  await client.query('INSERT INTO nataiji_professor_class_members(class_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[shared.class_id,req.user.id,shared.owner_user_id===req.user.id?'owner':'member']);
  await client.query('UPDATE nataiji_professor_profiles SET data=$2::jsonb,updated_at=now() WHERE user_id=$1',[req.user.id,JSON.stringify(cleanProfessorProfile(profile))]);await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 const clean=cleanProfessorProfile(profile),classLinks=await professorClassLinks(clean,req.user.id);res.json({ok:true,profile:clean,classLinks,localClassId:cls.id,sharedClassId:shared.class_id})
});
// Collaboration mutations lock the profile first, then the room, like profile saves.
async function detachProfessorFromClass(actorId,targetId,localClassId){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const locked=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[targetId]);
  const profile=cleanProfessorProfile(locked.rows[0]?.data||{}),cls=profile.classes.find(c=>c.id===localClassId),sharedId=cls?.sharedClassId;
  if(!sharedId)throw Object.assign(Error('professor_class_not_found'),{status:404});
  const room=(await client.query('SELECT owner_user_id,data FROM nataiji_professor_classrooms WHERE class_id=$1 FOR UPDATE',[sharedId])).rows[0];
  const members=(await client.query('SELECT user_id,role FROM nataiji_professor_class_members WHERE class_id=$1 ORDER BY joined_at,user_id',[sharedId])).rows;
  if(!room||!members.some(m=>m.user_id===targetId)||!members.some(m=>m.user_id===actorId)||(actorId!==targetId&&room.owner_user_id!==actorId))throw Object.assign(Error('forbidden'),{status:403});
  if(room.owner_user_id===targetId&&members.length>1)throw Object.assign(Error('owner_cannot_leave_shared_class'),{status:409});
  await archiveProfessorProfileVersion(targetId,client,'before-detach',profile);
  const data=snapshotDepartingResults(room.data,profile,targetId,sharedId);
  if(actorId!==targetId)data.removedUserIds=[...new Set([...(data.removedUserIds||[]),targetId])];
  await client.query('UPDATE nataiji_professor_classrooms SET data=$2::jsonb,updated_at=now() WHERE class_id=$1',[sharedId,JSON.stringify(data)]);
  // Keep a private local copy; the collective keeps its own frozen results.
  for(const c of profile.classes)if(c.sharedClassId===sharedId){applyProfessorSharedClassData(c,room.data);c.sharedClassId=''}
  await client.query('UPDATE nataiji_professor_profiles SET data=$2::jsonb,updated_at=now() WHERE user_id=$1',[targetId,JSON.stringify(profile)]);
  await client.query('DELETE FROM nataiji_professor_class_members WHERE class_id=$1 AND user_id=$2',[sharedId,targetId]);
  if(members.length===1)await client.query('UPDATE nataiji_professor_classrooms SET join_code=$2 WHERE class_id=$1',[sharedId,professorJoinCode()]);
  await client.query('COMMIT');return profile;
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
app.delete('/api/professor/classes/:localClassId/link',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 try{const profile=await detachProfessorFromClass(req.user.id,req.user.id,String(req.params.localClassId));res.json({ok:true,profile,classLinks:await professorClassLinks(profile,req.user.id)})}catch(e){if(e.status)return res.status(e.status).json({error:e.message});throw e}
});
app.post('/api/professor/assignments/:assignmentId/archive',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const client=await pool.connect();let profile;
 try{await client.query('BEGIN');const row=await client.query('SELECT data FROM nataiji_professor_profiles WHERE user_id=$1 FOR UPDATE',[req.user.id]);profile=cleanProfessorProfile(row.rows[0]?.data||{});
  const a=profile.assignments.find(a=>a.id===String(req.params.assignmentId));if(!a){await client.query('ROLLBACK');return res.status(404).json({error:'professor_assignment_not_found'})}
  if(req.body?.restore===true&&profile.assignments.some(x=>!x.archived&&x.id!==a.id&&x.classId===a.classId&&professorSubjectIdentity(x)===professorSubjectIdentity(a))){await client.query('ROLLBACK');return res.status(409).json({error:'shared_subject_taken'})}
  if(req.body?.restore===true){const candidate=structuredClone(profile);candidate.assignments.find(x=>x.id===a.id).archived=false;const conflict=await professorSharedSubjectConflict(req.user.id,{...profile,assignments:profile.assignments.filter(x=>x.id!==a.id)},candidate);if(conflict){await client.query('ROLLBACK');return res.status(409).json({error:'shared_subject_taken'})}}
  await archiveProfessorProfileVersion(req.user.id,client,'before-assignment-archive',profile);a.archived=req.body?.restore!==true;
  await client.query('UPDATE nataiji_professor_profiles SET data=$2::jsonb,updated_at=now() WHERE user_id=$1',[req.user.id,JSON.stringify(profile)]);await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 res.json({ok:true,profile,classLinks:await professorClassLinks(profile,req.user.id)})
});
app.get('/api/professor/classes/:localClassId/members',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const profile=await loadProfessorProfile(req.user.id),links=await professorClassLinks(profile,req.user.id),link=links[String(req.params.localClassId)];if(!link)return res.status(403).json({error:'forbidden'});
 const rows=(await pool.query('SELECT m.user_id,m.role,p.data FROM nataiji_professor_class_members m LEFT JOIN nataiji_professor_profiles p ON p.user_id=m.user_id WHERE m.class_id=$1 ORDER BY m.joined_at,m.user_id',[link.sharedClassId])).rows;
 const members=[];for(const row of rows){const userRaw=await storeGet(userKey(row.user_id));let user={};try{user=JSON.parse(userRaw||'{}')}catch{}const p=cleanProfessorProfile(row.data||{}),ids=new Set(p.classes.filter(c=>c.sharedClassId===link.sharedClassId).map(c=>c.id));members.push({userId:row.user_id,name:user.name||'أستاذ',role:row.role,own:row.user_id===req.user.id,subjects:p.assignments.filter(a=>!a.archived&&ids.has(a.classId)).map(a=>({subject:a.subject,subjectKey:a.subjectKey}))})}
 res.json({ok:true,members,role:link.role})
});
app.post('/api/professor/classes/:localClassId/owner',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const p=await loadProfessorProfile(req.user.id),cls=p.classes.find(c=>c.id===String(req.params.localClassId)),target=String(req.body?.userId||'');if(!cls?.sharedClassId)return res.status(404).json({error:'professor_class_not_found'});
 const client=await pool.connect();try{await client.query('BEGIN');const room=(await client.query('SELECT owner_user_id FROM nataiji_professor_classrooms WHERE class_id=$1 FOR UPDATE',[cls.sharedClassId])).rows[0];
  const member=await client.query('SELECT 1 FROM nataiji_professor_class_members WHERE class_id=$1 AND user_id=$2',[cls.sharedClassId,target]);
  if(room?.owner_user_id!==req.user.id||!member.rowCount){await client.query('ROLLBACK');return res.status(403).json({error:'forbidden'})}
  await client.query("UPDATE nataiji_professor_class_members SET role=CASE WHEN user_id=$2 THEN 'owner' ELSE 'member' END WHERE class_id=$1",[cls.sharedClassId,target]);
  await client.query('UPDATE nataiji_professor_classrooms SET owner_user_id=$2,updated_at=now() WHERE class_id=$1',[cls.sharedClassId,target]);await client.query('COMMIT');res.json({ok:true})
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
});
app.delete('/api/professor/classes/:localClassId/members/:userId',auth,professorSpaceActor,async(req,res)=>{
 if(req.user.role!=='professor')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const p=await loadProfessorProfile(req.user.id),cls=p.classes.find(c=>c.id===String(req.params.localClassId)),target=String(req.params.userId);if(!cls?.sharedClassId||target===req.user.id)return res.status(403).json({error:'forbidden'});
 const targetProfile=await loadProfessorProfile(target),targetClass=targetProfile.classes.find(c=>c.sharedClassId===cls.sharedClassId);if(!targetClass)return res.status(404).json({error:'professor_class_not_found'});
 try{await detachProfessorFromClass(req.user.id,target,targetClass.id);res.json({ok:true})}catch(e){if(e.status)return res.status(e.status).json({error:e.message});throw e}
});
// Owner listings use the canonical account records, not only the sign-in alias index.
// This also includes phone-only and legacy records whose index entries are missing.
async function ownerRegisteredAccounts(){
 const byId=new Map(),indexedIds=new Set(Object.values(await getIndex()).map(String));
 if(pool){
  const q=await pool.query("SELECT key,value FROM kv_store WHERE key LIKE 'nataiji:user:%' AND (expires_at IS NULL OR expires_at > now())");
  for(const row of q.rows){
   try{
    const user=JSON.parse(row.value),id=String(user?.id||'');
    if(id&&row.key===userKey(id))byId.set(id,user)
   }catch{}
  }
 }
 for(const id of indexedIds)if(!byId.has(id)){
  const user=await ownerAccountById(id);if(user)byId.set(id,user)
 }
 return[...byId.values()]
}
app.get('/api/owner/overview',auth,ownerOnly,async(_req,res)=>{
 const accounts=[],users=await ownerRegisteredAccounts();let schools=0;
 for(const u of users){
  try{
   const baseRole=String(u.baseRole||u.role),owned=[...new Set(Array.isArray(u.ownedSchoolIds)?u.ownedSchoolIds:(isOwnerRole(baseRole)&&u.schoolId?[u.schoolId]:[]))];
   if(isOwnerRole(baseRole))schools+=owned.length;
   accounts.push({id:u.id,name:u.name||'',email:u.email||'',phone:u.phone||'',role:baseRole==='owner'?'owner':u.profileType==='director'?'director':baseRole==='teacher'?'teacher':baseRole==='professor'?'professor':'admin',schools:isOwnerRole(baseRole)?owned.length:0,suspended:!!u.suspended,plan:u.plan||'free'})
  }catch{}
 }
 const teacherIds=new Set(),directorIds=new Set();
 for(const u of users)if(isManagedTeacherAccount(u)){
  (u.profileType==='director'?directorIds:teacherIds).add(String(u.id))
 }
 res.json({ok:true,stats:{users:accounts.length,schools,superAdmins:accounts.filter(x=>x.role==='owner').length,teacherAccounts:accounts.filter(x=>x.role==='admin').length,teachers:teacherIds.size,directors:directorIds.size,professors:accounts.filter(x=>x.role==='professor').length},accounts:accounts.sort((a,b)=>String(a.name).localeCompare(String(b.name),'fr'))})
});
async function ownerAccountById(id){
 const raw=await storeGet(userKey(String(id||'')));if(!raw)return null;
 try{return JSON.parse(raw)}catch{return null}
}
async function ownerProfessorAccount(id){
 const user=await ownerAccountById(id);if(!user)return null;
 return String(user.baseRole||user.role)==='professor'?user:null
}
function professorAssignmentHasGrades(profile,assignmentId){
 const rows=profile?.marks?.[assignmentId];if(!rows||typeof rows!=='object')return false;
 for(const row of Object.values(rows||{}))for(const value of Object.values(row||{}))if(String(value??'').trim()!=='')return true;
 return false
}
async function ownerProfessorView(user){
 let profile=await loadProfessorProfile(user.id),links=await professorClassLinks(profile,user.id);profile=cleanProfessorProfile(profile);
 const versions=pool?Number((await pool.query('SELECT count(*)::int AS n FROM nataiji_professor_profile_versions WHERE user_id=$1',[user.id])).rows[0]?.n||0):0;
 const classes=profile.classes.map(cls=>({id:cls.id,name:cls.name,levelCode:cls.levelCode||'',branchCode:cls.branchCode||'',studentCount:(cls.students||[]).length,sharedClassId:cls.sharedClassId||'',linkedProfessorCount:Number(links?.[cls.id]?.memberCount||1)}));
 const assignments=profile.assignments.map(a=>({id:a.id,classId:a.classId,subject:a.subject,subjectKey:a.subjectKey||'',coefficient:Number(a.coefficient)||1,coefficientSource:a.coefficientSource||'manual',hasGrades:professorAssignmentHasGrades(profile,a.id)}));
 return{account:{id:user.id,name:user.name||'',email:user.email||'',phone:user.phone||'',role:'professor',suspended:!!user.suspended,plan:user.plan||'free'},schoolName:profile.schoolName||'',year:profile.year||'',classes,assignments,versionCount:versions}
}
async function ownerSchoolName(schoolId,fallback=''){
 if(!schoolId)return String(fallback||'');
 if(pool){const q=await pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[schoolId]);const d=q.rows[0]?.data||{};return String(d.school||fallback||'')}
 return String(fallback||'')
}
function isManagedTeacherAccount(user){return ['admin','teacher'].includes(String(user?.baseRole||user?.role||''))}
async function ownerTeacherAccountSummary(user){
 const memberships=await ownerTeacherMembershipsForUser(user),owned=ownedSchoolIdsForDeletion(user),schools=[];
 for(const sid of owned)schools.push(await ownerSchoolSummary(user,sid));
 for(const m of memberships)if(m.schoolId&&!schools.some(s=>s.schoolId===m.schoolId))schools.push({schoolId:m.schoolId,schoolName:m.schoolName,classCount:m.classCount});
 return{...await ownerTeacherSummary(user),schoolName:schools.map(s=>s.schoolName).filter(Boolean).join(' · '),schoolCount:schools.length,classCount:schools.reduce((n,s)=>n+Number(s.classCount||0),0),memberships};
}
async function ownerTeacherSummary(user,grant=null){
 const schoolId=String(grant?.schoolId||user.schoolId||''),schoolName=await ownerSchoolName(schoolId,grant?.schoolName||''),classAccess=grant?.classAccess&&typeof grant.classAccess==='object'?grant.classAccess:null;
 return{id:user.id,grantId:String(grant?.grantId||''),name:user.name||'',assignedName:String(grant?.teacherName||''),email:user.email||'',phone:user.phone||'',role:'teacher',suspended:!!user.suspended,plan:user.plan||'free',schoolName,schoolId,classCount:classAccess?Object.keys(classAccess).length:(Array.isArray(user.classIds)?user.classIds.length:0),permissions:grant?cleanPermissions(grant.permissions):cleanPermissions(user.permissions)}
}
async function ownerTeacherMembershipsForUser(user){
 const out=[],seen=new Set(),grants=user?.sharedGrants&&typeof user.sharedGrants==='object'?Object.values(user.sharedGrants):[];
 for(const local of grants){
  if(!local?.grantId||!local?.schoolId)continue;
  let live=local;const raw=await storeGet(grantKey(local.grantId));
  if(raw){try{const parsed=JSON.parse(raw);if(parsed.revoked)continue;live={...local,...parsed}}catch{continue}}
  const key=String(live.grantId);if(seen.has(key))continue;seen.add(key);out.push(await ownerTeacherSummary(user,live))
 }
 const role=String(user?.baseRole||user?.role);
 if(role==='teacher'&&!out.length)out.push(await ownerTeacherSummary(user,null));
 return out
}
async function ownerSchoolSummary(user,schoolId){
 const sid=String(schoolId||'');let schoolName='',schoolNameFr='',classCount=0;
 if(pool&&sid){
  const [sq,st]=await Promise.all([pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[sid]),loadDurableSchoolStructure(sid)]);
  const d=sq.rows[0]?.data||{};schoolName=String(d.school||'');schoolNameFr=String(d.schoolFr||'');classCount=Array.isArray(st?.classes)?st.classes.length:0
 }
 return{schoolId:sid,schoolName:schoolName||'مدرسة',schoolNameFr,ownerId:user.id,ownerName:user.name||'',ownerEmail:user.email||'',classCount,teacherCount:0}
}
app.get('/api/owner/staff',auth,ownerOnly,async(_req,res)=>{
 const teachers=[],directors=[],professors=[],schools=[],users=await ownerRegisteredAccounts();
 for(const user of users){
  const role=String(user.baseRole||user.role);
  if(isManagedTeacherAccount(user)){
   const summary=await ownerTeacherAccountSummary(user);
   if(user.profileType==='director')directors.push({...summary,role:'director'});
   else teachers.push(summary)
  }
  if(role==='professor'){const view=await ownerProfessorView(user);professors.push({...view.account,schoolName:view.schoolName,year:view.year,classCount:view.classes.length,assignmentCount:view.assignments.length,linkedClassCount:view.classes.filter(x=>x.linkedProfessorCount>1).length,versionCount:view.versionCount})}
  if(isOwnerRole(role)){
   const owned=[...new Set(Array.isArray(user.ownedSchoolIds)&&user.ownedSchoolIds.length?user.ownedSchoolIds:(user.schoolId?[user.schoolId]:[]))];
   for(const schoolId of owned)schools.push(await ownerSchoolSummary(user,schoolId))
  }
 }
 const byName=(a,b)=>String(a.name||a.schoolName||'').localeCompare(String(b.name||b.schoolName||''),'fr');
 const uniqueTeachers=[];const teacherKeys=new Set();
 for(const row of teachers){const key=String(row.id)+'|'+String(row.grantId||row.schoolId||'');if(teacherKeys.has(key))continue;teacherKeys.add(key);uniqueTeachers.push(row)}
 for(const school of schools)school.teacherCount=uniqueTeachers.filter(t=>String(t.schoolId)===String(school.schoolId)||t.memberships.some(m=>String(m.schoolId)===String(school.schoolId))).length;
 res.json({ok:true,teachers:uniqueTeachers.sort(byName),directors:directors.sort(byName),schools:schools.sort(byName),professors:professors.sort(byName)})
});
app.get('/api/owner/professors/:id',auth,ownerOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});const user=await ownerProfessorAccount(req.params.id);if(!user)return res.status(404).json({error:'professor_account_not_found'});
 res.json({ok:true,professor:await ownerProfessorView(user),catalog:professorCatalog()})
});
app.post('/api/owner/professors/:id/classes',auth,ownerOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});const user=await ownerProfessorAccount(req.params.id);if(!user)return res.status(404).json({error:'professor_account_not_found'});
 const name=String(req.body?.name||'').trim().slice(0,120),levelCode=String(req.body?.levelCode||'').trim().toUpperCase();let branchCode=normalizeProfessorBranchCode(String(req.body?.branchCode||'').trim().slice(0,40));
 if(!name||!['1AS','2AS','3AS','5AS','6AS','7AS'].includes(levelCode))return res.status(400).json({error:'invalid_input'});
 const levelCatalog=professorCatalog().levels.find(x=>String(x.code)===levelCode),branches=Array.isArray(levelCatalog?.branches)?levelCatalog.branches:[];
 if(branches.length){if(!branches.some(x=>String(x.code)===branchCode))return res.status(400).json({error:'invalid_branch'})}else branchCode='';
 const profile=await loadProfessorProfile(user.id);if(profile.classes.some(x=>String(x.name).trim().toLowerCase()===name.toLowerCase()))return res.status(409).json({error:'professor_class_exists'});
 profile.classes.push({id:crypto.randomUUID(),name,levelCode,branchCode,students:[],sharedClassId:''});await saveProfessorProfile(user.id,profile,{syncShared:false});
 res.status(201).json({ok:true,professor:await ownerProfessorView(user)})
});
app.delete('/api/owner/professors/:id/classes/:classId',auth,ownerOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});if(String(req.body?.confirm||'')!=='REMOVE_EMPTY_CLASS')return res.status(400).json({error:'delete_confirmation_required'});
 const user=await ownerProfessorAccount(req.params.id);if(!user)return res.status(404).json({error:'professor_account_not_found'});const profile=await loadProfessorProfile(user.id),cls=profile.classes.find(x=>x.id===String(req.params.classId||''));if(!cls)return res.status(404).json({error:'professor_class_not_found'});
 if((cls.students||[]).length||profile.assignments.some(a=>a.classId===cls.id)||cls.sharedClassId)return res.status(409).json({error:'professor_class_not_empty'});
 profile.classes=profile.classes.filter(x=>x.id!==cls.id);await saveProfessorProfile(user.id,profile,{syncShared:false});res.json({ok:true,professor:await ownerProfessorView(user)})
});
app.post('/api/owner/professors/:id/assignments',auth,ownerOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});const user=await ownerProfessorAccount(req.params.id);if(!user)return res.status(404).json({error:'professor_account_not_found'});const profile=await loadProfessorProfile(user.id),classId=String(req.body?.classId||''),cls=profile.classes.find(x=>x.id===classId);if(!cls)return res.status(404).json({error:'professor_class_not_found'});
 const requestedKey=normalizeProfessorSubjectKey(req.body?.subjectKey||req.body?.subject),spec=requestedKey?professorSubjectFor(cls.levelCode,requestedKey,cls.branchCode):null,custom=String(req.body?.subject||'').trim().slice(0,120),subjectKey=spec?.key||'',subject=spec?.ar||custom,official=spec?.official?Number(spec.coefficient):null,rawCoefficient=Number(req.body?.coefficient),coefficient=official??(Number.isFinite(rawCoefficient)&&rawCoefficient>0&&rawCoefficient<=20?Math.round(rawCoefficient*100)/100:null);
 if(!subject||coefficient==null)return res.status(400).json({error:'invalid_input'});
 if(profile.assignments.some(a=>a.classId===classId&&((subjectKey&&a.subjectKey===subjectKey)||String(a.subject).trim().toLowerCase()===subject.toLowerCase())))return res.status(409).json({error:'professor_assignment_exists'});
 const assignment={id:crypto.randomUUID(),subject,classId,subjectKey,coefficient,coefficientSource:official!=null?'official':'manual'};profile.assignments.push(assignment);profile.marks[assignment.id]={};await saveProfessorProfile(user.id,profile,{syncShared:false});
 res.status(201).json({ok:true,professor:await ownerProfessorView(user)})
});
app.delete('/api/owner/professors/:id/assignments/:assignmentId',auth,ownerOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});if(String(req.body?.confirm||'')!=='REMOVE_ASSIGNMENT')return res.status(400).json({error:'delete_confirmation_required'});
 const user=await ownerProfessorAccount(req.params.id);if(!user)return res.status(404).json({error:'professor_account_not_found'});const profile=await loadProfessorProfile(user.id),assignment=profile.assignments.find(x=>x.id===String(req.params.assignmentId||''));if(!assignment)return res.status(404).json({error:'professor_assignment_not_found'});
 if(professorAssignmentHasGrades(profile,assignment.id))return res.status(409).json({error:'assignment_has_grades'});
 profile.assignments=profile.assignments.filter(x=>x.id!==assignment.id);delete profile.marks[assignment.id];await saveProfessorProfile(user.id,profile,{syncShared:false});res.json({ok:true,professor:await ownerProfessorView(user)})
});

app.post('/api/account/sessions/revoke',auth,resetPasswordRate,async(req,res)=>{
 const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(401).json({error:'session_expired'});
 const user=JSON.parse(raw),password=String(req.body?.currentPassword||'');
 if(password.length>256||!verifyPassword(password,user))return res.status(401).json({error:'bad_password'});
 user.sessionVersion=(Number(user.sessionVersion)||0)+1;await storeSet(userKey(user.id),JSON.stringify(user));
 await storeDel(sessionKey(parseCookies(req).nataiji_session));res.json({ok:true,user:await createSession(res,user)})
});
app.post('/api/account/password',auth,resetPasswordRate,async(req,res)=>{
 const current=String(req.body?.currentPassword||''),password=String(req.body?.password||'');
 if(current.length>256||password.length<8||password.length>256)return res.status(400).json({error:'invalid_input'});
 const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(401).json({error:'session_expired'});
 const user=JSON.parse(raw);if(!verifyPassword(current,user))return res.status(401).json({error:'bad_password'});
 const hp=hashPassword(password);user.salt=hp.salt;user.passwordHash=hp.hash;user.sessionVersion=(Number(user.sessionVersion)||0)+1;
 await storeSet(userKey(user.id),JSON.stringify(user));
 const oldToken=parseCookies(req).nataiji_session;if(oldToken)await storeDel(sessionKey(oldToken));
 res.json({ok:true,user:await createSession(res,user)});
});
app.delete('/api/account',auth,async(req,res)=>{
 const password=String(req.body?.password||''),confirm=String(req.body?.confirm||'').trim();
 if(!password||password.length>256)return res.status(400).json({error:'delete_confirmation_required'});
 const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});const user=JSON.parse(raw),owner=isOwnerRole(user.baseRole||user.role);
 if(owner){if(normalizeDeleteConfirmation(confirm)!==normalizeDeleteConfirmation('حذف الحساب نهائيا'))return res.status(400).json({error:'delete_confirmation_required'})}
 else if(!['حذف','DELETE'].includes(confirm.toUpperCase()==='DELETE'?'DELETE':normalizeDeleteConfirmation(confirm)))return res.status(400).json({error:'delete_confirmation_required'});
 if(!verifyPassword(password,user))return res.status(401).json({error:'bad_password'});if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const owned=ownedSchoolIdsForDeletion(user),idx=await getIndex(),currentToken=parseCookies(req).nataiji_session;
 try{const client=await pool.connect();try{await client.query('BEGIN');for(const schoolId of owned)for(const table of ['nataiji_marks','nataiji_pupils','nataiji_subjects','nataiji_class_settings','nataiji_migrations','nataiji_school_settings','nataiji_structure'])await client.query('DELETE FROM '+table+' WHERE school_id=$1',[schoolId]);await cleanupProfessorSharing(user.id,client);await client.query('DELETE FROM nataiji_family_contacts WHERE actor_id=$1',[user.id]);await client.query('DELETE FROM nataiji_family_records WHERE actor_id=$1',[user.id]);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}catch(e){console.error('account cleanup failed',user.id,e);return res.status(500).json({error:'account_delete_failed'})}
 let ownerIds=[];try{ownerIds=JSON.parse(await storeGet(ownerGrantsKey(user.id))||'[]')}catch{}for(const id of ownerIds){const gr=await storeGet(grantKey(id));if(!gr)continue;const g=JSON.parse(gr);g.revoked=true;g.revokedAt=new Date().toISOString();await storeSet(grantKey(id),JSON.stringify(g));const ur=await storeGet(userKey(g.recipientId));if(ur){const u=JSON.parse(ur);if(u.sharedGrants)delete u.sharedGrants[id];if(u.activeSharedGrant===id)u.activeSharedGrant='';await storeSet(userKey(u.id),JSON.stringify(u))}}
 for(const [email,id] of Object.entries(idx)){if(id!==user.id)continue;delete idx[email]}await setIndex(idx);for(const schoolId of owned)await storeDel(schoolKey(schoolId));await storeDel(ownerGrantsKey(user.id));await storeDel(userKey(user.id));if(currentToken)await storeDel(sessionKey(currentToken));res.clearCookie('nataiji_session',{path:'/'});res.json({ok:true,scope:'account',deletedSchools:owned.length})
});
app.post('/api/auth/join',(_req,res)=>res.status(410).json({error:'account_login_required'}));
app.post('/api/auth/forgot-password',forgotPasswordRate,async(req,res)=>{const email=normEmail(req.body?.email),lang=req.body?.lang==='fr'?'fr':'ar';if(!process.env.RESEND_API_KEY||!process.env.RESET_FROM_EMAIL)return res.status(503).json({error:'email_service_unconfigured'});if(!email||!validEmail(email))return res.json({ok:true});const recent=await storeGet(resetRateKey(email));if(recent)return res.json({ok:true});await storeSet(resetRateKey(email),'1',60);const idx=await getIndex(),id=idx[email];if(!id)return res.json({ok:true});const raw=await storeGet(userKey(id));if(!raw)return res.json({ok:true});const user=JSON.parse(raw),token=crypto.randomBytes(32).toString('hex'),origin=(process.env.PUBLIC_BASE_URL||`${req.protocol}://${req.get('host')}`).replace(/\/$/,'');await storeSet(resetKey(token),JSON.stringify({userId:user.id,createdAt:Date.now()}),RESET_TTL);try{await sendResetEmail(user,`${origin}/?reset=${encodeURIComponent(token)}`,lang)}catch(e){await storeDel(resetKey(token));return res.status(e.code==='email_service_unconfigured'?503:502).json({error:e.code||'email_delivery_failed'})}res.json({ok:true})});
app.post('/api/auth/reset-password',resetPasswordRate,async(req,res)=>{const token=String(req.body?.token||''),password=String(req.body?.password||'');if(token.length<20||password.length<8||password.length>256)return res.status(400).json({error:'invalid_input'});const raw=await storeGet(resetKey(token));if(!raw)return res.status(400).json({error:'invalid_or_expired_reset'});const {userId}=JSON.parse(raw),uRaw=await storeGet(userKey(userId));if(!uRaw){await storeDel(resetKey(token));return res.status(400).json({error:'invalid_or_expired_reset'})}const user=JSON.parse(uRaw),hp=hashPassword(password);user.salt=hp.salt;user.passwordHash=hp.hash;user.sessionVersion=(Number(user.sessionVersion)||0)+1;await storeSet(userKey(user.id),JSON.stringify(user));await storeDel(resetKey(token));res.json({ok:true})});
app.post('/api/auth/reset-with-code',resetPasswordRate,async(req,res)=>{const code=String(req.body?.code||'').trim().toUpperCase(),password=String(req.body?.password||'');if(!/^NT-[A-Z0-9]{8}$/.test(code)||password.length<8||password.length>256)return res.status(400).json({error:'invalid_input'});const key=resetCodeKey(code),raw=await storeGet(key);if(!raw)return res.status(400).json({error:'invalid_or_expired_reset'});const {userId}=JSON.parse(raw),uRaw=await storeGet(userKey(userId));if(!uRaw){await storeDel(key);return res.status(400).json({error:'invalid_or_expired_reset'})}const user=JSON.parse(uRaw),hp=hashPassword(password);user.salt=hp.salt;user.passwordHash=hp.hash;user.sessionVersion=(Number(user.sessionVersion)||0)+1;await storeSet(userKey(user.id),JSON.stringify(user));await storeDel(key);res.json({ok:true})});
app.post('/api/owner/accounts/:id/action',auth,ownerOnly,async(req,res)=>{const id=String(req.params.id||''),action=String(req.body?.action||''),raw=await storeGet(userKey(id));if(!raw)return res.status(404).json({error:'account_not_found'});const user=JSON.parse(raw);if(String(user.baseRole||user.role)==='owner')return res.status(403).json({error:'owner_account_protected'});if(action==='suspend'||action==='activate'){user.suspended=action==='suspend';user.sessionVersion=(Number(user.sessionVersion)||0)+1;await storeSet(userKey(id),JSON.stringify(user));return res.json({ok:true,suspended:user.suspended})}if(action==='reset_code'){const code='NT-'+crypto.randomBytes(4).toString('hex').toUpperCase();await storeSet(resetCodeKey(code),JSON.stringify({userId:id,createdAt:Date.now()}),RESET_TTL);return res.json({ok:true,code,expiresInMinutes:30})}return res.status(400).json({error:'invalid_action'})});
async function ownerDeletionPreview(user){
 const owned=ownedSchoolIdsForDeletion(user),users=await ownerRegisteredAccounts();let shared=false;
 for(const other of users){
  if(String(other.id)===String(user.id))continue;
  const references=[String(other.schoolId||''),...ownedSchoolIdsForDeletion(other),...Object.values(other.sharedGrants||{}).map(g=>String(g.schoolId||''))];
  if(references.some(sid=>owned.includes(sid)))shared=true;
 }
 // Live grants also protect a school if the recipient is missing from the index.
 let grants=[];try{grants=JSON.parse(await storeGet(ownerGrantsKey(user.id))||'[]')}catch{}
 for(const id of grants){const raw=await storeGet(grantKey(id));if(!raw)continue;const g=JSON.parse(raw);if(!g.revoked&&owned.includes(String(g.schoolId))&&await ownerAccountById(g.recipientId))shared=true}
 const schools=[];for(const sid of owned)schools.push(await ownerSchoolSummary(user,sid));
 return{ok:true,account:{id:user.id,name:user.name||'',email:user.email||'',phone:user.phone||''},canDelete:!shared,schools,reason:shared?'account_school_shared':''};
}
app.get('/api/owner/accounts/:id/deletion-preview',auth,ownerOnly,async(req,res)=>{
 const user=await ownerAccountById(req.params.id);if(!user)return res.status(404).json({error:'account_not_found'});
 if(!isManagedTeacherAccount(user))return res.status(403).json({error:'forbidden'});
 res.json(await ownerDeletionPreview(user));
});
app.delete('/api/owner/accounts/:id',auth,ownerOnly,async(req,res)=>{const id=String(req.params.id||''),confirm=String(req.body?.confirm||'').trim();if(confirm!=='DELETE')return res.status(400).json({error:'delete_confirmation_required'});const raw=await storeGet(userKey(id));if(!raw)return res.status(404).json({error:'account_not_found'});const user=JSON.parse(raw);if(String(user.baseRole||user.role)==='owner')return res.status(403).json({error:'owner_account_protected'});if(isManagedTeacherAccount(user)&&!(await ownerDeletionPreview(user)).canDelete)return res.status(409).json({error:'account_school_shared'});const owned=ownedSchoolIdsForDeletion(user);if(pool){const client=await pool.connect();try{await client.query('BEGIN');for(const schoolId of owned)for(const table of ['nataiji_marks','nataiji_pupils','nataiji_subjects','nataiji_class_settings','nataiji_migrations','nataiji_school_settings','nataiji_structure'])await client.query('DELETE FROM '+table+' WHERE school_id=$1',[schoolId]);await cleanupProfessorSharing(id,client);await client.query('DELETE FROM nataiji_family_contacts WHERE actor_id=$1',[id]);await client.query('DELETE FROM nataiji_family_records WHERE actor_id=$1',[id]);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}const idx=await getIndex();for(const [email,userId] of Object.entries(idx))if(userId===id)delete idx[email];await setIndex(idx);for(const schoolId of owned)await storeDel(schoolKey(schoolId));await storeDel(ownerGrantsKey(id));await storeDel(userKey(id));res.json({ok:true,deletedSchools:owned.length})});
app.post('/api/invites',auth,adminOnly,async(req,res)=>{
 const raw=await storeGet(schoolKey(req.user.schoolId)),school=ensureSchoolModel(raw?JSON.parse(raw):{}),permissions=cleanPermissions(req.body?.permissions);
 if(!permissions.length)return res.status(400).json({error:'invalid_permissions'});
 const teacherName=String(req.body?.teacherName||'').trim()||'معلم',requested=req.body?.classAccess&&typeof req.body.classAccess==='object'?req.body.classAccess:null,classAccess={};
 if(requested){
  for(const [classId,scope] of Object.entries(requested)){
   const cls=school.classes.find(c=>c.id===classId);if(!cls)continue;
   const allSubjects=scope?.allSubjects===true,fullClass=scope?.fullClass===true;let subjectIds=[],hiddenSubjectIds=[];
   const sq=await pool.query('SELECT subject_id FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId]),valid=new Set(sq.rows.map(x=>String(x.subject_id)));
   subjectIds=[...new Set((Array.isArray(scope?.subjectIds)?scope.subjectIds:[]).map(String).filter(x=>valid.has(x)))];
   hiddenSubjectIds=[...new Set((Array.isArray(scope?.hiddenSubjectIds)?scope.hiddenSubjectIds:[]).map(String).filter(x=>valid.has(x)))];
   classAccess[classId]={allSubjects:fullClass||allSubjects,subjectIds,hiddenSubjectIds:fullClass?[]:hiddenSubjectIds,fullClass}
  }
 }else{
  const requestedClass=String(req.body?.classId||school.activeClassId||''),cls=school.classes.find(c=>c.id===requestedClass);if(!cls)return res.status(400).json({error:'invalid_class'});
  const allSubjects=req.body?.allSubjects!==false;let subjectIds=[];
  if(!allSubjects){const sq=await pool.query('SELECT subject_id FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,cls.id]),valid=new Set(sq.rows.map(x=>String(x.subject_id)));subjectIds=[...new Set((Array.isArray(req.body?.subjectIds)?req.body.subjectIds:[]).map(String).filter(x=>valid.has(x)))];if(!subjectIds.length)return res.status(400).json({error:'invalid_subject_scope'})}
  classAccess[cls.id]={allSubjects,subjectIds}
 }
 const classIds=Object.keys(classAccess);if(!classIds.length)return res.status(400).json({error:'invalid_class_scope'});
 const code='NT-'+crypto.randomBytes(6).toString('hex').toUpperCase(),grantId=crypto.randomUUID(),sq=pool?await pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[req.user.schoolId]):null,sd=sq?.rows?.[0]?.data||{},inv={grantId,schoolId:req.user.schoolId,schoolName:sd.school||'مدرسة',schoolNameFr:sd.schoolFr||'',createdBy:req.user.id,ownerName:req.user.name||'',teacherName,permissions,classIds,classAccess,createdAt:new Date().toISOString()};
 await storeSet(inviteKey(code),JSON.stringify(inv),INVITE_TTL);
 res.status(201).json({code,expiresInDays:7,teacherName,permissions,classIds,classAccess,classes:school.classes.filter(x=>classIds.includes(x.id)).map(x=>({id:x.id,name:x.name}))})
});

app.post('/api/access/attach',inviteAttachRate,auth,async(req,res)=>{
 const code=String(req.body?.code||'').trim().toUpperCase();if(!/^NT-[A-F0-9]{8,16}$/.test(code))return res.status(400).json({error:'invalid_invite'});
 const used=await storeGet(accessCodeKey(code));if(used)return res.status(409).json({error:'invite_in_use'});
 const invRaw=await storeGet(inviteKey(code));if(!invRaw)return res.status(404).json({error:'invalid_invite'});const inv=JSON.parse(invRaw);if(inv.createdBy===req.user.id)return res.status(409).json({error:'cannot_attach_own_invite'});const uRaw=await storeGet(userKey(req.user.id));if(!uRaw)return res.status(404).json({error:'account_not_found'});const user=JSON.parse(uRaw),grantId=inv.grantId||crypto.randomUUID();
 user.baseRole=user.baseRole||user.role;user.sharedGrants=user.sharedGrants&&typeof user.sharedGrants==='object'?user.sharedGrants:{};user.sharedGrants[grantId]={grantId,ownerId:inv.createdBy,ownerName:inv.ownerName||'',schoolId:inv.schoolId,schoolName:inv.schoolName||'مدرسة',schoolNameFr:inv.schoolNameFr||'',classAccess:inv.classAccess||{},permissions:cleanPermissions(inv.permissions),teacherName:inv.teacherName||'',createdAt:new Date().toISOString()};user.activeSharedGrant=grantId;user.workspaceMode='shared';user.workspaceSelections=user.workspaceSelections&&typeof user.workspaceSelections==='object'?user.workspaceSelections:{};user.workspaceSelections['shared:'+grantId]=user.workspaceSelections['shared:'+grantId]||{classId:Object.keys(inv.classAccess||{})[0]||'',term:''};await storeSet(userKey(user.id),JSON.stringify(user));
 const grant={...user.sharedGrants[grantId],recipientId:user.id,recipientName:user.name,revoked:false};await storeSet(grantKey(grantId),JSON.stringify(grant));let ids=[];try{ids=JSON.parse(await storeGet(ownerGrantsKey(inv.createdBy))||'[]')}catch{};ids=[...new Set([...ids,grantId])];await storeSet(ownerGrantsKey(inv.createdBy),JSON.stringify(ids));await storeSet(accessCodeKey(code),JSON.stringify({userId:user.id,grantId,createdAt:new Date().toISOString()}));await storeDel(inviteKey(code));res.json({ok:true,user:safeUser(user),grant})
});
app.get('/api/workspaces',auth,async(req,res)=>{
 const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});const u=JSON.parse(raw),baseRole=u.baseRole||u.role,ownedIds=[...new Set(Array.isArray(u.ownedSchoolIds)&&u.ownedSchoolIds.length?u.ownedSchoolIds:(isOwnerRole(baseRole)&&u.schoolId?[u.schoolId]:[]))],owned=[];
 if(pool)for(const schoolId of ownedIds){const sq=await pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[schoolId]),legacyRaw=await storeGet(schoolKey(schoolId)),legacy=legacyRaw?JSON.parse(legacyRaw):null,structure=await repairStructureIfNeeded(schoolId,legacy),sd=sq.rows[0]?.data||{};owned.push({schoolId,schoolName:sd.school||'مدرسة',schoolNameFr:sd.schoolFr||'',classes:structure.classes||[],active:!u.activeSharedGrant&&u.schoolId===schoolId})}
 const shared=[];for(const g of Object.values(u.sharedGrants||{})){const gr=await storeGet(grantKey(g.grantId));if(gr&&JSON.parse(gr).revoked)continue;let classes=[];if(pool){const legacyRaw=await storeGet(schoolKey(g.schoolId)),legacy=legacyRaw?JSON.parse(legacyRaw):null,st=await repairStructureIfNeeded(g.schoolId,legacy),all=st.classes||[],allowed=new Set(Object.keys(g.classAccess||{}));classes=all.filter(x=>allowed.has(x.id))}shared.push({...g,classes,active:u.activeSharedGrant===g.grantId})}
 res.json({ok:true,owned,shared,activeSharedGrant:u.activeSharedGrant||''})
});
app.get('/api/shared',auth,async(req,res)=>{const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});const u=JSON.parse(raw);res.json({ok:true,activeSharedGrant:u.activeSharedGrant||'',grants:Object.values(u.sharedGrants||{})})});
app.post('/api/shared/switch',auth,async(req,res)=>{const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});const u=JSON.parse(raw),id=String(req.body?.grantId||'');if(id&&!u.sharedGrants?.[id])return res.status(404).json({error:'shared_access_not_found'});if(id){const gr=await storeGet(grantKey(id));if(!gr||JSON.parse(gr).revoked){delete u.sharedGrants[id];u.activeSharedGrant='';await storeSet(userKey(u.id),JSON.stringify(u));return res.status(403).json({error:'shared_access_revoked'})}}u.activeSharedGrant=id;u.workspaceMode=id?'shared':'owned';u.workspaceSelections=u.workspaceSelections&&typeof u.workspaceSelections==='object'?u.workspaceSelections:{};if(id&&!u.workspaceSelections['shared:'+id])u.workspaceSelections['shared:'+id]={classId:Object.keys(u.sharedGrants?.[id]?.classAccess||{})[0]||'',term:''};await storeSet(userKey(u.id),JSON.stringify(u));res.json({ok:true,user:safeUser(u)})});
app.get('/api/shares',auth,async(req,res)=>{
 if(!isOwnerRole(req.user.baseRole)||req.user.activeSharedGrant)return res.status(403).json({error:'forbidden'});
 let ids=[];try{ids=JSON.parse(await storeGet(ownerGrantsKey(req.user.id))||'[]')}catch{}
 const grants=[],schoolCache=new Map();
 const metaFor=async schoolId=>{
  if(schoolCache.has(schoolId))return schoolCache.get(schoolId);
  const meta={classes:new Map(),subjects:new Map()};
  if(pool){
   const st=(await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[schoolId])).rows[0]?.data||{};
   for(const cls of st.classes||[])meta.classes.set(String(cls.id),{id:String(cls.id),name:String(cls.name||''),nameFr:String(cls.nameFr||''),code:String(cls.code||'')});
   const rows=(await pool.query('SELECT class_id,subject_id,data FROM nataiji_subjects WHERE school_id=$1 ORDER BY class_id,position,updated_at',[schoolId])).rows;
   for(const row of rows){
    const cid=String(row.class_id),d=Array.isArray(row.data)?row.data:[],arr=meta.subjects.get(cid)||[];
    arr.push({id:String(row.subject_id),name:String(d[0]||''),nameFr:String(d[2]||'')});meta.subjects.set(cid,arr)
   }
  }
  schoolCache.set(schoolId,meta);return meta
 };
 for(const id of ids){
  const raw=await storeGet(grantKey(id));if(!raw)continue;
  const g=JSON.parse(raw);if(g.revoked)continue;
  const meta=await metaFor(g.schoolId),classDetails=[];
  for(const [classId,scope] of Object.entries(g.classAccess||{})){
   const cls=meta.classes.get(String(classId))||{id:String(classId),name:String(classId),nameFr:'',code:''};
   const subs=meta.subjects.get(String(classId))||[],hidden=new Set((scope?.hiddenSubjectIds||[]).map(String)),edit=new Set((scope?.subjectIds||[]).map(String)),full=scope?.fullClass===true||scope?.allSubjects===true;
   const visible=subs.filter(s=>!hidden.has(s.id)),editSubjects=full?visible:visible.filter(s=>edit.has(s.id)),viewSubjects=full?[]:visible.filter(s=>!edit.has(s.id)),hiddenSubjects=subs.filter(s=>hidden.has(s.id));
   classDetails.push({...cls,fullClass:full,editSubjects,viewSubjects,hiddenSubjects})
  }
  grants.push({...g,permissions:cleanPermissions(g.permissions),classDetails})
 }
 res.json({ok:true,grants})
});
app.delete('/api/shares/:id',auth,async(req,res)=>{if(req.user.baseRole!=='admin'||req.user.activeSharedGrant)return res.status(403).json({error:'forbidden'});const id=String(req.params.id),raw=await storeGet(grantKey(id));if(!raw)return res.status(404).json({error:'share_not_found'});const g=JSON.parse(raw);if(g.ownerId!==req.user.id)return res.status(403).json({error:'forbidden'});g.revoked=true;g.revokedAt=new Date().toISOString();await storeSet(grantKey(id),JSON.stringify(g));const ur=await storeGet(userKey(g.recipientId));if(ur){const u=JSON.parse(ur);if(u.sharedGrants)delete u.sharedGrants[id];if(u.activeSharedGrant===id)u.activeSharedGrant='';await storeSet(userKey(u.id),JSON.stringify(u))}res.json({ok:true})});
app.put('/api/shares/:id',auth,async(req,res)=>{if(req.user.baseRole!=='admin'||req.user.activeSharedGrant)return res.status(403).json({error:'forbidden'});const id=String(req.params.id),raw=await storeGet(grantKey(id));if(!raw)return res.status(404).json({error:'share_not_found'});const g=JSON.parse(raw);if(g.ownerId!==req.user.id||g.revoked)return res.status(403).json({error:'forbidden'});const permissions=cleanPermissions(req.body?.permissions);if(!permissions.length)return res.status(400).json({error:'invalid_permissions'});const st=(await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[g.schoolId])).rows[0]?.data||{},requested=req.body?.classAccess&&typeof req.body.classAccess==='object'?req.body.classAccess:{},classAccess={};for(const [classId,scope] of Object.entries(requested)){if(!st.classes?.some(x=>x.id===classId))continue;const rows=(await pool.query('SELECT subject_id FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2',[g.schoolId,classId])).rows,valid=new Set(rows.map(x=>String(x.subject_id))),fullClass=scope?.fullClass===true,allSubjects=fullClass||scope?.allSubjects===true,subjectIds=[...new Set((scope?.subjectIds||[]).map(String).filter(x=>valid.has(x)))],hiddenSubjectIds=fullClass?[]:[...new Set((scope?.hiddenSubjectIds||[]).map(String).filter(x=>valid.has(x)))];classAccess[classId]={fullClass,allSubjects,subjectIds,hiddenSubjectIds}}if(!Object.keys(classAccess).length)return res.status(400).json({error:'invalid_class_scope'});g.permissions=permissions;g.classAccess=classAccess;g.updatedAt=new Date().toISOString();await storeSet(grantKey(id),JSON.stringify(g));const ur=await storeGet(userKey(g.recipientId));if(ur){const u=JSON.parse(ur);if(u.sharedGrants?.[id])u.sharedGrants[id]={...u.sharedGrants[id],permissions,classAccess,updatedAt:g.updatedAt};await storeSet(userKey(u.id),JSON.stringify(u))}res.json({ok:true,grant:g})});


app.post('/api/auth/code-login',(_req,res)=>res.status(401).json({error:'account_login_required'}));

app.get('/api/structure',auth,async(req,res)=>{if(!pool)return res.status(503).json({error:'durable_storage_required'});const raw=await storeGet(schoolKey(req.user.schoolId)),legacy=ensureSchoolModel(raw?JSON.parse(raw):{});let q=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]);if(!q.rowCount){const classes=structuredClone(legacy.classes||[]);for(const cls of classes){const cr=await pool.query('SELECT data FROM nataiji_class_settings WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,cls.id]);const m=cr.rows[0]?.data||{};if(m.className)cls.name=m.className;if(m.classNameFr!==undefined)cls.nameFr=m.classNameFr;if(m.classCode)cls.code=m.classCode}const seed={classes,terms:structuredClone(legacy.terms||[]),activeClassId:legacy.activeClassId||classes[0]?.id||'',term:legacy.term||legacy.terms?.[0]||''};await pool.query('INSERT INTO nataiji_structure(school_id,data) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING',[req.user.schoolId,JSON.stringify(seed)]);q=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId])}const structure=q.rows[0]?.data||{classes:[],terms:[],activeClassId:'',term:''};if(req.user.role==='teacher'){const allowed=new Set(assignedClassIds(req.user,{classes:structure.classes||[]}).map(String)),classes=(structure.classes||[]).filter(x=>allowed.has(String(x.id))),preferred=String(req.user.preferredClassId||structure.activeClassId||''),activeClassId=classes.some(x=>String(x.id)===preferred)?preferred:String(classes[0]?.id||'');return res.json({ok:true,structure:{...structure,classes,activeClassId}})}res.json({ok:true,structure})});

app.put('/api/structure',auth,adminOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 try{
  const raw=await storeGet(schoolKey(req.user.schoolId));if(!raw)return res.status(404).json({error:'school_not_found'});
  const legacy=ensureSchoolModel(JSON.parse(raw)),input=req.body?.structure||{},seen=new Set(),classes=[];
  for(const x of Array.isArray(input.classes)?input.classes:[]){const id=String(x?.id||'').trim()||('class-'+crypto.randomUUID()),name=String(x?.name||'').trim(),nameFr=String(x?.nameFr||'').trim(),code=String(x?.code||'').trim().toUpperCase();if(!name||seen.has(id))continue;seen.add(id);classes.push({id,name,nameFr,code})}
  const terms=[...new Set((Array.isArray(input.terms)?input.terms:[]).map(x=>String(x||'').trim()).filter(Boolean))],activeClassId=classes.some(x=>x.id===input.activeClassId)?String(input.activeClassId):(classes[0]?.id||''),term=terms.includes(input.term)?String(input.term):(terms[0]||''),structure={classes,terms,activeClassId,term};
  const oldQ=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]),oldClasses=oldQ.rows[0]?.data?.classes||legacy.classes||[],oldIds=new Set(oldClasses.map(x=>x.id)),explicitDelete=new Set((Array.isArray(req.body?.deleteClassIds)?req.body.deleteClassIds:[]).map(String)),requestedIds=new Set(classes.map(x=>x.id));for(const old of oldClasses)if(!requestedIds.has(old.id)&&!explicitDelete.has(old.id))classes.push(structuredClone(old));const keep=new Set(classes.map(x=>x.id)),removed=oldClasses.map(x=>x.id).filter(id=>explicitDelete.has(id)&&!keep.has(id));structure.classes=classes;structure.activeClassId=classes.some(x=>x.id===activeClassId)?activeClassId:(classes[0]?.id||'');
  const client=await pool.connect();
  try{await client.query('BEGIN');await client.query('INSERT INTO nataiji_structure(school_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(school_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()',[req.user.schoolId,JSON.stringify(structure)]);for(const id of removed){await client.query('DELETE FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,id]);await client.query('DELETE FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,id]);await client.query('DELETE FROM nataiji_marks WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,id]);await client.query('DELETE FROM nataiji_class_settings WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,id]);await client.query('DELETE FROM nataiji_migrations WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,id])}await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
  // Seed subjects after the structure itself is durable, so a template issue can never block class creation.
  for(const cls of classes){if(oldIds.has(cls.id))continue;try{const preset=officialSubjectsFor(cls.code),sc=await pool.connect();try{await sc.query('BEGIN');for(let i=0;i<preset.length;i++){const s=preset[i],sid=crypto.createHash('sha256').update(String(i)+'|'+String(s[0])).digest('hex').slice(0,24);await sc.query('INSERT INTO nataiji_subjects(school_id,class_id,subject_id,data,position) VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT DO NOTHING',[req.user.schoolId,cls.id,sid,JSON.stringify(s),i])}await sc.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,cls.id,'subjects']);await sc.query('COMMIT')}catch(e){await sc.query('ROLLBACK');throw e}finally{sc.release()}}catch(e){console.error('structure subject seed failed',req.user.schoolId,cls.id,e.message)}}
  try{legacy.classes=structuredClone(classes);legacy.terms=structuredClone(terms);legacy.activeClassId=activeClassId;legacy.term=term;legacy.classData=legacy.classData&&typeof legacy.classData==='object'?legacy.classData:{};for(const cls of classes)legacy.classData[cls.id]=legacy.classData[cls.id]||{pupils:[],subjects:[],marksByTerm:{}};for(const id of Object.keys(legacy.classData)){if(!keep.has(id))delete legacy.classData[id]}const d=activeClassId?legacy.classData[activeClassId]:null;legacy.className=classes.find(x=>x.id===activeClassId)?.name||'';legacy.classNameFr=classes.find(x=>x.id===activeClassId)?.nameFr||'';legacy.classCode=classes.find(x=>x.id===activeClassId)?.code||'';legacy.pupils=structuredClone(d?.pupils||[]);legacy.subjects=structuredClone(d?.subjects||[]);legacy.marksByTerm=structuredClone(d?.marksByTerm||{});legacy.marks=structuredClone((term&&d?.marksByTerm?.[term])||[]);await storeSet(schoolKey(req.user.schoolId),JSON.stringify(legacy))}catch(e){console.error('structure legacy mirror failed',req.user.schoolId,e.message)}
  res.json({ok:true,structure});
 }catch(e){console.error('PUT /api/structure failed',req.user?.schoolId,e);res.status(500).json({error:'structure_save_failed',detail:String(e?.message||e)})}
});

app.put('/api/settings',auth,async(req,res)=>{if(req.user.role!=='admin')return res.status(403).json({error:'forbidden'});if(!pool)return res.status(503).json({error:'durable_storage_required'});const prevSettings=(await pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[req.user.schoolId])).rows[0]?.data||{},schoolData={...prevSettings,school:String(req.body?.school||'').trim(),schoolFr:String(req.body?.schoolFr||'').trim(),region:String(req.body?.region||'').trim(),regionFr:String(req.body?.regionFr||'').trim(),inspection:String(req.body?.inspection||'').trim(),inspectionFr:String(req.body?.inspectionFr||'').trim(),year:String(req.body?.year||'').trim(),onboardingComplete:req.body?.onboardingComplete===undefined?prevSettings.onboardingComplete===true:req.body.onboardingComplete===true},classId=String(req.body?.classId||'').trim(),classData={className:String(req.body?.className||'').trim(),classNameFr:String(req.body?.classNameFr||'').trim(),classCode:String(req.body?.classCode||'').trim()},client=await pool.connect();try{await client.query('BEGIN');await client.query(`INSERT INTO nataiji_school_settings(school_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(school_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()`,[req.user.schoolId,JSON.stringify(schoolData)]);if(classId){const sq=await client.query('SELECT data FROM nataiji_structure WHERE school_id=$1 FOR UPDATE',[req.user.schoolId]),st=sq.rows[0]?.data||{classes:[],terms:[],activeClassId:'',term:''},cls=st.classes?.find(x=>x.id===classId);if(cls){cls.name=classData.className||cls.name;cls.nameFr=classData.classNameFr;cls.code=classData.classCode||cls.code;await client.query('UPDATE nataiji_structure SET data=$2::jsonb,updated_at=now() WHERE school_id=$1',[req.user.schoolId,JSON.stringify(st)]);await client.query(`INSERT INTO nataiji_class_settings(school_id,class_id,data,updated_at) VALUES($1,$2,$3::jsonb,now()) ON CONFLICT(school_id,class_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()`,[req.user.schoolId,classId,JSON.stringify(classData)])}}await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}const sRow=await pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[req.user.schoolId]);let settings={...(sRow.rows[0]?.data||{})};if(classId){const sq=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]),cls=sq.rows[0]?.data?.classes?.find(x=>x.id===classId);if(cls)settings={...settings,className:cls.name||'',classNameFr:cls.nameFr||'',classCode:cls.code||''}}res.json({ok:true,settings,classId})});

app.post('/api/recovery/local-state',auth,async(req,res)=>{
 if(req.user.role!=='admin')return res.status(403).json({error:'forbidden'});
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const recovered=recoveryState(req.body?.state),counts=recoveryCounts(recovered);
 if(!counts.classes||(!counts.pupils&&!counts.subjects))return res.status(400).json({error:'recovery_snapshot_empty'});
 const schoolId=req.user.schoolId,sq=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[schoolId]),current=sq.rows[0]?.data||{},existingCounts=(await Promise.all([
  pool.query('SELECT count(*)::int AS n FROM nataiji_pupils WHERE school_id=$1',[schoolId]),
  pool.query('SELECT count(*)::int AS n FROM nataiji_subjects WHERE school_id=$1',[schoolId]),
  pool.query('SELECT count(*)::int AS n FROM nataiji_marks WHERE school_id=$1',[schoolId])
 ])).map(x=>Number(x.rows[0]?.n||0));
 if((Array.isArray(current.classes)&&current.classes.length)||existingCounts.some(n=>n>0))return res.status(409).json({error:'recovery_target_not_empty'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const structure={classes:recovered.classes,terms:recovered.terms,activeClassId:recovered.activeClassId,term:recovered.term};
  await client.query('INSERT INTO nataiji_structure(school_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(school_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()',[schoolId,JSON.stringify(structure)]);
  await client.query('INSERT INTO nataiji_school_settings(school_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(school_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()',[schoolId,JSON.stringify({school:recovered.school,schoolFr:recovered.schoolFr,region:recovered.region,regionFr:recovered.regionFr,inspection:recovered.inspection,inspectionFr:recovered.inspectionFr,year:recovered.year,onboardingComplete:true})]);
  for(const cls of recovered.classes){
   const d=recovered.classData[cls.id]||{pupils:[],subjects:[],marksByTerm:{}};
   await client.query('INSERT INTO nataiji_class_settings(school_id,class_id,data,updated_at) VALUES($1,$2,$3::jsonb,now()) ON CONFLICT(school_id,class_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()',[schoolId,cls.id,JSON.stringify({className:cls.name,classNameFr:cls.nameFr,classCode:cls.code})]);
   for(let i=0;i<d.subjects.length;i++){const s=structuredClone(d.subjects[i]),id=String(s[4]);s.length=Math.max(s.length,4);s.splice(4);await client.query('INSERT INTO nataiji_subjects(school_id,class_id,subject_id,data,position,updated_at) VALUES($1,$2,$3,$4::jsonb,$5,now()) ON CONFLICT(school_id,class_id,subject_id) DO UPDATE SET data=EXCLUDED.data,position=EXCLUDED.position,updated_at=now()',[schoolId,cls.id,id,JSON.stringify(s),i])}
   for(let i=0;i<d.pupils.length;i++){const p=structuredClone(d.pupils[i]),key=String(p[7]);await client.query('INSERT INTO nataiji_pupils(school_id,class_id,nns,data,position,updated_at) VALUES($1,$2,$3,$4::jsonb,$5,now()) ON CONFLICT(school_id,class_id,nns) DO UPDATE SET data=EXCLUDED.data,position=EXCLUDED.position,updated_at=now()',[schoolId,cls.id,key,JSON.stringify(p),i])}
   for(const t of recovered.terms){const matrix=d.marksByTerm?.[t]||[];for(let i=0;i<d.pupils.length;i++)for(let j=0;j<d.subjects.length;j++){const value=matrix?.[i]?.[j];if(value===''||value==null)continue;await client.query('INSERT INTO nataiji_marks(school_id,class_id,term,pupil_key,subject_id,value,updated_at) VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(school_id,class_id,term,pupil_key,subject_id) DO UPDATE SET value=EXCLUDED.value,updated_at=now()',[schoolId,cls.id,t,String(d.pupils[i][7]),String(d.subjects[j][4]),String(value)])}}
   for(const resource of ['subjects','pupils','marks-v1'])await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[schoolId,cls.id,resource])
  }
  await client.query('COMMIT')
 }catch(e){await client.query('ROLLBACK');console.error('local recovery failed',schoolId,e);return res.status(500).json({error:'local_recovery_failed'})}finally{client.release()}
 const legacy={...recovered,className:recovered.classes.find(x=>x.id===recovered.activeClassId)?.name||'',classNameFr:recovered.classes.find(x=>x.id===recovered.activeClassId)?.nameFr||'',classCode:recovered.classes.find(x=>x.id===recovered.activeClassId)?.code||'',pupils:structuredClone(recovered.classData?.[recovered.activeClassId]?.pupils||[]),subjects:structuredClone(recovered.classData?.[recovered.activeClassId]?.subjects||[]),marksByTerm:structuredClone(recovered.classData?.[recovered.activeClassId]?.marksByTerm||{}),marks:structuredClone(recovered.classData?.[recovered.activeClassId]?.marksByTerm?.[recovered.term]||[]),savedAt:new Date().toISOString(),saveRevision:crypto.randomUUID()};
 await storeSet(schoolKey(schoolId),JSON.stringify(legacy));
 console.log('local recovery completed',schoolId,counts);
 res.json({ok:true,counts})
});

app.get('/api/subjects',auth,async(req,res)=>{if(!pool)return res.status(503).json({error:'durable_storage_required'});const sq=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]),st=sq.rows[0]?.data||{classes:[]},requested=String(req.query.classId||st.activeClassId||''),allowed=req.user.role==='admin'?(st.classes||[]).map(x=>x.id):assignedClassIds(req.user,{classes:st.classes||[]}),classId=allowed.includes(requested)?requested:(allowed[0]||'');if(!classId||!st.classes?.some(x=>x.id===classId))return res.status(400).json({error:'invalid_class'});let rows=(await pool.query('SELECT subject_id,data FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId])).rows;if(req.user.role==='teacher'){const scope=subjectScopeFor(req.user,classId);if(!scope)return res.status(403).json({error:'forbidden_class'});const hidden=new Set(scope.hiddenSubjectIds||[]);rows=rows.filter(x=>!hidden.has(String(x.subject_id)))}res.json({ok:true,classId,subjects:subjectRows(rows)})});

app.put('/api/subjects',auth,async(req,res)=>{if(!pool)return res.status(503).json({error:'durable_storage_required'});if(req.user.role!=='admin')return res.status(403).json({error:'forbidden'});const sq=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]),st=sq.rows[0]?.data||{classes:[]},classId=String(req.body?.classId||st.activeClassId||''),subjects=Array.isArray(req.body?.subjects)?structuredClone(req.body.subjects):null;if(!classId||!subjects||!st.classes?.some(x=>x.id===classId))return res.status(400).json({error:'invalid_subjects'});const existing=(await pool.query('SELECT subject_id,data,position FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId])).rows,existingIds=new Set(existing.map(x=>String(x.subject_id))),usedIds=new Set(),clean=subjects.filter(s=>Array.isArray(s)&&String(s[0]||'').trim()).map((s,i)=>{const requested=String(s[4]||'').trim();let id=existingIds.has(requested)&&!usedIds.has(requested)?requested:'';if(!id){const fallback=String(existing[i]?.subject_id||'');if(fallback&&!usedIds.has(fallback))id=fallback}if(!id)id=crypto.randomUUID();usedIds.add(id);return{data:[String(s[0]).trim(),1,String(s[2]||'').trim(),Math.max(.1,Number(s[3])||20)],id}}),keepIds=new Set(clean.map(x=>x.id)),client=await pool.connect();try{await client.query('BEGIN');await client.query('DELETE FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,classId]);for(let i=0;i<clean.length;i++){const x=clean[i];await client.query('INSERT INTO nataiji_subjects(school_id,class_id,subject_id,data,position) VALUES($1,$2,$3,$4::jsonb,$5)',[req.user.schoolId,classId,x.id,JSON.stringify(x.data),i])}for(const old of existing){if(!keepIds.has(String(old.subject_id)))await client.query('DELETE FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND subject_id=$3',[req.user.schoolId,classId,old.subject_id])}await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,classId,'subjects']);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}const q=await pool.query('SELECT subject_id,data FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId]);res.json({ok:true,subjects:subjectRows(q.rows)})});

const OFFICIAL_SUBJECTS={
 '1AF':[['التربية الإسلامية',1,'Éducation islamique',40],['اللغة العربية',1,'Langue arabe',80],['التربية المدنية',1,'Éducation civique',15],['الرياضيات',1,'Mathématiques',40],['التربية الفنية',1,'Éducation artistique',15],['الرياضة',1,'Éducation physique',10]],
 '2AF':[['التربية الإسلامية',1,'Éducation islamique',30],['اللغة العربية',1,'Langue arabe',50],['الحساب',1,'Calcul',40],['التربية المدنية',1,'Éducation civique',15],['التربية الفنية',1,'Éducation artistique',15],['Français',1,'Français',40],['الرياضة',1,'Éducation physique',10]],
 '3AF':[['التربية الإسلامية',1,'Éducation islamique',30],['اللغة العربية',1,'Langue arabe',50],['الرياضيات',1,'Mathématiques',40],['التربية المدنية',1,'Éducation civique',10],['التربية الفنية',1,'Éducation artistique',10],['التاريخ والجغرافيا',1,'Histoire et géographie',10],['Français',1,'Français',30],['العلوم',1,'Sciences',10],['الرياضة',1,'Éducation physique',10]],
 '4AF':[['التربية الإسلامية',1,'Éducation islamique',30],['اللغة العربية',1,'Langue arabe',50],['الرياضيات',1,'Mathématiques',40],['التربية المدنية',1,'Éducation civique',10],['التربية الفنية',1,'Éducation artistique',10],['التاريخ والجغرافيا',1,'Histoire et géographie',10],['Français',1,'Français',30],['العلوم',1,'Sciences',10],['الرياضة',1,'Éducation physique',10]],
 '5AF':[['التربية الإسلامية',1,'Éducation islamique',30],['اللغة العربية',1,'Langue arabe',50],['الرياضيات',1,'Mathématiques',40],['التربية المدنية والفنية',1,'Education civique et artistique',20],['التاريخ والجغرافيا',1,'Histoire et géographie',20],['Français',1,'Français',30],['العلوم الطبيعية',1,'Sciences naturelles',10]],
 '6AF':[['التربية الإسلامية',1,'Éducation islamique',30],['اللغة العربية',1,'Langue arabe',50],['الرياضيات',1,'Mathématiques',40],['التربية المدنية والفنية',1,'Education civique et artistique',20],['التاريخ والجغرافيا',1,'Histoire et géographie',20],['Français',1,'Français',30],['العلوم الطبيعية',1,'Sciences naturelles',10]]
};
const officialSubjectsFor=code=>structuredClone(OFFICIAL_SUBJECTS[String(code||'').trim().toUpperCase()]||[]);
const subjectRows=rows=>rows.map(row=>{const s=Array.isArray(row.data)?structuredClone(row.data):[];s[4]=row.subject_id;return s});
const pupilRows=rows=>rows.map(row=>{const p=Array.isArray(row.data)?structuredClone(row.data):[];p[7]=row.nns;return p});
const recoveryText=(v,max=160)=>String(v??'').trim().slice(0,max);
function recoveryState(input){
 const src=input&&typeof input==='object'?structuredClone(input):{},rawClasses=Array.isArray(src.classes)?src.classes:[],classes=[],classIds=new Set();
 for(const raw of rawClasses.slice(0,120)){const id=recoveryText(raw?.id,120)||('class-'+crypto.randomUUID()),name=recoveryText(raw?.name,160)||recoveryText(raw?.code,80)||'قسم',nameFr=recoveryText(raw?.nameFr,160),code=recoveryText(raw?.code,80);if(classIds.has(id))continue;classIds.add(id);classes.push({id,name,nameFr,code})}
 if(!classes.length){
  const id=recoveryText(src.activeClassId,120)||'class-recovered',name=recoveryText(src.className,160)||recoveryText(src.classCode,80)||'القسم المسترجع',nameFr=recoveryText(src.classNameFr,160),code=recoveryText(src.classCode,80),hasTop=Array.isArray(src.pupils)&&src.pupils.length||Array.isArray(src.subjects)&&src.subjects.length||src.classData&&Object.keys(src.classData||{}).length;
  if(hasTop){classes.push({id,name,nameFr,code});classIds.add(id);src.activeClassId=id}
 }
 const classData=src.classData&&typeof src.classData==='object'?src.classData:{},terms=[...new Set((Array.isArray(src.terms)?src.terms:[]).map(x=>recoveryText(x,80)).filter(Boolean))];
 if(!terms.length){const keys=new Set();for(const d of Object.values(classData)){if(d?.marksByTerm&&typeof d.marksByTerm==='object')for(const k of Object.keys(d.marksByTerm))if(recoveryText(k,80))keys.add(recoveryText(k,80))}if(src.marksByTerm&&typeof src.marksByTerm==='object')for(const k of Object.keys(src.marksByTerm))if(recoveryText(k,80))keys.add(recoveryText(k,80));terms.push(...keys)}
 if(!terms.length&&classes.length)terms.push('الفصل الأول','الفصل الثاني','الفصل الثالث');
 const activeClassId=classes.some(x=>x.id===src.activeClassId)?src.activeClassId:(classes[0]?.id||''),term=terms.includes(src.term)?src.term:(terms[0]||''),cleanData={};
 for(const cls of classes){
  const raw=(classData[cls.id]&&typeof classData[cls.id]==='object')?classData[cls.id]:(cls.id===activeClassId?{pupils:src.pupils,subjects:src.subjects,marksByTerm:src.marksByTerm,marks:src.marks}:{}),pupils=[],subjects=[],pupilKeys=new Set(),subjectIds=new Set();
  for(const p0 of (Array.isArray(raw.pupils)?raw.pupils:[]).slice(0,1500)){
   if(!Array.isArray(p0)||!recoveryText(p0[1],180))continue;const p=structuredClone(p0);let key=recoveryText(p[7]||p[0],120)||('auto-'+crypto.randomUUID());while(pupilKeys.has(key))key='auto-'+crypto.randomUUID();pupilKeys.add(key);p[7]=key;pupils.push(p)
  }
  for(const s0 of (Array.isArray(raw.subjects)?raw.subjects:[]).slice(0,200)){
   if(!Array.isArray(s0)||!recoveryText(s0[0],140))continue;const s=structuredClone(s0);let id=recoveryText(s[4],120)||crypto.randomUUID();while(subjectIds.has(id))id=crypto.randomUUID();subjectIds.add(id);s[0]=recoveryText(s[0],140);s[1]=Math.max(.1,Math.min(20,Number(s[1])||1));s[2]=recoveryText(s[2],140);s[3]=Math.max(.1,Math.min(200,Number(s[3])||20));s[4]=id;subjects.push(s)
  }
  const marksByTerm={},rawMarks=raw.marksByTerm&&typeof raw.marksByTerm==='object'?raw.marksByTerm:{};
  for(const t of terms){const matrix=Array.isArray(rawMarks[t])?rawMarks[t]:(t===term&&Array.isArray(raw.marks)?raw.marks:[]);marksByTerm[t]=pupils.map((_,i)=>subjects.map((_,j)=>matrix?.[i]?.[j]??''))}
  cleanData[cls.id]={pupils,subjects,marksByTerm}
 }
 return{teacher:recoveryText(src.teacher,160),school:recoveryText(src.school,180),schoolFr:recoveryText(src.schoolFr,180),region:recoveryText(src.region,160),regionFr:recoveryText(src.regionFr,160),inspection:recoveryText(src.inspection,160),inspectionFr:recoveryText(src.inspectionFr,160),year:recoveryText(src.year,60),classes,terms,activeClassId,term,classData:cleanData}
}
function recoveryCounts(s){let pupils=0,subjects=0,marks=0;for(const d of Object.values(s?.classData||{})){pupils+=(d.pupils||[]).length;subjects+=(d.subjects||[]).length;for(const matrix of Object.values(d.marksByTerm||{}))for(const row of Array.isArray(matrix)?matrix:[])for(const v of Array.isArray(row)?row:[])if(v!==''&&v!=null)marks++}return{classes:(s?.classes||[]).length,pupils,subjects,marks}}

const primarySubjectKey=v=>String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[ًٌٍَُِّْـ]/g,'').replace(/\s+/g,' ');
const primaryRowMatches=(row,aliases)=>{const d=Array.isArray(row?.data)?row.data:[],keys=[primarySubjectKey(d[0]),primarySubjectKey(d[2])];return aliases.some(a=>keys.includes(primarySubjectKey(a)))};
const primaryAbsent=v=>/^(غائب|غائبة|absent|absente|a)$/i.test(String(v??'').trim());
const primaryMergedValue=values=>{const non=values.map(v=>String(v??'').trim()).filter(Boolean);if(!non.length)return'';const nums=non.filter(v=>Number.isFinite(Number(v))).map(Number);if(nums.length)return String(Number(nums.reduce((a,b)=>a+b,0).toFixed(2)));if(non.every(primaryAbsent))return non[0];return non[0]};
app.post('/api/subjects/normalize-primary',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 if(req.user.role!=='admin')return res.status(403).json({error:'forbidden'});
 const sq=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]),st=sq.rows[0]?.data||{classes:[]},classId=String(req.body?.classId||st.activeClassId||''),cls=(st.classes||[]).find(x=>x.id===classId);
 if(!cls)return res.status(400).json({error:'invalid_class'});
 const code=String(cls.code||'').trim().toUpperCase(),rawRows=(await pool.query('SELECT subject_id,data,position FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId])).rows;
 if(!['1AF','2AF'].includes(code))return res.json({ok:true,changed:false,subjects:subjectRows(rawRows)});
 const mergeAliases=code==='1AF'?[['القراءة','Lecture'],['التعبير','Expression'],['الكتابة','Écriture','Ecriture']]:[['Langage'],['Lecture'],['Écriture','Ecriture']];
 const mergeRows=mergeAliases.map(a=>rawRows.find(r=>primaryRowMatches(r,a))).filter(Boolean);
 if(mergeRows.length!==3)return res.json({ok:true,changed:false,subjects:subjectRows(rawRows)});
 const mergeIds=new Set(mergeRows.map(r=>String(r.subject_id))),used=new Set(mergeIds),profile=officialSubjectsFor(code),target=[];
 for(const p of profile){const isMerged=(code==='1AF'&&p[0]==='اللغة العربية')||(code==='2AF'&&p[0]==='Français');const source=isMerged?mergeRows[0]:rawRows.find(r=>!used.has(String(r.subject_id))&&primaryRowMatches(r,[p[0],p[2]]));const id=source?String(source.subject_id):crypto.randomUUID();if(source)used.add(id);target.push({id,data:[p[0],1,p[2],p[3]],sourceIds:isMerged?mergeRows.map(r=>String(r.subject_id)):[id]})}
 const extras=rawRows.filter(r=>!used.has(String(r.subject_id))).map(r=>{const d=Array.isArray(r.data)?structuredClone(r.data):[];return{id:String(r.subject_id),data:[String(d[0]||'مادة').trim(),1,String(d[2]||'').trim(),Math.max(.1,Number(d[3])||20)],sourceIds:[String(r.subject_id)]}});target.push(...extras);
 const client=await pool.connect();
 try{await client.query('BEGIN');const sourceIds=mergeRows.map(r=>String(r.subject_id)),mq=await client.query('SELECT term,pupil_key,subject_id,value FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND subject_id=ANY($3::text[])',[req.user.schoolId,classId,sourceIds]),groups=new Map();for(const row of mq.rows){const k=String(row.term)+'\u0000'+String(row.pupil_key);if(!groups.has(k))groups.set(k,{term:row.term,pupil:row.pupil_key,values:[]});groups.get(k).values.push(row.value)}await client.query('DELETE FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND subject_id=ANY($3::text[])',[req.user.schoolId,classId,sourceIds]);const mergedId=target.find(x=>x.sourceIds.length>1)?.id;if(mergedId)for(const g of groups.values()){const value=primaryMergedValue(g.values);if(value!=='')await client.query('INSERT INTO nataiji_marks(school_id,class_id,term,pupil_key,subject_id,value,updated_at) VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(school_id,class_id,term,pupil_key,subject_id) DO UPDATE SET value=EXCLUDED.value,updated_at=now()',[req.user.schoolId,classId,g.term,g.pupil,mergedId,value])}await client.query('DELETE FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,classId]);for(let i=0;i<target.length;i++)await client.query('INSERT INTO nataiji_subjects(school_id,class_id,subject_id,data,position) VALUES($1,$2,$3,$4::jsonb,$5)',[req.user.schoolId,classId,target[i].id,JSON.stringify(target[i].data),i]);await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,classId,'primary-subjects-v2']);await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');console.error('primary subject normalization failed',req.user.schoolId,classId,e);return res.status(500).json({error:'subject_normalization_failed'})}finally{client.release()}
 const q=await pool.query('SELECT subject_id,data FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId]);res.json({ok:true,changed:true,subjects:subjectRows(q.rows)})
});
app.get('/api/student-document/status',auth,(_req,res)=>{
 const enabled=visionProvider()==='Gemini';
 res.json({available:enabled,provider:enabled?'Gemini':null});
});
const studentVisionRate=rateLimit('student-vision',20,60*60*1000);
app.post('/api/student-document/recognize',auth,studentVisionRate,express.json({limit:'3mb'}),async(req,res)=>{
 // Student list images are sent only to the configured Gemini service.
 if(visionProvider()!=='Gemini')return res.status(503).json({error:'vision_unconfigured'});
 try{res.json(await recognizeStudentDocument(req.body?.image,{mode:req.body?.mode==='details'?'details':'names'}))}catch(err){res.status(err.status||502).json({error:err.status?err.message:'vision_unavailable'})}
});
// No destructive move: copy only pupil identities. Source pupils and marks remain intact.
app.post('/api/pupils/copy',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 if(req.user.role!=='admin'&&!(req.user.role==='teacher'&&new Set(req.user.permissions||[]).has('pupils')))return res.status(403).json({error:'forbidden'});
 const st=await loadDurableSchoolStructure(req.user.schoolId);
 const sourceClassId=String(req.body?.sourceClassId||''),targetClassId=String(req.body?.targetClassId||'');
 const selection=req.body?.pupilKeys;
 if(!sourceClassId||!targetClassId||sourceClassId===targetClassId||!Array.isArray(selection)||!selection.length||selection.length>800||selection.some(key=>typeof key!=='string'||!key||key.length>160))return res.status(400).json({error:'invalid_selection'});
 if(!st.classes.some(c=>String(c.id)===sourceClassId)||!st.classes.some(c=>String(c.id)===targetClassId))return res.status(400).json({error:'invalid_class'});
 for(const classId of [sourceClassId,targetClassId]){
  const allowed=resolveTeacherMutationClass(req.user,st,classId);
  if(!allowed.ok||allowed.classId!==classId)return res.status(403).json({error:'forbidden_class'});
 }
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  for(const classId of [sourceClassId,targetClassId].sort())await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[req.user.schoolId+':'+classId]);
  const source=await client.query('SELECT nns,data,position FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at FOR UPDATE',[req.user.schoolId,sourceClassId]);
  const dest=await client.query('SELECT nns,data,position FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at FOR UPDATE',[req.user.schoolId,targetClassId]);
  const plan=planPupilCopy(source.rows,dest.rows,selection,()=>crypto.randomUUID());
  // Preview uses the exact same duplicate and capacity checks as the final copy.
  // Roll back before any writes; preview does not alter school data.
  if(req.body?.dryRun===true){
   await client.query('ROLLBACK');
   return res.json({ok:true,preview:true,selected:selection.length,copied:plan.copies.length,
    skipped:plan.skipped,sourceClassId,targetClassId,
    names:plan.copies.slice(0,20).map(row=>String(row.data?.[1]||''))});
  }
  let position=dest.rows.reduce((max,row)=>Math.max(max,Number(row.position)||0),-1)+1;
  for(const row of plan.copies){
   await client.query('INSERT INTO nataiji_pupils(school_id,class_id,nns,data,position) VALUES($1,$2,$3,$4::jsonb,$5)',[req.user.schoolId,targetClassId,row.nns,JSON.stringify(row.data),position++]);
  }
  if(plan.copies.length)await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,targetClassId,'pupils']);
  await client.query('COMMIT');
  return res.json({ok:true,copied:plan.copies.length,skipped:plan.skipped,sourceClassId,targetClassId});
 }catch(error){
  await client.query('ROLLBACK').catch(()=>{});
  if(['invalid_selection','pupil_not_found','class_capacity'].includes(error.message))return res.status(400).json({error:error.message});
  if(error.code==='23505')return res.status(409).json({error:'duplicate_pupil_retry'});
  throw error
 }finally{client.release()}
});
// Repairs call numbers only; original identities, grades and order are not changed.
app.post('/api/pupils/repair-calls',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 if(req.user.role!=='admin'&&!(req.user.role==='teacher'&&new Set(req.user.permissions||[]).has('pupils')))return res.status(403).json({error:'forbidden'});
 const st=await loadDurableSchoolStructure(req.user.schoolId),classId=String(req.body?.classId||'');
 const access=resolveTeacherMutationClass(req.user,st,classId);
 if(!classId||!st.classes.some(c=>String(c.id)===classId)||!access.ok||access.classId!==classId)return res.status(403).json({error:'forbidden_class'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[req.user.schoolId+':'+classId]);
  const rows=(await client.query('SELECT nns,data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at FOR UPDATE',[req.user.schoolId,classId])).rows;
  const changes=repairCalls(rows);
  for(const row of changes){
   const existing=rows.find(p=>String(p.nns)===row.key),data=structuredClone(existing.data);
   data[5]=row.call;
   await client.query('UPDATE nataiji_pupils SET data=$4::jsonb,updated_at=now() WHERE school_id=$1 AND class_id=$2 AND nns=$3',[req.user.schoolId,classId,row.key,JSON.stringify(data)]);
  }
  await client.query('COMMIT');
  return res.json({ok:true,classId,corrected:changes.length});
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}finally{client.release()}
});

app.post('/api/pupils/import',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 if(req.user.role!=='admin'&&!new Set(req.user.permissions||[]).has('pupils'))return res.status(403).json({error:'forbidden'});
 const st=await loadDurableSchoolStructure(req.user.schoolId),resolved=resolveTeacherMutationClass(req.user,st,String(req.body?.classId||'').trim());
 if(!resolved.ok)return res.status(req.user.role==='teacher'?403:400).json({error:resolved.error});
 const classId=resolved.classId;if(!st.classes?.some(c=>String(c.id)===classId))return res.status(400).json({error:'invalid_class'});
 const input=req.body?.students;
 if(!Array.isArray(input)||input.length===0||input.length>800)return res.status(400).json({error:'invalid_import'});
 const clientKeys=input.map(row=>String(row?.clientKey||''));
 const retryable=clientKeys.some(Boolean);
 if(retryable&&(clientKeys.some(key=>!/^auto-[0-9a-f-]{36}$/i.test(key))||new Set(clientKeys).size!==input.length))return res.status(400).json({error:'invalid_import'});
 // An OCR guess cannot grant parental messaging permission: each selected phone
 // must have been reviewed and explicitly consented to in the import form.
 let guardians;
 try{
  guardians=input.map(row=>{
   if(!row||typeof row!=='object'||Array.isArray(row))throw Error('invalid_import');
   const hasPhone=String(row.phone||'').trim().length>0;
   if(hasPhone&&row.guardianConsent!==true)throw Error('guardian_consent_required');
   if(!hasPhone&&row.guardianConsent===true)throw Error('guardian_phone_required');
   return hasPhone?parsePupilGuardian({phone:row.phone,consent:true}):undefined;
  });
 }catch(e){return res.status(400).json({error:e.message||'invalid_import'})}
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  // Match the pupil edit/add lock so simultaneous imports and manual entry cannot
  // assign the same pupil number or reuse an existing NNS.
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[req.user.schoolId+':'+classId]);
  const prior=await client.query('SELECT nns,data,position FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId]);
  if(retryable){
   if((await removedPupilKeys(client,clientKeys.map(key=>removedSchoolPupilKey(req.user.schoolId,classId,key)))).size)throw Error('pupil_import_conflict');
   const byId=new Map(prior.rows.map(row=>[String(row.nns),row.data]));
   const existing=clientKeys.map(key=>byId.get(key));
   if(existing.some(Boolean)){
    const expected=importedPupilRows(input,[]);
    if(existing.some((row,i)=>!row||JSON.stringify(row.slice(0,5))!==JSON.stringify(expected[i].slice(0,5))||(row[8]||'')!==(expected[i][8]||'')))throw Error('pupil_import_conflict');
    await client.query('COMMIT');
    return res.json({ok:true,classId,imported:existing.length,pupils:existing,verified:true});
   }
  }
  const rows=importedPupilRows(input,prior.rows.map(r=>r.data));
  const retiredLegacyKeys=retryable?new Set():await removedPupilKeys(client,rows
   .filter(row=>row[0]).map(row=>removedSchoolPupilKey(req.user.schoolId,classId,row[0])));
  const takenKeys=new Set(prior.rows.map(r=>String(r.nns||'')));
  let position=prior.rows.reduce((max,r)=>Math.max(max,Number(r.position)||0),-1)+1;
  for(let i=0;i<rows.length;i++){
   const row=rows[i];let key=clientKeys[i]||row[0]||('auto-'+crypto.randomUUID());
   if(retiredLegacyKeys.has(removedSchoolPupilKey(req.user.schoolId,classId,key)))key='auto-'+crypto.randomUUID();
   if(takenKeys.has(key))throw Error('invalid_import');
   takenKeys.add(key);row[7]=key;
   await client.query('INSERT INTO nataiji_pupils(school_id,class_id,nns,data,position) VALUES($1,$2,$3,$4::jsonb,$5)',[req.user.schoolId,classId,key,JSON.stringify(row),position++]);
   if(guardians[i])await savePupilGuardian(client,{schoolId:req.user.schoolId,classId,key,guardian:guardians[i]});
  }
  await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,classId,'pupils']);
  await client.query('COMMIT');
  return res.status(201).json({ok:true,classId,imported:rows.length,contacts:guardians.filter(Boolean).length,...(retryable?{pupils:rows,verified:true}:{})});
 }catch(e){await client.query('ROLLBACK').catch(()=>{});if(e.message==='pupil_import_conflict')return res.status(409).json({error:e.message});if(['invalid_import','class_capacity'].includes(e.message))return res.status(400).json({error:e.message});throw e}finally{client.release()}
});

app.post('/api/pupils',auth,async(req,res)=>{if(!pool)return res.status(503).json({error:'durable_storage_required'});const st=await loadDurableSchoolStructure(req.user.schoolId),requestedClassId=String(req.body?.classId||'').trim(),resolved=resolveTeacherMutationClass(req.user,st,requestedClassId);if(!resolved.ok)return res.status(req.user.role==='teacher'?403:400).json({error:resolved.error});const classId=resolved.classId,pupil=Array.isArray(req.body?.pupil)?structuredClone(req.body.pupil):null;if(!classId||!st.classes?.some(x=>String(x.id)===classId)||!pupil||!String(pupil[1]||'').trim())return res.status(400).json({error:'invalid_pupil'});if(req.user.role!=='admin'&&!new Set(req.user.permissions||[]).has('pupils'))return res.status(403).json({error:'forbidden'});const guardian=parsePupilGuardian(req.body?.guardian);const displayNns=String(pupil[0]||'').trim(),clientKey=String(req.body?.clientKey||''),stable=/^auto-[0-9a-f-]{36}$/i.test(clientKey),autoCall=stable&&req.body?.autoCall===true;let storageKey=stable?clientKey:displayNns||('auto-'+crypto.randomUUID());pupil[0]=displayNns;pupil[7]=storageKey;const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[req.user.schoolId+":"+classId]);
 if((await removedPupilKeys(client,[removedSchoolPupilKey(req.user.schoolId,classId,storageKey)])).size){
  if(stable)throw Object.assign(Error('pupil_edit_conflict'),{status:409});
  pupil[7]=storageKey='auto-'+crypto.randomUUID();
 }
 if(stable){
 const prior=await client.query('SELECT data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND nns=$3',[req.user.schoolId,classId,storageKey]);
 if(prior.rowCount){
  if(autoCall)pupil[5]=prior.rows[0].data[5];
  if(JSON.stringify(prior.rows[0].data)!==JSON.stringify(pupil))throw Object.assign(Error('pupil_edit_conflict'),{status:409});
  await client.query('COMMIT');
  return res.status(200).json({ok:true,classId,pupilKey:storageKey,pupil,verified:true});
 }
 }
 if(displayNns&&(await client.query("SELECT 1 FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND data->>0=$3",[req.user.schoolId,classId,displayNns])).rowCount)throw Object.assign(Error('pupil_exists'),{status:409});
if(autoCall){
 const rows=(await client.query("SELECT data->>5 AS call FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2",[req.user.schoolId,classId])).rows;
 const used=new Set(rows.map(row=>Number(row.call)));
 pupil[5]=nextFreeCall(used);
 }
 if(Number.isInteger(Number(pupil[5]))&&Number(pupil[5])>0){const duplicate=await client.query("SELECT 1 FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND data->>5=$3 AND nns<>$4",[req.user.schoolId,classId,String(Number(pupil[5])),'']);if(duplicate.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'pupil_call_exists'})}}const pos=(await client.query('SELECT COALESCE(MAX(position),-1)+1 AS n FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,classId])).rows[0].n;await client.query('INSERT INTO nataiji_pupils(school_id,class_id,nns,data,position) VALUES($1,$2,$3,$4::jsonb,$5)',[req.user.schoolId,classId,storageKey,JSON.stringify(pupil),pos]);await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,classId,'pupils']);await savePupilGuardian(client,{schoolId:req.user.schoolId,classId,key:storageKey,guardian});await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');if(['pupil_exists','pupil_edit_conflict'].includes(e.message))return res.status(409).json({error:e.message});if(e.code==='23505')return res.status(409).json({error:'pupil_exists'});throw e}finally{client.release()}if(stable&&req.body?.compact===true)return res.status(201).json({ok:true,classId,pupilKey:storageKey,pupil,verified:true});const q=await pool.query('SELECT nns,data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId]);res.status(201).json({ok:true,classId,pupilKey:storageKey,pupils:pupilRows(q.rows)})});

app.put('/api/pupils/:nns',auth,async(req,res)=>{if(!pool)return res.status(503).json({error:'durable_storage_required'});const st=await loadDurableSchoolStructure(req.user.schoolId),requestedClassId=String(req.body?.classId||'').trim(),resolved=resolveTeacherMutationClass(req.user,st,requestedClassId);if(!resolved.ok)return res.status(req.user.role==='teacher'?403:400).json({error:resolved.error});const classId=resolved.classId,pupil=Array.isArray(req.body?.pupil)?structuredClone(req.body.pupil):null;if(!classId||!st.classes?.some(x=>String(x.id)===classId)||!pupil||!String(pupil[1]||'').trim())return res.status(400).json({error:'invalid_pupil'});if(req.user.role!=='admin'&&!new Set(req.user.permissions||[]).has('pupils'))return res.status(403).json({error:'forbidden'});const guardian=parsePupilGuardian(req.body?.guardian);const oldKey=String(req.params.nns),displayNns=String(pupil[0]||'').trim(),stable=Array.isArray(req.body?.expected),newKey=stable?oldKey:displayNns||(oldKey.startsWith('auto-')?oldKey:'auto-'+crypto.randomUUID());pupil[0]=displayNns;pupil[7]=newKey;const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[req.user.schoolId+":"+classId]);const old=await client.query('SELECT position,data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND nns=$3 FOR UPDATE',[req.user.schoolId,classId,oldKey]);if(!old.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'pupil_not_found'})}const previous=pupilRows([{nns:oldKey,data:old.rows[0].data}])[0];
 if(previous[8]&&!pupil[8])pupil[8]=previous[8];
 const expected=stable?structuredClone(req.body.expected):null;
 if(expected&&Number(expected[5])===Number(pupil[5]))expected[5]=pupil[5]=previous[5];
 if(stable&&JSON.stringify(previous)!==JSON.stringify(expected)&&JSON.stringify(previous)!==JSON.stringify(pupil))throw Object.assign(Error('pupil_edit_conflict'),{status:409});
 if(displayNns&&displayNns!==String(previous[0]||'')&&(await client.query("SELECT 1 FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND data->>0=$3 AND nns<>$4",[req.user.schoolId,classId,displayNns,oldKey])).rowCount)throw Object.assign(Error('pupil_exists'),{status:409});
if(Number.isInteger(Number(pupil[5]))&&Number(pupil[5])>0){const duplicate=await client.query("SELECT 1 FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND data->>5=$3 AND nns<>$4",[req.user.schoolId,classId,String(Number(pupil[5])),oldKey]);if(duplicate.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'pupil_call_exists'})}}await backupPupil(client,req.user.schoolId,classId,oldKey);if(newKey!==oldKey)await client.query('UPDATE nataiji_marks SET pupil_key=$4,updated_at=now() WHERE school_id=$1 AND class_id=$2 AND pupil_key=$3',[req.user.schoolId,classId,oldKey,newKey]);await client.query('UPDATE nataiji_pupils SET nns=$4,data=$5::jsonb,updated_at=now() WHERE school_id=$1 AND class_id=$2 AND nns=$3',[req.user.schoolId,classId,oldKey,newKey,JSON.stringify(pupil)]);await savePupilGuardian(client,{schoolId:req.user.schoolId,classId,oldKey,key:newKey,guardian});await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,classId,'pupils']);await client.query('COMMIT')}catch(e){try{await client.query('ROLLBACK')}catch{}if(['pupil_exists','pupil_edit_conflict'].includes(e.message))return res.status(409).json({error:e.message});if(e.code==='23505')return res.status(409).json({error:'pupil_exists'});throw e}finally{client.release()}if(stable&&req.body?.compact===true)return res.json({ok:true,classId,pupilKey:newKey,pupil,verified:true});const q=await pool.query('SELECT nns,data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId]);res.json({ok:true,classId,pupilKey:newKey,pupils:pupilRows(q.rows)})});

app.delete('/api/pupils/:nns',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const schoolId=req.user.schoolId,st=await loadDurableSchoolStructure(schoolId);
 const requestedClassId=String(req.query.classId||'').trim();
 const resolved=resolveTeacherMutationClass(req.user,st,requestedClassId);
 if(!resolved.ok)return res.status(req.user.role==='teacher'?403:400).json({error:resolved.error});
 const classId=resolved.classId,key=String(req.params.nns);
 if(requestedClassId&&classId!==requestedClassId)return res.status(403).json({error:'forbidden_class'});
 if(req.user.role!=='admin'&&!new Set(req.user.permissions||[]).has('pupils'))return res.status(403).json({error:'forbidden'});
 if(!classId||!st.classes?.some(cls=>cls.id===classId))return res.status(400).json({error:'invalid_class'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[schoolId+':'+classId]);
  const rows=(await client.query('SELECT nns,data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at,nns FOR UPDATE',[schoolId,classId])).rows;
  let pupils=pupilRows(rows);
  if(rows.some(row=>row.nns===key)){
   await backupPupil(client,schoolId,classId,key);
   await recordRemovedPupil(client,removedSchoolPupilKey(schoolId,classId,key));
   await client.query('DELETE FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND pupil_key=$3',[schoolId,classId,key]);
   await client.query('DELETE FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND nns=$3',[schoolId,classId,key]);
   const call=pupil=>Number(pupil[5])||10000;
   pupils=pupils.filter(pupil=>pupil[7]!==key).sort((a,b)=>call(a)-call(b));
   const order=pupils.map((pupil,position)=>{
    pupil[5]=position+1;
    return {nns:pupil[7],position,data:pupil};
   });
   await client.query(`UPDATE nataiji_pupils p SET position=o.position,
    data=o.data,updated_at=now()
    FROM jsonb_to_recordset($3::jsonb) AS o(nns text,position integer,data jsonb)
    WHERE p.school_id=$1 AND p.class_id=$2 AND p.nns=o.nns
    AND (p.position<>o.position OR p.data IS DISTINCT FROM o.data)`,[schoolId,classId,JSON.stringify(order)]);
   await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[schoolId,classId,'pupils']);
  }
  await client.query('COMMIT');
  return res.json({ok:true,classId,pupils,pupilKey:key,verified:true});
 }catch(error){await client.query('ROLLBACK');throw error}
 finally{client.release()}
});

// Positional mutations from the durable school outbox. The legacy single-pupil
// endpoints above retain their response contract for clients already installed.
app.post('/api/pupils/position',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const {classId,operationId,pupil,expected,autoCall}=req.body||{},schoolId=req.user.schoolId;
 const validRow=row=>Array.isArray(row)&&row.length>=8&&row.length<=9&&row.every((value,index)=>
  index===5?value==null||Number.isInteger(Number(value)):value==null||typeof value==='string'&&value.length<=200);
 if(typeof classId!=='string'||typeof operationId!=='string'||!operationId||operationId.length>512||
    !validRow(pupil)||!pupil[7]||!String(pupil[1]||'').trim()||Number(pupil[5])<1||Number(pupil[5])>9999||
    (expected===null?!/^auto-[0-9a-f-]{36}$/i.test(pupil[7]):!validRow(expected)||expected[7]!==pupil[7])){
  return res.status(400).json({error:'invalid_pupil'});
 }
 const structure=await loadDurableSchoolStructure(schoolId),access=resolveTeacherMutationClass(req.user,structure,classId);
 if(!access.ok||access.classId!==classId||!structure.classes.some(cls=>cls.id===classId)||
    (req.user.role!=='admin'&&!new Set(req.user.permissions||[]).has('pupils')))return res.status(403).json({error:'forbidden'});
 let guardian;
 try{guardian=parsePupilGuardian(req.body.guardian)}catch(error){return res.status(error.status||400).json({error:error.message})}
 const key=pupil[7],receiptKey='school-roster-operation:'+digest(JSON.stringify([schoolId,req.user.id,classId,operationId]));
 const fingerprint=digest(JSON.stringify([pupil,expected,autoCall===true,guardian]));
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[schoolId+':'+classId]);
  const rows=(await client.query('SELECT nns,data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at,nns FOR UPDATE',[schoolId,classId])).rows;
  let pupils=pupilRows(rows);
  const prior=(await client.query('SELECT value FROM kv_store WHERE key=$1',[receiptKey])).rows[0];
  if(prior&&prior.value!==fingerprint)throw Object.assign(Error('pupil_operation_conflict'),{status:409});
  if(!prior){
   if((await removedPupilKeys(client,[removedSchoolPupilKey(schoolId,classId,key)])).size)throw Object.assign(Error('pupil_edit_conflict'),{status:409});
   const model=row=>{
    const data=Array.from(row);data[5]=null;
    return {id:String(row[7]),nns:String(row[0]||''),callNumber:Number(row[5])||null,data};
   };
   const result=applyRosterChanges(pupils.map(model),[{student:model(pupil),expected:expected?model(expected):null,autoCall:autoCall===true}]);
   if(expected)await backupPupil(client,schoolId,classId,key);
   pupils=result.students.map(({data,callNumber})=>data.map((value,index)=>index===5?callNumber:value));
   const order=pupils.map((data,position)=>({nns:data[7],position,data}));
   await client.query(`INSERT INTO nataiji_pupils(school_id,class_id,nns,data,position)
    SELECT $1,$2,o.nns,o.data,o.position FROM jsonb_to_recordset($3::jsonb) AS o(nns text,data jsonb,position integer)
    ON CONFLICT(school_id,class_id,nns) DO UPDATE SET data=EXCLUDED.data,position=EXCLUDED.position,updated_at=now()
    WHERE nataiji_pupils.data IS DISTINCT FROM EXCLUDED.data OR nataiji_pupils.position<>EXCLUDED.position`,[schoolId,classId,JSON.stringify(order)]);
   await savePupilGuardian(client,{schoolId,classId,key,guardian});
   await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[schoolId,classId,'pupils']);
   await client.query('INSERT INTO kv_store(key,value) VALUES($1,$2)',[receiptKey,fingerprint]);
  }
  await client.query('COMMIT');
  return res.json({ok:true,verified:true,classId,pupilKey:key,pupils,operationId,replayed:Boolean(prior)});
 }catch(error){
  await client.query('ROLLBACK');
  if(error.status)return res.status(error.status).json({error:error.message});
  throw error;
 }finally{client.release()}
});

async function overlayCanonicalMarks(full,schoolId){
 if(!pool)return full;
 for(const cls of full.classes||[]){
  const d=full.classData[cls.id]||(full.classData[cls.id]={pupils:[],subjects:[],marksByTerm:{}});
  const legacyMarks=structuredClone(d.marksByTerm||{});
  const sq=await pool.query('SELECT subject_id,data FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[schoolId,cls.id]);
  d.subjects=subjectRows(sq.rows);
  const pq=await pool.query('SELECT nns,data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[schoolId,cls.id]);
  d.pupils=pupilRows(pq.rows);
  const mm=await pool.query('SELECT 1 FROM nataiji_migrations WHERE school_id=$1 AND class_id=$2 AND resource=$3',[schoolId,cls.id,'marks-v1']);
  if(!mm.rowCount){
   const client=await pool.connect();
   try{
    await client.query('BEGIN');
    for(const term of full.terms||[]){
     const matrix=Array.isArray(legacyMarks?.[term])?legacyMarks[term]:[];
     for(let i=0;i<d.pupils.length;i++){
      const pupilKey=String(d.pupils[i]?.[7]||d.pupils[i]?.[0]||'').trim();if(!pupilKey)continue;
      for(let j=0;j<d.subjects.length;j++){
       const subjectId=String(d.subjects[j]?.[4]||'').trim(),value=matrix?.[i]?.[j];
       if(!subjectId||value===''||value==null)continue;
       await client.query('INSERT INTO nataiji_marks(school_id,class_id,term,pupil_key,subject_id,value,updated_at) VALUES($1,$2,$3,$4,$5,$6,now()) ON CONFLICT(school_id,class_id,term,pupil_key,subject_id) DO UPDATE SET value=EXCLUDED.value,updated_at=now()',[schoolId,cls.id,term,pupilKey,subjectId,String(value)]);
      }
     }
    }
    await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[schoolId,cls.id,'marks-v1']);
    await client.query('COMMIT');
   }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
  }
  const pMap=new Map(d.pupils.map((p,i)=>[String(p?.[7]||p?.[0]||''),i])),sMap=new Map(d.subjects.map((s,j)=>[String(s?.[4]||''),j]));
  d.marksByTerm={};
  for(const term of full.terms||[])d.marksByTerm[term]=d.pupils.map(()=>d.subjects.map(()=>''));
  const mq=await pool.query('SELECT term,pupil_key,subject_id,value FROM nataiji_marks WHERE school_id=$1 AND class_id=$2',[schoolId,cls.id]);
  for(const row of mq.rows){if(!d.marksByTerm[row.term])continue;const i=pMap.get(String(row.pupil_key)),j=sMap.get(String(row.subject_id));if(i!==undefined&&j!==undefined)d.marksByTerm[row.term][i][j]=row.value}
 }
 const active=full.classData?.[full.activeClassId];
 full.pupils=structuredClone(active?.pupils||[]);full.subjects=structuredClone(active?.subjects||[]);full.marksByTerm=structuredClone(active?.marksByTerm||{});full.marks=structuredClone((full.term&&active?.marksByTerm?.[full.term])||[]);
 return full;
}

const validAbsentMark=v=>/^(غائب|غائبة|absent|absente|a)$/i.test(String(v??'').trim());
const validateStoredMark=(value,subjectData)=>{
 const v=value==null?'':String(value).trim(),d=Array.isArray(subjectData)?subjectData:[],nMax=Number(d[3]),max=Number.isFinite(nMax)&&nMax>0?nMax:20;
 if(v==='')return{ok:true,value:'',max};
 if(validAbsentMark(v))return{ok:true,value:v,max,absent:true};
 const n=Number(v);
 if(!Number.isFinite(n))return{ok:false,error:'invalid_mark_value',value:v,max};
 if(n<0||n>max)return{ok:false,error:'mark_out_of_range',value:n,max};
 return{ok:true,value:String(n),max}
};

app.put('/api/mark',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const sq=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]),st=sq.rows[0]?.data||{classes:[],terms:[]};
 const allowed=req.user.role==='admin'?(st.classes||[]).map(x=>x.id):assignedClassIds(req.user,{classes:st.classes||[]});
 const classId=String(req.body?.classId||st.activeClassId||''),term=String(req.body?.term||st.term||''),pupilKey=String(req.body?.pupilKey||''),subjectId=String(req.body?.subjectId||''),value=req.body?.value;
 if(!classId||!allowed.includes(classId)||!st.classes?.some(x=>x.id===classId)||!st.terms?.includes(term)||!pupilKey||!subjectId)return res.status(400).json({error:'invalid_mark'});
 if(req.user.role!=='admin'&&!new Set(req.user.permissions||[]).has('grades'))return res.status(403).json({error:'forbidden'});if(req.user.role==='teacher'&&!subjectAllowed(req.user,classId,subjectId))return res.status(403).json({error:'subject_forbidden'});
 const [pq,sjq]=await Promise.all([
  pool.query('SELECT 1 FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND nns=$3',[req.user.schoolId,classId,pupilKey]),
  pool.query('SELECT data FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 AND subject_id=$3',[req.user.schoolId,classId,subjectId])
 ]);
 if(!pq.rowCount||!sjq.rowCount)return res.status(404).json({error:'mark_target_not_found'});
 const checked=validateStoredMark(value,sjq.rows[0]?.data);
 if(!checked.ok)return res.status(422).json({error:checked.error,max:checked.max,value:checked.value,subjectId,pupilKey});
 const v=checked.value,client=await pool.connect();
 try{
  await client.query('BEGIN');
  const pupil=await client.query('SELECT 1 FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 AND nns=$3 FOR SHARE',[req.user.schoolId,classId,pupilKey]);
  if(!pupil.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'mark_target_not_found'})}
  // Serialize compare-and-set grade writes by their stable record identity.
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',[req.user.schoolId,JSON.stringify([classId,term,pupilKey,subjectId])]);
  const current=(await client.query('SELECT value FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND term=$3 AND pupil_key=$4 AND subject_id=$5',[req.user.schoolId,classId,term,pupilKey,subjectId])).rows[0]?.value??'';
  // A timed-out response may be retried after the first write actually committed.
  // A byte-identical target value is already saved; acknowledge it without
  // reporting a false conflict or overwriting a newer, different grade.
  if(String(current)===String(v)){
   await client.query('COMMIT');
   return res.json({ok:true,classId,term,pupilKey,subjectId,value:v,alreadySaved:true,savedAt:new Date().toISOString()});
  }
  if(Object.hasOwn(req.body||{},'expectedValue')&&String(req.body.expectedValue??'')!==String(current)){
   await client.query('ROLLBACK');
   return res.status(409).json({error:'mark_conflict',currentValue:String(current)});
  }
  if(v==='')await client.query('DELETE FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND term=$3 AND pupil_key=$4 AND subject_id=$5',[req.user.schoolId,classId,term,pupilKey,subjectId]);
  else await client.query(`INSERT INTO nataiji_marks(school_id,class_id,term,pupil_key,subject_id,value,updated_at)
   VALUES($1,$2,$3,$4,$5,$6,now())
   ON CONFLICT(school_id,class_id,term,pupil_key,subject_id)
   DO UPDATE SET value=EXCLUDED.value,updated_at=now()`,[req.user.schoolId,classId,term,pupilKey,subjectId,v]);
  await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,classId,'marks-v1']);
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}finally{client.release()}
 res.json({ok:true,classId,term,pupilKey,subjectId,value:v,savedAt:new Date().toISOString()});
});

app.put('/api/marks',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const sq=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]),st=sq.rows[0]?.data||{classes:[],terms:[]};
 const ids=req.user.role==='admin'?(st.classes||[]).map(x=>x.id):assignedClassIds(req.user,{classes:st.classes||[]}),classId=String(req.body?.classId||st.activeClassId||''),term=String(req.body?.term||st.term||''),marks=Array.isArray(req.body?.marks)?req.body.marks:null;
 if(!classId||!ids.includes(classId)||!st.classes?.some(x=>x.id===classId)||!st.terms?.includes(term)||!marks)return res.status(400).json({error:'invalid_marks'});
 if(req.user.role!=='admin'&&!new Set(req.user.permissions||[]).has('grades'))return res.status(403).json({error:'forbidden'});
 const pupils=(await pool.query('SELECT nns FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId])).rows;
 const allSubjects=(await pool.query('SELECT subject_id,data FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,classId])).rows;
 let visibleSubjects=allSubjects,editableIndexes=allSubjects.map((_,i)=>i);
 if(req.user.role==='teacher'){
  const scope=subjectScopeFor(req.user,classId);if(!scope)return res.status(403).json({error:'forbidden_class'});
  const hidden=new Set((scope.hiddenSubjectIds||[]).map(String));
  visibleSubjects=allSubjects.filter(x=>!hidden.has(String(x.subject_id)));
  const editableIds=scope.fullClass||scope.allSubjects===true?null:new Set((scope.subjectIds||[]).map(String));
  editableIndexes=visibleSubjects.map((x,i)=>editableIds===null||editableIds.has(String(x.subject_id))?i:-1).filter(i=>i>=0);
 }
 const normalizedMarks=marks.map(row=>Array.isArray(row)?row.slice():[]);
 for(let i=0;i<pupils.length;i++)for(const j of editableIndexes){const checked=validateStoredMark(marks?.[i]?.[j],visibleSubjects[j]?.data);if(!checked.ok)return res.status(422).json({error:checked.error,max:checked.max,value:checked.value,pupilIndex:i,subjectIndex:j,subjectId:String(visibleSubjects[j]?.subject_id||'')});normalizedMarks[i]=normalizedMarks[i]||[];normalizedMarks[i][j]=checked.value}
 const editableSubjects=editableIndexes.map(j=>visibleSubjects[j]);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  if(req.user.role==='teacher'){
   const allowedIds=editableSubjects.map(x=>String(x.subject_id));
   if(allowedIds.length)await client.query('DELETE FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND term=$3 AND subject_id=ANY($4::text[])',[req.user.schoolId,classId,term,allowedIds]);
  }else await client.query('DELETE FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND term=$3',[req.user.schoolId,classId,term]);
  for(let i=0;i<pupils.length;i++)for(const j of editableIndexes){const v=normalizedMarks?.[i]?.[j],sub=visibleSubjects[j];if(v===''||v==null||!sub)continue;await client.query(`INSERT INTO nataiji_marks(school_id,class_id,term,pupil_key,subject_id,value,updated_at)
   VALUES($1,$2,$3,$4,$5,$6,now())
   ON CONFLICT(school_id,class_id,term,pupil_key,subject_id)
   DO UPDATE SET value=EXCLUDED.value,updated_at=now()`,[req.user.schoolId,classId,term,pupils[i].nns,sub.subject_id,String(v)])}
  await client.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,classId,'marks-v1']);
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
 const matrix=pupils.map(()=>visibleSubjects.map(()=>''));
 const mq=await pool.query('SELECT pupil_key,subject_id,value FROM nataiji_marks WHERE school_id=$1 AND class_id=$2 AND term=$3',[req.user.schoolId,classId,term]),pm=new Map(pupils.map((x,i)=>[x.nns,i])),sm=new Map(visibleSubjects.map((x,j)=>[String(x.subject_id),j]));
 for(const row of mq.rows){const i=pm.get(row.pupil_key),j=sm.get(String(row.subject_id));if(i!==undefined&&j!==undefined)matrix[i][j]=row.value}
 res.json({ok:true,classId,term,marks:matrix,savedAt:new Date().toISOString()});
});


/* A school-year archive is an immutable snapshot. It never updates live
   student rosters, school-year settings, assessments or sharing grants.
   Unsent client drafts cannot be included; the UI warns before creation. */

/* PREPARED next-year rosters live in an isolated PostgreSQL table. None of these
   endpoints activate a school year, alter school state or touch grade rows. */
app.get('/api/year-promotion',auth,adminOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const rows=(await pool.query('SELECT target_year,target_class_code,source_year,source_archive_id,pupils,updated_at FROM nataiji_next_year_rosters WHERE school_id=$1 ORDER BY target_year,target_class_code LIMIT 100',[req.user.schoolId])).rows;
 res.json({ok:true,prepared:rows.map(r=>({targetYear:r.target_year,targetClassCode:r.target_class_code,sourceYear:r.source_year,
  sourceArchiveId:r.source_archive_id,studentCount:Array.isArray(r.pupils)?r.pupils.length:0,updatedAt:r.updated_at}))});
});
app.post('/api/year-promotion/prepare',auth,adminOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const archiveId=String(req.body?.archiveId||'').trim(),
  sourceClassId=String(req.body?.sourceClassId||'').trim(),
  targetClassCode=String(req.body?.targetClassCode||'').trim().toUpperCase(),
  pupilKeys=req.body?.pupilKeys,
  dryRun=req.body?.dryRun===true;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(archiveId)
   ||!sourceClassId||sourceClassId.length>160
   ||!/^[A-Z0-9][A-Z0-9_-]{0,19}$/.test(targetClassCode)
   ||!Array.isArray(pupilKeys)||!pupilKeys.length||pupilKeys.length>800
   ||pupilKeys.some(k=>typeof k!=='string'||!k||k.length>160))
  return res.status(400).json({error:'invalid_promotion_selection'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',
   [req.user.schoolId,'next-year:'+targetClassCode]);
  const ar=(await client.query('SELECT academic_year,snapshot FROM nataiji_school_year_archives WHERE id=$1 AND school_id=$2',
   [archiveId,req.user.schoolId])).rows[0];
  if(!ar){await client.query('ROLLBACK');return res.status(404).json({error:'archive_not_found'})}
  let targetYear;
  try{targetYear=academicYearNext(ar.academic_year)}catch{
   await client.query('ROLLBACK');return res.status(400).json({error:'invalid_academic_year'})
  }
  const settings=(await client.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',
   [req.user.schoolId])).rows[0]?.data||{};
  let currentYear='';
  try{currentYear=normalizeAcademicYear(settings.year)}catch{}
  if(currentYear!==normalizeAcademicYear(ar.academic_year)){
   await client.query('ROLLBACK');return res.status(409).json({error:'source_year_changed',currentYear:String(settings.year||'')})
  }
  const classes=Array.isArray(ar.snapshot?.structure?.classes)?ar.snapshot.structure.classes:[];
  if(!classes.some(c=>String(c.id)===sourceClassId)){
   await client.query('ROLLBACK');return res.status(400).json({error:'source_class_not_archived'})
  }
  const rows=Array.isArray(ar.snapshot?.pupils)?ar.snapshot.pupils.filter(p=>String(p.class_id)===sourceClassId):[];
  if(!rows.length){await client.query('ROLLBACK');return res.status(400).json({error:'archived_pupils_missing'})}
  const previous=(await client.query('SELECT source_archive_id,pupils FROM nataiji_next_year_rosters WHERE school_id=$1 AND target_year=$2 AND target_class_code=$3 FOR UPDATE',
   [req.user.schoolId,targetYear,targetClassCode])).rows[0];
  if(previous&&String(previous.source_archive_id)!==archiveId){
   await client.query('ROLLBACK');return res.status(409).json({error:'destination_archive_mismatch'})
  }
  let planned;
  try{planned=planNextYearRoster(rows,Array.isArray(previous?.pupils)?previous.pupils:[],pupilKeys,()=>crypto.randomUUID())}
  catch(e){
   await client.query('ROLLBACK');
   return res.status(['invalid_selection','pupil_not_found','class_capacity','roster_capacity','invalid_archived_pupil'].includes(e.message)?400:500)
    .json({error:e.message||'promotion_plan_failed'})
  }
  const summary={ok:true,preview:dryRun,sourceYear:String(ar.academic_year).replace('/','-'),targetYear,
   sourceClassId,targetClassCode,selected:planned.selected,copied:planned.copies.length,skipped:planned.skipped,
   totalPrepared:(Array.isArray(previous?.pupils)?previous.pupils.length:0)+planned.copies.length};
  if(dryRun||!planned.copies.length){
   await client.query('ROLLBACK');return res.json(summary)
  }
  const existing=Array.isArray(previous?.pupils)?previous.pupils:[];
  const additions=planned.copies.map(r=>({...r,sourceClassId,sourcePupilKey:rows.find(p=>String(p.data?.[0])===String(r.data?.[0])&&String(p.data?.[1])===String(r.data?.[1]))?.nns||''}));
  await client.query(`INSERT INTO nataiji_next_year_rosters(school_id,target_year,target_class_code,source_archive_id,source_year,pupils,created_by)
   VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)
   ON CONFLICT(school_id,target_year,target_class_code)
   DO UPDATE SET pupils=EXCLUDED.pupils,updated_at=now()`,[req.user.schoolId,targetYear,targetClassCode,archiveId,
    String(ar.academic_year).replace('/','-'),JSON.stringify([...existing,...additions]),req.user.id]);
  await client.query('COMMIT');
  res.status(201).json({...summary,preview:false})
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}finally{client.release()}
});
app.get('/api/school-year-archives',auth,adminOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const rows=(await pool.query('SELECT id,academic_year,created_by,created_at,counts FROM nataiji_school_year_archives WHERE school_id=$1 ORDER BY created_at DESC LIMIT 100',[req.user.schoolId])).rows;
 res.json({ok:true,archives:rows.map(r=>({id:r.id,year:r.academic_year,createdAt:r.created_at,counts:r.counts}))})
});
app.get('/api/school-year-archives/:id',auth,adminOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 const id=String(req.params.id||'');if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return res.status(400).json({error:'invalid_archive'});
 const row=(await pool.query('SELECT id,academic_year,created_at,snapshot,counts FROM nataiji_school_year_archives WHERE id=$1 AND school_id=$2',[id,req.user.schoolId])).rows[0];
 if(!row)return res.status(404).json({error:'archive_not_found'});
 res.setHeader('Cache-Control','private, no-store');
 res.json({ok:true,id:row.id,year:row.academic_year,createdAt:row.created_at,counts:row.counts,snapshot:row.snapshot})
});
app.post('/api/school-year-archives',auth,adminOnly,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 let requested;
 try{requested=normalizeAcademicYear(req.body?.year)}catch{return res.status(400).json({error:'invalid_academic_year'})}
 const client=await pool.connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))',['school-year-archive',req.user.schoolId]);
  const sid=req.user.schoolId;
  const read=async(sql)=> (await client.query(sql,[sid])).rows;
  const settings=await read('SELECT data FROM nataiji_school_settings WHERE school_id=$1');
  const structure=await read('SELECT data FROM nataiji_structure WHERE school_id=$1');
  const classes=await read('SELECT class_id,data FROM nataiji_class_settings WHERE school_id=$1 ORDER BY class_id');
  const pupils=await read('SELECT class_id,nns,data,position FROM nataiji_pupils WHERE school_id=$1 ORDER BY class_id,position,nns');
  const subjects=await read('SELECT class_id,subject_id,data,position FROM nataiji_subjects WHERE school_id=$1 ORDER BY class_id,position,subject_id');
  const marks=await read('SELECT class_id,term,pupil_key,subject_id,value FROM nataiji_marks WHERE school_id=$1 ORDER BY class_id,term,pupil_key,subject_id');
  // The canonical data and the legacy fallback are both preserved, including any
  // term matrices not yet migrated into the normalized marks table.
  const schoolKeyRow=(await client.query('SELECT value FROM kv_store WHERE key=$1',[schoolKey(sid)])).rows[0];
  let legacy=null;try{if(schoolKeyRow?.value)legacy=JSON.parse(schoolKeyRow.value)}catch{}
  const schoolSettings=settings[0]?.data||{},savedYear=String(schoolSettings.year||legacy?.year||'').trim();
  let normalizedSavedYear='';
  try{normalizedSavedYear=normalizeAcademicYear(savedYear)}catch{}
  if(!normalizedSavedYear||normalizedSavedYear!==requested){await client.query('ROLLBACK');return res.status(409).json({error:'academic_year_mismatch',currentYear:savedYear})}
  const normalYear=normalizeAcademicYear;
  const classList=Array.isArray(structure[0]?.data?.classes)?structure[0].data.classes:Array.isArray(legacy?.classes)?legacy.classes:[];
  if(!classList.length&&!pupils.length&&!subjects.length&&!marks.length){await client.query('ROLLBACK');return res.status(400).json({error:'empty_school_archive'})}
  const archivedCount=(await client.query('SELECT count(*)::int AS n FROM nataiji_school_year_archives WHERE school_id=$1 AND academic_year=$2',[sid,normalYear(requested)])).rows[0].n;
  if(archivedCount>=30){await client.query('ROLLBACK');return res.status(409).json({error:'archive_limit_reached'})}
  const createdAt=new Date().toISOString(),id=crypto.randomUUID(),counts={classes:classList.length,pupils:pupils.length,subjects:subjects.length,marks:marks.length};
  const snapshot={format:'nataiji-school-year-archive',version:1,year:normalYear(requested),createdAt,
   settings:schoolSettings,structure:structure[0]?.data||null,classSettings:classes,
   pupils,subjects,marks,legacyState:legacy};
  await client.query('INSERT INTO nataiji_school_year_archives(id,school_id,academic_year,created_by,snapshot,counts) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb)',[id,sid,normalYear(requested),req.user.id,JSON.stringify(snapshot),JSON.stringify(counts)]);
  await client.query('COMMIT');
  res.status(201).json({ok:true,id,year:normalYear(requested),createdAt,counts})
 }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}finally{client.release()}
});

app.get('/api/state',auth,async(req,res)=>{const raw=await storeGet(schoolKey(req.user.schoolId)),legacyRaw=raw?JSON.parse(raw):null;let full=legacyRaw?ensureSchoolModel(legacyRaw):(pool?newSchoolState(req.user.name||''):null);if(!full)return res.status(404).json({error:'school_state_not_found'});if(pool){const st=await repairStructureIfNeeded(req.user.schoolId,legacyRaw);full.classes=structuredClone(st.classes||[]);full.terms=structuredClone(st.terms||[]);full.activeClassId=full.classes.some(x=>x.id===st.activeClassId)?st.activeClassId:(full.classes[0]?.id||'');full.term=full.terms.includes(st.term)?st.term:(full.terms[0]||'');full.classData=full.classData&&typeof full.classData==='object'?full.classData:{};for(const cls of full.classes){if(!full.classData[cls.id]&&legacyRaw?.classData?.[cls.id])full.classData[cls.id]=structuredClone(legacyRaw.classData[cls.id]);if(!full.classData[cls.id]&&cls.id===String(legacyRaw?.activeClassId||'')&&(Array.isArray(legacyRaw?.pupils)||Array.isArray(legacyRaw?.subjects))){const mb=legacyRaw?.marksByTerm&&typeof legacyRaw.marksByTerm==='object'?structuredClone(legacyRaw.marksByTerm):{};if(legacyRaw?.term&&Array.isArray(legacyRaw?.marks))mb[legacyRaw.term]=structuredClone(legacyRaw.marks);full.classData[cls.id]={pupils:structuredClone(legacyRaw?.pupils||[]),subjects:structuredClone(legacyRaw?.subjects||[]),marksByTerm:mb}}full.classData[cls.id]=full.classData[cls.id]||{pupils:[],subjects:[],marksByTerm:{}}}let sRow=await pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[req.user.schoolId]);if(!sRow.rowCount){const seed={school:full.school||'',schoolFr:full.schoolFr||'',region:full.region||'',regionFr:full.regionFr||'',inspection:full.inspection||'',inspectionFr:full.inspectionFr||'',year:full.year||''};await pool.query('INSERT INTO nataiji_school_settings(school_id,data) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING',[req.user.schoolId,JSON.stringify(seed)]);sRow=await pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[req.user.schoolId])}Object.assign(full,sRow.rows[0]?.data||{});if(full.onboardingComplete!==true&&((full.classes||[]).length>0||(await pool.query('SELECT 1 FROM nataiji_pupils WHERE school_id=$1 LIMIT 1',[req.user.schoolId])).rowCount>0)){full.onboardingComplete=true;const repaired={...(sRow.rows[0]?.data||{}),onboardingComplete:true};await pool.query('INSERT INTO nataiji_school_settings(school_id,data,updated_at) VALUES($1,$2::jsonb,now()) ON CONFLICT(school_id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()',[req.user.schoolId,JSON.stringify(repaired)])}for(const cls of full.classes){const d=full.classData[cls.id]||(full.classData[cls.id]={pupils:[],subjects:[],marksByTerm:{}});const sm=await pool.query('SELECT 1 FROM nataiji_migrations WHERE school_id=$1 AND class_id=$2 AND resource=$3',[req.user.schoolId,cls.id,'subjects']);if(!sm.rowCount){const count=await pool.query('SELECT count(*)::int AS n FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,cls.id]);if(count.rows[0].n===0&&Array.isArray(d.subjects)&&d.subjects.length){const client=await pool.connect();try{await client.query('BEGIN');for(let i=0;i<d.subjects.length;i++){const s=d.subjects[i],id=crypto.createHash('sha256').update(String(i)+'|'+String(s[0])).digest('hex').slice(0,24);await client.query('INSERT INTO nataiji_subjects(school_id,class_id,subject_id,data,position) VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT DO NOTHING',[req.user.schoolId,cls.id,id,JSON.stringify(s),i])}await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}await pool.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,cls.id,'subjects'])}const sub=await pool.query('SELECT subject_id,data FROM nataiji_subjects WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,cls.id]);d.subjects=subjectRows(sub.rows);const pm=await pool.query('SELECT 1 FROM nataiji_migrations WHERE school_id=$1 AND class_id=$2 AND resource=$3',[req.user.schoolId,cls.id,'pupils']);if(!pm.rowCount){const count=await pool.query('SELECT count(*)::int AS n FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2',[req.user.schoolId,cls.id]);if(count.rows[0].n===0&&Array.isArray(d.pupils)&&d.pupils.length){const client=await pool.connect();try{await client.query('BEGIN');for(let i=0;i<d.pupils.length;i++){const p=structuredClone(d.pupils[i]),key=String(p[0]||'').trim()||('auto-'+crypto.randomUUID());p[7]=key;await client.query('INSERT INTO nataiji_pupils(school_id,class_id,nns,data,position) VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT DO NOTHING',[req.user.schoolId,cls.id,key,JSON.stringify(p),i])}await client.query('COMMIT')}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}await pool.query('INSERT INTO nataiji_migrations(school_id,class_id,resource) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.user.schoolId,cls.id,'pupils'])}const pq=await pool.query('SELECT nns,data FROM nataiji_pupils WHERE school_id=$1 AND class_id=$2 ORDER BY position,updated_at',[req.user.schoolId,cls.id]);d.pupils=pupilRows(pq.rows);d.marksByTerm=d.marksByTerm&&typeof d.marksByTerm==='object'?d.marksByTerm:{};for(const term of full.terms){if(!Array.isArray(d.marksByTerm[term]))d.marksByTerm[term]=d.pupils.map(()=>d.subjects.map(()=>''))}}if(req.user.role==='admin'){const requestedClass=String(req.query.classId||''),requestedTerm=String(req.query.term||'');if(requestedClass&&full.classes.some(x=>String(x.id)===requestedClass))full.activeClassId=requestedClass;if(requestedTerm&&full.terms.includes(requestedTerm))full.term=requestedTerm}
const active=full.classes.find(x=>x.id===full.activeClassId),d=full.activeClassId?full.classData[full.activeClassId]:null;full.className=active?.name||'';full.classNameFr=active?.nameFr||'';full.classCode=active?.code||'';full.pupils=structuredClone(d?.pupils||[]);full.subjects=structuredClone(d?.subjects||[]);full.marksByTerm=structuredClone(d?.marksByTerm||{});full.marks=structuredClone((full.term&&d?.marksByTerm?.[full.term])||[]);await overlayCanonicalMarks(full,req.user.schoolId);if(!raw)await storeSet(schoolKey(req.user.schoolId),JSON.stringify(full))}res.json({state:req.user.role==='admin'?full:teacherView(full,req.user,req.query.classId,req.query.term),user:req.user})});
app.post('/api/active-selection',auth,async(req,res)=>{
 if(!pool)return res.status(503).json({error:'durable_storage_required'});
 try{
  const classId=String(req.body?.classId||''),term=String(req.body?.term||''),q=await pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[req.user.schoolId]),st=q.rows[0]?.data;
  if(!st)return res.status(404).json({error:'structure_not_found'});
  if(term&&!st.terms?.includes(term))return res.status(400).json({error:'invalid_term'});
  if(req.user.role==='teacher'){
   const allowed=assignedClassIds(req.user,{classes:st.classes||[]});
   if(classId&&!allowed.includes(classId))return res.status(400).json({error:'invalid_class'});
   const raw=await storeGet(userKey(req.user.id));if(!raw)return res.status(404).json({error:'account_not_found'});
   const u=JSON.parse(raw);u.workspaceSelections=u.workspaceSelections&&typeof u.workspaceSelections==='object'?u.workspaceSelections:{};
   const key=workspaceSelectionKey(u),prev=u.workspaceSelections[key]||{},nextClass=classId||String(prev.classId||req.user.preferredClassId||allowed[0]||''),nextTerm=term||String(prev.term||req.user.preferredTerm||st.term||st.terms?.[0]||'');
   if(nextClass&&!allowed.includes(nextClass))return res.status(400).json({error:'invalid_class'});
   u.workspaceSelections[key]={classId:nextClass,term:nextTerm};await storeSet(userKey(u.id),JSON.stringify(u));
   return res.json({ok:true,activeClassId:nextClass,term:nextTerm,user:safeUser(u)})
  }
  if(classId&&!st.classes?.some(x=>x.id===classId))return res.status(400).json({error:'invalid_class'});
  if(classId)st.activeClassId=classId;if(term)st.term=term;
  await pool.query('UPDATE nataiji_structure SET data=$2::jsonb,updated_at=now() WHERE school_id=$1',[req.user.schoolId,JSON.stringify(st)]);
  const raw=await storeGet(schoolKey(req.user.schoolId));if(raw){const legacy=ensureSchoolModel(JSON.parse(raw));if(classId)legacy.activeClassId=classId;if(term)legacy.term=term;await storeSet(schoolKey(req.user.schoolId),JSON.stringify(legacy))}
  res.json({ok:true,activeClassId:st.activeClassId,term:st.term})
 }catch(e){console.error('POST /api/active-selection failed',req.user?.schoolId,e);res.status(500).json({error:'selection_save_failed'})}
});

app.get('/api/persistence-check',auth,async(req,res)=>{const raw=await storeGet(schoolKey(req.user.schoolId));if(!raw)return res.json({ok:false,storage,reason:'school_not_found'});const s=ensureSchoolModel(JSON.parse(raw)),d=s.classData[s.activeClassId];res.json({ok:storage==='postgres'||storage==='redis',storage,schoolId:req.user.schoolId,revision:s.saveRevision||null,savedAt:s.savedAt||null,activeClassId:s.activeClassId,pupils:d?.pupils?.length||0,subjects:d?.subjects?.length||0})});
app.put('/api/state',auth,async(req,res)=>{const incoming=req.body?.state;if(!incoming||typeof incoming!=='object')return res.status(400).json({error:'invalid_state'});const key=schoolKey(req.user.schoolId);if(req.user.role==='admin'){const saved=canonicalIncoming(incoming);if(pool){const currentRaw=await storeGet(key),current=currentRaw?ensureSchoolModel(JSON.parse(currentRaw)):null;if(current){for(const cls of saved.classes){if(current.classData[cls.id]){saved.classData[cls.id].pupils=structuredClone(current.classData[cls.id].pupils||[]);saved.classData[cls.id].subjects=structuredClone(current.classData[cls.id].subjects||[])}}const d=saved.classData[saved.activeClassId];saved.pupils=structuredClone(d?.pupils||[]);saved.subjects=structuredClone(d?.subjects||[])}}saved.saveRevision=crypto.randomUUID();saved.savedAt=new Date().toISOString();await storeSet(key,JSON.stringify(saved));const verifyRaw=await storeGet(key);if(!verifyRaw)return res.status(500).json({error:'save_verification_failed'});const verified=JSON.parse(verifyRaw);if(verified.saveRevision!==saved.saveRevision)return res.status(409).json({error:'save_conflict'});return res.json({ok:true,savedAt:verified.savedAt,revision:verified.saveRevision,state:verified})}const oldRaw=await storeGet(key);if(!oldRaw)return res.status(404).json({error:'school_not_found'});const full=ensureSchoolModel(JSON.parse(oldRaw)),ids=assignedClassIds(req.user,full),requested=String(incoming.activeClassId||''),id=ids.includes(requested)?requested:ids[0];if(!id)return res.status(403).json({error:'class_assignment_required'});const term=full.terms.includes(incoming.term)?incoming.term:full.term,perms=new Set(req.user.permissions||[]);if(pool){await overlayCanonicalMarks(full,req.user.schoolId);const view=teacherView(full,req.user,id,term);return res.json({ok:true,savedAt:full.savedAt||null,revision:full.saveRevision||null,state:view})}if(!perms.has('grades')&&!perms.has('pupils'))return res.status(403).json({error:'read_only'});const d=full.classData[id];if(perms.has('grades')){const candidate=incoming.marksByTerm?.[term]??incoming.marks;if(Array.isArray(candidate))d.marksByTerm[term]=structuredClone(candidate)}if(perms.has('pupils')&&Array.isArray(incoming.pupils))d.pupils=structuredClone(incoming.pupils);full.classData[id]=d;full.saveRevision=crypto.randomUUID();full.savedAt=new Date().toISOString();await storeSet(key,JSON.stringify(full));const verified=JSON.parse(await storeGet(key));const view=teacherView(verified,req.user,id,term);res.json({ok:true,savedAt:verified.savedAt,revision:verified.saveRevision,state:view})});


mountFamilyRoutes(app,{auth,ownerOnly,getPool:()=>pool,loadProfessorProfile,assignedClassIds,
  loadTeacherSchool:async schoolId=>{
    const raw=await storeGet(schoolKey(schoolId)),s=ensureSchoolModel(raw?JSON.parse(raw):{});
    if(!pool)return s;
    // Independent reads in parallel: one database round-trip instead of four serial waits.
    const [st,settings,pupils,migrated]=await Promise.all([
      pool.query('SELECT data FROM nataiji_structure WHERE school_id=$1',[schoolId]),
      pool.query('SELECT data FROM nataiji_school_settings WHERE school_id=$1',[schoolId]),
      pool.query('SELECT class_id,nns,data FROM nataiji_pupils WHERE school_id=$1 ORDER BY position',[schoolId]),
      pool.query("SELECT class_id FROM nataiji_migrations WHERE school_id=$1 AND resource='pupils'",[schoolId])
    ]);
    if(st.rows[0]?.data?.classes)s.classes=st.rows[0].data.classes;
    if(settings.rows[0]?.data?.school)s.school=String(settings.rows[0].data.school);
    const {rows}=pupils;
    const groups=new Map();
    for(const row of rows){const arr=groups.get(String(row.class_id))||[],p=Array.isArray(row.data)?structuredClone(row.data):[];p[7]=String(p[7]||row.nns);arr.push(p);groups.set(String(row.class_id),arr)}
    for(const row of migrated.rows){const classId=String(row.class_id),d=s.classData[classId]||(s.classData[classId]={pupils:[]});d.pupils=groups.get(classId)||[]}
    for(const [classId,students] of groups){const d=s.classData[classId]||(s.classData[classId]={pupils:[]});d.pupils=students}
    return s
  }
});
mountDirectorRoutes(app,{auth,inviteRate:rateLimit('director-invite-accept',20,15*60*1000),getPool:()=>pool,loadMember:async id=>{const raw=await storeGet(userKey(id));try{return raw?JSON.parse(raw):null}catch{return null}}});
mountDirectorTimetableRoutes(app,{auth,getPool:()=>pool,getProfessorClasses:async id=>(await loadProfessorProfile(id)).classes});
app.use('/api',(_req,res)=>res.status(404).json({error:'not_found'}));
app.use(staticDelivery(path.join(__dirname,'../public')));
app.use((req,res,next)=>{if(req.method==='GET'&&(req.path==='/'||req.path.endsWith('.html')||req.path==='/sw.js'))res.setHeader('Cache-Control','no-store, no-cache, must-revalidate');next()});app.use(express.static(path.join(__dirname,'../public')));app.use((req,res)=>{if(!['GET','HEAD'].includes(req.method)||path.extname(req.path))return res.status(404).end();res.setHeader('Cache-Control','no-store, no-cache, must-revalidate');res.sendFile(path.join(__dirname,'../public/index.html'))});
app.use((err,req,res,_next)=>{const requestId=crypto.randomUUID();console.error('Unhandled request error',{requestId,method:req.method,path:req.path,error:err?.message||String(err),code:err?.code});if(res.headersSent)return _next(err);if(['invalid_guardian','invalid_guardian_phone','guardian_phone_required','guardian_key_conflict'].includes(err?.message))return res.status(err.status).json({error:err.message});if(err?.type==='entity.parse.failed')return res.status(400).json({error:'invalid_json'});if(err?.type==='entity.too.large')return res.status(413).json({error:'request_too_large'});res.status(500).json({error:'internal_server_error',requestId})});
const port=process.env.PORT||3000;await initStore();if(process.env.NODE_ENV==='production'&&storage==='memory')throw new Error('Production requires persistent storage');await reconcileConfiguredOwner();app.listen(port,()=>console.log(`Nataiji running on ${port} with ${storage}${pool&&redis?' (Redis migration fallback enabled)':''}`));
