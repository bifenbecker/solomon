ALTER TABLE materials
  ADD COLUMN object_bytes bigint NOT NULL DEFAULT 0 CHECK (object_bytes >= 0),
  ADD COLUMN shared_bytes bigint NOT NULL DEFAULT 0 CHECK (shared_bytes >= 0);
