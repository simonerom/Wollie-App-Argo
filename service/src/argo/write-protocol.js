import { signaturePaths, validateSignatureWire } from './signatures.js';
import { validateReceptionWire } from './receptions.js';
import { validateGradeWire } from './grades.js';
import { ArgoError, day, object, recordId, text } from './types.js';
export const TOPIC_FIELDS = ['desArgomentoProf', 'desCompiti', 'desCompiti2', 'desCompiti3',
    'desCompitiProf', 'desArgomento', 'pk', 'pkMateria', 'datCompiti', 'datCompiti2', 'datCompiti3',
    'flgOnline', 'desUrl'];
const COMMON = ['kind', 'connection_id', 'class_id', 'date'];
export const CLASS_HOMEWORK_LIMIT = 500;
const EXTRA = {
    create_event: ['description', 'start_time', 'end_time', 'visible_to_families'],
    update_event: ['event_id', 'description', 'target_date', 'start_time', 'end_time', 'visible_to_families'],
    delete_event: ['event_id'],
    lesson_homework: ['lesson_id', 'description', 'mode', 'scope', 'slot', 'due_date', 'clear_due_date'],
    create_entry: ['lesson_id', 'student_id', 'time', 'reason_code', 'needs_justification'],
    lesson_topic: ['lesson_id', 'description', 'mode', 'scope', 'private_description'],
};
export function prose(input) {
    if (typeof input !== 'string' || !input.trim() || input.length > 8_000 || /[\u0000\u0008\u000b]/.test(input)) {
        throw new ArgoError('invalid_input', 'Provide the exact nonempty text (at most 8000 characters).');
    }
    return input;
}
export function clock(input) {
    if (typeof input !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input))
        throw new ArgoError('invalid_input', 'Use HH:MM times.');
    return input;
}
export function times(start, end) {
    const a = clock(start), b = clock(end);
    if (!(a === '00:00' && b === '00:00') && a >= b)
        throw new ArgoError('invalid_input', 'The event end must follow its start on the same day.');
}
export function changeInput(input) {
    if (!object(input) || !Object.hasOwn(EXTRA, String(input.kind)))
        throw new ArgoError('invalid_input', 'Unknown Argo change.');
    const kind = input.kind;
    const allowed = [...COMMON, ...EXTRA[kind]];
    if (Object.keys(input).some(k => !allowed.includes(k)))
        throw new ArgoError('invalid_input', 'Unexpected Argo change fields.');
    text(input.connection_id, 120);
    text(input.class_id, 200);
    day(input.date);
    if (kind === 'lesson_topic' || kind === 'lesson_homework') {
        recordId(input.lesson_id);
        prose(input.description);
        if (input.mode !== undefined && input.mode !== 'append' && input.mode !== 'replace')
            throw new ArgoError('invalid_input', 'Choose append or replace.');
        if (input.scope !== undefined && input.scope !== 'class' && input.scope !== 'teacher')
            throw new ArgoError('invalid_input', 'Choose the class or teacher register.');
        if (input.private_description !== undefined) {
            if (kind !== 'lesson_topic' || input.scope === 'teacher')
                throw new ArgoError('invalid_input', 'Use the separate private activity field only alongside a class topic.');
            prose(input.private_description);
        }
        if (kind === 'lesson_homework') {
            if (input.scope !== 'class' && input.scope !== 'teacher')
                throw new ArgoError('invalid_input', 'Select the destination register explicitly.');
            if (input.slot !== undefined && (![1, 2, 3].includes(Number(input.slot)) || !Number.isInteger(input.slot)))
                throw new ArgoError('invalid_input', 'Select homework slot 1, 2 or 3.');
            if (input.due_date !== undefined && day(input.due_date) < String(input.date))
                throw new ArgoError('invalid_input', 'Homework is due before the lesson.');
            if (input.clear_due_date !== undefined && typeof input.clear_due_date !== 'boolean')
                throw new ArgoError('invalid_input', 'Invalid deadline choice.');
            if (input.due_date && input.clear_due_date === true)
                throw new ArgoError('invalid_input', 'Choose a deadline or clear it.');
            if (input.scope === 'teacher' && (input.slot !== undefined && input.slot !== 1 || input.due_date !== undefined || input.clear_due_date !== undefined))
                throw new ArgoError('invalid_input', 'Private homework has one field and no separate due date in Argo.');
        }
    }
    else if (kind === 'create_entry') {
        recordId(input.lesson_id);
        recordId(input.student_id);
        clock(input.time);
        text(input.reason_code, 30);
        if (typeof input.needs_justification !== 'boolean')
            throw new ArgoError('invalid_input', 'Choose whether the entry requires justification.');
    }
    else if (kind !== 'create_event')
        recordId(input.event_id);
    if (kind === 'create_event') {
        prose(input.description);
        if (typeof input.visible_to_families !== 'boolean')
            throw new ArgoError('invalid_input', 'Choose whether families may see this event.');
    }
    if (kind === 'update_event') {
        if (!EXTRA.update_event.some(k => k !== 'event_id' && Object.hasOwn(input, k)))
            throw new ArgoError('invalid_input', 'No event change specified.');
        if (input.description !== undefined)
            prose(input.description);
        if (input.target_date !== undefined)
            day(input.target_date);
        if (input.visible_to_families !== undefined && typeof input.visible_to_families !== 'boolean')
            throw new ArgoError('invalid_input', 'Invalid event visibility.');
    }
    if (input.start_time !== undefined || input.end_time !== undefined)
        times(input.start_time, input.end_time);
    return JSON.parse(JSON.stringify(input));
}
function exact(body, keys) {
    if (Object.keys(body).sort().join(',') !== [...keys].sort().join(','))
        throw new ArgoError('invalid_input', 'Unexpected Argo write fields.');
}
function oneClass(v, subject) {
    if (!Array.isArray(v) || v.length !== 1 || !object(v[0]) || Object.keys(v[0]).sort().join(',') !== 'pk,pkMateria') {
        throw new ArgoError('invalid_input', 'An Argo change must target exactly one class.');
    }
    text(v[0].pk, 200);
    if (subject === undefined ? v[0].pkMateria !== null : v[0].pkMateria !== subject) {
        throw new ArgoError('invalid_input', 'The lesson subject changed.');
    }
}
export function lessonField(a) {
    if (a.kind === 'lesson_topic')
        return a.scope === 'teacher' ? 'desArgomentoProf' : 'desArgomento';
    return a.scope === 'teacher' ? 'desCompitiProf' : `desCompiti${(a.slot ?? 1) === 1 ? '' : a.slot}`;
}
export function dueField(a) { return `datCompiti${(a.slot ?? 1) === 1 ? '' : a.slot}`; }
const gradePaths = { oral_grades: 'valutazioni/valutazioniclasse', written_grades: 'valutazioniscritte/salvavalutazioniscritte' };
export function writeRequest(kind, body) {
    if (Object.hasOwn(signaturePaths,kind))
        validateSignatureWire(kind,body);
    else if (kind === 'oral_grades' || kind === 'written_grades')
        validateGradeWire(kind, body);
    else if (kind === 'create_reception')
        validateReceptionWire(body);
    else if (kind === 'save_reminder') {
        exact(body, ['pkpromemoria', 'azione', 'data', 'oraInizio', 'oraFine', 'visibileAllaFamiglia', 'desAnnotazioni', 'classiMaterie', 'flagCoordinatore']);
        if (body.pkpromemoria !== null)
            recordId(body.pkpromemoria);
        if (body.azione !== 'I' || body.flagCoordinatore !== false || typeof body.visibileAllaFamiglia !== 'boolean')
            throw new ArgoError('forbidden_operation', 'Invalid reminder change.');
        day(body.data);
        times(body.oraInizio, body.oraFine);
        prose(body.desAnnotazioni);
        oneClass(body.classiMaterie);
    }
    else if (kind === 'delete_reminder') {
        exact(body, ['pkpromemoria', 'azione', 'flagCoordinatore']);
        recordId(body.pkpromemoria);
        if (body.azione !== 'D' || body.flagCoordinatore !== false)
            throw new ArgoError('forbidden_operation', 'Invalid reminder deletion.');
    }
    else if (kind === 'create_entry') {
        exact(body, ['azione', 'pkschede', 'data', 'pkevento', 'pkClasse', 'pkMateria', 'numOra', 'evento', 'flagCoordinatore']);
        if (body.azione !== 'I' || body.pkevento !== null || body.flagCoordinatore !== false || !Array.isArray(body.pkschede) || body.pkschede.length !== 1)
            throw new ArgoError('forbidden_operation', 'Only one new student entry is allowed.');
        recordId(body.pkschede[0]);
        text(body.pkClasse, 200);
        text(body.pkMateria, 200);
        day(body.data);
        if (!Number.isInteger(body.numOra) || Number(body.numOra) < 1 || Number(body.numOra) > 24 || !object(body.evento))
            throw new ArgoError('invalid_input', 'Invalid entry period.');
        const e = body.evento;
        exact(e, ['numOra', 'codEvento', 'codAssenza', 'flgConsideraAssente', 'flgDaGiustificare', 'flgDeroga', 'oraAssenza', 'oreAssenza']);
        if (e.codEvento !== 'I' || e.numOra !== body.numOra || e.flgConsideraAssente !== 'N' || e.flgDeroga !== 'N' || e.oreAssenza !== null || (e.flgDaGiustificare !== 'S' && e.flgDaGiustificare !== 'N'))
            throw new ArgoError('forbidden_operation', 'Absence, exit, deletion and exemption writes are disabled.');
        clock(e.oraAssenza);
        text(e.codAssenza, 30);
    }
    else if (kind === 'save_topic') {
        exact(body, ['classiMaterie', ...TOPIC_FIELDS]);
        recordId(body.pk);
        const subject = text(body.pkMateria, 200);
        oneClass(body.classiMaterie, subject);
        for (const value of [body.desCompiti, body.desCompiti2, body.desCompiti3]) {
            if (typeof value === 'string' && value.length > CLASS_HOMEWORK_LIMIT) {
                throw new ArgoError('invalid_input', `Each complete class homework field, including existing text when appending, must fit in ${CLASS_HOMEWORK_LIMIT} characters. Review the text before requesting confirmation.`);
            }
        }
        if (![body.desArgomento, body.desArgomentoProf, body.desCompiti, body.desCompiti2, body.desCompiti3, body.desCompitiProf].some(value => typeof value === 'string' && value.trim())) {
            throw new ArgoError('invalid_input', 'A lesson activity is required.');
        }
        for (const key of TOPIC_FIELDS) {
            if (body[key] !== null && typeof body[key] !== 'string')
                throw new ArgoError('invalid_input', 'An existing lesson field cannot be preserved.');
        }
    }
    else
        throw new ArgoError('forbidden_operation', 'This register operation is unavailable.');
    const encoded = JSON.stringify(body);
    if (new TextEncoder().encode(encoded).length > 64_000)
        throw new ArgoError('invalid_input', 'The preserved register data exceeds the safe request size; use didUP.');
    if (Object.hasOwn(signaturePaths,kind))
        return {url:'https://didattica.portaleargo.it/wsxrest/api/rest/'+signaturePaths[kind],body:encoded};
    if (kind === 'oral_grades' || kind === 'written_grades')
        return { url: 'https://didattica.portaleargo.it/wsxrest/api/rest/' + gradePaths[kind], body: encoded };
    return { url: 'https://didattica.portaleargo.it/wsxrest/api/rest/' + (kind === 'create_reception' ? 'ricevimentodocente/addeditricevimento' : kind === 'save_topic' ? 'lezioni/attivita' : kind === 'create_entry' ? 'appello/evento' : 'appunti/appunto'), body: encoded };
}
export function assertWriteWire(url, method, encoded) {
    if (method !== 'POST' || typeof encoded !== 'string' || encoded.length > 64_000)
        throw new ArgoError('forbidden_operation', 'Unexpected Argo write request.');
    let body;
    try {
        body = JSON.parse(encoded);
    }
    catch { }
    if (!object(body))
        throw new ArgoError('invalid_input', 'Invalid Argo write body.');
    for (const [kind,path] of Object.entries({...gradePaths,...signaturePaths})) {
        if (url.endsWith('/' + path) && writeRequest(kind, body).url === url)
            return;
    }
    const kind = url.endsWith('/ricevimentodocente/addeditricevimento') ? 'create_reception' : url.endsWith('/appello/evento') ? 'create_entry' : url.endsWith('/lezioni/attivita') ? 'save_topic' : body.azione === 'D' ? 'delete_reminder' : 'save_reminder';
    if (writeRequest(kind, body).url !== url)
        throw new ArgoError('forbidden_operation', 'Unexpected Argo write destination.');
}
