CREATE TABLE case_invites (
  digest text PRIMARY KEY,
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  issuer_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('lawyer','client')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '72 hours',
  consumed_at timestamptz
);
CREATE INDEX case_invites_by_case ON case_invites(case_id, expires_at);

CREATE TABLE case_requests (
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('lawyer','client')),
  status text NOT NULL CHECK (status IN ('pending','rejected','revoked')),
  number text NOT NULL,
  lead_name text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (case_id, user_id)
);
CREATE INDEX case_requests_by_user ON case_requests(user_id, updated_at DESC);

CREATE FUNCTION signal_case_request() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  recipient text;
BEGIN
  FOR recipient IN
    SELECT COALESCE(NEW.user_id, OLD.user_id)
    UNION
    SELECT user_id FROM members WHERE case_id = COALESCE(NEW.case_id, OLD.case_id) AND role = 'lead'
  LOOP
    PERFORM pg_notify('solomon',json_build_object('user',recipient,'topic','cases')::text);
    PERFORM pg_notify('solomon',json_build_object('user',recipient,'topic','members')::text);
  END LOOP;
  RETURN NULL;
END
$$;
CREATE TRIGGER case_request_changed AFTER INSERT OR UPDATE OR DELETE ON case_requests
FOR EACH ROW EXECUTE FUNCTION signal_case_request();
