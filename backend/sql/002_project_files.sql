CREATE TABLE IF NOT EXISTS project_files (
    id UUID PRIMARY KEY,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('official', 'attachment')),
    object_key TEXT NOT NULL UNIQUE,
    filename VARCHAR(255) NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS project_files_official_idx
    ON project_files (project_id) WHERE kind = 'official';
CREATE INDEX IF NOT EXISTS project_files_by_project_idx
    ON project_files (project_id, created_at DESC, id);

CREATE TABLE IF NOT EXISTS pdf_object_cleanup (
    object_key TEXT PRIMARY KEY,
    retry_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pdf_object_cleanup_retry_idx ON pdf_object_cleanup (retry_at);

CREATE OR REPLACE FUNCTION queue_pdf_object_cleanup() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO pdf_object_cleanup (object_key) VALUES (OLD.object_key)
    ON CONFLICT (object_key) DO NOTHING;
    RETURN OLD;
END;
$$;

CREATE OR REPLACE TRIGGER project_file_deleted
    AFTER DELETE ON project_files
    FOR EACH ROW EXECUTE FUNCTION queue_pdf_object_cleanup();
