import { freeContext, period, snapshot } from './signatures.js';
import { receptionRange, receptionReader } from './receptions.js';
import { assessmentReader } from './assessment-reader.js';
import { classroomReader } from './classroom-reader.js';
import { ArgoError, context, day, object, recordId, select, text, year } from './types.js';
const BASE = 'https://didattica.portaleargo.it/wsxrest/api/rest/';
const MAX_ROWS = 20_000;
export const MAX_RESPONSE_BYTES = 4_000_000;
const RULES = Object.freeze({
    login: { path: 'login', keys: [] },
    classes: { path: 'dashboard/loaddati', keys: ['data'] },
    events: { path: 'calendario/eventi', keys: ['classiMaterie', 'data', 'mostraTutti'] },
    timetable: { path: 'orario/datiorariopersonale', keys: [] },
    history: { path: 'lezioni/conteggioore', keys: ['pkClasseSelezionata', 'annoScolastico', 'dataInizio', 'dataFine'] },
    free_period: { path:'lezioni/datifirmalibera', keys:['ora','data','pkclasse'] },
    journal: { path: 'lezioni/giornalediclasse', keys: ['pkclassi', 'data'] },
    reminder: { path: 'calendario/eventi/appunto', keys: ['pkpromemoria', 'data'] },
    reminders: { path: 'appunti', keys: ['classiMaterie', 'data', 'mostraTutti'] },
    students: { path: 'registro/alunni', keys: ['classiMaterie'] },
    attendance: { path: 'appello/appelloclassimiste', keys: ['classiMaterie', 'data', 'numOra'] },
    student_events: { path: 'appello/lista-eventi-alunno', keys: ['pkscheda', 'datGiorno'] },
    entry_reasons: { path: 'appello/tipiassenza', keys: [] },
    noticeboard: { path: 'bachecanuova/listamessaggibachecadocente', keys: ['anno'] },
    notice_detail: { path: 'bachecanuova/loaddatidettagliomessaggiobacheca', keys: ['pk'] },
    notice_attachment: { path: 'bachecanuova/richiediurlallegato', keys: ['pk', 'nomeFile'] },
    assessment_subjects: { path: 'programmazione/materiedocente', keys: ['pkclasse'] },
    grade_codes: { path: 'valutazioni/voti', keys: ['prgScuola'] },
    oral_grades: { path: 'valutazioni/classimistenew', keys: ['classiMaterie', 'data', 'numOra', 'dataInizio', 'dataFine', 'pkregistro'] },
    assessment_list: { path: 'valutazioniscritte/listaprove', keys: ['classiMaterie'] },
    assessment_detail: { path: 'valutazioniscritte/datiprova', keys: ['classiMaterie', 'pkprova', 'numOra'] },
    receptions: { path: 'ricevimentodocente/listaricevimenti', keys: ['dal', 'al', 'anno'] },
    teachers: { path: 'ricercapersonale', keys: ['pkClasse', 'anno'] },
});
export function readRequest(operation, input) {
    if (!Object.hasOwn(RULES, operation))
        throw new ArgoError('forbidden_operation', 'Argo write operations are disabled.');
    if (!object(input))
        throw new ArgoError('invalid_input', 'Invalid Argo read input.');
    const rule = RULES[operation];
    if (Object.keys(input).some(k => !rule.keys.includes(k))
        || rule.keys.some(k => !Object.hasOwn(input, k))) {
        throw new ArgoError('invalid_input', 'Unexpected or missing Argo read fields.');
    }
    if (operation === 'receptions')
        receptionRange(input.dal, input.al, input.anno);
    if ('data' in input)
        day(input.data);
    if (operation === 'reminder')
        recordId(input.pkpromemoria);
    if (operation === 'teachers') {
        text(input.pkClasse, 200);
        year(input.anno);
    }
    if (operation === 'student_events') {
        recordId(input.pkscheda);
        day(input.datGiorno);
    }
    if (operation === 'noticeboard')
        year(input.anno);
    if (operation === 'notice_detail' || operation === 'notice_attachment')
        recordId(input.pk);
    if (operation === 'notice_attachment')
        text(input.nomeFile, 500);
    if (operation === 'attendance' && (!Number.isInteger(input.numOra) || Number(input.numOra) < 1 || Number(input.numOra) > 24))
        throw new ArgoError('invalid_input', 'Select a numbered period (1–24).');
    if (operation === 'free_period') {
        period(input.ora);
        text(input.pkclasse,200);
    }
    if (operation === 'assessment_subjects')
        text(input.pkclasse, 200);
    if (operation === 'grade_codes' && !Number.isSafeInteger(input.prgScuola))
        throw new ArgoError('invalid_input', 'Invalid school.');
    if (operation === 'assessment_detail') {
        recordId(input.pkprova);
        if (input.numOra !== 1)
            throw new ArgoError('invalid_input', 'Invalid assessment read period.');
    }
    if (['events', 'reminders', 'students', 'attendance', 'assessment_list', 'assessment_detail', 'oral_grades'].includes(operation)) {
        if ((['events', 'reminders'].includes(operation) && input.mostraTutti !== true) || !Array.isArray(input.classiMaterie)
            || input.classiMaterie.length !== 1)
            throw new ArgoError('invalid_input', 'Select one class per read.');
        const row = input.classiMaterie[0];
        if (!object(row) || Object.keys(row).sort().join(',') !== 'pk,pkMateria'
            || (['events', 'reminders', 'attendance'].includes(operation) && row.pkMateria !== null))
            throw new ArgoError('invalid_input', 'Unexpected class read fields.');
        text(row.pk, 200);
        if (operation === 'oral_grades') {
            recordId(row.pkMateria);
            if (row.pk !== input.pkregistro || input.dataInizio !== input.data || input.dataFine !== input.data
                || !Number.isInteger(input.numOra) || Number(input.numOra) < 1 || Number(input.numOra) > 24)
                throw new ArgoError('invalid_input', 'Invalid oral grade context.');
        }
        if (operation === 'assessment_list' || operation === 'assessment_detail' || row.pkMateria !== null)
            recordId(row.pkMateria);
    }
    if (operation === 'journal') {
        if (!Array.isArray(input.pkclassi) || input.pkclassi.length !== 1)
            throw new ArgoError('invalid_input', 'Select one class per read.');
        text(input.pkclassi[0], 200);
    }
    if (operation === 'history') {
        text(input.pkClasseSelezionata, 200);
        year(input.annoScolastico);
        const from = day(input.dataInizio), to = day(input.dataFine);
        if (from > to || Date.parse(to) - Date.parse(from) > 370 * 86400_000) {
            throw new ArgoError('invalid_input', 'Invalid lesson date range.');
        }
    }
    return { url: BASE + rule.path, ...(['login', 'entry_reasons'].includes(operation) ? {} : { body: JSON.stringify(input) }) };
}
export function assertReadWire(url, method, body) {
    const match = Object.entries(RULES).find(([, rule]) => BASE + rule.path === url);
    if (!match || method !== (match[0] === 'entry_reasons' ? 'GET' : 'POST'))
        throw new ArgoError('forbidden_operation', 'Argo write operations are disabled.');
    let input = {};
    if (['login', 'entry_reasons'].includes(match[0])) {
        if (body !== undefined)
            throw new ArgoError('invalid_input', 'Unexpected Argo login body.');
    }
    else {
        try {
            input = JSON.parse(body ?? '');
        }
        catch {
            throw new ArgoError('invalid_input', 'Invalid Argo read body.');
        }
    }
    readRequest(match[0], input);
}
function rows(v) {
    if (!Array.isArray(v) || v.length > MAX_ROWS || !v.every(object)) {
        throw new ArgoError('invalid_response', 'Argo did not return a complete readable list.');
    }
    return v;
}
function data(v) {
    if (!object(v))
        throw new ArgoError('invalid_response', 'Argo did not return readable data.');
    return v;
}
const LESSON_FIELDS = ['datGiorno', 'numOra', 'desMateria', 'materia', 'desArgomento', 'desArgomentoProf',
    'desCompiti', 'desCompitiProf', 'desCompiti2', 'desCompiti3', 'datCompiti', 'datCompiti2', 'datCompiti3', 'flgPresente', 'lezioneDocente', 'nominativoDocente', 'previstaDaOrario'];
