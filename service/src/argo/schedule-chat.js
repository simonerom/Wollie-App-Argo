import { canonical } from './archive.js';
import { ArgoError, context, object, text } from './types.js';
import { validSchedule } from './workspace.js';
function invalid(message) { throw new ArgoError('invalid_input', message); }
function minute(v) {
    if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v))
        invalid('Use an explicit HH:MM time.');
    return Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
}
function time(n) {
    if (n < 0 || n >= 1440)
        invalid('A school day cannot cross midnight.');
    return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}
function exact(v, keys) {
    if (Object.keys(v).some(k => !keys.includes(k)))
        invalid('Unexpected school schedule fields.');
}
export function buildBells(input) {
    const ruleFields = ['start_time', 'period_minutes', 'period_count', 'breaks'];
    if (Object.hasOwn(input, 'bells')) {
        if (ruleFields.some(k => Object.hasOwn(input, k)))
            invalid('Choose an explicit bell table or generation rules, not both.');
        if (!Array.isArray(input.bells) || !input.bells.length)
            invalid('Supply at least one lesson period.');
        const bells = input.bells;
        if (!validSchedule({ timezone: 'Europe/Rome', closed: [], bells }))
            invalid('Invalid or overlapping school bells.');
        return bells;
    }
    let cursor = minute(input.start_time);
    const duration = input.period_minutes, count = input.period_count;
    if (!Number.isInteger(duration) || Number(duration) < 1 || Number(duration) > 180
        || !Number.isInteger(count) || Number(count) < 1 || Number(count) > 24)
        invalid('Specify duration in minutes and the number of periods (1–24).');
    const rawBreaks = input.breaks ?? [];
    if (!Array.isArray(rawBreaks) || rawBreaks.length > 24)
        invalid('Invalid school breaks.');
    const breaks = rawBreaks.map(b => {
        if (!object(b))
            invalid('Invalid school break.');
        exact(b, ['start', 'end', 'resume_at']);
        const start = minute(b.start), end = minute(b.end), resume = minute(b.resume_at ?? b.end);
        if (end <= start || resume < end)
            invalid('A break must end after it starts; lessons cannot resume before its end.');
        return { start, end, resume };
    }).sort((a, b) => a.start - b.start);
    if (breaks.some((b, i) => i > 0 && b.start < breaks[i - 1].resume))
        invalid('School breaks overlap.');
    if (breaks.some(b => b.start < cursor && cursor < b.resume))
        invalid('The stated first lesson starts inside a break. Ask for clarification.');
    const bells = [];
    for (let n = 1; n <= Number(count); n++) {
        for (const b of breaks)
            if (b.start === cursor)
                cursor = b.resume;
        const end = cursor + Number(duration);
        if (breaks.some(b => b.start < end && cursor < b.resume)) {
            invalid('A break falls inside a lesson period. Ask whether that period is shortened, split, or moved; do not guess.');
        }
        bells.push({ first: n, last: n, start: time(cursor), end: time(end) });
        cursor = end;
    }
    return bells;
}
export function proposeSchedule(input, ownerId, school, before, now) {
    if (!object(input))
        invalid('Invalid school schedule request.');
    exact(input, ['connection_id', 'bells', 'start_time', 'period_minutes', 'period_count', 'breaks', 'timezone', 'closed']);
    if (text(input.connection_id, 120) !== school.connectionId)
        invalid('The school changed.');
    if (before !== null && !validSchedule(before))
        invalid('Invalid existing school schedule.');
    const after = { bells: buildBells(input).sort((a, b) => a.first - b.first), timezone: input.timezone ?? before?.timezone ?? 'Europe/Rome',
        closed: input.closed ?? before?.closed ?? [] };
    if (!validSchedule(after))
        invalid('Invalid school schedule, timezone or closure dates.');
    if (before && canonical(before) === canonical(after))
        invalid('These school bells are already configured.');
    return JSON.parse(JSON.stringify({ owner_id: ownerId, school: context(school), before, after, created_at: now,
        expires_at: new Date(Date.parse(now) + 15 * 60_000).toISOString() }));
}
const labels = {
    it: { title: 'Imposta le campanelle in Wollie', before: 'Prima', after: 'Dopo', empty: 'Non configurate', local: 'Cambiano le campanelle usate da Wollie. Il registro Argo non viene modificato.', zone: 'Fuso orario', closed: 'Giorni senza lezione', applied: 'Campanelle salvate in Wollie.', conflict: 'Le impostazioni sono cambiate dopo la proposta. Rileggile e prepara una nuova proposta.', expired: 'Proposta scaduta. Prepara una nuova proposta.' },
    en: { title: 'Set school bells in Wollie', before: 'Before', after: 'After', empty: 'Not configured', local: 'Only Wollie’s school bell settings change. The Argo register is unchanged.', zone: 'Timezone', closed: 'No-lesson dates', applied: 'School bells saved in Wollie.', conflict: 'Settings changed after the proposal. Read them again and prepare a new proposal.', expired: 'Proposal expired. Prepare a new proposal.' },
    fr: { title: 'Configurer les sonneries dans Wollie', before: 'Avant', after: 'Après', empty: 'Non configurées', local: 'Seules les sonneries de Wollie changent. Le registre Argo reste inchangé.', zone: 'Fuseau horaire', closed: 'Jours sans cours', applied: 'Sonneries enregistrées dans Wollie.', conflict: 'Les réglages ont changé. Relisez-les et préparez une nouvelle proposition.', expired: 'Proposition expirée. Préparez une nouvelle proposition.' },
    de: { title: 'Schulzeiten in Wollie einstellen', before: 'Vorher', after: 'Nachher', empty: 'Nicht eingestellt', local: 'Nur Wollies Schulzeiten ändern sich. Das Argo-Register bleibt unverändert.', zone: 'Zeitzone', closed: 'Unterrichtsfreie Tage', applied: 'Schulzeiten in Wollie gespeichert.', conflict: 'Einstellungen wurden geändert. Erneut lesen und neuen Vorschlag erstellen.', expired: 'Vorschlag abgelaufen. Neuen Vorschlag erstellen.' },
    es: { title: 'Configurar timbres en Wollie', before: 'Antes', after: 'Después', empty: 'Sin configurar', local: 'Solo cambian los timbres de Wollie. El registro Argo no se modifica.', zone: 'Zona horaria', closed: 'Días sin clase', applied: 'Timbres guardados en Wollie.', conflict: 'Los ajustes cambiaron. Vuelve a leerlos y prepara una nueva propuesta.', expired: 'Propuesta caducada. Prepara una nueva propuesta.' },
};
export function scheduleWords(lang) { return labels[lang] ?? labels.en; }
export function scheduleSummary(p, lang) {
    const w = scheduleWords(lang);
    const render = (s) => s ? s.bells.map(b => `${b.first}${b.last === b.first ? '' : `–${b.last}`} · ${b.start}–${b.end}`).join('\n')
        + `\n${w.zone}: ${s.timezone}\n${w.closed}: ${s.closed.join(', ') || '—'}` : w.empty;
    return `${w.title}\n${p.school.schoolName} · ${p.school.schoolYear}/${p.school.schoolYear + 1}\n${w.local}\n\n${w.before}:\n${render(p.before)}\n\n${w.after}:\n${render(p.after)}`;
}
