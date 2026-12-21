import { ArgoError, day, object, recordId, text, select } from './types.js';
import { canonical, digest } from './archive.js';

export const signatureKinds = new Set(['sign_lesson','unsign_lesson','add_signed_lesson','switch_lesson']);
export const signaturePaths = { signature:'lezioni/firma', extra_signature:'lezioni/firmalibera' };
const same = (a,b) => canonical(a) === canonical(b);
function requireThat(ok, message='Incomplete lesson or signature context. Check didUP.') {
    if (!ok) throw new ArgoError('permission', message);
}
export function period(value) {
    requireThat(Number.isInteger(value) && value >= 1 && value <= 24, 'Choose one numbered period (1–24).');
    return value;
}
const adding = a => a.kind === 'add_signed_lesson' || a.kind === 'switch_lesson';
const fields = ['desArgomento','desArgomentoProf','desCompiti','desCompitiProf','desCompiti2','desCompiti3',
    'datCompiti','datCompiti2','datCompiti3','desUrl'];
const keys = ['numOra','prgClasse','prgScuola','datGiorno','numAnno'];
const blank = { desArgomentoProf:null, desArgomento:null, desCompitiProf:null, desCompiti:null,
    prgMateriaSostituto:null, prgAnagrafeSostituto:null };
const signature = (a) => ({ ...blank, azione:'I', flgPresente:a.kind === 'sign_lesson' ? 'S' : 'N',
    pk:a.lesson_id, classi:[a.class_id] });
const extra = (target) => ({ ...blank, ...target.anchor, flgPresente:'S', flgOnline:'N', sostituzione:false,
    pkmateria:target.id, desUrl:'' });

export function validateSignatureWire(kind, body) {
    requireThat(object(body));
    if (kind === 'signature') {
        requireThat(Array.isArray(body.classi) && body.classi.length === 1);
        requireThat(same(body,signature({kind:body.flgPresente === 'S' ? 'sign_lesson' : 'unsign_lesson',
            class_id:text(body.classi[0],200), lesson_id:recordId(body.pk)})));
    } else {
        requireThat(kind === 'extra_signature');
        const anchor = select(body, keys);
        period(anchor.numOra);
        day(anchor.datGiorno);
        for (const k of ['prgClasse','prgScuola','numAnno']) requireThat(Number.isSafeInteger(anchor[k]) && anchor[k] >= 0);
        anchor.pk = body.pk === null ? null : recordId(body.pk);
        requireThat(same(body,extra({id:recordId(body.pkmateria),anchor})));
    }
}

export function signatureInput(a, school, now) {
    const input = {kind:a.kind, connection_id:text(a.connection_id,120), class_id:text(a.class_id,200),
        date:day(a.date), period:period(a.period)};
    if (a.kind !== 'add_signed_lesson') input.lesson_id = recordId(a.lesson_id);
    if (adding(a)) input.subject_id = recordId(a.subject_id);
    requireThat(signatureKinds.has(a.kind) && same(input,a), 'Unexpected signature parameters.');
    const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date(now));
    requireThat(input.date <= today && input.date >= school.schoolYear+'-09-01'
        && input.date <= (school.schoolYear+1)+'-08-31', 'Choose today or an earlier date in this school year.');
    return input;
}

function allowed(row) {
    return [row.registroBloccato,row.richiestaPin,row.firmaBloccata].every(flag=>flag == null || flag === false);
}
function group(list) {
    requireThat(Array.isArray(list) && list.length <= 500 && list.every(object));
    return list;
}
// Only didUP's "Aggiungi ora" data can supply the subject and register anchor.
export function freeContext(data, cls, date, num, year) {
    requireThat(group(data).length === 1);
    const info = data[0], rows = group(info.listaRigheRegistro);
    requireThat(allowed(info) && rows.length && cls.numAnno === year);
    for (const r of rows) {
        requireThat(allowed(r) && r.numAnno === year && r.numOra === num && r.datGiorno === date
            && r.prgClasse === cls.prgClasse && r.prgScuola === cls.prgScuola
            && Number.isSafeInteger(r.prgClasse) && Number.isSafeInteger(r.prgScuola)
            && (r.pkClasse === undefined || r.pkClasse === cls.pk));
    }
    const first = rows[0], anchor = select(first,keys);
    const empty = rows.length === 1 && first.prgAnagrafe === -1;
    anchor.pk = empty && first.pk === null ? null : recordId(first.pk);
    const all = new Map();
    function include(m) {
        const id = recordId(m.pk), name = text(m.desDescrizione,200).replace(/ \(D\)$/, '').trim();
        if (m.numAnno != null) requireThat(m.numAnno === year);
        if (m.prgScuola != null) requireThat(m.prgScuola === cls.prgScuola);
        requireThat(!all.has(id) || all.get(id) === name);
        all.set(id,text(name,200));
    }
    group(info.materieDocente).forEach(include);
    for (const teacher of group(info.docentiClasse ?? [])) group(teacher.materie ?? []).forEach(include);
    const mine = new Set(rows.filter(r=>r.lezioneDocente === true && !empty).map(r=>recordId(r.materia?.pk)));
    return {anchor, subjects:[...all].filter(([id])=>!mine.has(id)).map(([id,name])=>({subject_id:id,subject:name}))};
}

