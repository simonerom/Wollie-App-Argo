import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { ArgoError, context, day, object } from './types.js';
export const MAX_ARCHIVE_BYTES = 32_000_000;
export const MAX_CAPTURES = 10_000;
const MAX_CAPTURE_BYTES = 4_000_000;
const KINDS = new Set(['classes', 'events', 'timetable', 'lesson_history', 'journal', 'students', 'attendance', 'noticeboard', 'notice_detail']);
const NEW_KINDS = new Set(['students', 'attendance', 'noticeboard', 'notice_detail']);
const SECRETS = new Set(['authorization', 'accesstoken', 'refreshtoken', 'idtoken', 'password',
    'secret', 'secretref', 'codeverifier', 'cookie', 'setcookie', 'xauthtoken', 'uid']);
function checkedJson(v, depth = 0) {
    if (depth > 16)
        throw new ArgoError('integrity', 'Argo copy is too deeply nested.');
    if (v === null || typeof v === 'boolean' || typeof v === 'string')
        return v;
    if (typeof v === 'number' && Number.isFinite(v))
        return v;
    if (Array.isArray(v)) {
        if (v.length > 20_000)
            throw new ArgoError('integrity', 'Argo copy has too many rows.');
        return v.map(x => checkedJson(x, depth + 1));
    }
    if (!object(v) || Object.getPrototypeOf(v) !== Object.prototype) {
        throw new ArgoError('integrity', 'Argo copy contains unsupported data.');
    }
    const out = {};
    for (const k of Object.keys(v).sort()) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype'
            || SECRETS.has(k.toLowerCase().replace(/[-_\s]/g, ''))) {
            throw new ArgoError('integrity', 'Credentials or unsafe fields cannot enter an Argo copy.');
        }
        out[k] = checkedJson(v[k], depth + 1);
    }
    return out;
}
export function canonical(v) { return JSON.stringify(checkedJson(v)); }
export function digest(v) { return bytesToHex(sha256(utf8ToBytes(canonical(v)))); }
function exact(v, keys) {
    if (Object.keys(v).sort().join(',') !== keys.sort().join(',')) {
        throw new ArgoError('integrity', 'Unexpected Argo copy fields.');
    }
}
function instant(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)
        || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString() !== v) {
        throw new ArgoError('integrity', 'Invalid Argo copy timestamp.');
    }
    return v;
}
function scope(kind, v) {
    if (!object(v))
        throw new ArgoError('integrity', 'Invalid Argo copy coverage.');
    const keys = { classes: ['date'], timetable: [],
        events: ['classPk', 'anchor'], lesson_history: ['classPk', 'from', 'to'], journal: ['classPk', 'date'], students: ['classPk', 'date'], attendance: ['classPk', 'date', 'period'], noticeboard: [], notice_detail: ['messageId'] };
    exact(v, keys[kind]);
    if (kind === 'attendance' && (!Number.isInteger(v.period) || Number(v.period) < 1 || Number(v.period) > 24))
        throw new ArgoError('integrity', 'Invalid attendance period.');
    if (kind === 'notice_detail' && (typeof v.messageId !== 'string' || !v.messageId || v.messageId.length > 2048))
        throw new ArgoError('integrity', 'Invalid message identifier.');
    for (const key of ['date', 'anchor', 'from', 'to'])
        if (key in v)
            day(v[key]);
    if ('classPk' in v && (typeof v.classPk !== 'string' || !v.classPk || v.classPk.length > 200)) {
        throw new ArgoError('integrity', 'Invalid class in Argo copy coverage.');
    }
    if ('from' in v && String(v.from) > String(v.to))
        throw new ArgoError('integrity', 'Invalid Argo copy date range.');
    return checkedJson(v);
}
export function capture(input) {
    if (!KINDS.has(input.kind))
        throw new ArgoError('integrity', 'This Argo data cannot be archived.');
    const body = { version: NEW_KINDS.has(input.kind) ? 2 : 1, coverage: 'requested_response', school: context(input.school),
        kind: input.kind, scope: scope(input.kind, input.scope), capturedAt: instant(input.capturedAt), data: checkedJson(input.data) };
    const encoded = canonical(body);
    if (utf8ToBytes(encoded).length > MAX_CAPTURE_BYTES)
        throw new ArgoError('integrity', 'Argo copy exceeds the allowed size.');
    return { body: JSON.parse(encoded), digest: digest(body) };
}
export function verifyCapture(v) {
    if (!object(v) || !object(v.body))
        throw new ArgoError('integrity', 'Invalid Argo copy.');
    exact(v, ['body', 'digest']);
    exact(v.body, ['version', 'coverage', 'school', 'kind', 'scope', 'capturedAt', 'data']);
    if ((v.body.version !== 1 && v.body.version !== 2) || v.body.coverage !== 'requested_response' || !object(v.body.school)) {
        throw new ArgoError('integrity', 'Unsupported Argo copy version.');
    }
    exact(v.body.school, ['connectionId', 'schoolCode', 'schoolName', 'schoolYear']);
    const result = capture(v.body);
    if (v.body.version !== result.body.version || v.digest !== result.digest)
        throw new ArgoError('integrity', 'Argo copy integrity check failed.');
    return result;
}
export function exportArchive(copies, createdAt) {
    if (copies.length > MAX_CAPTURES)
        throw new ArgoError('integrity', 'Export this Argo archive in smaller parts.');
    if (new Set(copies.map(c => c.digest)).size !== copies.length)
        throw new ArgoError('integrity', 'Duplicate copies in Argo archive.');
    const body = { format: 'wollie-argo-archive', version: copies.some(c => c.body.version === 2) ? 2 : 1,
        createdAt: instant(createdAt), recovery: 'local_only', coverage: 'captured_data_only',
        captures: copies.map(verifyCapture) };
    const encoded = canonical({ ...body, digest: digest(body) });
    if (utf8ToBytes(encoded).length > MAX_ARCHIVE_BYTES)
        throw new ArgoError('integrity', 'Export this Argo archive in smaller parts.');
    return encoded;
}
export function importArchive(encoded) {
    if (typeof encoded !== 'string' || encoded.length > MAX_ARCHIVE_BYTES
        || utf8ToBytes(encoded).length > MAX_ARCHIVE_BYTES)
        throw new ArgoError('integrity', 'Argo archive exceeds the allowed size.');
    let v;
    try {
        v = JSON.parse(encoded);
    }
    catch {
        throw new ArgoError('integrity', 'Argo archive is not valid JSON.');
    }
    if (!object(v) || v.format !== 'wollie-argo-archive' || (v.version !== 1 && v.version !== 2) || v.recovery !== 'local_only'
        || v.coverage !== 'captured_data_only' || !Array.isArray(v.captures) || v.captures.length > MAX_CAPTURES) {
        throw new ArgoError('integrity', 'Unsupported Argo archive format.');
    }
    exact(v, ['format', 'version', 'createdAt', 'recovery', 'coverage', 'captures', 'digest']);
    const { digest: expected, ...body } = v;
    if (expected !== digest(body))
        throw new ArgoError('integrity', 'Argo archive integrity check failed.');
    instant(v.createdAt);
    const captures = v.captures.map(verifyCapture);
    if (new Set(captures.map(c => c.digest)).size !== captures.length)
        throw new ArgoError('integrity', 'Duplicate copies in Argo archive.');
    if (v.version === 1 && captures.some(c => c.body.version !== 1))
        throw new ArgoError('integrity', 'New copies require archive version 2.');
    return { ...v, captures };
}
