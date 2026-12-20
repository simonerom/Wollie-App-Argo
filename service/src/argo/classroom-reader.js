import { ArgoError, day, object, recordId, select, text } from './types.js';
import { digest } from './archive.js';
const invalid = () => { throw new ArgoError('invalid_response', 'Argo returned incomplete classroom data.'); };
function rows(v) {
    if (!Array.isArray(v) || v.length > 20_000 || !v.every(object))
        return invalid();
    return v;
}
export const ATTENDANCE_EVENT_FIELDS = ['pk', 'datAssenza', 'codEvento', 'codAssenza', 'numOra', 'oraAssenza',
    'oreAssenza', 'flgConsideraAssente', 'flgDaGiustificare', 'flgDeroga', 'descrizioneEvento', 'descrizioneEventoCompleto'];
function eventRows(v) {
    const ids = new Set();
    return rows(v).map(r => {
        const id = recordId(r.pk);
        if (ids.has(id))
            return invalid();
        ids.add(id);
        return { ...select(r, ATTENDANCE_EVENT_FIELDS), source_digest: digest(r) };
    });
}
function absence(v) {
    if (v === null)
        return null;
    if (!object(v))
        return invalid();
    return { ...select(v, ['assente', 'assenteInOra', 'ingressiUscite', 'nota', 'notaFuoriClasse']),
        listaAssenze: eventRows(v.listaAssenze),
        ...(Object.hasOwn(v, 'listaFuoriClasse') ? { listaFuoriClasse: rows(v.listaFuoriClasse).map(r => select(r, ['pk', 'datGiorno', 'oraDa', 'oraA', 'desDescrizione', 'flgConsideraPresente'])).map((r, i) => ({ ...r, source_digest: digest(v.listaFuoriClasse[i]) })) } : {}) };
}
export function classroomReader(read, school) {
    async function students(classId) {
        const list = rows(await read('students', { classiMaterie: [{ pk: text(classId, 200), pkMateria: null }] }));
        const unique = new Set();
        return list.map(r => {
            const id = recordId(r.pk);
            if (r.pkclasse !== classId || unique.has(id))
                return invalid();
            unique.add(id);
            const projected = select(r, ['pk', 'pkclasse', 'cognome', 'nomeCarrieraAlias', 'progressivo',
                'interruzioneFrequenza', 'datInterruzione', 'datIscrizione']);
            return { ...projected, nome: text(r.nomeCarrieraAlias || r.nome, 300) };
        });
    }
    async function noticeboard() {
        const v = await read('noticeboard', { anno: school.schoolYear });
        if (!object(v))
            return invalid();
        return rows(v.listaMessaggi).map(r => {
            recordId(r.pk);
            return select(r, ['pk', 'datPubblicazione', 'datGiorno', 'desMessaggio', 'desMittente', 'desCategoria',
                'datScadenza', 'desUrl', 'numAllegati', 'docentiPv', 'docentiPvConfermata', 'dataConfermaPv',
                'docentiAd', 'docentiAdConfermata', 'dataConfermaAd', 'datScadenzaAdesione', 'desClassiSingole']);
        });
    }
    async function noticeDetail(messageId) {
        const message = (await noticeboard()).find(r => r.pk === recordId(messageId));
        if (!message)
            throw new ArgoError('permission', 'Select a message from this school’s noticeboard.');
        const v = await read('notice_detail', { pk: messageId });
        if (!object(v))
            return invalid();
        return { message, attachments: rows(v.listaAllegati).map(r => {
                recordId(r.pk);
                text(r.desFile, 500);
                return select(r, ['pk', 'desFile', 'desAllegato', 'datPubblicazione']);
            }) };
    }
    return {
        students,
        async attendance(classId, date, period) {
            const roster = await students(classId);
            const list = rows(await read('attendance', { classiMaterie: [{ pk: classId, pkMateria: null }], data: day(date), numOra: period }));
            const byId = new Map();
            for (const r of list) {
                const id = recordId(r.pk);
                if (byId.has(id) || !roster.some(s => s.pk === id) || r.numOra !== period)
                    return invalid();
                byId.set(id, r);
            }
            return roster.map(student => {
                const r = byId.get(String(student.pk));
                if (!r)
                    return { ...student, attendance_available: false };
                const hours = r.assenzeOrarie;
                if (!Array.isArray(hours) || hours.length > 100 || !hours.every(n => Number.isInteger(n)))
                    return invalid();
                const lessons = rows(r.listaOreClasse).map(h => select(h, ['numOra', 'lezioneDocente', 'materia', 'flgPresente']));
                const hourly = lessons.map(h => ({ period: h.numOra,
                    status: r.isAssenzeOrarie === true && h.flgPresente === 'S' && Number.isInteger(h.numOra)
                        && Number(h.numOra) > 0 && Number(h.numOra) <= Number(r.maxOraFirmata)
                        ? hours[Number(h.numOra) - 1] === 0 ? 'absent' : hours[Number(h.numOra) - 1] === 1 ? 'present' : 'unknown' : 'unknown' }));
                return { ...student, attendance_available: true,
                    ...select(r, ['numOra', 'isAssenzeOrarie', 'maxOraFirmata']),
                    assenzeGiorno: absence(r.assenzeGiorno), assenzeOrarie: hours,
                    listaOreClasse: lessons, hourly_attendance: hourly };
            });
        },
        async studentEvents(studentId, date) {
            const v = await read('student_events', { pkscheda: recordId(studentId), datGiorno: day(date) });
            const result = absence(v) ?? { listaAssenze: [], listaFuoriClasse: [], assente: false };
            if (typeof result.assente !== 'boolean' || !Array.isArray(result.listaFuoriClasse))
                return invalid();
            return result;
        },
        async entryReasons() {
            return rows(await read('entry_reasons', {})).filter(r => r.codTipo === 'RG' || r.codTipo === 'RN')
                .map(r => {
                text(r.codAssenza, 30);
                text(r.desDescrizione, 500);
                return select(r, ['codAssenza', 'codTipo', 'desDescrizione', 'numOra', 'oraAssenza']);
            });
        },
        noticeboard, noticeDetail,
        async noticeAttachment(messageId, attachmentId) {
            const detail = await noticeDetail(messageId);
            const file = detail.attachments.find(r => r.pk === recordId(attachmentId));
            if (!file)
                throw new ArgoError('permission', 'Select an attachment of this message.');
            const v = await read('notice_attachment', { pk: attachmentId, nomeFile: file.desFile });
            const url = typeof v === 'string' ? v : object(v) ? v.url : undefined;
            if (typeof url !== 'string' || url.length > 16_000)
                return invalid();
            const parsed = new URL(url);
            if (parsed.protocol !== 'https:' || parsed.username || parsed.password)
                return invalid();
            return { name: String(file.desFile), url };
        },
    };
}
