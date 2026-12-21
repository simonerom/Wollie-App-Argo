import { signatureKinds } from './signatures.js';
function scope(plan) {
    const a = plan.input;
    switch (a.kind) {
        case 'record_grades': return `grades:${a.class_id}:${a.date}`;
        case 'lesson_topic':
        case 'lesson_homework': return a.lesson_id ? `lesson:${a.lesson_id}` : null;
        case 'create_event':
        case 'update_event':
        case 'delete_event': return typeof a.class_id === 'string' && a.class_id.trim()
            ? `calendar:${a.class_id}` : null;
        case 'create_entry': return 'attendance';
        case 'create_reception': return 'receptions';
        default: return null;
    }
}
export function changesOverlap(left, right) {
    if (signatureKinds.has(left.input.kind) || signatureKinds.has(right.input.kind)) {
        const [s,other] = signatureKinds.has(left.input.kind) ? [left,right] : [right,left];
        const a = s.input, b = other.input;
        if (['create_event','update_event','delete_event','create_reception'].includes(b.kind)) return false;
        if (a.date !== b.date || a.class_id !== b.class_id) return false;
        const period = b.period ?? other.before?.numOra ?? other.before?.period ?? other.before?.lesson?.numOra;
        return !period || period === a.period;
    }
    const eventId = (p) => 'event_id' in p.input ? p.input.event_id : undefined;
    const leftEvent = eventId(left), rightEvent = eventId(right);
    if (leftEvent && leftEvent === rightEvent)
        return true;
    const a = scope(left), b = scope(right);
    if (a === null || b === null)
        return true;
    if (a !== b)
        return false;
    const l = left.input, r = right.input;
    if (!l.date || !r.date)
        return true;
    if (l.kind === 'create_entry' && r.kind === 'create_entry') {
        return (!l.student_id || !r.student_id || l.student_id === r.student_id) && l.date === r.date;
    }
    if (l.kind === 'create_reception' && r.kind === 'create_reception') {
        return l.date <= (r.until ?? r.date) && r.date <= (l.until ?? l.date);
    }
    if (a.startsWith('calendar:') && 'class_id' in l && 'class_id' in r && l.kind !== 'record_grades' && r.kind !== 'record_grades') {
        const days = [l.date, l.target_date ?? l.date];
        return days.includes(r.date) || days.includes(r.target_date ?? r.date);
    }
    return true;
}
