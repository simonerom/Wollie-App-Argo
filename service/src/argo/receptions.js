import { ArgoError, day, object, recordId, text, year } from './types.js';
const invalid = (message) => {
    throw new ArgoError('invalid_input', message);
};
const malformed = () => {
    throw new ArgoError('invalid_response', 'Incomplete didUP reception data.');
};
function integer(value, min, max) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
        return invalid('Invalid reception quantity.');
    return value;
}
function clock(value) {
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
        return invalid('Use HH:MM times.');
    return value;
}
function minutes(time) {
    return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}
function timeOf(n) {
    return [Math.floor(n / 60), n % 60].map((v) => String(v).padStart(2, '0')).join(':');
}
function offset(date, days) {
    return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
}
export function receptionRange(from, to, schoolYear) {
    const y = year(schoolYear), start = day(from), end = day(to);
    if (start > end || start < y + '-09-01' || end > y + 1 + '-08-31')
        invalid('Select a date range in the connected school year.');
}
export function receptionInput(raw) {
    const allowed = [
        'kind',
        'connection_id',
        'date',
        'start_time',
        'end_time',
        'until',
        'weekdays',
        'slot_minutes',
        'capacity',
        'location',
        'opens_days_before',
        'closes_days_before',
        'booking_time',
    ];
    if (raw.kind !== 'create_reception' || Object.keys(raw).some((k) => !allowed.includes(k)))
        invalid('Unexpected reception fields.');
    const start = clock(raw.start_time), end = clock(raw.end_time), date = day(raw.date);
    if (start >= end || (raw.slot_minutes === undefined) === (raw.capacity === undefined))
        invalid('Choose either a capacity or a slot duration within the reception.');
    const a = {
        kind: 'create_reception',
        connection_id: text(raw.connection_id, 120),
        date,
        start_time: start,
        end_time: end,
        opens_days_before: integer(raw.opens_days_before, 0, 365),
        closes_days_before: integer(raw.closes_days_before, 0, 365),
        booking_time: clock(raw.booking_time),
    };
    if (a.opens_days_before < a.closes_days_before)
        invalid('Booking must open before it closes.');
    if (raw.slot_minutes !== undefined) {
        a.slot_minutes = integer(raw.slot_minutes, 1, minutes(end) - minutes(start));
        if ((minutes(end) - minutes(start)) % a.slot_minutes !== 0)
            invalid('Choose a slot duration that divides the time window exactly.');
    }
    else
        a.capacity = integer(raw.capacity, 1, 9999);
    if (raw.location !== undefined)
        a.location = text(raw.location, 250);
    if (raw.until !== undefined || raw.weekdays !== undefined) {
        a.until = day(raw.until);
        if (a.until < date ||
            Date.parse(a.until) - Date.parse(date) > 365 * 86400000 ||
            !Array.isArray(raw.weekdays) ||
            !raw.weekdays.length ||
            raw.weekdays.length > 6)
            invalid('Specify a bounded weekly period and weekdays from Monday to Saturday.');
        a.weekdays = raw.weekdays.map((d) => integer(d, 1, 6)).sort((l, r) => l - r);
        if (new Set(a.weekdays).size !== a.weekdays.length)
            invalid('Duplicate weekdays.');
    }
    return a;
}
export function expectedReceptions(a) {
    const result = [];
    for (let date = a.date; date <= (a.until ?? a.date); date = offset(date, 1)) {
        if (a.weekdays && !a.weekdays.includes(new Date(date).getUTCDay()))
            continue;
        const width = a.slot_minutes ?? minutes(a.end_time) - minutes(a.start_time);
        for (let n = minutes(a.start_time); n < minutes(a.end_time); n += width) {
            result.push({ date, start: timeOf(n), end: timeOf(n + width), capacity: a.capacity ?? 1 });
            if (result.length > 2000)
                invalid('Too many reception slots in one proposal.');
        }
    }
    if (!result.length)
        invalid('No selected weekday falls within this period.');
    return result;
}
export function receptionWire(a) {
    const midnight = (d) => d + 'T00:00:00';
    const rec = {
        inEdit: false,
        unaTantum: a.until ? 'No' : 'Si',
        attivo: true,
        flgMostraEmail: 'N',
        datDisponibilita: midnight(a.date),
        datInizioPeriodo: midnight(a.date),
        datFinePeriodo: midnight(a.until ?? a.date),
        oraInizio: '1970-01-01T' + a.start_time + ':00',
        oraFine: '1970-01-01T' + a.end_time + ':00',
        numMax: a.slot_minutes ?? a.capacity,
        sceltaDisponibilitaInMinuti: a.slot_minutes ? 'S' : 'N',
        datInizioPrenotazione: offset(a.date, -a.opens_days_before) + 'T' + a.booking_time + ':00',
        datScadenza: midnight(offset(a.date, -a.closes_days_before)),
        minGiorniPrima: a.opens_days_before,
        numGiorniPrima: a.closes_days_before,
        desLuogoRicevimento: a.location ?? '',
    };
    if (a.weekdays)
        rec.weekDaysScelti = a.weekdays.map(String);
    return { inEdit: false, isSingolo: true, classiSelezionate: '', records: [rec] };
}
export function validateReceptionWire(body) {
    const rows = body.records;
    if (!Array.isArray(rows) || rows.length !== 1 || !object(rows[0]))
        invalid('One new reception definition is required.');
    const r = rows[0];
    const date = String(r.datDisponibilita).slice(0, 10);
    const input = receptionInput({
        kind: 'create_reception',
        connection_id: 'wire',
        date,
        start_time: String(r.oraInizio).slice(11, 16),
        end_time: String(r.oraFine).slice(11, 16),
        ...(r.unaTantum === 'No'
            ? {
                until: String(r.datFinePeriodo).slice(0, 10),
                weekdays: Array.isArray(r.weekDaysScelti) ? r.weekDaysScelti.map(Number) : null,
            }
            : {}),
        ...(r.sceltaDisponibilitaInMinuti === 'S' ? { slot_minutes: r.numMax } : { capacity: r.numMax }),
        ...(r.desLuogoRicevimento ? { location: r.desLuogoRicevimento } : {}),
        opens_days_before: r.minGiorniPrima,
        closes_days_before: r.numGiorniPrima,
        booking_time: String(r.datInizioPrenotazione).slice(11, 16),
    });
    const expected = receptionWire(input);
    const equal = (left, right) => Object.keys(left).length === Object.keys(right).length &&
        Object.keys(right).every((k) => JSON.stringify(left[k]) === JSON.stringify(right[k]));
    if (!equal({ ...body, records: null }, { ...expected, records: null }) ||
        !equal(r, expected.records[0]))
        invalid('Only an exact new reception request may be sent.');
    expectedReceptions(input);
}
export function receptionReader(read, school) {
    return async (from, to) => {
        receptionRange(from, to, school.schoolYear);
        const data = await read('receptions', { dal: from, al: to, anno: school.schoolYear });
        if (!Array.isArray(data) ||
            data.length !== 1 ||
            !object(data[0]) ||
            data[0].dataInizioPeriodo !== from ||
            data[0].dataFinePeriodo !== to ||
            !Array.isArray(data[0].listaRicevimenti) ||
            data[0].listaRicevimenti.length > 20000)
            return malformed();
        const seen = new Set();
        return data[0].listaRicevimenti
            .map((r) => {
            if (!object(r) ||
                r.numAnno !== school.schoolYear ||
                !['Si', 'No'].includes(String(r.attivo)) ||
                !['Si', 'No'].includes(String(r.unaTantum)))
                return malformed();
            const id = recordId(r.pk), date = day(r.datDisponibilita);
            if (seen.has(id) ||
                date < from ||
                date > to ||
                typeof r.oraInizio !== 'string' ||
                typeof r.oraFine !== 'string' ||
                !/^\d\d:\d\d:00$/.test(r.oraInizio) ||
                !/^\d\d:\d\d:00$/.test(r.oraFine) ||
                r.oraInizio >= r.oraFine)
                return malformed();
            if (!Object.hasOwn(r, 'desClassiSingole') ||
                (r.desClassiSingole != null && typeof r.desClassiSingole !== 'string') ||
                !['S', 'N'].includes(String(r.flgMostraEmail)) ||
                (r.desLuogoRicevimento != null && typeof r.desLuogoRicevimento !== 'string'))
                return malformed();
            seen.add(id);
            return {
                id,
                date,
                start: clock(r.oraInizio.slice(0, 5)),
                end: clock(r.oraFine.slice(0, 5)),
                capacity: integer(r.numMax, 1, 9999),
                bookings: integer(r.numPrenotazioni, 0, 99999),
                cancelled_bookings: integer(r.numPrenotazioniAnnullate ?? 0, 0, 99999),
                active: r.attivo === 'Si',
                periodic: r.unaTantum === 'No',
                location: typeof r.desLuogoRicevimento === 'string' ? r.desLuogoRicevimento : '',
                opens_at: typeof r.datInizioPrenotazione === 'number' ? r.datInizioPrenotazione : null,
                closes_on: r.datScadenza == null ? null : day(r.datScadenza),
                restricted_classes: typeof r.desClassiSingole === 'string' ? r.desClassiSingole : null,
                shows_email: r.flgMostraEmail === 'S',
            };
        })
            .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
    };
}
export function receptionBaseline(rows, planned) {
    const dates = new Set(planned.map((s) => s.date));
    const relevant = rows.filter((r) => dates.has(r.date));
    if (relevant.some((r) => planned.some((s) => s.date === r.date && String(r.start) < String(s.end) && String(s.start) < String(r.end)))) {
        throw new ArgoError('permission', 'A reception already occupies one or more requested slots. Read the school’s receptions and select different times.');
    }
    return { slots: rows };
}
const rome = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
});
export function verifyReceptions(a, before, after, expected) {
    const previous = before.slots;
    const byId = new Map(after.map((r) => [r.id, r]));
    if (!previous.every((r) => {
        const v = byId.get(r.id);
        return v && Object.keys(r).every((k) => r[k] === v[k]);
    }))
        return null;
    const known = new Set(previous.map((r) => r.id));
    const additions = after.filter((r) => !known.has(r.id));
    if (expected.length !== additions.length ||
        !expected.every((s) => additions.filter((r) => r.date === s.date &&
            r.start === s.start &&
            r.end === s.end &&
            r.capacity === s.capacity &&
            r.active === true &&
            r.periodic === Boolean(a.until) &&
            r.location === (a.location ?? '') &&
            !r.restricted_classes &&
            r.shows_email === false &&
            r.closes_on === offset(String(s.date), -a.closes_days_before) &&
            typeof r.opens_at === 'number' &&
            rome.format(new Date(r.opens_at)) ===
                offset(String(s.date), -a.opens_days_before) + ' ' + a.booking_time).length === 1))
        return null;
    return { slots: additions };
}
