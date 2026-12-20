ALTER TABLE "session" ADD COLUMN device_id text REFERENCES devices(id) ON DELETE CASCADE
  DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX session_by_device ON "session"(device_id) WHERE device_id IS NOT NULL;

CREATE FUNCTION revoke_device_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "session" WHERE device_id=NEW.id;
  RETURN NEW;
END
$$;

CREATE TRIGGER revoke_device_sessions AFTER UPDATE OF revoked_at, approved_at ON devices
  FOR EACH ROW WHEN (NEW.revoked_at IS NOT NULL OR NEW.approved_at IS NULL)
  EXECUTE FUNCTION revoke_device_sessions();
