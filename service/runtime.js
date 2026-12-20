import { createChangesStore } from './src/argo/changes-store.js';
import { createArgoChanges } from './src/argo/changes.js';
import { SCHEMA as ARGO_SCHEMA } from './src/argo/schema.js';
import { createArgoStore } from './src/argo/store.js';
import { createArgoService } from './src/argo/service.js';
import { argoGuide, argoTools } from './src/argo/tools.js';
import { argoSurface, createArgoModule } from './src/argo/views.js';
import { proposeSchedule, scheduleSummary, scheduleWords } from './src/argo/schedule-chat.js';
import { canonical } from './src/argo/archive.js';
import { context } from './src/argo/types.js';
import { publicChange } from './src/argo/change-copy.js';
import { validSchedule } from './src/argo/workspace.js';
export function createRuntime({ nowIso, randomHex, managed, connected, boxArgoHost, householdClock, never, once }) {
    function argoFor(db, uid, opts = {}) {
        const store = createArgoStore({ db, ownerId: uid, now: nowIso, schemaManaged: false });
        const host = boxArgoHost(db, uid, opts.dbPath);
        const service = createArgoService({ store, host, now: nowIso });
        const changesStore = createChangesStore({ db, ownerId: uid, now: nowIso, schemaManaged: false });
        const changes = createArgoChanges({ store: changesStore, host, now: nowIso, newId: () => randomHex() });
        return { store, service, changesStore, changes };
    }
    const ARGO = {
        name: 'argo', capability: 'read_argo', schema: ARGO_SCHEMA, forwarded: true,
        surface: lang => {
            const surface = argoSurface(lang);
            if (managed())
                surface.actions = surface.actions.filter(a => a.requires !== 'write_argo');
            return surface;
        },
        claudeMd: () => argoGuide, limbs: () => argoTools(never, { prefix: '' }),
        async pages(db, who, opts) {
            const { store, service } = argoFor(db, who.uid, opts);
            const clock = await householdClock(db, who.uid);
            return createArgoModule({ store, service, lang: () => who.lang, today: clock.today, canWrite: !managed() && who.caps.has('write_argo'),
                stamp: iso => `${clock.dayOf(iso)} ${clock.timeOf(iso)}` });
        },
        tools: (db, uid, _caps, opts) => argoTools(once(async () => argoFor(db, uid, opts).service), { prefix: '' }),
    };
    return {
        permitsCloud(path, body) {
            return connected('argo') && /^\/modules\/argo\/(surface|view|act|limb|archive|schedule)$/.test(path)
                && !Object.hasOwn(body, 'schedule') && body.action !== 'prepare_reception';
        },
        module: ARGO, routes: {
            '/modules/argo/archive': async ({ db, opts, body, who, HttpError, obj }) => {
                const w = who(body);
                if (!w.caps.has('read_argo'))
                    throw new HttpError(403, 'needs read_argo');
                return { archive: await argoFor(db, w.uid, opts).store.export() };
            },
            '/modules/argo/changes': async ({ db, opts, body, who, HttpError, obj }) => {
                const w = who(body);
                if (!w.caps.has('read_argo') || !w.caps.has('write_argo'))
                    throw new HttpError(403, 'needs read_argo and write_argo');
                const { changes, changesStore } = argoFor(db, w.uid, opts);
                if (body.action === 'export')
                    return { archive: await changesStore.export() };
                if (body.action === 'prepare')
                    return publicChange(await changes.prepare(body.input), w.lang);
                const id = typeof body.operation_id === 'string' ? body.operation_id : '';
                if (body.action === 'execute')
                    return publicChange(await changes.execute(id, typeof body.confirmation_token === 'string' ? body.confirmation_token : ''), w.lang);
                if (body.action === 'cancel')
                    return publicChange(await changes.cancel(id), w.lang);
                if (body.action === 'status')
                    return publicChange(await changes.status(id), w.lang);
                if (body.action === 'acknowledge')
                    return publicChange(await changes.acknowledge(id, typeof body.confirmation_token === 'string' ? body.confirmation_token : ''), w.lang);
                throw new HttpError(422, 'Unknown Argo change operation');
            },
            '/modules/argo/schedule-change': async ({ db, opts, body, who, HttpError, obj }) => {
                const w = who(body);
                if (!w.caps.has('read_argo'))
                    throw new HttpError(403, 'needs read_argo');
                const { store, service } = argoFor(db, w.uid, opts);
                if (body.action === 'prepare') {
                    const input = obj(body.input);
                    const { school, schedule } = await service.schedule(String(input.connection_id ?? ''));
                    const payload = proposeSchedule(input, w.uid, school, schedule, new Date().toISOString());
                    return { payload, summary: scheduleSummary(payload, w.lang) };
                }
                if (body.action !== 'execute' || typeof body.confirmation_token !== 'string')
                    throw new HttpError(422, 'Invalid school schedule action');
                const row = await db.getFirstAsync("SELECT payload FROM pending_confirmation WHERE token=? AND owner_id=? AND tool='argo' AND action_kind='school_schedule' AND state='resolving' AND resolution='confirm'", [body.confirmation_token, w.uid]);
                if (!row)
                    throw new HttpError(403, 'School bells need an explicit confirmation.');
                const p = JSON.parse(row.payload);
                if (p.owner_id !== w.uid || !p.school || !validSchedule(p.after) || !p.after.bells.length
                    || (p.before !== null && !validSchedule(p.before)) || !Number.isFinite(Date.parse(p.expires_at)))
                    throw new HttpError(422, 'Invalid saved school schedule proposal');
                const words = scheduleWords(w.lang);
                if (Date.now() >= Date.parse(p.expires_at))
                    return { ok: false, state: 'expired', message: words.expired };
                const { school, schedule } = await service.schedule(p.school.connectionId);
                if (canonical(context(school)) !== canonical(context(p.school)))
                    throw new HttpError(409, 'School connection changed.');
                if (canonical(schedule) === canonical(p.after))
                    return { ok: true, state: 'applied', message: words.applied };
                if (canonical(schedule) !== canonical(p.before) || !await store.compareSchedule(school, p.before, p.after)) {
                    return { ok: false, state: 'conflict', message: words.conflict };
                }
                const verified = canonical(await store.schedule(school)) === canonical(p.after);
                return { ok: verified, state: verified ? 'applied' : 'conflict', message: verified ? words.applied : words.conflict };
            },
            '/modules/argo/schedule': async ({ db, opts, body, who, HttpError, obj }) => {
                const w = who(body);
                if (!w.caps.has('read_argo'))
                    throw new HttpError(403, 'needs read_argo');
                const { store, service } = argoFor(db, w.uid, opts);
                const school = (await service.connections()).find(s => s.connectionId === body.connection_id && s.state !== 'disconnected');
                if (!school)
                    throw new HttpError(404, 'School connection unavailable');
                if (Object.hasOwn(body, 'schedule')) {
                    const schedule = body.schedule;
                    if (!schedule || !Array.isArray(schedule.bells) || !Array.isArray(schedule.closed) || !validSchedule(schedule)) {
                        throw new HttpError(422, 'Invalid school bell schedule');
                    }
                    await store.setSchedule(school, schedule);
                }
                return { schedule: await store.schedule(school) };
            },
        } };
}
