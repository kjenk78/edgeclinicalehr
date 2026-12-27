// When a patient checked in, was put in a room and checked out. The server stamps each time as the visit's status
// changes, whoever changes it (front desk, kiosk, rooming), and keeps it: browsers can't set or remove a time.
const ORDER = ["checkedIn", "roomed", "checkedOut"], STEP = { "Checked in": "checkedIn", "In room": "roomed", "Completed": "checkedOut" };
export function stampVisitTimes(item, prior, now) {
  const t = { ...(prior?.visitTimes || {}) }, step = STEP[item.status];
  if (item.status !== prior?.status && step) {
    // Moving a visit back clears the later times; the same step keeps its first time.
    for (const k of ORDER.slice(ORDER.indexOf(step) + 1)) delete t[k];
    t[step] ||= now;
  } else if (!step && item.status !== prior?.status) for (const k of ORDER) delete t[k];
  if (Object.keys(t).length) item.visitTimes = t; else delete item.visitTimes;
  return JSON.stringify(item.visitTimes || null);
}
