import { CHANGES_SCHEMA } from './changes-schema.js';
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS argo_connection (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL,
  school_code TEXT NOT NULL,
  school_name TEXT NOT NULL,
  school_year INTEGER NOT NULL,
  identity_key TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'connected',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(owner_id,school_code,identity_key)
);
CREATE TABLE IF NOT EXISTS argo_capture (
  owner_id INTEGER NOT NULL,
  digest TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  school_code TEXT NOT NULL,
  school_year INTEGER NOT NULL,
  kind TEXT NOT NULL,
  scope_json TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  body_json TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('argo_api', 'import')),
  PRIMARY KEY (owner_id, digest, origin)
);
CREATE TABLE IF NOT EXISTS argo_school_schedule (
  owner_id INTEGER NOT NULL,
  connection_id TEXT NOT NULL,
  school_code TEXT NOT NULL,
  school_year INTEGER NOT NULL,
  schedule_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(owner_id,connection_id,school_code,school_year)
);
CREATE INDEX IF NOT EXISTS argo_capture_lookup
  ON argo_capture(owner_id, connection_id, school_code, school_year, kind, scope_json, captured_at);
CREATE TRIGGER IF NOT EXISTS argo_capture_no_update
  BEFORE UPDATE ON argo_capture BEGIN SELECT RAISE(ABORT, 'Argo copies are immutable'); END;
CREATE TRIGGER IF NOT EXISTS argo_capture_no_delete
  BEFORE DELETE ON argo_capture BEGIN SELECT RAISE(ABORT, 'Argo copies require explicit archival maintenance'); END;
CREATE TRIGGER IF NOT EXISTS argo_capture_no_replace
  BEFORE INSERT ON argo_capture
  WHEN EXISTS (SELECT 1 FROM argo_capture WHERE owner_id=NEW.owner_id AND digest=NEW.digest
    AND origin=NEW.origin AND (body_json<>NEW.body_json OR connection_id<>NEW.connection_id
      OR school_code<>NEW.school_code OR school_year<>NEW.school_year OR kind<>NEW.kind
      OR scope_json<>NEW.scope_json OR captured_at<>NEW.captured_at))
  BEGIN SELECT RAISE(ABORT, 'Argo copies are immutable'); END;
` + CHANGES_SCHEMA;
export const OWNED_TABLES = ['argo_connection', 'argo_capture', 'argo_school_schedule', 'argo_change', 'argo_change_log'];
