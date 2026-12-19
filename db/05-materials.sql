CREATE TABLE materials (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  author_id text NOT NULL,
  client_id text,
  kind text NOT NULL CHECK (kind IN ('chat', 'documents', 'notes')),
  cipher text NOT NULL,
  device_ids text[] NOT NULL,
  object_key text UNIQUE,
  shared_cipher text,
  shared_device_ids text[] NOT NULL DEFAULT '{}',
  shared_object_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (kind <> 'notes' OR client_id IS NULL),
  CHECK (kind <> 'documents' OR object_key IS NOT NULL),
  CHECK (kind <> 'notes' OR object_key IS NULL),
  CHECK (shared_cipher IS NULL OR (object_key IS NULL) = (shared_object_key IS NULL))
);

CREATE INDEX materials_stream ON materials (case_id, client_id, seq DESC);

CREATE TABLE material_receipts (
  material_id text NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  PRIMARY KEY (material_id, user_id)
);

CREATE TABLE material_cleanup (
  object_key text PRIMARY KEY,
  due_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION queue_material_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.object_key IS NOT NULL THEN
    INSERT INTO material_cleanup (object_key) VALUES (OLD.object_key) ON CONFLICT DO NOTHING;
  END IF;
  IF OLD.shared_object_key IS NOT NULL AND
      (TG_OP = 'DELETE' OR OLD.shared_object_key IS DISTINCT FROM NEW.shared_object_key) THEN
    INSERT INTO material_cleanup (object_key) VALUES (OLD.shared_object_key) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER materials_cleanup AFTER DELETE OR UPDATE OF shared_object_key ON materials
FOR EACH ROW EXECUTE FUNCTION queue_material_cleanup();

CREATE FUNCTION remove_material_notifications() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM notifications WHERE case_id=OLD.case_id AND user_id=OLD.user_id AND kind='message';
  RETURN NULL;
END
$$;

CREATE TRIGGER materials_member_removed AFTER DELETE ON members
FOR EACH ROW EXECUTE FUNCTION remove_material_notifications();
