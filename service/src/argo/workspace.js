import { ArgoError, day, object } from './types.js';
export function matchesRead(result, request) {
    const kind = request.operation === 'lessons' ? 'lesson_history' : request.operation;
    if (result.school.connectionId !== request.connection_id || result.kind !== kind)
        return false;
    if ('class_id' in request && result.scope.classPk !== request.class_id)
        return false;
    if ('date' in request && result.scope[request.operation === 'events' ? 'anchor' : 'date'] !== request.date)
        return false;
    if ('period' in request && result.scope.period !== request.period)
        return false;
    if ('message_id' in request && result.scope.messageId !== request.message_id)
        return false;
    return !('start' in request) || (result.scope.from === request.start && result.scope.to === request.end);
}
export function readRows(result) {
    if (!result || result.source === 'unavailable' || !Array.isArray(result.data))
        return [];
    return result.data.filter(object);
}
export function label(row) {
    return [row.desDenominazione ?? row.numClasse, row.desSezione].filter(v => v != null).join('');
}
export function value(row, key) {
    const v = row[key];
    return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
}
export function lessonGroups(input, search = '') {
    const unique = new Map();
    for (const row of input) {
        day(row.datGiorno);
        const key = value(row, 'pk') || JSON.stringify(row);
        const old = unique.get(key);
        if (old && JSON.stringify(old) !== JSON.stringify(row))
            throw new ArgoError('integrity', 'Conflicting lesson periods.');
        unique.set(key, row);
    }
    const groups = new Map();
    for (const row of unique.values()) {
        if (row.flgPresente === 'N')
            continue;
        const date = value(row, 'datGiorno');
        const rows = groups.get(date) ?? [];
        rows.push(row);
        groups.set(date, rows);
    }
    const query = search.trim().toLocaleLowerCase();
    return [...groups.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([date, rows]) => ({ date,
        rows: rows.sort((a, b) => Number(a.numOra) - Number(b.numOra)) }))
        .filter(group => !query || JSON.stringify(group).toLocaleLowerCase().includes(query));
}
const clock = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export function validSchedule(input) {
    if (!object(input) || Object.keys(input).sort().join(',') !== 'bells,closed,timezone'
        || typeof input.timezone !== 'string' || !Array.isArray(input.bells) || !Array.isArray(input.closed)
        || input.bells.some(b => !object(b) || Object.keys(b).sort().join(',') !== 'end,first,last,start'
            || typeof b.first !== 'number' || typeof b.last !== 'number' || typeof b.start !== 'string' || typeof b.end !== 'string')
        || input.closed.some(d => typeof d !== 'string'))
        return false;
    const schedule = input;
    try {
        new Intl.DateTimeFormat('en', { timeZone: schedule.timezone });
    }
    catch {
        return false;
    }
    return schedule.bells.length <= 24 && schedule.bells.every(b => Number.isInteger(b.first)
        && Number.isInteger(b.last) && b.first >= 1 && b.last >= b.first && b.last <= 24
        && clock(b.start) && clock(b.end) && b.start < b.end)
        && schedule.bells.every((a, i) => schedule.bells.every((b, j) => i === j
            || (a.last < b.first && a.end <= b.start) || (b.last < a.first && b.end <= a.start)))
        && schedule.closed.length <= 400 && schedule.closed.every(d => { try {
        return day(d) === d;
    }
    catch {
        return false;
    } });
}
export function offsetDay(date, n) {
    const d = new Date(`${day(date)}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}
export function localClock(now, timezone = 'Europe/Rome') {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const p = (key) => parts.find(part => part.type === key).value;
    return { date: `${p('year')}-${p('month')}-${p('day')}`, time: `${p('hour')}:${p('minute')}` };
}
export function suggestions(result, today, schedule) {
    if (schedule && !validSchedule(schedule))
        throw new ArgoError('invalid_input', 'Invalid school bell schedule.');
    const found = new Map();
    for (let n = 0; n < 8; n++) {
        const date = offsetDay(today, n);
        if (schedule?.closed.includes(date))
            continue;
        const weekday = new Date(`${date}T12:00:00Z`).getUTCDay() || 7;
        for (const period of readRows(result)) {
            if (typeof period.dtInizio !== 'string' || typeof period.dtFine !== 'string'
                || date < period.dtInizio.slice(0, 10) || date > period.dtFine.slice(0, 10))
                continue;
            if (!Array.isArray(period.lessons))
                continue;
            for (const raw of period.lessons) {
                if (!object(raw) || Number(raw.numGiorno) !== weekday || typeof raw.pkClasse !== 'string')
                    continue;
                const row = raw;
                const num = Number(row.numOra);
                if (!Number.isInteger(num) || num < 1 || num > 24)
                    continue;
                const bell = schedule?.bells.find(b => b.first <= num && b.last >= num);
                const entry = { connectionId: result.school.connectionId, classId: raw.pkClasse, classLabel: label(row), date,
                    period: num, subject: value(row, 'desMateria'), provisional: period.provvisorio === true || period.provvisorio === 'S',
                    source: result.source === 'live' ? 'live' : 'saved', capturedAt: result.checkedAt ?? result.capturedAt,
                    ...(bell && bell.first === bell.last ? { start: bell.start, end: bell.end } : {}) };
                found.set(JSON.stringify(entry), entry);
            }
        }
    }
    return [...found.values()].sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
}
export function chooseLesson(entries, clocks) {
    const eligible = entries.filter(e => e.start && e.end && !e.provisional && clocks[e.connectionId]);
    if (entries.some(e => !clocks[e.connectionId]
        || (e.date === clocks[e.connectionId].date && (!e.start || !e.end || e.provisional))))
        return null;
    const current = eligible.filter(e => {
        const now = clocks[e.connectionId];
        return e.date === now.date && e.start <= now.time && now.time < e.end;
    });
    if (current.length === 1)
        return { lesson: current[0], state: 'current' };
    if (current.length > 1)
        return null;
    const zones = new Set(Object.values(clocks).map(c => `${c.date}:${c.time}`));
    if (zones.size > 1)
        return null;
    const future = eligible.filter(e => e.date > clocks[e.connectionId].date
        || (e.date === clocks[e.connectionId].date && e.start > clocks[e.connectionId].time))
        .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    if (!future.length || future.some((e, i) => i > 0 && e.date === future[0].date && e.start === future[0].start))
        return null;
    if (entries.some(e => (!e.start || !e.end || e.provisional)
        && e.date <= future[0].date && e.date >= clocks[e.connectionId]?.date))
        return null;
    return { lesson: future[0], state: 'next' };
}
export class ReadGeneration {
    revision = 0;
    invalidate() { return ++this.revision; }
    current(ticket) { return ticket === this.revision; }
}
