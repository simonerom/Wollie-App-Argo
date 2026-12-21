import { capture } from './archive.js';
import { label as classLabel } from './workspace.js';
import { ArgoError, context, day, object, recordId, text } from './types.js';
export function createArgoService(deps) {
    async function school(id) {
        const found = (await deps.host.connections()).find(c => c.connectionId === text(id, 120));
        if (!found)
            throw new ArgoError('not_found', 'Argo school is not connected for this person.');
        return found;
    }
    async function read(id, kind, scope, fetch) {
        return readForSchool(await school(id), kind, scope, fetch);
    }
    async function readForSchool(s, kind, scope, fetch) {
        const id = s.connectionId;
        const base = { school: context(s), kind, scope };
        try {
            if (s.state !== 'connected')
                throw new ArgoError('auth', 'Argo access needs renewal.');
            const data = await fetch(deps.host.reader(s));
            const current = await school(id);
            if (current.state !== 'connected' || current.schoolYear !== s.schoolYear || current.schoolCode !== s.schoolCode) {
                throw new ArgoError('auth', 'The school connection changed during this read.');
            }
            const saved = capture({ school: s, kind, scope, capturedAt: deps.now(), data });
            const revision = await deps.store.save(saved);
            return { ...base, source: 'live', capturedAt: revision.body.capturedAt, checkedAt: saved.body.capturedAt,
                data: revision.body.data, copyDigest: revision.digest };
        }
        catch (err) {
            const current = await school(id);
            if (current.schoolYear !== s.schoolYear || current.schoolCode !== s.schoolCode) {
                throw new ArgoError('wrong_school', 'The school connection changed during this read.');
            }
            if (err instanceof ArgoError && (err.code === 'auth' || err.code === 'wrong_school')) {
                await deps.host.authenticationFailed?.(id);
            }
            const saved = await deps.store.latest(s, kind, scope);
            const code = err instanceof ArgoError ? err.code : 'local_storage';
            return { ...base, source: saved ? 'saved' : 'unavailable', capturedAt: saved?.body.capturedAt ?? null,
                data: saved?.body.data ?? null, error: code, ...(saved ? { copyDigest: saved.digest } : {}) };
        }
    }
    async function classRead(id, kind, scope, date, fetch) {
        return read(id, kind, scope, async (r) => {
            if (!(await r.classes(date)).some(c => c.pk === scope.classPk))
                throw new ArgoError('permission', 'Select a class of this school.');
            return fetch(r);
        });
    }
    async function journalForClass(id, requestedLabel, date, classId) {
        const normalized = (name) => name.normalize('NFC').replace(/\s+/gu, '').toUpperCase();
        const requested = normalized(text(requestedLabel, 200));
        const s = await school(id);
        const dateScope = { date: day(date) };
        const directory = await readForSchool(s, 'classes', dateScope, r => r.classes(date));
        if (directory.source !== 'live' || !Array.isArray(directory.data)) {
            throw new ArgoError('provider', 'The current class list could not be verified. No conclusion about signatures is available.');
        }
        const matches = directory.data.filter(row => normalized(classLabel(row)) === requested);
        const candidates = classId === undefined ? matches : matches.filter(row => row.pk === classId);
        if (candidates.length !== 1) {
            throw new ArgoError('invalid_input', candidates.length > 1
                ? 'Several classes have this exact label. Ask which course the teacher means and provide its class_id.'
                : 'No exact class matches the supplied label and identifier. Check classes for this school and date.');
        }
        const cls = candidates[0], pk = text(cls.pk, 200);
        const result = await readForSchool(s, 'journal', { classPk: pk, ...dateScope }, r => r.journal(pk, date));
        return { ...result, class_id: pk, class_label: classLabel(cls) };
    }
    async function liveRead(id, kind, scope, fetch) {
        const s = await school(id);
        if (kind !== 'receptions') {
            const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }).format(new Date(deps.now()));
            if (day(scope.date) > today)
                throw new ArgoError('invalid_input', 'Select today or an earlier register date.');
        }
        const base = { school: context(s), kind, scope, capturedAt: null };
        try {
            if (s.state !== 'connected')
                throw new ArgoError('auth', 'Reconnect this school.');
            const data = await fetch(deps.host.reader(s));
            const current = await school(id);
            if (current.state !== 'connected' || current.schoolYear !== s.schoolYear || current.schoolCode !== s.schoolCode) {
                throw new ArgoError('wrong_school', 'School changed during the read.');
            }
            return { ...base, source: 'live', checkedAt: deps.now(), data };
        }
        catch (err) {
            const current = await school(id);
            if (current.schoolYear !== s.schoolYear || current.schoolCode !== s.schoolCode)
                throw new ArgoError('wrong_school', 'School changed.');
            if (err instanceof ArgoError && err.code === 'auth')
                await deps.host.authenticationFailed?.(id);
            return { ...base, source: 'unavailable', data: null, error: err instanceof ArgoError ? err.code : 'provider' };
        }
    }
    return {
        connections: () => deps.host.connections(),
        async schedule(id) {
            const s = await school(id);
            return { school: context(s), schedule: await deps.store.schedule(s) };
        },
        classes: (id, date) => read(id, 'classes', { date: day(date) }, r => r.classes(date)),
        async teachers(id, classPk, date) {
            text(classPk, 200);
            day(date);
            const result = await read(id, 'classes', { date }, async (r) => {
                const classes = await r.classes(date);
                if (!classes.some(c => c.pk === classPk))
                    throw new ArgoError('permission', 'Select a class from this school’s class list.');
                const teachers = await r.teachers(classPk);
                return classes.map(c => c.pk === classPk ? { ...c, teachers } : c);
            });
            const extract = (data) => {
                if (!Array.isArray(data))
                    return null;
                const row = data.find(c => object(c) && c.pk === classPk);
                return object(row) && Array.isArray(row.teachers) ? row.teachers : null;
            };
            let data = extract(result.data), source = result.source, capturedAt = result.capturedAt, copyDigest = result.copyDigest;
            if (data === null && source !== 'live') {
                const saved = await deps.store.latestClassTeachers(result.school, classPk, date);
                if (saved) {
                    data = extract(saved.body.data);
                    source = 'saved';
                    capturedAt = saved.body.capturedAt;
                    copyDigest = saved.digest;
                }
            }
            return { school: result.school, kind: 'class_teachers', scope: { classPk, date },
                source: data === null ? 'unavailable' : source, capturedAt: data === null ? null : capturedAt, data,
                ...(data !== null && copyDigest ? { copyDigest } : {}), ...(result.error ? { error: result.error } : {}),
                ...(result.checkedAt ? { checkedAt: result.checkedAt } : {}) };
        },
        students: (id, pk, date) => classRead(id, 'students', { classPk: text(pk, 200), date: day(date) }, date, r => r.students(pk)),
        receptions: (id, from, to) => liveRead(id, 'receptions', { from: day(from), to: day(to) }, r => r.receptions(from, to)),
        signatureSubjects: (id,pk,date,period) => liveRead(id,'signature_subjects',
            {classPk:text(pk,200),date:day(date),period},async r=>(await r.freePeriod(pk,date,period)).subjects),
        colleagueJournal: (id,pk,date) => liveRead(id,'colleague_journal',{classPk:text(pk,200),date:day(date)},async r=>{
            if (!(await r.classes(date)).some(c=>c.pk === pk)) throw new ArgoError('permission','Select a class of this school.');
            return r.colleagueJournal(pk,date);
        }),
        sharedAssessments: (id,pk,date) => liveRead(id,'shared_assessments',{classPk:text(pk,200),date:day(date)},r=>r.assessments(pk,date,true)),
        sharedGrades: (id,pk,date,subjectId,assessmentId) => liveRead(id,'shared_grades',
            {classPk:text(pk,200),date:day(date),subjectId:recordId(subjectId),assessmentId:recordId(assessmentId)},
            r=>r.assessmentGrades(pk,date,subjectId,assessmentId,true)),
        oralMarks: (id,pk,date) => liveRead(id,'oral_marks',{classPk:text(pk,200),date:day(date)},r=>r.oralMarks(pk,date)),
        assessments: (id, pk, date) => liveRead(id, 'assessments', { classPk: text(pk, 200), date: day(date) }, r => r.assessments(pk, date)),
        assessmentGrades: (id, pk, date, subjectId, assessmentId) => liveRead(id, 'assessment_grades', { classPk: text(pk, 200), date: day(date), subjectId: recordId(subjectId), assessmentId: recordId(assessmentId) }, r => r.assessmentGrades(pk, date, subjectId, assessmentId)),
        attendance: (id, pk, date, period) => {
            if (!Number.isInteger(period) || period < 1 || period > 24)
                throw new ArgoError('invalid_input', 'Select a period from 1 to 24.');
            return classRead(id, 'attendance', { classPk: text(pk, 200), date: day(date), period }, date, r => r.attendance(pk, date, period));
        },
        noticeboard: (id) => read(id, 'noticeboard', {}, r => r.noticeboard()),
        noticeDetail: (id, messageId) => read(id, 'notice_detail', { messageId: text(messageId, 2048) }, r => r.noticeDetail(messageId)),
        async entryReasons(id) {
            const s = await school(id);
            if (s.state !== 'connected')
                throw new ArgoError('auth', 'Reconnect this school.');
            const data = await deps.host.reader(s).entryReasons();
            const current = await school(id);
            if (current.state !== 'connected' || current.schoolCode !== s.schoolCode || current.schoolYear !== s.schoolYear)
                throw new ArgoError('wrong_school', 'School changed.');
            return { school: context(s), source: 'live', data };
        },
        async noticeAttachment(id, messageId, attachmentId) {
            const s = await school(id);
            if (s.state !== 'connected')
                throw new ArgoError('auth', 'Reconnect this school.');
            const file = await deps.host.reader(s).noticeAttachment(messageId, attachmentId);
            const current = await school(id);
            if (current.state !== 'connected' || current.schoolCode !== s.schoolCode || current.schoolYear !== s.schoolYear)
                throw new ArgoError('wrong_school', 'School changed.');
            return { school: context(s), ...file };
        },
        timetable: (id) => read(id, 'timetable', {}, r => r.timetable()),
        events: (id, pk, anchor) => classRead(id, 'events', { classPk: text(pk, 200), anchor: day(anchor) }, anchor, r => r.events(pk, anchor)),
        history: (id, pk, from, to) => classRead(id, 'lesson_history', { classPk: text(pk, 200), from: day(from), to: day(to) }, from, r => r.history(pk, from, to)),
        journalForClass,
        journal: (id, pk, date) => classRead(id, 'journal', { classPk: text(pk, 200), date: day(date) }, date, r => r.journal(pk, date)),
    };
}
