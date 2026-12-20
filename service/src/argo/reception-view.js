import { receptionFormWords, receptionWords } from './reception-copy.js';
export function receptionFields(lang) {
    const w = receptionFormWords(lang);
    return [
        { id: 'date', kind: 'date', required: true, label: w.date },
        { id: 'until', kind: 'date', label: w.until },
        { id: 'start_time', kind: 'time', required: true, label: w.start },
        { id: 'end_time', kind: 'time', required: true, label: w.end },
        {
            id: 'mode',
            kind: 'select',
            required: true,
            label: w.mode,
            options: [
                ['slots', w.individual],
                ['capacity', w.shared],
            ],
        },
        { id: 'quantity', kind: 'number', required: true, label: w.quantity, min_value: 1, max_value: 9999 },
        {
            id: 'opens_days_before',
            kind: 'number',
            required: true,
            label: w.opens,
            min_value: 0,
            max_value: 365,
        },
        {
            id: 'closes_days_before',
            kind: 'number',
            required: true,
            label: w.closes,
            min_value: 0,
            max_value: 365,
        },
        { id: 'booking_time', kind: 'time', required: true, label: w.bookingTime },
        { id: 'location', kind: 'text', label: receptionWords(lang).location, max_len: 250 },
    ];
}
export function receptionForm(lang) {
    const defaults = {
        mode: 'slots',
        opens_days_before: 5,
        closes_days_before: 1,
        booking_time: '00:00',
    };
    return receptionFields(lang).map(({ id, kind, label, required, options }) => ({
        id,
        kind,
        label,
        required,
        ...(options ? { options: options.map(([value, label]) => ({ value, label })) } : {}),
        ...(Object.hasOwn(defaults, id) ? { value: defaults[id] } : {}),
    }));
}
