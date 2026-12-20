import { canonical, exportArchive, importArchive, verifyCapture } from './archive.js';
import { SCHEMA } from './schema.js';
import { ArgoError, context } from './types.js';
import { validSchedule } from './workspace.js';
export function createArgoStore(deps) {
    if (!Number.isSafeInteger(deps.ownerId) || deps.ownerId <= 0)
        throw new ArgoError('invalid_input', 'An Argo archive needs its owner.');
    const { db, ownerId } = deps;
    let ready = null;
    const init = () => ready ??= deps.schemaManaged === false ? Promise.resolve() : db.execAsync(SCHEMA);
    function decode(row) {
        try {
            return { ...verifyCapture({ digest: row.digest, body: JSON.parse(row.body_json) }), origin: row.origin };
        }
        catch {
            throw new ArgoError('integrity', 'A saved Argo copy failed its integrity check. It was retained.');
        }
    }
    async function append(value, origin) {
        const c = verifyCapture(value);
        await init();
        await db.runAsync('INSERT INTO argo_capture(owner_id,digest,connection_id,school_code,school_year,kind,scope_json,captured_at,body_json,origin) '
            + 'VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,digest,origin) DO NOTHING', [ownerId, c.digest, c.body.school.connectionId, c.body.school.schoolCode, c.body.school.schoolYear,
            c.body.kind, canonical(c.body.scope), c.body.capturedAt, canonical(c.body), origin]);
    }
    async function latest(school, kind, scope) {
        await init();
        const s = context(school);
        const row = await db.getFirstAsync("SELECT digest,body_json,origin FROM argo_capture WHERE owner_id=? AND connection_id=? AND school_code=? AND school_year=? AND kind=? AND scope_json=? AND origin='argo_api' ORDER BY captured_at DESC,digest DESC LIMIT 1", [ownerId, s.connectionId, s.schoolCode, s.schoolYear, kind, canonical(scope)]);
        return row ? decode(row) : null;
    }
    return {
        init,
        async latestClassTeachers(school, classPk, date) {
            await init();
            const s = context(school);
            const row = await db.getFirstAsync("SELECT digest,body_json,origin FROM argo_capture WHERE owner_id=? "
                + "AND connection_id=? AND school_code=? AND school_year=? AND kind='classes' AND scope_json=? AND origin='argo_api' "
                + "AND EXISTS (SELECT 1 FROM json_each(argo_capture.body_json,'$.data') AS c "
                + "WHERE json_extract(c.value,'$.pk')=? AND json_type(c.value,'$.teachers')='array') "
                + 'ORDER BY captured_at DESC,digest DESC LIMIT 1', [ownerId, s.connectionId, s.schoolCode, s.schoolYear, canonical({ date }), classPk]);
            return row ? decode(row) : null;
        },
        async schedule(school) {
            await init();
            const s = context(school);
            const row = await db.getFirstAsync('SELECT schedule_json FROM argo_school_schedule '
                + 'WHERE owner_id=? AND connection_id=? AND school_code=? AND school_year=?', [ownerId, s.connectionId, s.schoolCode, s.schoolYear]);
            if (!row)
                return null;
            try {
                const parsed = JSON.parse(row.schedule_json);
                if (validSchedule(parsed))
                    return parsed;
            }
            catch { }
            throw new ArgoError('integrity', 'Invalid saved school bell schedule.');
        },
        async setSchedule(school, schedule) {
            if (!validSchedule(schedule))
                throw new ArgoError('invalid_input', 'Invalid school bell schedule.');
            await init();
            const s = context(school);
            const connection = await db.getFirstAsync('SELECT id FROM argo_connection WHERE owner_id=? '
                + "AND id=? AND school_code=? AND school_year=? AND state<>'disconnected'", [ownerId, s.connectionId, s.schoolCode, s.schoolYear]);
            if (!connection)
                throw new ArgoError('not_found', 'School connection unavailable.');
            await db.runAsync('INSERT INTO argo_school_schedule(owner_id,connection_id,school_code,school_year,schedule_json,updated_at) '
                + 'VALUES (?,?,?,?,?,?) ON CONFLICT(owner_id,connection_id,school_code,school_year) '
                + 'DO UPDATE SET schedule_json=excluded.schedule_json,updated_at=excluded.updated_at', [ownerId, s.connectionId, s.schoolCode, s.schoolYear, canonical(schedule), deps.now()]);
        },
        async compareSchedule(school, before, after) {
            if (!validSchedule(after) || (before !== null && !validSchedule(before)))
                throw new ArgoError('invalid_input', 'Invalid school bell schedule.');
            await init();
            const s = context(school);
            const connected = "EXISTS (SELECT 1 FROM argo_connection WHERE owner_id=? AND id=? AND school_code=? AND school_year=? AND state<>'disconnected')";
            const identity = [ownerId, s.connectionId, s.schoolCode, s.schoolYear];
            const result = before === null
                ? await db.runAsync('INSERT INTO argo_school_schedule(owner_id,connection_id,school_code,school_year,schedule_json,updated_at) '
                    + `SELECT ?,?,?,?,?,? WHERE ${connected} ON CONFLICT(owner_id,connection_id,school_code,school_year) DO NOTHING`, [...identity, canonical(after), deps.now(), ...identity])
                : await db.runAsync('UPDATE argo_school_schedule SET schedule_json=?,updated_at=? '
                    + `WHERE owner_id=? AND connection_id=? AND school_code=? AND school_year=? AND schedule_json=? AND ${connected}`, [canonical(after), deps.now(), ...identity, canonical(before), ...identity]);
            return result.changes === 1;
        },
        async save(value) {
            const c = verifyCapture(value);
            const prior = await latest(c.body.school, c.body.kind, c.body.scope);
            if (prior && canonical(prior.body.school) === canonical(c.body.school)
                && canonical(prior.body.data) === canonical(c.body.data)) {
                return { digest: prior.digest, body: prior.body };
            }
            await append(c, 'argo_api');
            return c;
        },
        async copies(school) {
            await init();
            const s = school ? context(school) : null;
            const where = s ? ' AND connection_id=? AND school_code=? AND school_year=?' : '';
            const args = s ? [ownerId, s.connectionId, s.schoolCode, s.schoolYear] : [ownerId];
            const found = await db.getAllAsync('SELECT digest,body_json,origin FROM argo_capture WHERE owner_id=?' + where + ' ORDER BY captured_at,digest', args);
            return found.map(decode);
        },
        latest,
        async export(school) {
            const found = await this.copies(school);
            const unique = new Map(found.map(({ origin: _origin, ...c }) => [c.digest, c]));
            return exportArchive([...unique.values()], deps.now());
        },
        async restore(encoded) {
            const archive = importArchive(encoded);
            await init();
            for (const c of archive.captures)
                await append(c, 'import');
            return { copies: archive.captures.length, recovery: 'local_only' };
        },
    };
}
