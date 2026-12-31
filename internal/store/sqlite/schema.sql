CREATE TABLE IF NOT EXISTS versions (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    state TEXT NOT NULL CHECK (state IN ('open', 'released')),
    start_date TEXT NOT NULL DEFAULT '',
    release_date TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    health TEXT NOT NULL DEFAULT 'on_track' CHECK (health IN ('on_track', 'at_risk', 'off_track'))
);

CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    default_group TEXT NOT NULL DEFAULT '' CHECK (default_group IN ('', 'frontend', 'backend')),
    default_base_branch TEXT NOT NULL DEFAULT '',
    branch_prefix TEXT NOT NULL DEFAULT '',
    verify_command TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS directories (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    path TEXT NOT NULL UNIQUE,
    remote TEXT NOT NULL DEFAULT '',
    common_dir TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS directories_project ON directories(project_id);
CREATE INDEX IF NOT EXISTS directories_common ON directories(common_dir);
CREATE INDEX IF NOT EXISTS directories_remote ON directories(remote);

CREATE TABLE IF NOT EXISTS requirements (
    id INTEGER PRIMARY KEY,
    version_id INTEGER REFERENCES versions(id),
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '' CHECK (category IN ('', 'business', 'fix', 'technical', 'experience')),
    direction TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL CHECK (state IN ('backlog', 'todo', 'in_progress', 'in_review', 'testing', 'done', 'canceled')),
    background TEXT NOT NULL DEFAULT '',
    implementation TEXT NOT NULL DEFAULT '',
    scope TEXT NOT NULL DEFAULT '',
    acceptance TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    issue_key TEXT NOT NULL DEFAULT '',
    parent_id INTEGER REFERENCES requirements(id) ON DELETE CASCADE,
    priority TEXT NOT NULL DEFAULT 'none' CHECK (priority IN ('none', 'low', 'medium', 'high', 'urgent')),
    assignee TEXT NOT NULL DEFAULT '',
    labels TEXT NOT NULL DEFAULT '[]',
    sort_order INTEGER NOT NULL DEFAULT 0,
    squad_id INTEGER NOT NULL DEFAULT 0,
    workflow_id INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS requirements_version ON requirements(version_id);
CREATE INDEX IF NOT EXISTS requirements_parent ON requirements(parent_id);
CREATE UNIQUE INDEX IF NOT EXISTS requirements_issue_key ON requirements(issue_key) WHERE issue_key <> '';

CREATE TABLE IF NOT EXISTS deliveries (
    requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
    directory_id INTEGER NOT NULL REFERENCES directories(id),
    group_name TEXT NOT NULL CHECK (group_name IN ('frontend', 'backend')),
    state TEXT NOT NULL CHECK (state IN ('backlog', 'todo', 'in_progress', 'in_review', 'testing', 'done', 'canceled')),
    branch TEXT NOT NULL DEFAULT '',
    base_branch TEXT NOT NULL DEFAULT '',
    push_target TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (requirement_id, directory_id, group_name)
);

CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY,
    requirement_id INTEGER NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('system', 'note', 'bot')),
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS logs_requirement ON logs(requirement_id, id DESC);

CREATE TABLE IF NOT EXISTS preferences (
    key TEXT PRIMARY KEY,
    value INTEGER NOT NULL
);

-- A room receipt has no event payload. Review rows only reference the original
-- business record, so changing read state never advances a chat or workflow.
CREATE TABLE IF NOT EXISTS local_inbox (
    actor_id INTEGER NOT NULL,
    event_id TEXT NOT NULL,
    requirement_id INTEGER REFERENCES requirements(id) ON DELETE CASCADE,
    event TEXT CHECK (event IS NULL OR json_valid(event)),
    read_at TEXT,
    PRIMARY KEY (actor_id, event_id)
);

-- A fresh import gets a fresh registration even if SQLite reuses a directory rowid.
CREATE TABLE IF NOT EXISTS git_registrations(
 directory_id INTEGER PRIMARY KEY REFERENCES directories(id) ON DELETE CASCADE,
 registration TEXT NOT NULL DEFAULT (lower(hex(randomblob(16))))
);
INSERT OR IGNORE INTO git_registrations(directory_id) SELECT id FROM directories;
CREATE TRIGGER IF NOT EXISTS register_checkout AFTER INSERT ON directories
BEGIN INSERT INTO git_registrations(directory_id) VALUES(new.id); END;

CREATE TABLE IF NOT EXISTS workflow_records (
    record_key TEXT PRIMARY KEY,
    requirement_id INTEGER REFERENCES requirements(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    body TEXT NOT NULL CHECK(json_valid(body))
);

CREATE TABLE IF NOT EXISTS workflow_leases (
    record_key TEXT PRIMARY KEY REFERENCES workflow_records(record_key) ON DELETE CASCADE,
    owner TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);
