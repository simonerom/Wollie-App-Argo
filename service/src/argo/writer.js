import { ArgoError, context, object, text } from './types.js';
import { MAX_RESPONSE_BYTES, readRequest } from './client.js';
import { writeRequest } from './write-protocol.js';
export function createArgoWriter(deps) {
    const school = context(deps.school);
    async function login(force) {
        const token = text(await deps.access(force), 65_536);
        const headers = { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}`,
            'cod-prodotto': 'WSX', 'argo-client-version': '4.54.2', 'argo-smart-version': '2.5.1', 'x-toolkit': 'classic', 'x-build': '(build:20251209)' };
        const got = await deps.readTransport.request({ ...readRequest('login', {}), method: 'POST', headers,
            redirects: 'forbid', maxBytes: MAX_RESPONSE_BYTES, timeoutMs: 25_000 });
        if (got.status === 401 && !force)
            return login(true);
        let profile;
        try {
            profile = JSON.parse(got.body);
        }
        catch { }
        if (got.status !== 200 || !object(profile) || profile.success !== true || 'error' in profile)
            throw new ArgoError('auth', 'Argo access could not be verified before the change.');
        if (String(profile.codcli) !== school.schoolCode || Number(profile.annoScolastico) !== school.schoolYear)
            throw new ArgoError('wrong_school', 'The school changed before the write.');
        return { ...headers, 'x-auth-token': text(profile.uid, 1000), 'anno-scolastico': String(school.schoolYear) };
    }
    return {
        async write(kind, body, beforeSend) {
            const request = writeRequest(kind, body);
            const headers = await login(false);
            await beforeSend();
            let got;
            try {
                got = await deps.writeTransport.request({ ...request, method: 'POST', headers, redirects: 'forbid', maxBytes: MAX_RESPONSE_BYTES, timeoutMs: 25_000 });
            }
            catch {
                throw new ArgoError('network', 'The outcome must be checked; the change will not be repeated.');
            }
            if (got.status === 401 || got.status === 403) {
                throw new ArgoError('rejected', 'didUP denied authorization for this change.');
            }
            let result;
            try {
                result = JSON.parse(got.body);
            }
            catch { }
            if (got.status !== 200 || !object(result) || result.success !== true || 'error' in result) {
                throw new ArgoError('provider', 'Argo did not confirm the change; its outcome must be checked.');
            }
        },
    };
}
