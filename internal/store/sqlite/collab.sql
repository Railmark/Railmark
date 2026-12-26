CREATE TABLE IF NOT EXISTS collab_sessions (
    id TEXT PRIMARY KEY,
    requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
    lease_token TEXT,
    lease_owner TEXT,
    expires_at INTEGER
);
CREATE TABLE IF NOT EXISTS collab_milestones (
    seq INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES collab_sessions(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    type TEXT NOT NULL,
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS collab_milestone_session ON collab_milestones(session_id,seq);