function protectedRow(r) {
    // The provider sends null activity fields when toggling a signature. Refuse to risk existing content.
    return !allowed(r) || r.registroBloccato !== false || r.flgOnline !== 'N'
        || r.prgAnagrafeSostituto != null || r.prgMateriaSostituto != null
        || (r.attivitaPersonalizzate != null && (!Array.isArray(r.attivitaPersonalizzate) || r.attivitaPersonalizzate.length))
        || fields.some(k=>!Object.hasOwn(r,k) || !(r[k] === null || r[k] === ''));
}
export function snapshot(rows, a) {
    const result = [];
    for (const r of group(rows)) {
        requireThat(Number.isInteger(r.numOra));
        if (r.numOra !== a.period) continue;
        requireThat(r.pkClasse === a.class_id && r.datGiorno === a.date);
        if (r.libera === true || r.prgAnagrafe === -1) {
            requireThat(r.flgPresente !== 'S' && r.lezioneDocente !== true);
            continue;
        }
        requireThat(typeof r.lezioneDocente === 'boolean' && ['S','N'].includes(r.flgPresente));
        const lesson = {id:recordId(r.pk), own:r.lezioneDocente, signed:r.flgPresente === 'S',
            subjectId:recordId(r.objMateria?.pk), subject:text(r.materia || r.desMateria || r.objMateria.desDescrizione,200),
            teacher:r.prgAnagrafe ?? null, planned:r.previstaDaOrario ?? null};
        requireThat(!result.some(other=>other.id === lesson.id));
        const content = select(r, [...fields,'flgOnline','registroBloccato','richiestaPin','prgAnagrafeSostituto','prgMateriaSostituto']);
        for (const k of fields) if (content[k] === '') content[k] = null;
        result.push({...lesson, protected:protectedRow(r), fingerprint:digest(content)});
    }
    return result.sort((l,r)=>l.id < r.id ? -1 : 1);
}

export async function signaturePlan(a, reader, binding) {
    const target = adding(a) ? await reader.freePeriod(a.class_id,a.date,a.period) : null;
    const events = await eventDigest(reader,a);
    const rows = await reader.signatureRows(a);
    const source = rows.find(r=>r.id === a.lesson_id && r.own);
    if (a.kind === 'sign_lesson') {
        requireThat(!rows.some(r=>r.own && r.signed), 'You already signed this period. Review both subjects in didUP.');
    }
    if (a.lesson_id) {
        requireThat(source && source.signed === (a.kind !== 'sign_lesson'), 'Choose your exact lesson with the opposite signature state.');
        requireThat(!source.protected, 'This lesson is locked, requires special access or contains material. Change the signature in didUP to protect existing content.');
    }
    const before = {rows,binding,events};
    const expected = {from:source?.subject ?? null};
    if (target) {
        const subject = target.subjects.find(m=>m.subject_id === a.subject_id);
        requireThat(subject && !rows.some(r=>r.own && r.subjectId === a.subject_id),
            'Subject unavailable or already scheduled for you. Review the existing periods in didUP.');
        requireThat(!rows.some(r=>r.own && r.signed && r.id !== a.lesson_id),
            'You already signed this period. Review the two subjects together.');
        requireThat(!rows.some(r=>r.own && r.protected), 'Protect existing lesson content. Use didUP for this period.');
        before.target = {id:a.subject_id,anchor:target.anchor,subject:subject.subject};
        expected.to = subject.subject;
        requireThat(expected.from !== expected.to,'Choose two distinct subjects.');
    }
    return {before, expected, wireKind:target ? 'extra_signature' : 'signature',
        wire:target ? extra(before.target) : signature(a),
        ...(a.kind === 'switch_lesson' ? {remove:signature(a)} : {})};
}

