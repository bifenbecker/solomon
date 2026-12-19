CREATE TABLE device_recovery (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  public_key text NOT NULL,
  backup text NOT NULL,
  reset_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE devices (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  label text NOT NULL,
  public_key text NOT NULL,
  fingerprint text NOT NULL UNIQUE,
  signing_key text NOT NULL,
  signing_fingerprint text NOT NULL UNIQUE,
  token_hash text UNIQUE,
  unlock_secret text,
  key_slot integer NOT NULL DEFAULT 0,
  approved_at timestamptz,
  revoked_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  CHECK (revoked_at IS NOT NULL OR (token_hash IS NOT NULL AND unlock_secret IS NOT NULL))
);

CREATE INDEX devices_user ON devices(user_id, last_seen_at DESC);

CREATE TABLE device_keys (
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  slot integer NOT NULL,
  public_key text NOT NULL,
  fingerprint text NOT NULL UNIQUE,
  backup text NOT NULL,
  PRIMARY KEY(device_id,slot)
);

CREATE TABLE device_enrollment (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  session_id text NOT NULL UNIQUE REFERENCES "session"(id) ON DELETE CASCADE,
  label text NOT NULL,
  public_key text NOT NULL,
  fingerprint text NOT NULL,
  signing_key text NOT NULL,
  signing_fingerprint text NOT NULL,
  unlock_secret text NOT NULL,
  approved_by text REFERENCES devices(id) ON DELETE CASCADE,
  approved_fingerprint text,
  transfer text,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);

CREATE INDEX device_enrollment_expiry ON device_enrollment(expires_at);

CREATE FUNCTION device_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.revoked_at IS NOT DISTINCT FROM OLD.revoked_at THEN
    RETURN NEW;
  END IF;
  INSERT INTO notifications(user_id,kind,href,urgent) VALUES (NEW.user_id,'devices','/devices',true);
  PERFORM pg_notify('solomon',json_build_object('user',NEW.user_id,'topic','devices')::text);
  RETURN NEW;
END
$$;

CREATE TRIGGER device_changes AFTER INSERT OR UPDATE OF revoked_at ON devices
FOR EACH ROW EXECUTE FUNCTION device_changed();
