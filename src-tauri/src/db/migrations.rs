use rusqlite_migration::{Migrations, M};

/// Schema migrations. Never edit a shipped migration; append a new one.
pub fn migrations() -> Migrations<'static> {
    Migrations::new(vec![
        M::up(V1),
        M::up(V2),
        M::up(V3),
        M::up(V4),
        M::up(V5),
        M::up(V6),
        M::up(V7),
    ])
}

const V1: &str = r#"
CREATE TABLE items (
    id           INTEGER PRIMARY KEY,
    citekey      TEXT NOT NULL UNIQUE,
    item_type    TEXT NOT NULL DEFAULT 'article',
    title        TEXT NOT NULL DEFAULT '',
    authors      TEXT NOT NULL DEFAULT '[]',   -- JSON [{given, family}]
    year         INTEGER,
    venue        TEXT NOT NULL DEFAULT '',
    volume       TEXT NOT NULL DEFAULT '',
    issue        TEXT NOT NULL DEFAULT '',
    pages        TEXT NOT NULL DEFAULT '',
    publisher    TEXT NOT NULL DEFAULT '',
    doi          TEXT,
    arxiv_id     TEXT,
    url          TEXT NOT NULL DEFAULT '',
    abstract     TEXT NOT NULL DEFAULT '',
    extra        TEXT NOT NULL DEFAULT '{}',   -- JSON of unmapped BibTeX fields
    pdf_path     TEXT,                         -- relative to library root
    read_status  TEXT NOT NULL DEFAULT 'unread', -- unread | reading | read
    rating       INTEGER NOT NULL DEFAULT 0,
    fulltext     TEXT NOT NULL DEFAULT '',
    added_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    modified_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE UNIQUE INDEX items_doi   ON items(lower(doi)) WHERE doi IS NOT NULL;
CREATE UNIQUE INDEX items_arxiv ON items(arxiv_id)   WHERE arxiv_id IS NOT NULL;

CREATE TABLE tags (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT NOT NULL DEFAULT ''
);
CREATE TABLE item_tags (
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    tag_id  INTEGER NOT NULL REFERENCES tags(id)  ON DELETE CASCADE,
    PRIMARY KEY (item_id, tag_id)
);

CREATE TABLE collections (
    id        INTEGER PRIMARY KEY,
    name      TEXT NOT NULL,
    parent_id INTEGER REFERENCES collections(id) ON DELETE CASCADE
);
CREATE TABLE collection_items (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    item_id       INTEGER NOT NULL REFERENCES items(id)       ON DELETE CASCADE,
    PRIMARY KEY (collection_id, item_id)
);

CREATE TABLE annotations (
    id         INTEGER PRIMARY KEY,
    item_id    INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    page       INTEGER NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'highlight',  -- highlight | note | area
    color      TEXT NOT NULL DEFAULT 'yellow',
    rects      TEXT NOT NULL DEFAULT '[]',          -- JSON, PDF user-space coords
    quote      TEXT NOT NULL DEFAULT '',
    comment    TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX annotations_item ON annotations(item_id, page);

CREATE TABLE projects (
    id          INTEGER PRIMARY KEY,
    slug        TEXT NOT NULL UNIQUE,
    title       TEXT NOT NULL,
    venue       TEXT NOT NULL DEFAULT '',
    stage       TEXT NOT NULL DEFAULT 'idea',
    deadline    TEXT,
    main_file   TEXT NOT NULL DEFAULT 'main.tex',
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE notes (
    id          INTEGER PRIMARY KEY,
    item_id     INTEGER REFERENCES items(id)    ON DELETE CASCADE,
    project_id  INTEGER REFERENCES projects(id) ON DELETE CASCADE,
    body        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    modified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE project_items (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    item_id    INTEGER NOT NULL REFERENCES items(id)    ON DELETE CASCADE,
    PRIMARY KEY (project_id, item_id)
);
CREATE TABLE stage_history (
    id         INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    stage      TEXT NOT NULL,
    at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    note       TEXT NOT NULL DEFAULT ''
);
CREATE TABLE review_rounds (
    id          INTEGER PRIMARY KEY,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    round_no    INTEGER NOT NULL,
    received_at TEXT,
    due_at      TEXT,
    decision    TEXT NOT NULL DEFAULT ''
);
CREATE TABLE review_comments (
    id          INTEGER PRIMARY KEY,
    round_id    INTEGER NOT NULL REFERENCES review_rounds(id) ON DELETE CASCADE,
    position    INTEGER NOT NULL DEFAULT 0,
    reviewer    TEXT NOT NULL DEFAULT '',
    text        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'open',  -- open | addressed | rebutted
    response    TEXT NOT NULL DEFAULT '',
    linked_file TEXT,
    linked_line INTEGER
);

-- Full-text search across item metadata, PDF text, annotations and notes.
CREATE VIRTUAL TABLE search_fts USING fts5(
    kind UNINDEXED, ref_id UNINDEXED, item_id UNINDEXED,
    title, body,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER items_ai AFTER INSERT ON items BEGIN
    INSERT INTO search_fts(kind, ref_id, item_id, title, body)
    VALUES ('item', new.id, new.id, new.title,
            new.authors || ' ' || new.venue || ' ' || new.abstract || ' ' || new.citekey || ' ' || new.fulltext);
END;
CREATE TRIGGER items_au AFTER UPDATE ON items BEGIN
    DELETE FROM search_fts WHERE kind = 'item' AND ref_id = old.id;
    INSERT INTO search_fts(kind, ref_id, item_id, title, body)
    VALUES ('item', new.id, new.id, new.title,
            new.authors || ' ' || new.venue || ' ' || new.abstract || ' ' || new.citekey || ' ' || new.fulltext);
END;
CREATE TRIGGER items_ad AFTER DELETE ON items BEGIN
    DELETE FROM search_fts WHERE item_id = old.id;
END;

CREATE TRIGGER ann_ai AFTER INSERT ON annotations BEGIN
    INSERT INTO search_fts(kind, ref_id, item_id, title, body)
    VALUES ('annotation', new.id, new.item_id, '', new.quote || ' ' || new.comment);
END;
CREATE TRIGGER ann_au AFTER UPDATE ON annotations BEGIN
    DELETE FROM search_fts WHERE kind = 'annotation' AND ref_id = old.id;
    INSERT INTO search_fts(kind, ref_id, item_id, title, body)
    VALUES ('annotation', new.id, new.item_id, '', new.quote || ' ' || new.comment);
END;
CREATE TRIGGER ann_ad AFTER DELETE ON annotations BEGIN
    DELETE FROM search_fts WHERE kind = 'annotation' AND ref_id = old.id;
END;

CREATE TRIGGER notes_ai AFTER INSERT ON notes WHEN new.item_id IS NOT NULL BEGIN
    INSERT INTO search_fts(kind, ref_id, item_id, title, body)
    VALUES ('note', new.id, new.item_id, '', new.body);
END;
CREATE TRIGGER notes_au AFTER UPDATE ON notes BEGIN
    DELETE FROM search_fts WHERE kind = 'note' AND ref_id = old.id;
    INSERT INTO search_fts(kind, ref_id, item_id, title, body)
    SELECT 'note', new.id, new.item_id, '', new.body WHERE new.item_id IS NOT NULL;
END;
CREATE TRIGGER notes_ad AFTER DELETE ON notes BEGIN
    DELETE FROM search_fts WHERE kind = 'note' AND ref_id = old.id;
END;
"#;

/// M4: remember the reading position of each item's PDF.
const V2: &str = r#"
ALTER TABLE items ADD COLUMN last_page INTEGER NOT NULL DEFAULT 1;
"#;

/// Only re-index an item when a searchable column changes, so saving the reading
/// position or status/rating doesn't rewrite the full-text row.
const V3: &str = r#"
DROP TRIGGER items_au;
CREATE TRIGGER items_au AFTER UPDATE OF title, authors, venue, abstract, citekey, fulltext ON items BEGIN
    DELETE FROM search_fts WHERE kind = 'item' AND ref_id = old.id;
    INSERT INTO search_fts(kind, ref_id, item_id, title, body)
    VALUES ('item', new.id, new.id, new.title,
            new.authors || ' ' || new.venue || ' ' || new.abstract || ' ' || new.citekey || ' ' || new.fulltext);
END;
"#;

/// M9 (v0.1.6): paper-project relation metadata, cached offline AI detector scores,
/// and Project Tracker Research Hub tables (brainstorm, discussions, tasks/checklists).
const V4: &str = r#"
ALTER TABLE project_items ADD COLUMN role TEXT NOT NULL DEFAULT 'related';
ALTER TABLE project_items ADD COLUMN note TEXT NOT NULL DEFAULT '';
ALTER TABLE project_items ADD COLUMN added_at TEXT NOT NULL DEFAULT '';

ALTER TABLE items ADD COLUMN ai_score INTEGER;
ALTER TABLE items ADD COLUMN ai_scanned_at TEXT;

ALTER TABLE projects ADD COLUMN ai_score INTEGER;
ALTER TABLE projects ADD COLUMN ai_scanned_at TEXT;

CREATE TABLE project_brainstorm (
    id          INTEGER PRIMARY KEY,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    section     TEXT NOT NULL DEFAULT 'rq',      -- rq | hypothesis | contribution | gap | experiment | risk
    title       TEXT NOT NULL DEFAULT '',
    body        TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'idea',    -- idea | active | validated | dropped
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    modified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX project_brainstorm_proj ON project_brainstorm(project_id, section, position);

CREATE TABLE project_discussions (
    id          INTEGER PRIMARY KEY,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    author      TEXT NOT NULL DEFAULT 'Me',
    kind        TEXT NOT NULL DEFAULT 'note',    -- meeting | advisor | decision | question | note
    body        TEXT NOT NULL DEFAULT '',
    resolved    INTEGER NOT NULL DEFAULT 0,
    linked_file TEXT,
    linked_line INTEGER,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    modified_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX project_discussions_proj ON project_discussions(project_id, created_at);

CREATE TABLE project_tasks (
    id          INTEGER PRIMARY KEY,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL DEFAULT 'todo',    -- todo | checklist
    category    TEXT NOT NULL DEFAULT '',
    title       TEXT NOT NULL DEFAULT '',
    done        INTEGER NOT NULL DEFAULT 0,
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX project_tasks_proj ON project_tasks(project_id, kind, position);
"#;

/// Phase 1 GitHub collaboration metadata per project (append-only).
const V5: &str = r#"
ALTER TABLE projects ADD COLUMN github_owner TEXT;
ALTER TABLE projects ADD COLUMN github_repo TEXT;
ALTER TABLE projects ADD COLUMN github_branch TEXT NOT NULL DEFAULT 'main';
ALTER TABLE projects ADD COLUMN github_last_sha TEXT;
ALTER TABLE projects ADD COLUMN github_last_synced_at TEXT;
ALTER TABLE projects ADD COLUMN github_private INTEGER NOT NULL DEFAULT 1;
"#;

/// Performance index for item -> collection lookups (eliminates full table scan per item).
const V6: &str = r#"
CREATE INDEX IF NOT EXISTS collection_items_item ON collection_items(item_id);
CREATE INDEX IF NOT EXISTS item_tags_item ON item_tags(item_id);
"#;

/// M10 Paper Intelligence (Phases 2 & 3): per-document grounded index, FTS5 retrieval,
/// figure cache, and independent per-document chat history.
const V7: &str = r#"
CREATE TABLE pi_documents (
    id              INTEGER PRIMARY KEY,
    kind            TEXT NOT NULL,            -- 'paper' | 'project'
    ref_id          INTEGER NOT NULL,
    content_hash    TEXT NOT NULL DEFAULT '',
    embed_model_id  TEXT NOT NULL DEFAULT '',
    index_version   INTEGER NOT NULL DEFAULT 1,
    status          TEXT NOT NULL DEFAULT 'ready',
    unit_count      INTEGER NOT NULL DEFAULT 0,
    indexed_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
    UNIQUE(kind, ref_id)
);

CREATE TABLE pi_document_files (
    document_id     INTEGER NOT NULL REFERENCES pi_documents(id) ON DELETE CASCADE,
    file            TEXT NOT NULL,
    file_hash       TEXT NOT NULL,
    PRIMARY KEY (document_id, file)
);

CREATE TABLE pi_units (
    id              INTEGER PRIMARY KEY,
    document_id     INTEGER NOT NULL REFERENCES pi_documents(id) ON DELETE CASCADE,
    ord             INTEGER NOT NULL,
    section         TEXT NOT NULL DEFAULT '',
    file            TEXT,                     -- NULL for PDFs, project-relative path for LaTeX
    page            INTEGER,                  -- 1-based PDF page
    start_line      INTEGER,                  -- 1-based start line in .tex file
    end_line        INTEGER,                  -- 1-based end line in .tex file
    text            TEXT NOT NULL,
    text_hash       TEXT NOT NULL,
    rects_json      TEXT NOT NULL DEFAULT '[]',
    embedding       BLOB
);
CREATE INDEX pi_units_doc_ord ON pi_units(document_id, ord);
CREATE INDEX pi_units_doc_file ON pi_units(document_id, file);

CREATE VIRTUAL TABLE pi_units_fts USING fts5(
    text,
    section,
    document_id UNINDEXED,
    unit_id UNINDEXED,
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE pi_figures (
    id              INTEGER PRIMARY KEY,
    document_id     INTEGER NOT NULL REFERENCES pi_documents(id) ON DELETE CASCADE,
    page            INTEGER NOT NULL,
    rect_json       TEXT NOT NULL DEFAULT '{}',
    caption         TEXT NOT NULL DEFAULT '',
    crop_path       TEXT,
    analysis_json   TEXT,
    analyzed_at     TEXT
);
CREATE INDEX pi_figures_doc ON pi_figures(document_id, page);

CREATE TABLE pi_chat_messages (
    id              INTEGER PRIMARY KEY,
    kind            TEXT NOT NULL,            -- 'paper' | 'project'
    ref_id          INTEGER NOT NULL,
    role            TEXT NOT NULL,            -- 'user' | 'assistant'
    content         TEXT NOT NULL,
    answer_json     TEXT,
    created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX pi_chat_scope ON pi_chat_messages(kind, ref_id, id);
"#;
