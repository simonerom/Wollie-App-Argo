import {digest} from './src/argo/archive.js';
import {ArgoError} from './src/argo/types.js';
import {createArgoReader} from './src/argo/client.js';
import {createArgoWriter} from './src/argo/writer.js';

// The operator binds a server-authenticated owner and transport. No credentials enter page data.
export function createConnectionHost(db, ownerId, access, readTransport, writeTransport) {
    return {
        async signatureBinding(id) {
            const row = await db.getFirstAsync(
                "SELECT identity_key,updated_at FROM argo_connection WHERE owner_id=? AND id=? AND state='connected'",
                [ownerId,id]);
            if (!row?.identity_key || !row.updated_at) throw new ArgoError('auth','Reconnect this school.');
            return digest([ownerId,id,row.identity_key,row.updated_at]);
        },
        async connections() {
            const rows = await db.getAllAsync(
                "SELECT id,school_code,school_name,school_year,state FROM argo_connection WHERE owner_id=? AND state<>'disconnected' ORDER BY school_name,id",
                [ownerId]);
            return rows.map(row => ({connectionId: row.id, schoolCode: row.school_code,
                schoolName: row.school_name, schoolYear: row.school_year, state: row.state}));
        },
        reader: school => createArgoReader({school, transport: readTransport,
            access: force => access(school.connectionId, force)}),
        writer: school => createArgoWriter({school, readTransport, writeTransport,
            access: force => access(school.connectionId, force)}),
        async authenticationFailed(connectionId) {
            await db.runAsync("UPDATE argo_connection SET state='reconnect' WHERE id=? AND owner_id=? AND state='connected'",
                [connectionId, ownerId]);
        },
    };
}
