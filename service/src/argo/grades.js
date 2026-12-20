import { ArgoError, day, object, recordId, text } from './types.js';
import { canonical } from './archive.js';
const kinds = ['written', 'practical', 'oral'];
function invalid(message) { throw new ArgoError('invalid_input', message); }
function only(v, keys) {
    if (Object.keys(v).some(k => !keys.includes(k)))
        invalid('Unexpected grade fields.');
}
function choice(v) {
    const type = kinds.find(k => k === v.assessment_type);
    if (!type || typeof v.visible_to_families !== 'boolean')
        invalid('Choose the assessment type and family visibility.');
    const description = v.description === undefined || v.description === '' ? '' : text(v.description, 250).trim();
    if (!description && type !== 'oral')
        invalid('A written or practical assessment requires a description.');
    return { assessment_type: type, visible_to_families: v.visible_to_families, description };
}
export function gradeInput(v) {
    only(v, ['kind', 'class_id', 'connection_id', 'date', 'lesson_id', 'assessment_type', 'visible_to_families', 'counts_for_average', 'description', 'grades']);
    if (v.kind !== 'record_grades' || typeof v.counts_for_average !== 'boolean'
        || !Array.isArray(v.grades) || !v.grades.length || v.grades.length > 60)
        invalid('Choose how grades affect the average and provide 1–60 grades.');
    const grades = v.grades.map(row => {
        if (!object(row))
            invalid('Each grade needs a student name and a grade code.');
        only(row, ['name', 'grade']);
        return { name: text(row.name, 300).trim(), grade: text(row.grade, 30).trim() };
    });
    return { kind: 'record_grades', connection_id: text(v.connection_id, 120), class_id: text(v.class_id, 200),
        date: day(v.date), lesson_id: recordId(v.lesson_id), ...choice(v), counts_for_average: v.counts_for_average, grades };
}
function normalized(s) { return s.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('it'); }
function gradeCode(codes, grade) {
    let matches = codes.filter(c => c.codCodice === grade);
    if (!matches.length && /^\d{1,2}([.,]\d+)?$/.test(grade)) {
        const numeric = Number(grade.replace(',', '.'));
        matches = codes.filter(c => c.numValore === numeric && /^\d{1,2}([.,]\d+|½)?$/.test(String(c.codCodice)));
    }
    if (matches.length !== 1)
        invalid('Choose an exact grade on the school scale: ' + codes.map(c => c.codCodice).join(', '));
    return matches[0];
}
function oralRows(data, id) {
    const row = data.attendance.get(id);
    if (!row || !Array.isArray(row.valutazioni) || !row.valutazioni.every(object))
        invalid('Incomplete oral register. Check didUP.');
    return row.valutazioni;
}
async function live(a, reader) {
    const lesson = await reader.editableLesson(a.class_id, a.date, a.lesson_id);
    if (lesson.pk !== a.lesson_id || lesson.pkClasse !== a.class_id || lesson.datGiorno !== a.date
        || lesson.lezioneDocente !== true || lesson.flgPresente !== 'S' || lesson.registroBloccato !== false
        || !Number.isInteger(lesson.numOra))
        invalid('Select your signed, unlocked lesson for this assessment.');
    const subjectId = recordId(lesson.pkMateria), period = Number(lesson.numOra);
    const data = await reader.gradeData(a.class_id, a.date, subjectId, period);
    return { data, subjectId, period };
}
export async function gradeBaseline(a, reader) {
    const { data, subjectId, period } = await live(a, reader);
    const roster = data.roster.map(s => ({ s, first: text(s.nomeCarrieraAlias || s.nome, 300), last: text(s.cognome, 300) }));
    const seen = new Set();
    let oralAvailable = true;
    const rows = a.grades.map(({ name, grade }) => {
        const matches = roster.filter(({ first, last }) => [first + ' ' + last, last + ' ' + first, last, first].some(n => normalized(n) === normalized(name)));
        if (matches.length !== 1)
            invalid('Student missing or ambiguous: ' + name + '. Ask for the full name.');
        const { s, first, last } = matches[0], id = recordId(s.pk);
        if (seen.has(id))
            invalid('Duplicate student: ' + name);
        seen.add(id);
        if (s.interruzioneFrequenza !== false || s.materiaAlunno !== true
            || (s.datIscrizione != null && day(s.datIscrizione) > a.date)
            || (s.datInterruzione != null && day(s.datInterruzione) <= a.date))
            invalid('Check enrolment and subject for ' + name);
        const attendance = data.attendance.get(id);
        if (!attendance || attendance.assente !== false || attendance.assenteInOra !== false)
            invalid('Check attendance for ' + name + ' before recording grades.');
        if (oralRows(data, id).some(v => day(v.datGiorno) === a.date && v.codTipo !== 'N'))
            oralAvailable = false;
        const c = gradeCode(data.codes, grade);
        return { id, name: last + ' ' + first, code: text(c.codCodice, 30), gradeId: recordId(c.pk) };
    });
    const available = kinds.filter(k => k === 'oral' ? oralAvailable : !data.tests.some(t => t.view.type === k));
    if (!available.includes(a.assessment_type))
        invalid('An assessment or grade of this type already exists on this day. Check didUP to avoid duplicates.');
    return { subject: data.subject, subjectId, period, weighted: data.weighted, rows, available };
}
export function gradeWire(a, before) {
    const rows = before.rows, visibility = a.visible_to_families ? 'S' : 'N';
    if (!before.available.includes(a.assessment_type))
        invalid('This assessment type already has a grade or test.');
    if (a.assessment_type === 'oral') {
        return { wireKind: 'oral_grades', wire: {
                numOra: before.period, data: a.date, mediaPercentuale: a.counts_for_average ? 100 : 0,
                concorreMedia: a.counts_for_average, flgVisibileFamiglia: visibility,
                valutazioni: rows.map(r => ({ pkscheda: r.id, pkvoto: r.gradeId, desCommento: a.description || null,
                    desCommentoProf: null, materiapk: before.subjectId, classepk: a.class_id, datVisibile: null })),
            } };
    }
    return { wireKind: 'written_grades', wire: {
            classiMaterie: [{ pk: a.class_id, pkMateria: before.subjectId }], mediaPesata: before.weighted, listaArgomenti: [],
            prova: { codVotoPratico: a.assessment_type === 'practical' ? 'P' : 'S', numMedia: a.counts_for_average ? 1 : 0,
                concorreMedia: a.counts_for_average, datGiorno: a.date, votiBloccati: false, desProva: a.description,
                flgVisibileFamiglia: visibility, datVisibile: null },
            listaVotiDaSalvare: rows.map(r => ({ pk: r.id, pkVoto: r.gradeId, desCommentoProf: null, desCommento: null })),
        } };
}
export function reviewedPlan(p, review) {
    if (p.input.kind !== 'record_grades' || !object(review))
        invalid('Review this grade list in Wollie.');
    only(review, ['assessment_type', 'visible_to_families', 'description']);
    const input = { ...p.input, ...choice(review) };
    return { ...p, input, ...gradeWire(input, p.before) };
}
export async function verifyGrades(a, before, reader) {
    const { data, subjectId, period } = await live(a, reader);
    if (subjectId !== before.subjectId || period !== before.period || data.subject !== before.subject)
        return null;
    const rows = before.rows, visible = a.visible_to_families ? 'S' : 'N';
    const verified = [];
    if (a.assessment_type === 'oral') {
        for (const r of rows) {
            const grades = oralRows(data, r.id).filter(v => day(v.datGiorno) === a.date && v.codTipo !== 'N');
            if (grades.length !== 1)
                continue;
            const v = grades[0];
            if (v.valutazioneDocente === true && v.codTipo === 'V' && v.codCodice === r.code && v.flgVisibileFamiglia === visible
                && v.numMedia === (a.counts_for_average ? 100 : 0) && (v.desCommento ?? '') === a.description
                && (v.numOra === undefined || v.numOra === period))
                verified.push(r.name);
        }
    }
    else {
        const matches = data.tests.filter(t => t.view.type === a.assessment_type);
        if (matches.length !== 1)
            return null;
        const { raw, view } = matches[0];
        if (view.description !== a.description || raw.flgVisibileFamiglia !== visible || raw.numMedia !== (a.counts_for_average ? 1 : 0)
            || raw.datVisibile != null)
            return null;
        const detail = await reader.assessmentGrades(a.class_id, a.date, subjectId, recordId(view.pk));
        const students = detail.students;
        for (const r of rows) {
            const student = students.find(s => s.student_id === r.id);
            if (student && student.grade_status === 'recorded' && canonical(student.grade) === canonical({ code: r.code, type: 'V' }))
                verified.push(r.name);
        }
        if (students.some(s => s.grade_status === 'recorded' && !rows.some(r => r.id === s.student_id)))
            return null;
    }
    if (!verified.length)
        return null;
    if (verified.length !== rows.length)
        return { reason: 'grades_partial', verified, missing: rows.filter(r => !verified.includes(r.name)).map(r => r.name) };
    return { after: { verified } };
}
export function validateGradeWire(kind, value) {
    const oral = kind === 'oral_grades';
    const list = oral ? value.valutazioni : value.listaVotiDaSalvare;
    const test = oral ? value : value.prova;
    if (!object(test) || !Array.isArray(list) || !list.length || list.length > 60)
        invalid('Invalid grade list.');
    const group = oral ? list[0] : Array.isArray(value.classiMaterie) ? value.classiMaterie[0] : null;
    if (!object(group) || typeof test.concorreMedia !== 'boolean')
        invalid('Invalid grade context.');
    const type = oral ? 'oral' : test.codVotoPratico === 'P' ? 'practical' : 'written';
    const description = oral ? group.desCommento : test.desProva;
    const input = { kind: 'record_grades', class_id: text(oral ? group.classepk : group.pk, 200),
        date: day(oral ? value.data : test.datGiorno), assessment_type: type, counts_for_average: test.concorreMedia,
        visible_to_families: test.flgVisibileFamiglia === 'S', description: oral && description === null ? '' : text(description, 250),
        connection_id: '', lesson_id: '', grades: [] };
    const rows = list.map(row => {
        if (!object(row))
            invalid('Invalid grade row.');
        return { id: recordId(oral ? row.pkscheda : row.pk), gradeId: recordId(oral ? row.pkvoto : row.pkVoto) };
    });
    if (new Set(rows.map(r => r.id)).size !== rows.length || (oral
        ? !Number.isInteger(value.numOra) || Number(value.numOra) < 1 || Number(value.numOra) > 24
        : typeof value.mediaPesata !== 'boolean'))
        invalid('Invalid grading parameters.');
    const rebuilt = gradeWire(input, { rows, subjectId: recordId(oral ? group.materiapk : group.pkMateria),
        weighted: value.mediaPesata, period: value.numOra, available: [type] });
    if (canonical(rebuilt.wire) !== canonical(value))
        invalid('Only new class grades are allowed.');
}
