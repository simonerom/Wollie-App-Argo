import { ArgoError, day, object, recordId, text } from './types.js';
const malformed = () => { throw new ArgoError('invalid_response', 'Incomplete or inconsistent Argo assessment data.'); };
function rows(value) {
    if (!Array.isArray(value) || value.length > 20_000 || !value.every(object))
        return malformed();
    return value;
}
function uniqueId(row, seen) {
    const id = recordId(row.pk);
    if (seen.has(id))
        return malformed();
    seen.add(id);
    return id;
}
function sameKey(a, b) {
    return Number.isSafeInteger(a) && a === b;
}
export function assessmentReader(read, school) {
    async function context(classId, date) {
        const dashboard = await read('classes', { data: day(date) });
        if (!object(dashboard))
            return malformed();
        const selected = rows(dashboard.classi).filter(r => r.pk === text(classId, 200));
        if (!selected.length)
            throw new ArgoError('permission', 'Select a class in this school.');
        const cls = selected[0];
        if (cls.numAnno !== school.schoolYear || selected.some(r => !sameKey(r.prgClasse, cls.prgClasse)
            || !sameKey(r.prgScuola, cls.prgScuola) || r.numAnno !== cls.numAnno))
            return malformed();
        const subjects = rows(await read('assessment_subjects', { pkclasse: classId }));
        if (subjects.length > 40)
            return malformed();
        const seen = new Set();
        for (const subject of subjects) {
            uniqueId(subject, seen);
            if (!sameKey(subject.prgScuola, cls.prgScuola) || subject.numAnno !== cls.numAnno || !Number.isSafeInteger(subject.prgMateria))
                return malformed();
        }
        return { cls, subjects };
    }
    async function list(cls, subject, date, colleagues=false) {
        const classiMaterie = [{ pk: cls.pk, pkMateria: subject.pk }];
        const response = await read('assessment_list', { classiMaterie });
        if (!object(response))
            return malformed();
        const seen = new Set();
        const result = [];
        for (const row of rows(response.prove)) {
            const pk = uniqueId(row, seen);
            if (!sameKey(row.prgClasse, cls.prgClasse) || !sameKey(row.prgScuola, cls.prgScuola)
                || !sameKey(row.prgMateria, subject.prgMateria) || row.numAnno !== school.schoolYear
                || typeof row.provaDelDocente !== 'boolean')
                return malformed();
            const on = day(row.datGiorno);
            if (row.provaDelDocente === colleagues || on > date)
                continue;
            if (typeof row.desProva !== 'string' && row.desProva !== null)
                return malformed();
            result.push({ raw: row, view: { pk, ...(colleagues ? {own:false, teacher:row.nominativoDocente ? text(row.nominativoDocente,300) : null} : {}), date: on, class_label: [cls.desDenominazione, cls.desSezione].filter(v => typeof v === 'string').join(''), description: row.desProva, subject_id: recordId(subject.pk),
                    subject: text(subject.desDescrizione), type: row.codVotoPratico === 'P' ? 'practical' : 'written' } });
        }
        return result;
    }
    return {
        async gradeData(classId, date, subjectId, period) {
            const { cls, subjects } = await context(classId, date);
            const subject = subjects.find(s => s.pk === recordId(subjectId));
            if (!subject)
                throw new ArgoError('permission', 'The lesson subject is unavailable for grading.');
            const classiMaterie = [{ pk: classId, pkMateria: subjectId }];
            const roster = rows(await read('students', { classiMaterie }));
            const seen = new Set();
            for (const student of roster) {
                uniqueId(student, seen);
                if (student.pkclasse !== classId || student.pkMateria !== subjectId || student.numAnno !== school.schoolYear
                    || !sameKey(student.prgScuola, cls.prgScuola))
                    return malformed();
            }
            const oral = await read('oral_grades', { classiMaterie, data: date, numOra: period, dataInizio: date, dataFine: date, pkregistro: classId });
            if (!object(oral) || typeof oral.mediaPesata !== 'boolean')
                return malformed();
            const attendance = new Map();
            for (const row of rows(oral.valutazioni)) {
                const id = recordId(row.pkAlunno);
                if (row.pkclasse !== classId || attendance.has(id) || !seen.has(id))
                    return malformed();
                attendance.set(id, row);
            }
            const codes = rows(await read('grade_codes', { prgScuola: cls.prgScuola }))
                .filter(c => c.numAnno === school.schoolYear && c.codTipo === 'V' && c.flgVisibile === 'S'
                && c.flgVotoNumerico === 'S' && typeof c.codCodice === 'string' && Number.isFinite(c.numValore));
            const tests = (await list(cls, subject, date)).filter(t => t.view.date === date);
            return { roster, attendance, codes, tests, weighted: oral.mediaPesata, subject: text(subject.desDescrizione) };
        },
        async oralMarks(classId, date) {
            const {cls, subjects} = await context(classId,date);
            const marks = [];
            for (const subject of subjects) {
                const classiMaterie = [{pk:classId,pkMateria:subject.pk}];
                const roster = new Map();
                for (const student of rows(await read('students',{classiMaterie}))) {
                    const pk = recordId(student.pk);
                    if (roster.has(pk) || student.pkclasse !== classId || student.pkMateria !== subject.pk
                        || student.numAnno !== school.schoolYear || !sameKey(student.prgScuola,cls.prgScuola)) return malformed();
                    roster.set(pk,student);
                }
                const result = await read('oral_grades',{classiMaterie,data:date,numOra:1,dataInizio:date,dataFine:date,pkregistro:classId});
                const seen = new Set();
                for (const row of rows(result?.valutazioni)) {
                    const student = roster.get(recordId(row.pkAlunno));
                    if (!student || seen.has(row.pkAlunno) || row.pkclasse !== classId) return malformed();
                    seen.add(row.pkAlunno);
                    for (const v of rows(row.valutazioni)) {
                        if (v.codTipo !== 'V' || day(v.datGiorno) !== date) continue;
                        const expected = {prgAlunno:student.prgAlunno,prgScheda:student.prgScheda,
                            prgMateria:subject.prgMateria,prgScuola:cls.prgScuola,numAnno:school.schoolYear,prgClasse:cls.prgClasse};
                        if (Object.entries(expected).some(([k,id])=>v[k] != null && !sameKey(v[k],id))) return malformed();
                        marks.push({date,subject:text(subject.desDescrizione),surname:text(student.cognome,300),
                            name:text(student.nomeCarrieraAlias || student.nome,300),code:text(v.codCodice,100),
                            own:typeof v.valutazioneDocente === 'boolean' ? v.valutazioneDocente : null,
                            teacher:v.nominativoDocente ? text(v.nominativoDocente,300) : null});
                        if (marks.length > 20000) return malformed();
                    }
                }
            }
            return marks;
        },
        async assessments(classId, date, colleagues=false) {
            const { cls, subjects } = await context(classId, date);
            const result = [];
            for (const subject of subjects) {
                const items = await list(cls, subject, date, colleagues);
                if (result.length + items.length > 20_000)
                    return malformed();
                result.push(...items.map(item => item.view));
            }
            return result.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.pk).localeCompare(String(b.pk)));
        },
        async assessmentGrades(classId, date, subjectId, assessmentId, colleagues=false) {
            const { cls, subjects } = await context(classId, date);
            const subject = subjects.find(s => s.pk === recordId(subjectId));
            if (!subject)
                throw new ArgoError('permission', 'Select a subject taught in this class.');
            const test = (await list(cls, subject, date, colleagues)).find(item => item.view.pk === recordId(assessmentId));
            if (!test)
                throw new ArgoError('permission', 'Select a visible assessment in this class, subject and author scope.');
            const classiMaterie = [{ pk: classId, pkMateria: subjectId }];
            const roster = new Map();
            for (const student of rows(await read('students', { classiMaterie }))) {
                const pk = recordId(student.pk);
                if (roster.has(pk) || student.pkclasse !== classId || student.pkMateria !== subjectId)
                    return malformed();
                roster.set(pk, student);
            }
            const detail = await read('assessment_detail', { classiMaterie, pkprova: assessmentId, numOra: 1 });
            if (!object(detail) || (detail.prova?.pk != null && detail.prova.pk !== assessmentId))
                return malformed();
            const seen = new Set();
            const grades = [];
            for (const row of rows(detail.alunniValutazioni)) {
                const id = uniqueId(row, seen), student = roster.get(id);
                if (!student || !sameKey(row.prgAlunno, student.prgAlunno) || !sameKey(row.prgScheda, student.prgScheda)
                    || !sameKey(row.prgScuola, cls.prgScuola) || row.numAnno !== school.schoolYear
                    || typeof row.materiaAlunno !== 'boolean')
                    return malformed();
                if (!row.materiaAlunno)
                    continue;
                const v = row.voto;
                let grade = null;
                if (v != null) {
                    if (!object(v) || !sameKey(v.prgAlunno, row.prgAlunno) || !sameKey(v.prgScheda, row.prgScheda)
                        || !sameKey(v.prgMateria, subject.prgMateria) || !sameKey(v.prgScuola, cls.prgScuola)
                        || v.numAnno !== school.schoolYear || v.datGiorno !== test.view.date)
                        return malformed();
                    grade = { code: text(v.codCodice, 100), type: text(v.codTipo, 30) };
                }
                grades.push({ student_id: id, surname: text(student.cognome, 300), name: text(student.nomeCarrieraAlias || student.nome, 300),
                    grade_status: grade ? 'recorded' : v === null && !colleagues ? 'ungraded' : 'not_returned', grade });
            }
            return { assessment: test.view, students: grades };
        },
    };
}
