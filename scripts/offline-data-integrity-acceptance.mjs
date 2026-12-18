import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const base=process.env.NATAIJI_TEST_URL;
if(!base||!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw Error('Use a disposable local deployment');
function device(){
 let cookie='';
 return async(path,method='GET',body)=>{
  const r=await fetch(base+path,{method,headers:{cookie,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  return {status:r.status,...await r.json()};
 };
}
const a=device(),b=device(),password='Integrity-Test-9021',email='offline-'+crypto.randomUUID()+'@example.com';
assert.equal((await a('/api/auth/register','POST',{name:'Test',email,password})).status,201);
assert.equal((await a('/api/account/profile-type','POST',{type:'professor'})).status,200);
assert.equal((await b('/api/auth/login','POST',{email,password})).status,200);
const card=(id,nns,callNumber)=>({id,name:'محمد سالم',nameFr:'Mohamed Salem',nns,callNumber,sex:'',birthDate:''});
const profile={schoolName:'Integrity audit',classes:[{id:'room',name:'2AS Audit',levelCode:'2AS',managementMode:'individual',students:[card('first','N1',1)]}],assignments:[{id:'math',classId:'room',subject:'Mathématiques',subjectKey:'math'}]};
assert.equal((await a('/api/professor/profile','PUT',{profile})).status,200);
const stale=await b('/api/professor/profile');
const inserted=card('second','N2',1),op={changes:[{student:inserted,expected:null,autoCall:true}]};
const route='/api/professor/classes/room/roster';
let saved=await a(route,'PUT',op);
assert.equal(saved.count,2);assert.deepEqual(saved.studentIds,['first','second']);assert.equal(saved.changed[0].callNumber,2);
saved=await a(route,'PUT',op);
assert.equal(saved.count,2);
const grade='/api/professor/assignments/math/grades';
const marked=await a(grade,'PUT',{term:1,compact:true,rows:[{studentId:'second',test:'0',exam:'0'}]});
assert.deepEqual(Object.keys(marked.marks),['second']);
const changed={...stale.profile,schoolName:'Stale update'};
assert.equal((await b('/api/professor/profile','PUT',{revision:stale.revision,profile:changed})).status,409);
assert.equal((await b('/api/professor/profile','PUT',{profile:changed})).status,200);
const current=await a('/api/professor/profile');
assert.equal(current.profile.classes[0].students.length,2);
assert.equal(current.profile.marks.math.second.terms['1'].exam,'0');
const incomplete=structuredClone(current.profile);incomplete.classes[0].students.pop();
assert.equal((await a('/api/professor/profile','PUT',{revision:current.revision,profile:incomplete})).error,'professor_incomplete_snapshot');
assert.equal((await b(route,'PUT',{changes:[{student:{...card('first','N1',1),name:'New name'},expected:card('first','N1',1)}]})).status,200);
assert.equal((await a(route,'PUT',{changes:[{student:{...card('first','N1',1),name:'Stale edit'},expected:card('first','N1',1)}]})).status,409);
const absent=await a(grade,'PUT',{term:1,rows:[{studentId:'first',test:'ABSENT',exam:'ABSENT'}]});
assert.equal(absent.status,200);
const report=await a('/api/professor/classes/room/results?term=1&mode=own');
assert.equal(report.students[0].absentFromExams,true);assert.equal(report.students[0].rank,null);
assert.equal(report.students[1].absentFromExams,false);assert.equal(report.students[1].rank,1);
const beforeDelete=await b('/api/professor/profile');
const third=card('third','N3',6);
const [deletion,addition]=await Promise.all([
 a(route,'PUT',{removeStudentId:'first'}),
 b(route,'PUT',{changes:[{student:third,expected:null,autoCall:true}]})
]);
assert.equal(deletion.removedStudentId,'first');
assert.equal(addition.status,200);
const secondAfterDelete=(await b('/api/professor/profile')).profile.classes[0].students.find(student=>student.id==='second');
assert.equal(secondAfterDelete.callNumber,1);
const staleSecond=beforeDelete.profile.classes[0].students.find(student=>student.id==='second');
assert.equal((await b(route,'PUT',{changes:[{student:{...staleSecond,name:'تم التعديل'},expected:staleSecond}]})).changed[0].callNumber,1);
assert.equal((await b('/api/professor/profile','PUT',{profile:beforeDelete.profile})).status,200);
assert.equal((await a(route,'PUT',{removeStudentId:'first'})).count,2);
assert.equal((await b(route,'PUT',{changes:[{student:card('first','N1',3),expected:null}]})).status,409);
const afterDelete=await a('/api/professor/profile');
assert.deepEqual(afterDelete.profile.classes[0].students.map(student=>[student.id,student.callNumber]),[['second',1],['third',2]]);
assert.equal(afterDelete.profile.marks.math.second.terms['1'].exam,'0');

const school=device();
assert.equal((await school('/api/auth/register','POST',{name:'School',email:'school-'+email,password,school:'Test school'})).status,201);
assert.equal((await school('/api/structure','PUT',{structure:{classes:[{id:'primary',name:'1AF',code:'1AF'}],terms:['الفصل الأول'],activeClassId:'primary',term:'الفصل الأول'}})).status,200);
const key='auto-'+crypto.randomUUID(),pupil=['','محمد','ذكر','','Mohamed',1,'',key];
const input={classId:'primary',clientKey:key,pupil,compact:true};
assert.equal((await school('/api/pupils','POST',input)).pupilKey,key);
assert.equal((await school('/api/pupils','POST',input)).status,200);
const edit={...input,expected:pupil,pupil:['NNS-verified',...pupil.slice(1)]};
assert.equal((await school('/api/pupils/'+key,'PUT',edit)).pupilKey,key);
assert.equal((await school('/api/pupils/'+key,'PUT',{...edit,pupil:['OTHER',...pupil.slice(1)]})).status,409);
const batch={classId:'primary',students:[1,2].map(n=>({name:'محمد سالم',nameFr:'Mohamed Salem',nns:'B'+n,clientKey:'auto-'+crypto.randomUUID()}))};
const imported=await school('/api/pupils/import','POST',batch);
assert.equal(imported.status,201);
assert.deepEqual(imported.pupils.map(row=>row[7]),batch.students.map(row=>row.clientKey));
assert.equal((await school('/api/pupils/import','POST',batch)).status,200);
assert.equal((await school('/api/pupils/import','POST',{...batch,students:[{...batch.students[0],name:'مختلف'},batch.students[1]]})).status,409);
const schoolPeer=device();
assert.equal((await schoolPeer('/api/auth/login','POST',{email:'school-'+email,password})).status,200);
const [b1,b2]=imported.pupils;
assert.equal((await school('/api/pupils/'+b1[7],'PUT',{classId:'primary',expected:b1,pupil:b1.map((value,index)=>index===5?8:value),compact:true})).status,200);
const eliminated=await school('/api/pupils/'+key+'?classId=primary','DELETE');
assert.equal(eliminated.verified,true);
assert.deepEqual(eliminated.pupils.map(row=>[row[7],row[5]]),[[b2[7],1],[b1[7],2]]);
const editAfter=await schoolPeer('/api/pupils/'+b2[7],'PUT',{classId:'primary',expected:b2,pupil:b2.map((value,index)=>index===1?'اسم معدل':value),compact:true});
assert.equal(editAfter.pupil[5],1);
assert.equal((await schoolPeer('/api/pupils/'+key+'?classId=primary','DELETE')).pupils.length,2);
assert.equal((await schoolPeer('/api/pupils','POST',input)).status,409);
for(const size of [25,50,100,500]){
 const students=Array.from({length:size},(_,i)=>({name:'محمد سالم',sourceName:'محمد سالم',nameFr:'',nns:`TEST-${size}-${i}`,clientKey:'auto-'+crypto.randomUUID()}));
 const upload={classId:'primary',students};
 const first=await school('/api/pupils/import','POST',upload);
 assert.equal(first.status,201);
 const replay=await school('/api/pupils/import','POST',upload);
 assert.equal(replay.status,200);
 assert.equal(replay.imported,size);
 assert.deepEqual(first.pupils.map(row=>row[7]),students.map(row=>row.clientKey));
 assert.deepEqual(replay.pupils,first.pupils);
}
console.log('PostgreSQL integration passed: verified identities, replay, stale saves, grade preservation, zero/absence and school stable keys.');
