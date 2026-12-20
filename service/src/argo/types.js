export const MAX_RECORD_ID_LENGTH = 2048;
export const recordId = (v) => text(v, MAX_RECORD_ID_LENGTH);
export class ArgoError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.code = code;
        this.name = 'ArgoError';
    }
}
export function object(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}
export function text(v, max = 500) {
    if (typeof v !== 'string' || !v.trim() || v.length > max || /[\r\n\u0000]/.test(v)) {
        throw new ArgoError('invalid_input', 'Invalid Argo identifier or label.');
    }
    return v;
}
export function day(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)
        || !Number.isFinite(Date.parse(v)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
        throw new ArgoError('invalid_input', 'Use a valid YYYY-MM-DD date.');
    }
    return v;
}
export function year(v) {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 2000 || v > 2200) {
        throw new ArgoError('invalid_input', 'Invalid school year.');
    }
    return v;
}
export function context(v) {
    return Object.freeze({ connectionId: text(v.connectionId, 120), schoolCode: text(v.schoolCode, 100),
        schoolName: text(v.schoolName, 300), schoolYear: year(v.schoolYear) });
}
export function select(row, keys) {
    const out = {};
    for (const key of keys) {
        const v = row[key];
        if (v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
            || (typeof v === 'string' && v.length <= 100_000))
            out[key] = v;
        else if (v !== undefined)
            throw new ArgoError('invalid_response', 'Unexpected Argo field type.');
    }
    return out;
}
