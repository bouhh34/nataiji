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
 const byId = new Map(students.map(student => [student.id, student]));
 const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
 const invalid = code => Object.assign(new Error(code), {status:409});
 const changed = [];
 for (const {student, expected, autoCall} of changes) {
  const current = byId.get(student.id);
  if (current && (same(current, student) || autoCall && !expected && same(current, {...student,callNumber:current.callNumber}))) {
   changed.push(current);
   continue;
  }
  if (!same(current ?? null, expected)) throw invalid('professor_roster_conflict');
  const others = [...byId.values()].filter(other => other.id !== student.id);
  if (student.nns && student.nns !== current?.nns && others.some(other => other.nns === student.nns)) throw invalid('professor_duplicate_nns');
  const calls = new Set(others.map(other => other.callNumber));
  if (autoCall && !current && calls.has(student.callNumber)) {
   let callNumber = 1;
   while (calls.has(callNumber)) callNumber++;
   student.callNumber = callNumber;
  }
  if (student.callNumber !== current?.callNumber && calls.has(student.callNumber)) throw invalid('professor_duplicate_call');
  byId.set(student.id, student);
  changed.push(student);
 }
 if (byId.size > 800) throw invalid('professor_roster_capacity');
 return {students:[...byId.values()], changed};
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
