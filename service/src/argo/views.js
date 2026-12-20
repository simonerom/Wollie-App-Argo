import { receptionFields, receptionForm } from './reception-view.js';
import { receptionWords, receptionFormWords } from './reception-copy.js';
import { t, weekday } from './copy.js';
import { day, object } from './types.js';
import { classroomText } from './classroom-copy.js';
const CAP = 'read_argo';
const records = (v) => Array.isArray(v) ? v.filter(object) : [];
export function argoSurface(lang) {
    return { label: t(lang, 'label'), icon: '🏫', blurb: t(lang, 'blurb'), scope: 'personal',
        views: [{ id: 'schools', label: t(lang, 'schools'), requires: CAP, default: true },
            ...['classes', 'history', 'events', 'timetable', 'copies'].map(id => ({ id, label: t(lang, id), requires: CAP, listed: false })),
            { id: 'receptions', label: receptionWords(lang).title, requires: CAP },
            { id: 'assessments', label: classroomText(lang, 'assessments'), requires: CAP },
            { id: 'assessment_grades', label: classroomText(lang, 'assessmentGrades'), requires: CAP, listed: false },
            { id: 'copy', label: t(lang, 'copies'), requires: CAP, listed: false },
            { id: 'entry', label: t(lang, 'copies'), requires: CAP, listed: false }],
        actions: [
            { id: 'prepare_reception', requires: 'write_argo', writes: true, fields: receptionFields(lang) },
            { id: 'reception_range', requires: CAP, writes: false, fields: [{ id: 'from', kind: 'date', label: t(lang, 'from'), required: true }, { id: 'to', kind: 'date', label: t(lang, 'to'), required: true }] },
            ...['connect', 'disconnect', 'export', 'show_history', 'show_events'].map(id => ({ id, requires: CAP, writes: id === 'disconnect',
                fields: id === 'show_history' ? [{ id: 'from', kind: 'date', label: t(lang, 'from'), required: true },
                    { id: 'to', kind: 'date', label: t(lang, 'to'), required: true }]
                    : id === 'show_events' ? [{ id: 'date', kind: 'date', label: t(lang, 'date'), required: true }] : [] }))
        ],
        signals: [], console_handoff: false, escape_reason: '', min_ui: 1 };
}
export function createArgoModule(deps) {
    async function view(name, params) {
        const lang = deps.lang();
        const stamp = (iso) => deps.stamp?.(iso) ?? iso;
        const blocks = [];
        let title = t(lang, 'schools');
        const schools = await deps.service.connections();
        const connection = String(params.connection_id ?? '');
        const school = schools.find(c => c.connectionId === connection);
        const read = (r) => {
            if (r.source === 'saved')
                blocks.push({ type: 'notice', tone: 'warn', text: t(lang, 'saved') });
            if (r.source === 'unavailable')
                blocks.push({ type: 'notice', tone: 'warn', text: t(lang, 'unavailable') });
            if (r.capturedAt)
                blocks.push({ type: 'text', tone: 'muted', body: `${r.school.schoolName} · ${t(lang, 'updated')} ${stamp(r.checkedAt ?? r.capturedAt)}` });
            return records(r.data);
        };
        const pageIndex = () => {
            const raw = String(params.page ?? '0');
            return /^\d{1,6}$/.test(raw) ? Number(raw) : 0;
        };
        const list = (rows) => {
            const at = Math.min(pageIndex(), Math.max(0, Math.ceil(rows.length / 30) - 1));
            const shortened = rows.slice(at * 30, at * 30 + 30).map(r => ({ ...r,
                title: r.title.length > 160 ? r.title.slice(0, 159) + '…' : r.title,
                ...(r.subtitle ? { subtitle: r.subtitle.length > 300 ? r.subtitle.slice(0, 299) + '…' : r.subtitle } : {}) }));
            blocks.push({ type: 'list', rows: shortened, empty: { title: t(lang, 'none') } });
            if (rows.length > 30)
                blocks.push({ type: 'pager', label: `${at * 30 + 1}–${Math.min(rows.length, at * 30 + 30)} / ${rows.length}`,
                    ...(at > 0 ? { prev: { view: name, params: { ...params, page: at - 1 } } } : {}),
                    ...(at * 30 + 30 < rows.length ? { next: { view: name, params: { ...params, page: at + 1 } } } : {}) });
        };
        const entryLink = (digest, index, origin = 'argo_api') => ({ view: 'entry', params: { digest, index, origin } });
        const timetableRows = (periods) => periods.flatMap((p, part) => records(p.lessons).map((r, i) => ({ id: `${part}:${i}`,
            title: `${weekday(lang, Number(r.numGiorno))} · ${t(lang, 'period')} ${r.numOra} · ${r.numClasse ?? ''}${r.desSezione ?? ''}`,
            subtitle: `${r.desMateria ?? ''} · ${p.descrizione ?? ''} (${p.dtInizio ?? ''} · ${p.dtFine ?? ''})` })));
        const kindLabel = (kind) => ['students', 'attendance'].includes(kind) ? classroomText(lang, 'roster')
            : ['noticeboard', 'notice_detail'].includes(kind) ? classroomText(lang, 'board')
                : t(lang, kind === 'lesson_history' || kind === 'journal' ? 'history'
                    : kind === 'events' ? 'events' : kind === 'timetable' ? 'timetable' : 'classes');
        if (name === 'schools') {
            blocks.push({ type: 'notice', tone: 'muted', text: t(lang, 'readOnly') });
            blocks.push({ type: 'list', rows: schools.map(s => ({ id: s.connectionId, title: s.schoolName,
                    subtitle: `${s.schoolCode} · ${s.schoolYear}/${s.schoolYear + 1}`,
                    badge: t(lang, s.state === 'connected' ? 'connected' : 'reconnect'),
                    link: { view: 'classes', params: { connection_id: s.connectionId } } })), empty: { title: t(lang, 'empty') } });
            list([{ id: 'connect', title: t(lang, 'connect'), action: { id: 'connect' } },
                { id: 'copies', title: t(lang, 'copies'), link: { view: 'copies' } }]);
        }
        else if (name === 'receptions') {
            const w = receptionWords(lang), f = receptionFormWords(lang);
            title = w.title;
            if (!connection) {
                list(schools.map(s => ({ id: s.connectionId, title: s.schoolName, link: { view: name, params: { connection_id: s.connectionId } } })));
            }
            else if (!school)
                throw new Error(t(lang, 'empty'));
            else {
                const base = { connection_id: connection };
                const from = day(params.from ?? (school.schoolYear + '-09-01')), to = day(params.to ?? ((school.schoolYear + 1) + '-08-31'));
                blocks.push({ type: 'section', title: school.schoolName, blurb: school.schoolYear + '/' + (school.schoolYear + 1) });
                blocks.push({ type: 'form', id: 'reception_range', action: { id: 'reception_range', params: base }, submit_label: t(lang, 'show'),
                    fields: [{ id: 'from', kind: 'date', label: t(lang, 'from'), required: true, value: from }, { id: 'to', kind: 'date', label: t(lang, 'to'), required: true, value: to }] });
                const result = await deps.service.receptions(connection, from, to);
                if (result.source !== 'live')
                    blocks.push({ type: 'notice', tone: 'warn', text: t(lang, 'unavailable') });
                else
                    list(records(result.data).map(r => ({ id: String(r.id), title: r.date + ' · ' + r.start + '–' + r.end,
                        subtitle: [r.periodic ? w.periodic : w.once, r.active ? '' : w.inactive, w.bookings + ' ' + r.bookings + '/' + r.capacity, r.location].filter(Boolean).join(' · ') })));
                if (deps.canWrite && school.state === 'connected') {
                    blocks.push({ type: 'section', title: f.newReception, blurb: w.audience + ' · ' + w.emailHidden });
                    blocks.push({ type: 'form', id: 'new_reception', action: { id: 'prepare_reception', params: base }, submit_label: f.prepare, fields: receptionForm(lang) });
                }
            }
        }
        else if (name === 'assessments' || name === 'assessment_grades') {
            title = classroomText(lang, name === 'assessments' ? 'assessments' : 'assessmentGrades');
            const asOf = day(params.date ?? deps.today());
            if (name === 'assessments' && !connection) {
                list(schools.map(s => ({ id: s.connectionId, title: s.schoolName, subtitle: `${s.schoolYear}/${s.schoolYear + 1}`,
                    link: { view: name, params: { connection_id: s.connectionId } } })));
            }
            else if (!school)
                throw new Error(t(lang, 'empty'));
            else if (name === 'assessments' && !params.class_id) {
                blocks.push({ type: 'text', body: school.schoolName });
                list(read(await deps.service.classes(connection, asOf)).map((row, i) => ({ id: String(i),
                    title: `${row.desDenominazione ?? ''}${row.desSezione ?? ''}`, subtitle: String(row.specializzazione ?? ''),
                    link: { view: name, params: { connection_id: connection, class_id: row.pk, date: asOf } } })));
            }
            else {
                const classId = String(params.class_id ?? '');
                const base = { connection_id: connection, class_id: classId, date: asOf };
                blocks.push({ type: 'text', tone: 'muted', body: `${school.schoolName} · ${school.schoolYear}/${school.schoolYear + 1}` });
                if (name === 'assessments') {
                    blocks.push({ type: 'text', body: `${classroomText(lang, 'assessmentCoverage')} ${asOf}` });
                    const result = await deps.service.assessments(connection, classId, asOf);
                    if (result.source === 'unavailable')
                        blocks.push({ type: 'notice', tone: 'warn', text: classroomText(lang, 'loadFailure') });
                    else
                        list(records(result.data).map((row, i) => ({ id: String(i), title: `${row.date} · ${row.class_label || ''} ${row.subject}`,
                            subtitle: `${classroomText(lang, row.type === 'practical' ? 'practical' : 'written')} · ${row.description || ''}`,
                            link: { view: 'assessment_grades', params: { ...base, subject_id: row.subject_id, assessment_id: row.pk } } })));
                }
                else {
                    const result = await deps.service.assessmentGrades(connection, classId, asOf, String(params.subject_id ?? ''), String(params.assessment_id ?? ''));
                    if (result.source !== 'live' || !object(result.data) || !object(result.data.assessment)) {
                        blocks.push({ type: 'notice', tone: 'warn', text: classroomText(lang, 'loadFailure') });
                    }
                    else {
                        const test = result.data.assessment;
                        blocks.push({ type: 'text', body: `${test.date} · ${test.class_label || ''} ${test.subject}\n${test.description || ''}`.slice(0, 4000) });
                        list(records(result.data.students).map((r, i) => ({ id: String(i), title: `${r.surname} ${r.name}`,
                            subtitle: object(r.grade) ? (r.grade.type === 'N' ? classroomText(lang, 'gradeNote') + ' · ' : '') + String(r.grade.code) : classroomText(lang, r.grade_status === 'ungraded' ? 'ungraded' : 'missingGrade') })));
                    }
                }
            }
        }
        else if (name === 'copies') {
            title = t(lang, 'copies');
            blocks.push({ type: 'text', body: t(lang, 'coverage') });
            const copies = await deps.store.copies();
            list(copies.reverse().map(c => ({ id: c.digest + c.origin,
                title: `${c.body.school.schoolName} · ${kindLabel(c.body.kind)}`, subtitle: stamp(c.body.capturedAt),
                meta: t(lang, c.origin === 'import' ? 'imported' : 'captured'),
                link: { view: 'copy', params: { digest: c.digest, origin: c.origin } } })));
            list([{ id: 'export', title: t(lang, 'export'), action: { id: 'export' } }]);
        }
        else if (name === 'copy' || name === 'entry') {
            title = t(lang, 'copies');
            const copy = (await deps.store.copies()).find(c => c.digest === params.digest && c.origin === params.origin);
            if (!copy)
                throw new Error(t(lang, 'unavailable'));
            blocks.push({ type: 'section', title: copy.body.school.schoolName,
                blurb: `${kindLabel(copy.body.kind)} · ${stamp(copy.body.capturedAt)}` });
            blocks.push({ type: 'notice', tone: 'muted', text: t(lang, copy.origin === 'import' ? 'imported' : 'captured') });
            const data = copy.body.kind === 'notice_detail' && object(copy.body.data) && object(copy.body.data.message)
                ? [{ ...copy.body.data.message, attachments: copy.body.data.attachments }] : records(copy.body.data);
            if (name === 'entry') {
                const index = Number(params.index);
                if (!Number.isSafeInteger(index) || index < 0 || !data[index])
                    throw new Error(t(lang, 'unavailable'));
                const r = data[index];
                const attendance = object(r.assenzeGiorno) ? r.assenzeGiorno : null;
                const full = [r.datGiorno ?? r.startDate ?? copy.body.scope.date, r.numOra ? `${t(lang, 'period')} ${r.numOra}` : null,
                    r.title, r.desArgomento, r.desArgomentoProf, r.description, r.desMessaggio,
                    ...['desCompiti', 'desCompiti2', 'desCompiti3', 'desCompitiProf'].map((k, i) => r[k]
                        ? `${classroomText(lang, i === 3 ? 'privateHomework' : 'homework')}${i > 0 && i < 3 ? ` ${i + 1}` : ''}: ${r[k]}` : null),
                    ...['datCompiti', 'datCompiti2', 'datCompiti3'].map(k => r[k] ? `${classroomText(lang, 'due')}: ${r[k]}` : null),
                    r.nome ? `${r.cognome ?? ''} ${r.nome}` : null,
                    copy.body.kind === 'attendance' ? classroomText(lang, r.attendance_available !== true ? 'unknown' : attendance?.assente === true ? 'absent' : 'noEvent') : null,
                    ...records(attendance?.listaAssenze).map(e => `${e.descrizioneEventoCompleto ?? e.descrizioneEvento ?? e.codEvento ?? ''} ${e.oraAssenza ?? ''}`),
                    ...records(r.attachments).map(file => `${file.desAllegato ?? ''} · ${file.desFile ?? ''}`),
                ].filter(v => typeof v === 'string' && v).join('\n\n');
                const at = Math.min(pageIndex(), Math.max(0, Math.ceil(full.length / 4000) - 1));
                blocks.push({ type: 'text', body: full.slice(at * 4000, at * 4000 + 4000) || t(lang, 'none') });
                if (full.length > 4000)
                    blocks.push({ type: 'pager', label: `${at + 1} / ${Math.ceil(full.length / 4000)}`,
                        ...(at > 0 ? { prev: { view: name, params: { ...params, page: at - 1 } } } : {}),
                        ...(at * 4000 + 4000 < full.length ? { next: { view: name, params: { ...params, page: at + 1 } } } : {}) });
            }
            else if (copy.body.kind === 'classes')
                list(data.map((r, i) => ({ id: String(i),
                    title: `${r.desDenominazione ?? ''}${r.desSezione ?? ''}`, subtitle: String(r.specializzazione ?? '') })));
            else if (copy.body.kind === 'students' || copy.body.kind === 'attendance')
                list(data.map((r, i) => ({ id: String(i),
                    title: `${r.cognome ?? ''} ${r.nome ?? ''}`, link: entryLink(copy.digest, i, copy.origin) })));
            else if (copy.body.kind === 'noticeboard' || copy.body.kind === 'notice_detail')
                list(data.map((r, i) => ({ id: String(i),
                    title: String(r.desMessaggio ?? ''), subtitle: String(r.datPubblicazione ?? ''), link: entryLink(copy.digest, i, copy.origin) })));
            else if (copy.body.kind === 'events')
                list(data.map((r, i) => ({ id: String(i),
                    title: String(r.title ?? r.description ?? ''), subtitle: String(r.startDate ?? ''), link: entryLink(copy.digest, i, copy.origin) })));
            else if (copy.body.kind === 'timetable') {
                list(timetableRows(data));
            }
            else
                list(data.map((r, i) => ({ id: String(i), title: `${r.datGiorno} · ${t(lang, 'period')} ${r.numOra}`,
                    subtitle: String(r.desArgomento || t(lang, 'noTopic')), link: entryLink(copy.digest, i, copy.origin) })));
        }
        else {
            if (!school)
                throw new Error(t(lang, 'empty'));
            const base = { connection_id: connection };
            if (name === 'classes') {
                title = school.schoolName;
                const rows = read(await deps.service.classes(connection, deps.today()));
                const needsReconnect = (await deps.service.connections()).find(s => s.connectionId === connection)?.state === 'reconnect';
                list(rows.map(r => ({ id: String(r.pk), title: `${r.desDenominazione ?? ''}${r.desSezione ?? ''}`,
                    subtitle: String(r.specializzazione ?? ''), link: { view: 'history', params: { ...base, class_id: r.pk } } })));
                list([{ id: 'receptions', title: receptionWords(lang).title, link: { view: 'receptions', params: base } }, { id: 'timetable', title: t(lang, 'timetable'), link: { view: 'timetable', params: base } },
                    ...(!needsReconnect ? [] : [{ id: 'reconnect', title: t(lang, 'reconnect'), action: { id: 'connect', params: base } }]),
                    { id: 'disconnect', title: t(lang, 'disconnect'), action: { id: 'disconnect', params: base, confirm: t(lang, 'disconnectConfirm') } }]);
            }
            else if (name === 'timetable') {
                title = t(lang, 'timetable');
                list(timetableRows(read(await deps.service.timetable(connection))));
            }
            else {
                const pk = String(params.class_id ?? '');
                const p = { ...base, class_id: pk };
                if (name === 'history') {
                    title = t(lang, 'history');
                    const from = day(params.from ?? `${school.schoolYear}-09-01`), to = day(params.to ?? deps.today());
                    blocks.push({ type: 'form', id: 'history_range', action: { id: 'show_history', params: p },
                        submit_label: t(lang, 'show'), fields: [{ id: 'from', kind: 'date', label: t(lang, 'from'), value: from, required: true },
                            { id: 'to', kind: 'date', label: t(lang, 'to'), value: to, required: true }] });
                    const result = await deps.service.history(connection, pk, from, to);
                    const rows = read(result);
                    list(rows.map((r, i) => ({ id: String(r.pk ?? i), title: `${r.datGiorno} · ${t(lang, 'period')} ${r.numOra}`,
                        subtitle: String(r.desArgomento || t(lang, 'noTopic')),
                        ...(result.copyDigest ? { link: entryLink(result.copyDigest, i) } : {}) })));
                    list([{ id: 'events', title: t(lang, 'events'), link: { view: 'events', params: p } }]);
                }
                else if (name === 'events') {
                    title = t(lang, 'events');
                    const anchor = day(params.date ?? deps.today());
                    blocks.push({ type: 'form', id: 'events_date', action: { id: 'show_events', params: p }, submit_label: t(lang, 'show'),
                        fields: [{ id: 'date', kind: 'date', label: t(lang, 'date'), value: anchor, required: true }] });
                    const result = await deps.service.events(connection, pk, anchor);
                    list(read(result).map((r, i) => ({ id: String(r.id ?? i),
                        title: String(r.title ?? r.description ?? ''), subtitle: String(r.startDate ?? ''),
                        ...(result.copyDigest ? { link: entryLink(result.copyDigest, i) } : {}) })));
                }
                else
                    throw new Error(t(lang, 'failed'));
            }
        }
        return { tool: 'argo', ui: 1, view: name, title, blocks };
    }
    async function act(action, input, params) {
        const base = { ok: false, reload: false, prefill: null, field_errors: {}, message: t(deps.lang(), 'needsApp') };
        if (action === 'reception_range')
            return { ...base, ok: true, message: '', view: 'receptions', params: { ...params, from: day(input.from), to: day(input.to) } };
        if (action === 'show_history')
            return { ...base, ok: true, message: '', view: 'history', params: { ...params, from: day(input.from), to: day(input.to) } };
        if (action === 'show_events')
            return { ...base, ok: true, message: '', view: 'events', params: { ...params, date: day(input.date) } };
        return base;
    }
    return { view, act };
}
