import { canonical, digest } from './archive.js';
import { ArgoError, text } from './types.js';
import { CHANGES_SCHEMA } from './changes-schema.js';
import { changesOverlap } from './change-scope.js';
export function createChangesStore(deps) {
    const { db, ownerId } = deps;
    if (!Number.isSafeInteger(ownerId) || ownerId <= 0)
        throw new ArgoError('permission', 'An owner is required.');
    let ready;
    const init = () => ready ??= deps.schemaManaged === false ? Promise.resolve() : db.execAsync(CHANGES_SCHEMA);
    function decode(row) {
        const plan = JSON.parse(row.plan_json);
        if (digest(plan) !== row.digest)
            throw new ArgoError('integrity', 'The saved Argo proposal is damaged; no change was sent.');
        return { plan, state: row.state, result: JSON.parse(row.result_json) };
    }
    async function get(id) {
        await init();
        text(id, 120);
        const row = await db.getFirstAsync('SELECT plan_json,digest,state,result_json FROM argo_change WHERE id=? AND owner_id=?', [id, ownerId]);
        if (!row)
            throw new ArgoError('not_found', 'Argo proposal unavailable.');
        return decode(row);
    }
    return {
        init, get,
        async possibleBlockers(connectionId) {
            await init();
            const rows = await db.getAllAsync("SELECT plan_json,digest,state,result_json FROM argo_change WHERE owner_id=? AND connection_id=? AND state IN ('unknown','executing','sent') ORDER BY updated_at", [ownerId, connectionId]);
            return rows.map(decode);
        },
        async save(plan) {
            await init();
            await db.runAsync('INSERT INTO argo_change(id,owner_id,connection_id,plan_json,digest,updated_at) VALUES(?,?,?,?,?,?)', [plan.id, ownerId, plan.school.connectionId, canonical(plan), digest(plan), deps.now()]);
            return get(plan.id);
        },
        async transition(id, from, to, result = {}) {
            const current = await get(id);
            if (current.result.grade_review)
                result = { ...result, grade_review: current.result.grade_review };
            const changed = await db.runAsync(`UPDATE argo_change SET state=?,updated_at=?,result_json=? WHERE id=? AND owner_id=? AND state IN (${from.map(() => '?').join(',')})`, [to, deps.now(), canonical(result), id, ownerId, ...from]);
            return changed.changes === 1;
        },
        async claim(id) {
            const saved = await get(id);
            if (saved.state !== 'prepared')
                return false;
            const uncertain = await db.getAllAsync("SELECT plan_json,digest,state,result_json FROM argo_change WHERE owner_id=? AND connection_id=? AND state='unknown'", [ownerId, saved.plan.school.connectionId]);
            const unrelated = uncertain.map(decode).filter(other => !changesOverlap(saved.plan, other.plan)).map(other => other.plan.id);
            const claimed = await db.getFirstAsync(`
       WITH blocker AS MATERIALIZED (
         SELECT id,state FROM argo_change WHERE owner_id=? AND connection_id=?
         AND (state IN ('executing','sent') OR (state='unknown' AND id NOT IN (SELECT value FROM json_each(?))))
         ORDER BY CASE WHEN state='unknown' THEN 1 ELSE 0 END, id LIMIT 1
       )
       UPDATE argo_change SET state=CASE WHEN EXISTS(SELECT 1 FROM blocker) THEN 'failed' ELSE 'executing' END,
         updated_at=?,result_json=COALESCE((SELECT json_object('reason','blocked','blocking_operation_id',id,'blocking_state',state) FROM blocker),result_json)
       WHERE id=? AND owner_id=? AND state='prepared' RETURNING state`, [ownerId, saved.plan.school.connectionId, JSON.stringify(unrelated), deps.now(), id, ownerId]);
            return claimed?.state === 'executing';
        },
        async confirmationOutcome(id) {
            await get(id);
            const rows = await db.getAllAsync("SELECT state,payload FROM pending_confirmation WHERE owner_id=? AND tool='argo' AND action_kind='register_change' AND state IN ('failed','cancelled')", [ownerId]);
            for (const row of rows) {
                try {
                    const p = JSON.parse(row.payload);
                    if (p.operation_id === id && p.owner_id === ownerId)
                        return row.state;
                }
                catch { }
            }
            return null;
        },
        async executionExpired(id) {
            await init();
            text(id, 120);
            const row = await db.getFirstAsync("SELECT updated_at FROM argo_change WHERE id=? AND owner_id=? AND state IN ('executing','sent')", [id, ownerId]);
            return !!row && Date.parse(deps.now()) > Date.parse(row.updated_at) + 10 * 60_000;
        },
        async confirmation(id, token, kind = 'register_change') {
            const row = await db.getFirstAsync("SELECT payload FROM pending_confirmation WHERE token=? AND owner_id=? AND tool='argo' AND action_kind=? AND state='resolving' AND resolution='confirm'", [text(token, 200), ownerId, kind]);
            if (!row)
                return false;
            try {
                const p = JSON.parse(row.payload);
                return p.operation_id === id && p.owner_id === ownerId;
            }
            catch {
                return false;
            }
        },
        async export() {
            await init();
            const rows = await db.getAllAsync('SELECT plan_json,digest,state,result_json FROM argo_change WHERE owner_id=? ORDER BY id', [ownerId]);
            const changes = rows.map(decode);
            const log = await db.getAllAsync('SELECT seq,change_id,state,at,result_json FROM argo_change_log WHERE owner_id=? ORDER BY seq', [ownerId]);
            const body = { format: 'wollie-argo-changes', version: 1, recovery: 'manual_only', createdAt: deps.now(), changes, log: log.map(row => ({ ...row })) };
            return { ...body, digest: digest(body) };
        },
    };
}
