CREATE TABLE key_confirmations (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  peer_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  fingerprints text[] NOT NULL,
  peer_fingerprints text[] NOT NULL,
  PRIMARY KEY (user_id, peer_id),
  CHECK (user_id <> peer_id)
);
CREATE INDEX key_confirmations_peer ON key_confirmations(peer_id);

CREATE FUNCTION clear_key_confirmations() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  account text := COALESCE(NEW.user_id, OLD.user_id);
BEGIN
  DELETE FROM key_confirmations WHERE user_id=account OR peer_id=account;
  RETURN NULL;
END
$$;
CREATE TRIGGER device_keys_changed
AFTER INSERT OR DELETE OR UPDATE OF fingerprint, approved_at, revoked_at ON devices
FOR EACH ROW EXECUTE FUNCTION clear_key_confirmations();