export function createArgoReader(deps) {
    const school = context(deps.school);
    async function request(operation, input, sessionId, bearer) {
        const built = readRequest(operation, input);
        const token = text(bearer ?? await deps.access(), 65_536);
        const headers = { Accept: 'application/json', Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json', 'cod-prodotto': 'WSX', 'argo-client-version': '4.54.2',
            'argo-smart-version': '2.5.1', 'x-toolkit': 'classic', 'x-build': '(build:20251209)' };
        if (sessionId) {
            headers['x-auth-token'] = sessionId;
            headers['anno-scolastico'] = String(school.schoolYear);
        }
        let response;
        try {
            response = await deps.transport.request({ ...built, method: operation === 'entry_reasons' ? 'GET' : 'POST', headers,
                maxBytes: MAX_RESPONSE_BYTES, timeoutMs: 25_000, redirects: 'forbid' });
        }
        catch {
            throw new ArgoError('network', 'Argo could not be reached. Previous copies are retained.');
        }
        if (response.status === 401)
            throw new ArgoError('auth', 'Argo access needs renewal.');
        if (response.status === 403)
            throw new ArgoError('permission', 'Argo refused permission for this read.');
        if (response.status !== 200)
            throw new ArgoError('provider', 'Argo refused this read. Previous copies are retained.');
        if (typeof response.body !== 'string' || response.body.length > MAX_RESPONSE_BYTES) {
            throw new ArgoError('invalid_response', 'Argo response exceeds the allowed size.');
        }
        let result;
        try {
            result = JSON.parse(response.body);
        }
        catch { }
        if (operation === 'oral_grades' && object(result) && !('error' in result)
            && (!('success' in result) || result.success === true) && Array.isArray(result.valutazioni)
            && typeof result.mediaPesata === 'boolean')
            return { data: result };
        if (!object(result) || result.success !== true || 'error' in result) {
            throw new ArgoError('invalid_response', 'Argo did not confirm a successful read.');
        }
        if (operation === 'reminders') {
            const list = rows(result.data);
            if (!Number.isSafeInteger(result.total) || result.total !== list.length
                || new Set(list.map(row => recordId(row.pk))).size !== list.length) {
                throw new ArgoError('invalid_response', 'Argo did not return a complete reminder list.');
            }
        }
        return result;
    }
    async function authenticated(operation, input, force) {
        const token = text(await deps.access(force), 65_536);
        const login = await request('login', {}, undefined, token);
        if (String(login.codcli ?? '') !== school.schoolCode || Number(login.annoScolastico) !== school.schoolYear) {
            throw new ArgoError('wrong_school', 'Argo returned a different school or school year. No data was accepted.');
        }
        const sessionId = text(login.uid, 1000);
        return (await request(operation, input, sessionId, token)).data;
    }
    async function read(operation, input) {
        try {
            return await authenticated(operation, input, false);
        }
        catch (err) {
            if (!(err instanceof ArgoError) || err.code !== 'auth')
                throw err;
            return authenticated(operation, input, true);
        }
    }
    return {
        school,
        ...classroomReader(read, school),
        ...assessmentReader(read, school),
        receptions: receptionReader(read, school),
        async reminders(classPk, date) {
            return rows(await read('reminders', { classiMaterie: [{ pk: text(classPk, 200), pkMateria: null }],
                data: day(date), mostraTutti: true })).map(row => select(row, ['pk', 'datGiorno', 'numAnno',
                'prgScuola', 'prgClasse', 'prgProgressivo']));
        },
        async reminder(eventId, date) {
            const found = rows(await read('reminder', { pkpromemoria: recordId(eventId), data: day(date) }));
            if (found.length > 1)
                throw new ArgoError('invalid_response', 'Ambiguous Argo reminder.');
            return found.length ? select(found[0], ['pk', 'datGiorno', 'desAnnotazioni', 'desMittente', 'docente',
                'owner', 'modificabile', 'flgVisibileFamiglia', 'flgCompletato', 'oraInizio', 'oraFine',
                'numAnno', 'prgScuola', 'prgClasse', 'prgProgressivo', 'prgAnagrafe']) : null;
        },
        async signatureRows(a) {
            const result = data(await read('journal',{pkclassi:[text(a.class_id,200)],data:day(a.date)}));
            if (result.registroBloccato === true || result.richiestaPin === true)
                throw new ArgoError('permission','Check signature access in didUP.');
            return snapshot(rows(result.giornale),a);
        },
        async freePeriod(classPk,date,num) {
            const selected = rows(data(await read('classes',{data:day(date)})).classi).filter(c=>c.pk === classPk);
            const cls = selected[0];
            if (!cls || selected.some(c=>c.prgClasse !== cls.prgClasse || c.prgScuola !== cls.prgScuola || c.numAnno !== cls.numAnno))
                throw new ArgoError('permission','Choose a single class at this school.');
            const result = await read('free_period',{ora:period(num),data:date,pkclasse:classPk});
            return freeContext(result,cls,date,num,school.schoolYear);
        },
        async colleagueJournal(classPk,date) {
            const list = rows(data(await read('journal',{pkclassi:[text(classPk,200)],data:day(date)})).giornale);
            return list.filter(r=>r.lezioneDocente === false && r.libera !== true && r.prgAnagrafe !== -1).map(r=>{
                if (r.pkClasse !== classPk || day(r.datGiorno?.slice(0,10)) !== date)
                    throw new ArgoError('invalid_response','Unexpected class journal context.');
                period(r.numOra);
                return select(r,['datGiorno','numOra','desMateria','materia','flgPresente','nominativoDocente',
                    'previstaDaOrario','desArgomento','lezioneDocente']);
            });
        },
        async editableLesson(classPk, date, lessonId) {
            const found = rows(data(await read('journal', { pkclassi: [text(classPk, 200)], data: day(date) })).giornale)
                .filter(row => row.pk === recordId(lessonId) && row.lezioneDocente === true);
            if (found.length !== 1)
                throw new ArgoError('permission', 'Select one of your existing lesson periods.');
            const row = found[0];
            if (!object(row.objMateria) || typeof row.objMateria.pk !== 'string') {
                throw new ArgoError('invalid_response', 'The lesson subject could not be verified.');
            }
            if (row.attivitaPersonalizzate != null && (!Array.isArray(row.attivitaPersonalizzate) || row.attivitaPersonalizzate.length)) {
                throw new ArgoError('permission', 'This lesson has personalized activities; edit it in didUP.');
            }
            const projected = select(row, ['pk', 'pkClasse', 'datGiorno', 'numOra', 'lezioneDocente', 'flgPresente',
                'registroBloccato', 'dataBlocco', 'desArgomento', 'desArgomentoProf', 'desCompiti', 'desCompitiProf',
                'desCompiti2', 'desCompiti3', 'datCompiti', 'datCompiti2', 'datCompiti3', 'flgOnline', 'desUrl']);
            return { ...projected, pkMateria: row.objMateria.pk };
        },
        async classes(date) {
            const found = rows(data(await read('classes', { data: day(date) })).classi);
            const unique = new Map();
            for (const row of found) {
                const pk = text(row.pk, 200);
                const projected = select(row, ['pk', 'desDenominazione', 'desSezione', 'specializzazione']);
                const old = unique.get(pk);
                if (old && JSON.stringify(old) !== JSON.stringify(projected)) {
                    throw new ArgoError('invalid_response', 'Argo returned conflicting class records.');
                }
                unique.set(pk, projected);
            }
            return [...unique.values()];
        },
        async events(classPk, date) {
            return rows(await read('events', { classiMaterie: [{ pk: text(classPk, 200), pkMateria: null }],
                data: day(date), mostraTutti: true })).map(row => ({
                ...select(row, ['id', 'startDate', 'endDate', 'allDay', 'calendarId', 'title', 'description',
                    'docente', 'owner', 'flgVisibileFamiglia']),
                visible_to_families: row.flgVisibileFamiglia === 'S' ? true : row.flgVisibileFamiglia === 'N' ? false : null,
            }));
        },
        async teachers(classPk) {
            const found = rows(await read('teachers', { pkClasse: text(classPk, 200), anno: school.schoolYear }));
            return found.map(row => select(row, ['pk', 'nome', 'cognome', 'classiEMaterie']));
        },
        async history(classPk, from, to) {
            const found = rows(await read('history', { pkClasseSelezionata: text(classPk, 200),
                annoScolastico: school.schoolYear, dataInizio: day(from), dataFine: day(to) }));
            if (found.length !== 1)
                throw new ArgoError('invalid_response', 'Argo returned an ambiguous lesson count.');
            const period = found[0];
            if (period.dataInizioPeriodo !== from || period.dataFinePeriodo !== to) {
                throw new ArgoError('invalid_response', 'Argo returned a different lesson period.');
            }
            return rows(period.listaOre).map(row => {
                const date = day(row.datGiorno);
                if (date < from || date > to)
                    throw new ArgoError('invalid_response', 'Argo returned lessons outside the requested period.');
                return select(row, ['pk', ...LESSON_FIELDS]);
            });
        },
        async journal(classPk, date) {
            const found = rows(data(await read('journal', { pkclassi: [text(classPk, 200)], data: day(date) })).giornale);
            return found.filter(row => row.lezioneDocente === true).map(row => {
                if (row.pkClasse !== classPk || typeof row.datGiorno !== 'string' || day(row.datGiorno.slice(0, 10)) !== date
                    || !Number.isInteger(row.numOra) || Number(row.numOra) < 1 || Number(row.numOra) > 24) {
                    throw new ArgoError('invalid_response', 'Argo returned a different lesson context.');
                }
                return select(row, ['pk', ...LESSON_FIELDS]);
            });
        },
        async timetable() {
            const v = await read('timetable', {});
            if (v === null)
                throw new ArgoError('invalid_response', 'Argo did not return its timetable. Previous copies are retained.');
            return rows(data(v).listaPeriodi).map(period => ({
                ...select(period, ['descrizione', 'dtInizio', 'dtFine', 'provvisorio', 'oreLezione']),
                lessons: rows(period.listDettaglioOrario).map(row => select(row, ['pkClasse', 'numClasse', 'desSezione', 'desMateria', 'numGiorno', 'numOra'])),
            }));
        },
    };
}
