import { signatureKinds } from './signatures.js';
import { receptionSummary } from './reception-copy.js';
import { reviewedPlan } from './grades.js';
import { classroomText } from './classroom-copy.js';
import { dueField, lessonField } from './write-protocol.js';
const words = {
    it: { create: 'Crea promemoria', update: 'Modifica o sposta promemoria', delete: 'Elimina promemoria', topic: 'Salva argomento della lezione', before: 'Prima', after: 'Dopo', family: 'Visibile alle famiglie', yes: 'Sì', no: 'No', period: 'Ora', pending: 'In attesa di conferma. Non ancora salvato in didUP.', applied: 'Modifica verificata in didUP. La copia precedente è conservata.', unknown: 'Wollie non è riuscito a verificare la modifica. Controlla la voce in didUP, poi chiedimi di chiudere la verifica. La copia precedente è conservata.', failed: 'Modifica non inviata. Prepara una nuova proposta.', conflict: 'Il dato è cambiato in didUP dopo la proposta. Nessuna modifica inviata: rileggi e prepara una nuova proposta.', cancelled: 'Proposta annullata. Nessuna modifica inviata.', working: 'Verifica in corso. Non ripetere la modifica.' },
    en: { create: 'Create class reminder', update: 'Edit or move class reminder', delete: 'Delete class reminder', topic: 'Save lesson topic', before: 'Before', after: 'After', family: 'Visible to families', yes: 'Yes', no: 'No', period: 'Period', pending: 'Awaiting confirmation. Not yet saved in didUP.', applied: 'Change verified in didUP. The previous copy is retained.', unknown: 'Wollie could not verify the change. Check the record in didUP, then ask me to close the check. The previous copy is retained.', failed: 'Change not sent. Prepare a new proposal.', conflict: 'The record changed in didUP after the proposal. No change sent: read it again and prepare a new proposal.', cancelled: 'Proposal cancelled. No change sent.', working: 'Verification in progress. Do not repeat the change.' },
    fr: { create: 'Créer un rappel de classe', update: 'Modifier ou déplacer un rappel', delete: 'Supprimer un rappel', topic: 'Enregistrer le contenu du cours', before: 'Avant', after: 'Après', family: 'Visible aux familles', yes: 'Oui', no: 'Non', period: 'Heure', pending: 'Confirmation attendue. Pas encore enregistré dans didUP.', applied: 'Modification vérifiée dans didUP. La copie précédente est conservée.', unknown: 'Wollie n’a pas pu vérifier la modification. Vérifiez la fiche dans didUP, puis demandez-moi de clore la vérification. La copie précédente est conservée.', failed: 'Modification non envoyée. Préparez une nouvelle proposition.', conflict: 'Les données ont changé dans didUP. Aucune modification envoyée : relisez et préparez une nouvelle proposition.', cancelled: 'Proposition annulée. Aucune modification envoyée.', working: 'Vérification en cours. Ne répétez pas la modification.' },
    de: { create: 'Klassentermin erstellen', update: 'Klassentermin ändern oder verschieben', delete: 'Klassentermin löschen', topic: 'Unterrichtsthema speichern', before: 'Vorher', after: 'Nachher', family: 'Für Familien sichtbar', yes: 'Ja', no: 'Nein', period: 'Stunde', pending: 'Bestätigung ausstehend. Noch nicht in didUP gespeichert.', applied: 'Änderung in didUP geprüft. Die vorherige Kopie bleibt erhalten.', unknown: 'Wollie konnte die Änderung nicht verifizieren. Prüfen Sie den Eintrag in didUP und bitten Sie mich anschließend, die Prüfung zu schließen. Die vorherige Kopie bleibt erhalten.', failed: 'Änderung nicht gesendet. Erstellen Sie einen neuen Vorschlag.', conflict: 'Die Daten wurden in didUP geändert. Nichts gesendet: erneut lesen und neuen Vorschlag erstellen.', cancelled: 'Vorschlag verworfen. Nichts gesendet.', working: 'Prüfung läuft. Änderung nicht wiederholen.' },
    es: { create: 'Crear recordatorio de clase', update: 'Editar o mover recordatorio', delete: 'Eliminar recordatorio', topic: 'Guardar tema de la lección', before: 'Antes', after: 'Después', family: 'Visible para las familias', yes: 'Sí', no: 'No', period: 'Hora', pending: 'Pendiente de confirmación. Aún no guardado en didUP.', applied: 'Cambio verificado en didUP. Se conserva la copia anterior.', unknown: 'Wollie no pudo verificar el cambio. Revisa la entrada en didUP y pídeme que cierre la comprobación. Se conserva la copia anterior.', failed: 'Cambio no enviado. Prepara una nueva propuesta.', conflict: 'Los datos cambiaron en didUP. No se envió ningún cambio: vuelve a leerlos y prepara una nueva propuesta.', cancelled: 'Propuesta cancelada. No se envió ningún cambio.', working: 'Verificación en curso. No repitas el cambio.' },
};
const failureWords = {
    it: { expired: 'Conferma scaduta: la modifica non è stata inviata a didUP. Chiedimi una nuova proposta e confermala entro un’ora.', blocked: 'Modifica non inviata a didUP: un’operazione precedente è ancora in corso o ha un esito da verificare sugli stessi dati. Verifica quell’operazione prima di riprovare.', closed: 'La conferma non è andata a buon fine. Questa modifica non è stata inviata a didUP. Chiedimi una nuova proposta.' },
    en: { expired: 'Confirmation expired: no change was sent to didUP. Ask for a new proposal and confirm it within one hour.', blocked: 'Change not sent to didUP: an earlier operation is still running or needs verification on the same data. Check that operation before trying again.', closed: 'The confirmation did not complete. This change was not sent to didUP. Ask for a new proposal.' },
    fr: { expired: 'Confirmation expirée : aucune modification envoyée à didUP. Demandez une nouvelle proposition et confirmez-la sous une heure.', blocked: 'Modification non envoyée à didUP : une opération précédente est en cours ou doit être vérifiée sur les mêmes données. Vérifiez-la avant de réessayer.', closed: 'La confirmation n’a pas abouti. Cette modification n’a pas été envoyée à didUP. Demandez une nouvelle proposition.' },
    de: { expired: 'Bestätigung abgelaufen: Es wurde keine Änderung an didUP gesendet. Fordern Sie einen neuen Vorschlag an und bestätigen Sie ihn innerhalb einer Stunde.', blocked: 'Änderung nicht an didUP gesendet: Ein früherer Vorgang läuft noch oder muss für dieselben Daten geprüft werden. Prüfen Sie ihn, bevor Sie es erneut versuchen.', closed: 'Die Bestätigung wurde nicht abgeschlossen. Diese Änderung wurde nicht an didUP gesendet. Fordern Sie einen neuen Vorschlag an.' },
    es: { expired: 'Confirmación caducada: no se envió ningún cambio a didUP. Pide una nueva propuesta y confírmala en una hora.', blocked: 'Cambio no enviado a didUP: una operación anterior sigue en curso o necesita verificación sobre los mismos datos. Compruébala antes de volver a intentarlo.', closed: 'La confirmación no se completó. Este cambio no se envió a didUP. Pide una nueva propuesta.' },
};
const recoveryWords = {
    move_observed: ['The original reminder is gone and the matching reminder is on the requested date. Its ID changed. The older proposal cannot establish who moved it.', 'Il promemoria originale non compare più e quello corrispondente è nella data richiesta, con un nuovo identificativo. La vecchia proposta non permette di stabilire chi lo abbia spostato.', 'Le rappel initial a disparu et un rappel correspondant figure à la date demandée sous un nouvel identifiant. L’auteur du déplacement est inconnu.', 'Der ursprüngliche Termin fehlt und ein passender Termin steht am gewünschten Datum unter einer neuen Kennung. Wer ihn verschoben hat, ist unbekannt.', 'El recordatorio original ya no figura y hay uno coincidente en la fecha solicitada con otro identificador. Se desconoce quién lo movió.'],
    homework_truncated: ['didUP shows only the first 500 characters of the proposed homework. Review a shorter replacement.', 'In didUP risultano solo i primi 500 caratteri dei compiti proposti. Puoi confermare una nuova proposta più breve.', 'didUP affiche seulement les 500 premiers caractères des devoirs proposés. Vérifiez une proposition plus courte.', 'didUP zeigt nur die ersten 500 Zeichen der vorgeschlagenen Hausaufgabe. Prüfen Sie einen kürzeren Vorschlag.', 'didUP muestra solo los primeros 500 caracteres de los deberes propuestos. Revisa una propuesta más breve.'],
    different_lesson_text: ['The lesson now contains different text. Review the current text before making a new proposal.', 'La lezione contiene un testo diverso da quello proposto. Rileggilo prima di preparare una modifica.', 'Le cours contient maintenant un autre texte. Relisez-le avant de proposer une modification.', 'Die Stunde enthält inzwischen einen anderen Text. Prüfen Sie ihn vor einem neuen Vorschlag.', 'La clase contiene ahora otro texto. Revísalo antes de proponer un cambio.'],
    provider_rejected: ['didUP denied authorization. Check the school connection and your permissions.', 'didUP ha rifiutato la modifica per mancanza di autorizzazione. Controlla il collegamento alla scuola e i tuoi permessi.', 'didUP a refusé la modification. Vérifiez la connexion à l’école et vos droits.', 'didUP hat die Änderung abgelehnt. Prüfen Sie die Schulverbindung und Ihre Berechtigungen.', 'didUP rechazó la autorización. Comprueba la conexión al centro y tus permisos.'],
    teacher_reviewed: ['You confirmed that you checked didUP. The operation is closed in Wollie.', 'Hai confermato di aver controllato didUP. La verifica è chiusa in Wollie.', 'Vous avez confirmé avoir vérifié didUP. La vérification est close dans Wollie.', 'Sie haben didUP geprüft. Der Vorgang ist in Wollie abgeschlossen.', 'Has confirmado que revisaste didUP. La comprobación está cerrada en Wollie.'],
    review: ['I have checked this record in didUP. Close the pending check in Wollie only. This allows new proposals.', 'Ho controllato questa voce in didUP. Chiudi la verifica in Wollie e consenti nuove proposte. Il registro resta invariato.', 'J’ai vérifié cette entrée dans didUP. Clore la vérification dans Wollie pour permettre de nouvelles propositions. Le registre reste inchangé.', 'Ich habe diesen Eintrag in didUP geprüft. Prüfung in Wollie abschließen und neue Vorschläge zulassen. Das Register bleibt unverändert.', 'He revisado esta entrada en didUP. Cierra la comprobación en Wollie para permitir nuevas propuestas. El registro queda intacto.'],
};
export function publicChange(saved, lang = 'en') {
    const p = saved.result.grade_review ? reviewedPlan(saved.plan, saved.result.grade_review) : saved.plan;
    const a = p.input, w = words[lang] ?? words.en;
    const x = (key) => classroomText(lang, key);
    const f = failureWords[lang] ?? failureWords.en;
    const reason = typeof saved.result.reason === 'string' ? saved.result.reason : null;
    const failure = reason === 'expired' ? f.expired : reason === 'blocked' ? f.blocked : reason === 'confirmation_closed' ? f.closed : w.failed;
    const index = Math.max(0, ['en', 'it', 'fr', 'de', 'es'].indexOf(lang));
    const recovery = reason && Object.hasOwn(recoveryWords, reason) ? recoveryWords[reason][index] : undefined;
    const message = recovery ?? (saved.state === 'prepared' ? w.pending : saved.state === 'executing' || saved.state === 'sent' ? w.working : saved.state === 'failed' ? failure : w[saved.state]);
    const outcome = { reason, blocking_operation_id: saved.result.blocking_operation_id ?? null,
        ...(saved.state === 'unknown' ? { review_instruction: recoveryWords.review[index] } : {}) };
    if (signatureKinds.has(a.kind)) {
        const wording = {
            sign_lesson:['Sign lesson','Firma la lezione','Signer le cours','Stunde unterschreiben','Firmar clase'],
            unsign_lesson:['Remove only my signature','Togli solo la mia firma','Retirer ma signature','Meine Unterschrift entfernen','Quitar solo mi firma'],
            add_signed_lesson:['Add and sign in person','Aggiungi e firma in presenza','Ajouter et signer en présentiel','Präsenzstunde hinzufügen und unterschreiben','Añadir y firmar clase presencial'],
            switch_lesson:['Change signature','Cambio di firma','Changer la signature','Unterschrift ändern','Cambiar firma'],
        };
        const steps = a.kind === 'switch_lesson' ? [
            '1. '+wording.add_signed_lesson[index]+' · '+p.expected.to,
            '2. '+wording.unsign_lesson[index]+' · '+p.expected.from,
            ['Step 2 requires a verified new signature. Both may remain signed.',
             'Il secondo passaggio richiede la verifica della nuova firma. Se si interrompe, possono restare entrambe le firme.',
             'Après vérification de la nouvelle signature. Les deux signatures peuvent rester.',
             'Erst nach Prüfung der neuen Unterschrift. Beide können bestehen bleiben.',
             'Solo tras verificar la firma nueva. Pueden quedar las dos firmas.'][index]
        ] : [p.expected.to ?? p.expected.from];
        const summary = [wording[a.kind][index],p.school.schoolName+' · '+p.school.schoolCode,
            p.classLabel+' · '+a.date+' · '+w.period+' '+a.period,...steps].join('\n');
        const both = reason === 'both_signed' || reason === 'removal_unverified';
        return {operation_id:p.id,school:p.school,class_label:p.classLabel,kind:a.kind,state:saved.state,
            summary, message:both ? ['Both signatures were observed. Check didUP before any further changes.',
                'Ho rilevato entrambe le firme. Controlla in didUP prima di chiedere altre modifiche.',
                'Les deux signatures ont été observées. Vérifiez didUP.',
                'Beide Unterschriften wurden gesehen. Bitte didUP prüfen.',
                'Se han observado ambas firmas. Revisa didUP.'][index] : message,
            ...outcome,ok:saved.state === 'applied',expires_at:p.expiresAt};
    }
    if (a.kind === 'record_grades') {
        const rows = p.before.rows.map(r => ({ name: r.name, grade: r.code }));
        const heading = [p.school.schoolName, p.classLabel, p.before.subject, a.date, w.period + ' ' + p.before.period].join(' · ');
        const title = ['Review grades in Wollie', 'Rivedi i voti in Wollie', 'Vérifier les notes dans Wollie', 'Noten in Wollie prüfen', 'Revisar las notas en Wollie'][index];
        const missing = saved.result.missing;
        const partial = Array.isArray(missing) ? ['Unverified grades', 'Voti da verificare', 'Notes à vérifier', 'Zu prüfende Noten', 'Notas por comprobar'][index] + ' — ' + missing.length + '. ' : '';
        return { operation_id: p.id, school: p.school, class_label: p.classLabel, kind: a.kind, state: saved.state,
            summary: title + ' · ' + rows.length + '\n' + heading, message: partial + message, ...outcome, ok: saved.state === 'applied', expires_at: p.expiresAt,
            grade_preview: { operation_id: p.id, heading, rows, available: p.before.available, description: a.description,
                visible_to_families: a.visible_to_families, counts_for_average: a.counts_for_average, assessment_type: a.assessment_type } };
    }
    if (a.kind === 'create_reception') {
        return { operation_id: p.id, school: p.school, class_label: null, kind: a.kind, state: saved.state, summary: receptionSummary(saved, a, lang),
            message, ...outcome, ok: saved.state === 'applied', expires_at: p.expiresAt };
    }
    const lesson = a.kind === 'lesson_topic' || a.kind === 'lesson_homework';
    const privateTopic = a.kind === 'lesson_topic' && a.scope === 'teacher';
    const privateTitle = { it: 'Salva attività privata del docente', en: 'Save private teacher activity', fr: 'Enregistrer l’activité privée du professeur', de: 'Private Lehrkraftaktivität speichern', es: 'Guardar actividad privada del docente' };
    const kind = { create_event: w.create, update_event: w.update, delete_event: w.delete,
        create_entry: x('entry'), lesson_homework: x(a.scope === 'teacher' ? 'privateHomework' : 'homework'),
        lesson_topic: privateTopic ? privateTitle[lang] ?? privateTitle.en : w.topic }[a.kind];
    const old = lesson ? p.before : p.before.event;
    const describe = (r) => {
        if (!r)
            return '—';
        if (a.kind === 'lesson_topic' && a.private_description !== undefined) {
            return `${x('classActivity')}:\n${r.desArgomento ?? '—'}\n\n${x('teacherActivity')}:\n${r.desArgomentoProf ?? '—'}`;
        }
        if (lesson)
            return String(r[lessonField(a)] ?? '—') + (a.kind === 'lesson_homework' && a.scope !== 'teacher' ? `\n${x('due')}: ${r[dueField(a)] ?? '—'}` : '');
        return `${r.datGiorno} · ${r.oraInizio}–${r.oraFine}\n${r.desAnnotazioni}\n${w.family}: ${r.flgVisibileFamiglia === 'S' ? w.yes : w.no}`;
    };
    const student = p.before.student;
    const entryDescription = a.kind === 'create_entry' ? `\n${student?.cognome} ${student?.nome} · ${w.period} ${p.before.lesson.numOra} · ${a.time}\n${p.before.reason.desDescrizione}\n${x('justification')}: ${a.needs_justification ? w.yes : w.no}\n${x('presentPeriod')}: ${w.yes}` : '';
    const summary = `${kind}\n${p.school.schoolName} · ${p.school.schoolYear}/${p.school.schoolYear + 1} · ${p.classLabel}\n${a.date}`
        + (lesson ? ` · ${w.period} ${p.before.numOra}` : '')
        + (a.kind === 'create_entry' ? entryDescription : `\n\n${w.before}:\n${describe(old)}\n\n${w.after}:\n${describe(p.expected)}`);
    return { operation_id: p.id, school: p.school, class_label: p.classLabel, kind: a.kind, state: saved.state,
        summary, message, ...outcome, ok: saved.state === 'applied', expires_at: p.expiresAt };
}
