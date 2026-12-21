import { signatureKinds, signatureInput, signaturePlan, signatureWorkflow } from './signatures.js';
import { expectedReceptions, receptionBaseline, receptionInput, receptionRange, receptionWire, verifyReceptions } from './receptions.js';
import { canonical } from './archive.js';
import { ArgoError, context, day, object, recordId, text } from './types.js';
import { changeInput, clock, prose, lessonField, dueField, TOPIC_FIELDS, writeRequest, CLASS_HOMEWORK_LIMIT } from './write-protocol.js';
import { changesOverlap } from './change-scope.js';
import { gradeInput, gradeBaseline, gradeWire, reviewedPlan, verifyGrades } from './grades.js';
const PROPOSAL_LIFETIME_MS = 60 * 60_000;
const same = (a, b) => canonical(a) === canonical(b);
function refused(message) { throw new ArgoError('permission', message); }
function dateOf(v) { return day(typeof v === 'string' ? v.slice(0, 10) : v); }
function sameOtherLessonFields(after, expected, input) {
    const compare = { ...after, [lessonField(input)]: expected[lessonField(input)] };
    if (input.kind === 'lesson_homework' && input.scope === 'class') {
        const deadline = dueField(input);
        if (compare[deadline] !== null)
            day(compare[deadline]);
        compare[deadline] = expected[deadline];
    }
    for (const key of ['desArgomento', 'desArgomentoProf', 'desCompiti', 'desCompiti2', 'desCompiti3', 'desCompitiProf', 'desUrl']) {
        if (compare[key] === '' && expected[key] === null)
            compare[key] = null;
    }
    return same(compare, expected);
}
function reminder(r, id, date) {
    if (!r || r.pk !== id || r.owner !== true || r.modificabile !== true || dateOf(r.datGiorno) !== date
        || (r.flgVisibileFamiglia !== 'S' && r.flgVisibileFamiglia !== 'N'))
        refused('Select one of your editable class reminders.');
    prose(r.desAnnotazioni);
    clock(r.oraInizio);
    clock(r.oraFine);
    return r;
}
function editable(r, a) {
    if (r.pk !== a.lesson_id || r.pkClasse !== a.class_id || dateOf(r.datGiorno) !== a.date
        || r.lezioneDocente !== true || r.flgPresente !== 'S' || r.registroBloccato !== false) {
        refused('Only your signed, unlocked lesson periods can be edited. Sign or unlock the lesson in didUP first.');
    }
    for (const k of TOPIC_FIELDS)
        if (!Object.hasOwn(r, k) || (r[k] !== null && typeof r[k] !== 'string')) {
            refused('An existing lesson field could not be preserved; use didUP.');
        }
    text(r.pkMateria, 200);
    return r;
}
export function createArgoChanges(deps) {
    const { store, host } = deps;
    async function school(id) {
        const s = (await host.connections()).find(s => s.connectionId === id && s.state === 'connected');
        if (!s)
            throw new ArgoError('auth', 'Reconnect this school before proposing a register change.');
        return context(s);
    }
    async function checked(s, classId, date) {
        if (!same(await school(s.connectionId), s))
            throw new ArgoError('wrong_school', 'The school or school year changed.');
        const reader = host.reader(s);
        const cls = (await reader.classes(date)).find(c => c.pk === classId);
        if (!cls)
            refused('The selected class is not among your classes in this school.');
        return { reader, classLabel: `${cls.desDenominazione ?? ''}${cls.desSezione ?? ''}` };
    }
    async function current(a, reader, captureDestination = true) {
        if (a.kind === 'create_entry') {
            const lesson = editable(await reader.editableLesson(a.class_id, a.date, a.lesson_id), a);
            const student = (await reader.students(a.class_id)).find(r => r.pk === a.student_id && r.interruzioneFrequenza === false);
            const reason = (await reader.entryReasons()).find(r => r.codAssenza === a.reason_code);
            if (!student || !reason)
                refused('Select an active student and an entry reason from this school.');
            const events = await reader.studentEvents(a.student_id, a.date);
            const list = events.listaAssenze;
            if (events.assente === true || list.some(e => e.codEvento === 'A'))
                refused('This student already has a daily absence. Record the entry in didUP: Wollie does not change or replace absences.');
            if (events.assente !== false || !Array.isArray(events.listaFuoriClasse) || events.listaFuoriClasse.length
                || list.some(e => !['I', 'U'].includes(String(e.codEvento)) || dateOf(e.datAssenza) !== a.date))
                refused('This attendance state needs to be handled in didUP. No absence or outside-class record will be changed.');
            if (list.some(e => e.codEvento === 'I' && e.oraAssenza === a.time))
                refused('An entry at this time already exists.');
            const attendance = (await reader.attendance(a.class_id, a.date, Number(lesson.numOra))).find(r => r.pk === a.student_id);
            if (!attendance || attendance.attendance_available !== true
                || attendance.hourly_attendance.some(h => h.status === 'absent'))
                refused('An existing hourly absence cannot be changed by Wollie. Use didUP for this entry.');
            return { lesson, student, reason, events, attendance };
        }
        if (a.kind === 'lesson_topic' || a.kind === 'lesson_homework')
            return editable(await reader.editableLesson(a.class_id, a.date, a.lesson_id), a);
        const list = await reader.events(a.class_id, a.date);
        if (a.kind === 'create_event')
            return { events: list };
        const listed = list.filter(e => e.id === a.event_id && String(e.calendarId) === '2' && e.owner === true);
        if (listed.length !== 1)
            refused('This is not one of your class reminders; other teachers’ events cannot be changed.');
        const event = reminder(await reader.reminder(a.event_id, a.date), a.event_id, a.date);
        if (captureDestination && a.kind === 'update_event' && a.target_date && a.target_date !== a.date) {
            const destinationIds = (await reader.reminders(a.class_id, a.target_date)).map(r => recordId(r.pk)).sort();
            return { event, destinationIds };
        }
        return { event };
    }
    const signatures = signatureWorkflow(deps,checked);
    async function prepare(raw) {
        if (object(raw) && signatureKinds.has(raw.kind)) {
            const s = await school(text(raw.connection_id,120));
            const input = signatureInput(raw,s,deps.now());
            const binding = await host.signatureBinding(input.connection_id);
            const {reader,classLabel} = await checked(s,input.class_id,input.date);
            const plan = await signaturePlan(input,reader,binding);
            writeRequest(plan.wireKind,plan.wire);
            if (plan.remove) writeRequest('signature',plan.remove);
            if (!classLabel || !same(s,await school(input.connection_id)) || binding !== await host.signatureBinding(input.connection_id))
                refused('Verify the school and account.');
            const createdAt = deps.now();
            return saveProposal({id:deps.newId(),school:s,classLabel,input,...plan,createdAt,
                expiresAt:new Date(Date.parse(createdAt)+PROPOSAL_LIFETIME_MS).toISOString()});
        }
        if (object(raw) && raw.kind === 'record_grades') {
            const input = gradeInput(raw), s = await school(input.connection_id);
            const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(deps.now()));
            if (input.date > today || input.date < s.schoolYear + '-09-01' || input.date > (s.schoolYear + 1) + '-08-31')
                refused('Choose a completed lesson in this school year.');
            const { reader, classLabel } = await checked(s, input.class_id, input.date);
            const before = await gradeBaseline(input, reader), request = gradeWire(input, before);
            writeRequest(request.wireKind, request.wire);
            if (!same(s, await school(input.connection_id)))
                throw new ArgoError('wrong_school', 'School changed.');
            const createdAt = deps.now();
            return saveProposal({ id: deps.newId(), school: s, classLabel, input, before, expected: { rows: before.rows }, ...request,
                createdAt, expiresAt: new Date(Date.parse(createdAt) + PROPOSAL_LIFETIME_MS).toISOString() });
        }
        if (object(raw) && raw.kind === 'create_reception') {
            const input = receptionInput(raw), s = await school(input.connection_id);
            receptionRange(input.date, input.until ?? input.date, s.schoolYear);
            const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(deps.now()));
            if (input.date < today)
                refused('Select a current or future reception date.');
            const slots = expectedReceptions(input);
            const rows = await host.reader(s).receptions(input.date, input.until ?? input.date);
            const before = receptionBaseline(rows, slots), wire = receptionWire(input);
            writeRequest('create_reception', wire);
            if (!same(s, await school(input.connection_id)))
                throw new ArgoError('wrong_school', 'School changed.');
            const createdAt = deps.now();
            return saveProposal({ id: deps.newId(), school: s, classLabel: '', input, before, expected: { slots }, wireKind: 'create_reception', wire,
                createdAt, expiresAt: new Date(Date.parse(createdAt) + PROPOSAL_LIFETIME_MS).toISOString() });
        }
        const a = changeInput(raw), s = await school(a.connection_id);
        const { reader, classLabel } = await checked(s, a.class_id, a.date);
        const before = await current(a, reader);
        let wire, expected, wireKind;
        if (a.kind === 'create_entry') {
            const lesson = before.lesson;
            expected = { numOra: lesson.numOra, codEvento: 'I', codAssenza: a.reason_code, flgConsideraAssente: 'N',
                flgDaGiustificare: a.needs_justification ? 'S' : 'N', flgDeroga: 'N', oraAssenza: a.time, oreAssenza: null };
            wire = { azione: 'I', pkschede: [a.student_id], data: a.date, pkevento: null, pkClasse: a.class_id,
                pkMateria: lesson.pkMateria, numOra: lesson.numOra, evento: expected, flagCoordinatore: false };
            wireKind = 'create_entry';
        }
        else if (a.kind === 'lesson_topic' || a.kind === 'lesson_homework') {
            const field = lessonField(a);
            const old = before[field];
            const addition = prose(a.description);
            const topic = old === addition ? old : a.mode === 'replace' || !old ? addition : `${old}\n${addition}`;
            prose(topic);
            expected = { ...before, [field]: topic };
            if (a.kind === 'lesson_topic' && a.private_description !== undefined) {
                const previous = before.desArgomentoProf, addition = prose(a.private_description);
                expected.desArgomentoProf = previous === addition ? previous
                    : a.mode === 'replace' || !previous ? addition : `${previous}\n${addition}`;
                prose(expected.desArgomentoProf);
            }
            if (a.kind === 'lesson_homework' && a.scope !== 'teacher') {
                if (a.due_date !== undefined)
                    expected[dueField(a)] = a.due_date;
                if (a.clear_due_date === true)
                    expected[dueField(a)] = null;
            }
            if (same(before, expected))
                refused('This lesson already has the requested values.');
            wire = Object.fromEntries(TOPIC_FIELDS.map(k => [k, expected[k]]));
            wire.classiMaterie = [{ pk: a.class_id, pkMateria: before.pkMateria }];
            wireKind = 'save_topic';
        }
        else if (a.kind === 'delete_event') {
            wire = { pkpromemoria: a.event_id, azione: 'D', flagCoordinatore: false };
            expected = null;
            wireKind = 'delete_reminder';
        }
        else {
            const old = before.event;
            const targetDate = a.target_date ?? a.date;
            if (targetDate !== a.date)
                await checked(s, a.class_id, targetDate);
            expected = { datGiorno: targetDate, desAnnotazioni: a.description ?? old.desAnnotazioni,
                oraInizio: a.start_time ?? old?.oraInizio ?? '00:00', oraFine: a.end_time ?? old?.oraFine ?? '00:00',
                flgVisibileFamiglia: a.visible_to_families === undefined ? old.flgVisibileFamiglia : a.visible_to_families ? 'S' : 'N' };
            wire = { pkpromemoria: a.event_id ?? null, azione: 'I', data: targetDate, oraInizio: expected.oraInizio, oraFine: expected.oraFine,
                visibileAllaFamiglia: expected.flgVisibileFamiglia === 'S', desAnnotazioni: expected.desAnnotazioni,
                classiMaterie: [{ pk: a.class_id, pkMateria: null }], flagCoordinatore: false };
            wireKind = 'save_reminder';
            if (old && matchesReminder(old, expected))
                refused('This event already has the requested values.');
        }
        if (a.kind === 'create_event') {
            const own = before.events.filter(e => e.owner === true && String(e.calendarId) === '2'
                && typeof e.startDate === 'string' && e.startDate.slice(0, 10) === a.date);
            if (own.length > 100)
                refused('Too many reminders to safely exclude a duplicate. Review the calendar in didUP.');
            for (const event of own) {
                const prior = await reader.reminder(recordId(event.id), a.date);
                if (prior && matchesReminder(prior, expected))
                    refused('An identical class reminder is already present.');
            }
        }
        writeRequest(wireKind, wire);
        if (!same(await school(a.connection_id), s))
            throw new ArgoError('wrong_school', 'The school changed during preparation.');
        const createdAt = deps.now();
        return saveProposal({ id: deps.newId(), school: s, classLabel, input: a, before, expected, wireKind, wire,
            createdAt, expiresAt: new Date(Date.parse(createdAt) + PROPOSAL_LIFETIME_MS).toISOString() });
    }
    async function checkBlockers(p) {
        for (const other of await store.possibleBlockers(p.school.connectionId)) {
            if (other.state === 'unknown' && !changesOverlap(p, other.plan))
                continue;
            const refreshed = await recover(other);
            if (refreshed.state === 'executing' || refreshed.state === 'sent'
                || (refreshed.state === 'unknown' && changesOverlap(p, refreshed.plan)))
                return refreshed;
        }
    }
    async function saveProposal(p) {
        const blocker = await checkBlockers(p);
        if (blocker)
            throw new ArgoError('permission', `Earlier didUP operation ${blocker.plan.id} is ${blocker.state}. Check operation_status before requesting a new confirmation.`);
        return store.save(p);
    }
    function matchesReminder(actual, expected) {
        return actual.owner === true && dateOf(actual.datGiorno) === expected.datGiorno
            && ['desAnnotazioni', 'oraInizio', 'oraFine', 'flgVisibileFamiglia'].every(k => actual[k] === expected[k]);
    }
    async function verify(p) {
        const a = p.input;
        if (a.kind === 'create_reception') {
            if (!same(await school(a.connection_id), p.school))
                throw new ArgoError('wrong_school', 'School changed.');
            const rows = await host.reader(p.school).receptions(a.date, a.until ?? a.date);
            const after = verifyReceptions(a, p.before, rows, p.expected.slots);
            return after && { verifiedAt: deps.now(), after };
        }
        if (a.kind === 'record_grades') {
            const { reader } = await checked(p.school, a.class_id, a.date);
            const grades = await verifyGrades(a, p.before, reader);
            if (!grades || !same(p.school, await school(a.connection_id)))
                return null;
            return { verifiedAt: deps.now(), ...grades };
        }
        const { reader } = await checked(p.school, a.class_id, a.target_date ?? a.date);
        if (a.kind === 'create_entry') {
            const after = await reader.studentEvents(a.student_id, a.date);
            const old = p.before.events;
            const previous = old.listaAssenze, actual = after.listaAssenze;
            if (after.assente !== false || !previous.every(e => actual.some(v => v.pk === e.pk && same(v, e))) || !same(after.listaFuoriClasse, old.listaFuoriClasse))
                return null;
            const added = actual.filter(e => !previous.some(v => v.pk === e.pk));
            if (added.length !== 1 || dateOf(added[0].datAssenza) !== a.date
                || !Object.entries(p.expected).every(([k, v]) => added[0][k] === v))
                return null;
            if (!same(await reader.editableLesson(a.class_id, a.date, a.lesson_id), p.before.lesson))
                return null;
            return { verifiedAt: deps.now(), after, eventId: added[0].pk };
        }
        if (a.kind === 'lesson_topic' || a.kind === 'lesson_homework') {
            const after = await reader.editableLesson(a.class_id, a.date, a.lesson_id);
            if (same(after, p.expected))
                return { verifiedAt: deps.now(), after };
            const field = lessonField(a), value = after[field], intended = p.expected?.[field];
            if (typeof value !== 'string' || typeof intended !== 'string' || intended === p.before[field] || value === intended
                || value === p.before[field] || !p.expected || !sameOtherLessonFields(after, p.expected, a))
                return null;
            const truncated = a.kind === 'lesson_homework' && a.scope === 'class'
                && value.length === CLASS_HOMEWORK_LIMIT && intended.startsWith(value);
            return { verifiedAt: deps.now(), after, reason: truncated ? 'homework_truncated' : 'different_lesson_text' };
        }
        const list = await reader.events(a.class_id, a.target_date ?? a.date);
        if (a.kind === 'delete_event') {
            if (list.some(e => recordId(e.id) === a.event_id))
                return null;
            const reminders = await reader.reminders(a.class_id, a.date);
            const old = p.before.event;
            const identity = ['numAnno', 'prgScuola', 'prgClasse', 'prgProgressivo'];
            if (reminders.some(r => r.pk === a.event_id || (dateOf(r.datGiorno) === a.date
                && identity.every(k => old[k] != null && r[k] === old[k]))))
                return null;
            if (!same(await school(a.connection_id), p.school))
                throw new ArgoError('wrong_school', 'School changed.');
            return { verifiedAt: deps.now(), after: null, verification: { method: 'calendar_and_reminders',
                    calendarCount: list.length, reminderCount: reminders.length } };
        }
        const moving = a.kind === 'update_event' && a.target_date && a.target_date !== a.date;
        if (moving) {
            const oldList = await reader.events(a.class_id, a.date);
            if (oldList.some(e => e.id === a.event_id && typeof e.startDate === 'string' && e.startDate.slice(0, 10) === a.date))
                return null;
        }
        if (moving && !list.some(e => e.id === a.event_id)) {
            const records = await reader.reminders(a.class_id, a.target_date);
            const original = p.before.event;
            if (records.some(r => r.pk === a.event_id || (dateOf(r.datGiorno) === a.date &&
                ['numAnno', 'prgScuola', 'prgClasse', 'prgProgressivo'].every(k => original[k] != null && original[k] === r[k]))))
                return null;
            const ids = list.filter(e => e.owner === true && String(e.calendarId) === '2'
                && typeof e.startDate === 'string' && e.startDate.slice(0, 10) === a.target_date);
            if (ids.length > 20)
                return null;
            const matches = [];
            for (const e of ids) {
                const row = await reader.reminder(recordId(e.id), a.target_date);
                if (row && row.pk === e.id && matchesReminder(row, p.expected)
                    && ['numAnno', 'prgScuola', 'prgClasse', 'prgAnagrafe'].every(k => original[k] != null && original[k] === row[k])
                    && records.some(r => r.pk === row.pk && dateOf(r.datGiorno) === a.target_date))
                    matches.push(row);
            }
            if (matches.length !== 1 || !same(await school(a.connection_id), p.school))
                return null;
            const after = matches[0];
            const known = p.before.destinationIds;
            if (Array.isArray(known) && known.includes(after.pk))
                return null;
            return { verifiedAt: deps.now(), after, eventId: after.pk, ...(Array.isArray(known) ? {} : { reason: 'move_observed' }) };
        }
        const baseline = a.kind === 'create_event' ? new Set(p.before.events.map(e => e.id)) : null;
        const candidates = list.filter(e => String(e.calendarId) === '2' && e.owner === true
            && (baseline ? !baseline.has(e.id) : e.id === a.event_id));
        const matches = [];
        if (candidates.length > 20)
            return null;
        for (const event of candidates) {
            const after = await reader.reminder(recordId(event.id), a.target_date ?? a.date);
            if (after && after.pk === event.id && matchesReminder(after, p.expected))
                matches.push(after);
        }
        return matches.length === 1 ? { verifiedAt: deps.now(), after: matches[0], eventId: matches[0].pk } : null;
    }
    async function execute(id, token) {
        const saved = await store.get(id);
        if (!await store.confirmation(id, token))
            refused('This proposal needs an explicit confirmation in Wollie.');
        if (saved.state !== 'prepared')
            return saved;
        const p = saved.plan.input.kind === 'record_grades' ? reviewedPlan(saved.plan, saved.result.grade_review) : saved.plan;
        if (Date.parse(deps.now()) >= Date.parse(p.expiresAt)) {
            await store.transition(id, ['prepared'], 'failed', { reason: 'expired' });
            return store.get(id);
        }
        await checkBlockers(p);
        if (!await store.claim(id))
            return store.get(id);
        if (signatureKinds.has(p.input.kind)) return signatures.execute(p,token);
        let sent = false;
        try {
            const a = p.input;
            let fresh;
            if (a.kind === 'record_grades') {
                const { reader } = await checked(p.school, a.class_id, a.date);
                fresh = await gradeBaseline(a, reader);
            }
            else if (a.kind === 'create_reception') {
                if (!same(await school(a.connection_id), p.school))
                    throw new ArgoError('wrong_school', 'School changed.');
                const rows = await host.reader(p.school).receptions(a.date, a.until ?? a.date);
                fresh = { slots: rows };
            }
            else {
                const { reader } = await checked(p.school, a.class_id, a.date);
                fresh = await current(a, reader, Object.hasOwn(p.before, 'destinationIds'));
                if (a.target_date && a.target_date !== a.date)
                    await checked(p.school, a.class_id, a.target_date);
            }
            if (!same(fresh, p.before)) {
                await store.transition(id, ['executing'], 'conflict', { reason: 'changed_since_preview' });
                return store.get(id);
            }
            if (Date.parse(deps.now()) >= Date.parse(p.expiresAt))
                throw new ArgoError('permission', 'The proposal expired.');
            await host.writer(p.school).write(p.wireKind, p.wire, async () => {
                if (!same(await school(p.school.connectionId), p.school))
                    throw new ArgoError('wrong_school', 'The school changed before saving.');
                if (Date.parse(deps.now()) >= Date.parse(p.expiresAt))
                    throw new ArgoError('permission', 'The proposal expired before saving.');
                if (!await store.transition(id, ['executing'], 'sent'))
                    throw new ArgoError('integrity', 'The recovery journal could not be committed.');
                sent = true;
            });
        }
        catch (error) {
            if (!sent) {
                await store.transition(id, ['executing'], 'failed', { reason: 'not_sent' });
                return store.get(id);
            }
            if (error instanceof ArgoError && error.code === 'rejected') {
                await store.transition(id, ['sent'], 'failed', { reason: 'provider_rejected' });
                return store.get(id);
            }
        }
        return readOutcome(p, 'sent');
    }
    async function readOutcome(p, state) {
        let verified = null;
        try {
            verified = await verify(p);
        }
        catch { }
        if (verified || state !== 'unknown') {
            const outcome = !verified || verified.reason === 'grades_partial' ? 'unknown' : verified.reason ? 'conflict' : 'applied';
            await store.transition(p.id, [state], outcome, verified ?? { reason: 'verification_required' });
        }
        return store.get(p.id);
    }
    async function recover(saved) {
        const id = saved.plan.id;
        const plan = saved.plan.input.kind === 'record_grades' && saved.result.grade_review
            ? reviewedPlan(saved.plan, saved.result.grade_review) : saved.plan;
        if (signatureKinds.has(plan.input.kind) && (saved.state === 'unknown'
            || (saved.state === 'sent' && await store.executionExpired(id)))) return signatures.recover(saved);
        if (saved.state === 'unknown')
            return readOutcome(plan, 'unknown');
        if ((saved.state === 'sent' || saved.state === 'executing') && await store.executionExpired(id)) {
            if (saved.state === 'sent')
                return readOutcome(plan, 'sent');
            await store.transition(id, ['executing'], 'failed', { reason: 'not_sent' });
            return store.get(id);
        }
        return saved;
    }
    return {
        prepare, execute,
        async acknowledge(id, token) {
            if (!await store.confirmation(id, token, 'review_outcome'))
                refused('Confirm your didUP check in Wollie first.');
            await store.transition(id, ['unknown'], 'conflict', { reason: 'teacher_reviewed', reviewedAt: deps.now() });
            return store.get(id);
        },
        async cancel(id) { await store.transition(id, ['prepared'], 'cancelled'); return store.get(id); },
        async status(id) {
            const saved = await store.get(id);
            if (saved.state === 'prepared') {
                const outcome = await store.confirmationOutcome(id);
                if (outcome)
                    await store.transition(id, ['prepared'], outcome, { reason: 'confirmation_closed' });
                else if (Date.parse(deps.now()) >= Date.parse(saved.plan.expiresAt)) {
                    await store.transition(id, ['prepared'], 'failed', { reason: 'expired' });
                }
                return store.get(id);
            }
            return recover(saved);
        },
    };
}
