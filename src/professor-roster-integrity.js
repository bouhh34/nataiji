export function retainLegacyRoster(previous, candidate) {
 const incoming = new Map(candidate.classes.map(cls => [cls.id, cls]));
 for (const old of previous.classes) {
  const next = incoming.get(old.id);
  if (!next) {
   candidate.classes.push(old);
   continue;
  }
  const oldIds = new Set(old.students.map(student => student.id));
  next.students = [...old.students, ...next.students.filter(student => !oldIds.has(student.id))];
 }
 const originalAssignments=new Map(previous.assignments.map(assignment=>[assignment.id,assignment]));
 candidate.assignments=candidate.assignments.map(assignment=>{
  const original=originalAssignments.get(assignment.id);
  return original&&assignment.classId!==original.classId?original:assignment;
 });
 const assignments = new Set(candidate.assignments.map(assignment => assignment.id));
 for (const assignment of previous.assignments) {
  if (!assignments.has(assignment.id)) candidate.assignments.push(assignment);
 }
 return candidate;
}

export function applyRosterChanges(students, changes) {
 let ordered=[...students].sort((a,b)=>(a.callNumber??10000)-(b.callNumber??10000));
 const original=new Map(students.map(student=>[student.id,student]));
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const invalid=code=>Object.assign(new Error(code),{status:409});
 const touched=new Set();
 for(const change of changes){
  let {student,expected}=change;
  const index=ordered.findIndex(row=>row.id===student.id),current=ordered[index];
  const unchangedPosition=expected&&expected.callNumber===student.callNumber;
  if(current&&unchangedPosition){expected={...expected,callNumber:current.callNumber};student={...student,callNumber:current.callNumber}}
  if(current&&(same(current,student)||!expected&&same(current,{...student,callNumber:current.callNumber}))){
   touched.add(student.id);continue;
  }
  if(!same(current??null,expected))throw invalid('professor_roster_conflict');
  if(student.nns&&student.nns!==current?.nns&&ordered.some(row=>row.id!==student.id&&row.nns===student.nns))throw invalid('professor_duplicate_nns');
  if(current&&unchangedPosition){ordered[index]=student;touched.add(student.id);continue}
  if(index>=0)ordered.splice(index,1);
  const position=change.autoCall&&!current?ordered.length:Math.min(ordered.length,Math.max(0,student.callNumber-1));
  ordered.splice(position,0,student);
  ordered=ordered.map((row,i)=>row.callNumber===i+1?row:{...row,callNumber:i+1});
  touched.add(student.id);
 }
 if(ordered.length>800)throw invalid('professor_roster_capacity');
 return {students:ordered,changed:ordered.filter(row=>touched.has(row.id)||!same(original.get(row.id),row))};
}

export function removeAndRenumberProfessorPupil(students, studentId) {
 const survivors=students.filter(student=>student.id!==studentId);
 if(survivors.length===students.length)return {students,changed:[]};
 const call=student=>student.callNumber??10000;
 const changed=[];
 const ranked=survivors.sort((a,b)=>call(a)-call(b)).map((student,index)=>{
  if(student.callNumber===index+1)return student;
  const updated={...student,callNumber:index+1};
  changed.push(updated);
  return updated;
 });
 return {students:ranked,changed};
}

export function requireExplicitRosterRemoval(previous, candidate, removal) {
 const nextClasses=new Map(candidate.classes.map(cls=>[cls.id,cls]));
 const nextAssignments=new Map(candidate.assignments.map(assignment=>[assignment.id,assignment]));
 const reject=()=>{throw Object.assign(new Error('professor_incomplete_snapshot'),{status:409})};
 if(previous.assignments.some(assignment=>nextAssignments.get(assignment.id)?.classId!==assignment.classId))reject();
 for(const cls of previous.classes){
  const next=nextClasses.get(cls.id);
  if(!next)reject();
  const ids=new Set(next.students.map(student=>student.id));
  if(cls.students.some(student=>!ids.has(student.id)&&!(removal?.classId===cls.id&&removal.studentId===student.id)))reject();
 }
}
