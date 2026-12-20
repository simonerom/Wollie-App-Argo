export const CHANGES_SCHEMA = `
CREATE TABLE IF NOT EXISTS argo_change (
 id TEXT PRIMARY KEY, owner_id INTEGER NOT NULL, connection_id TEXT NOT NULL,
 plan_json TEXT NOT NULL, digest TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'prepared'
 CHECK(state IN ('prepared','executing','sent','applied','conflict','failed','unknown','cancelled')),
 updated_at TEXT NOT NULL, result_json TEXT NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX IF NOT EXISTS argo_change_active ON argo_change(owner_id,connection_id)
 WHERE state IN ('executing','sent');
DROP INDEX IF EXISTS argo_change_inflight;
CREATE TABLE IF NOT EXISTS argo_change_log (
 seq INTEGER PRIMARY KEY, change_id TEXT NOT NULL, owner_id INTEGER NOT NULL,
 state TEXT NOT NULL, at TEXT NOT NULL, result_json TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS argo_change_identity BEFORE UPDATE ON argo_change
 WHEN NEW.id<>OLD.id OR NEW.owner_id<>OLD.owner_id OR NEW.connection_id<>OLD.connection_id
 OR NEW.plan_json<>OLD.plan_json OR NEW.digest<>OLD.digest
 BEGIN SELECT RAISE(ABORT,'Argo change preimages are immutable'); END;
CREATE TRIGGER IF NOT EXISTS argo_change_insert AFTER INSERT ON argo_change
 BEGIN INSERT INTO argo_change_log(change_id,owner_id,state,at,result_json)
 VALUES(NEW.id,NEW.owner_id,NEW.state,NEW.updated_at,NEW.result_json); END;
CREATE TRIGGER IF NOT EXISTS argo_change_transition AFTER UPDATE ON argo_change
 BEGIN INSERT INTO argo_change_log(change_id,owner_id,state,at,result_json)
 VALUES(NEW.id,NEW.owner_id,NEW.state,NEW.updated_at,NEW.result_json); END;
CREATE TRIGGER IF NOT EXISTS argo_change_no_delete BEFORE DELETE ON argo_change
 BEGIN SELECT RAISE(ABORT,'Argo change copies must be retained'); END;
CREATE TRIGGER IF NOT EXISTS argo_change_log_no_update BEFORE UPDATE ON argo_change_log
 BEGIN SELECT RAISE(ABORT,'Argo change log is append only'); END;
CREATE TRIGGER IF NOT EXISTS argo_change_log_no_delete BEFORE DELETE ON argo_change_log
 BEGIN SELECT RAISE(ABORT,'Argo change log must be retained'); END;
`;
