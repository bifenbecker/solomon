-- Tie delivery to the login that opted in. Older devices have no session reference.
ALTER TABLE push_subscriptions ADD COLUMN session_id text REFERENCES "session"(id) ON DELETE CASCADE;
UPDATE push_subscriptions p SET session_id=(
  SELECT s.id FROM "session" s
  WHERE s."userId"=p.user_id AND s.device_id=p.device_id AND s."expiresAt">now()
  ORDER BY s."createdAt" DESC, s.id LIMIT 1
);
DELETE FROM push_subscriptions WHERE session_id IS NULL;
ALTER TABLE push_subscriptions ALTER COLUMN session_id SET NOT NULL;
CREATE INDEX push_by_session ON push_subscriptions(session_id);

-- Only the signed-in inbox uses these labels. Web Push stays generic.
ALTER TABLE notifications ADD COLUMN detail text;
CREATE OR REPLACE FUNCTION device_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.revoked_at IS NOT DISTINCT FROM OLD.revoked_at THEN
    RETURN NEW;
  END IF;
  INSERT INTO notifications(user_id,kind,href,urgent,detail)
  VALUES (NEW.user_id,'devices','/devices',true,
    CASE WHEN NEW.revoked_at IS NULL THEN 'deviceAdded' ELSE 'deviceRemoved' END);
  PERFORM pg_notify('solomon',json_build_object('user',NEW.user_id,'topic','devices')::text);
  RETURN NEW;
END
$$;

-- A closed task remains in history, but no longer counts as unread or triggers a push.
-- Older requests lack a per-applicant dedupe key; resolve those once the queue is empty.
CREATE FUNCTION resolve_request_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE notifications SET detail='requestClosed',read_at=coalesce(read_at,now()),
    href='/cases/'||case_id,dedupe=NULL
  WHERE case_id=OLD.case_id AND kind IN ('request','devices') AND detail IS DISTINCT FROM 'requestClosed'
    AND (dedupe='request:'||OLD.case_id||':'||OLD.user_id
      OR (dedupe IS NULL AND NOT EXISTS (
        SELECT FROM case_requests WHERE case_id=OLD.case_id AND status='pending'
      )));
  RETURN NULL;
END
$$;
CREATE TRIGGER resolve_request_notice AFTER DELETE OR UPDATE OF status ON case_requests
  FOR EACH ROW WHEN (OLD.status='pending') EXECUTE FUNCTION resolve_request_notice();

CREATE FUNCTION resolve_registry_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR NOT NEW.ambiguous THEN
    UPDATE notifications SET detail='registryClosed',read_at=coalesce(read_at,now()),
      href='/cases/'||case_id,dedupe=NULL
    WHERE case_id=OLD.case_id AND kind='registry_ambiguous' AND detail IS NULL;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER resolve_registry_notice AFTER DELETE OR UPDATE OF ambiguous ON registry_tracking
  FOR EACH ROW WHEN (OLD.ambiguous) EXECUTE FUNCTION resolve_registry_notice();

UPDATE notifications n SET detail='requestClosed',read_at=coalesce(read_at,now()),href='/cases/'||case_id
WHERE case_id IS NOT NULL AND kind IN ('request','devices')
  AND NOT EXISTS (SELECT FROM case_requests r WHERE r.case_id=n.case_id AND r.status='pending');
UPDATE notifications n SET detail='registryClosed',read_at=coalesce(read_at,now()),
  href='/cases/'||case_id,dedupe=NULL
WHERE kind='registry_ambiguous'
  AND NOT EXISTS (SELECT FROM registry_tracking t WHERE t.case_id=n.case_id AND t.ambiguous);