// Verify exact identities and the entire period, including co-teachers, independently of write responses.
export function signatureResult(p, after, phase, addedId) {
    const a = p.input;
    let remainder = after, added;
    if (adding(a)) {
        const ids = new Set(p.before.rows.map(r=>r.id));
        const matches = after.filter(r=>!ids.has(r.id) && r.own && r.signed && r.subjectId === a.subject_id);
        if (matches.length !== 1) return null;
        added = matches[0];
        if (added.protected || (addedId && added.id !== addedId)) return null;
        remainder = after.filter(r=>r !== added);
    }
    const expected = p.before.rows.map(r=>r.id === a.lesson_id ? {...r,signed:a.kind === 'sign_lesson'} : r);
    if (a.kind === 'switch_lesson' && same(remainder,p.before.rows)) {
        return {after, addedId:added.id, reason:phase === 'removing' ? 'removal_unverified' : 'both_signed'};
    }
    if (a.kind === 'switch_lesson' && phase !== 'removing') return null;
    return same(remainder,expected) ? {after} : null;
}

export function signatureWorkflow(deps, checked) {
    const {host,store,now} = deps;
    async function binding(p) {
        if (await host.signatureBinding(p.input.connection_id) !== p.before.binding)
            throw new ArgoError('wrong_school','The school account changed.');
    }
    async function observe(p, phase, addedId) {
        const a = p.input;
        const {reader} = await checked(p.school,a.class_id,a.date);
        if (p.before.events !== await eventDigest(reader,a)) return null;
        const rows = await reader.signatureRows(a);
        await binding(p);
        return signatureResult(p,rows,phase,addedId);
    }
    // Recovery may inspect either step. It never advances an interrupted switch.
    async function recover(saved) {
        const {plan:p,state,result} = saved;
        let observed;
        try { observed = await observe(p,result.phase,result.addedId); } catch {}
        const partial = observed?.reason === 'both_signed';
        const confirmed = observed && !observed.reason;
        const status = confirmed ? 'applied' : partial ? 'conflict' : 'unknown';
        if (status !== 'unknown' || state !== 'unknown') {
            await store.transition(p.id,[state],status,{...result,...(observed || {reason:'verification_required'}),
                ...(confirmed ? {reason:null} : {}),checkedAt:now()});
        }
        return store.get(p.id);
    }
    async function execute(p, token) {
        const {id,input:a} = p;
        let sent = false, second = false;
        async function gate() {
            await binding(p);
            requireThat(Date.parse(now()) < Date.parse(p.expiresAt) && await store.confirmation(id,token),
                'Confirm this change again.');
        }
        try {
            await gate();
            const {reader,classLabel} = await checked(p.school,a.class_id,a.date);
            const plan = await signaturePlan(signatureInput(a,p.school,now()),reader,p.before.binding);
            if (classLabel !== p.classLabel || !same(plan.before,p.before) || !same(plan.wire,p.wire)
                || plan.wireKind !== p.wireKind || !same(plan.remove ?? null,p.remove ?? null)) {
                await store.transition(id,['executing'],'conflict',{reason:'changed_since_preview'});
                return store.get(id);
            }
            await host.writer(p.school).write(p.wireKind,p.wire,async()=>{
                await gate();
                requireThat(await store.transition(id,['executing'],'sent',{phase:'initial'}));
                sent = true;
            });
            if (p.remove) {
                second = true;
                // Each read opens its own session. Verify before acquiring the final write session.
                const intermediate = await observe(p,'initial');
                requireThat(intermediate?.reason === 'both_signed');
                await host.writer(p.school).write('signature',p.remove,async()=>{
                    await gate();
                    requireThat(await store.transition(id,['sent'],'sent',{phase:'removing',addedId:intermediate.addedId}));
                });
            }
        } catch (error) {
            if (!sent || (!second && error instanceof ArgoError && error.code === 'rejected')) {
                await store.transition(id,[sent ? 'sent':'executing'],'failed',{reason:sent ? 'provider_rejected':'not_sent'});
                return store.get(id);
            }
        }
        return recover(await store.get(id));
    }
    return {execute,recover};
}

// Keep only a digest of existing attendance records, without pupil data in the confirmation.
async function eventDigest(reader,a) {
    const attendance = await reader.attendance(a.class_id,a.date,a.period);
    requireThat(attendance.length > 0 && attendance.every(row=>row.attendance_available === true),
        'Attendance could not be verified. Check didUP.');
    return digest(attendance.map(row=>{
        const events = row.assenzeGiorno;
        return [row.pk,events?.listaAssenze ?? [],events?.listaFuoriClasse ?? [],
            row.isAssenzeOrarie === true ? row.assenzeOrarie : null];
    }).sort(([l],[r])=>l.localeCompare(r)));
}
