CREATE TABLE mcp_grants (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  UNIQUE (id, user_id)
);
CREATE INDEX mcp_grants_owner ON mcp_grants(user_id, expires_at);
CREATE INDEX mcp_grants_device ON mcp_grants(device_id);

CREATE TABLE mcp_scope (
  grant_id text NOT NULL,
  case_id text NOT NULL,
  user_id text NOT NULL,
  PRIMARY KEY (grant_id, case_id),
  FOREIGN KEY (grant_id, user_id) REFERENCES mcp_grants(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (case_id, user_id) REFERENCES members(case_id, user_id) ON DELETE CASCADE
);
CREATE INDEX mcp_scope_member ON mcp_scope(case_id, user_id);

CREATE TABLE mcp_proposals (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  grant_id text NOT NULL,
  case_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('hearing','deadline')),
  starts_at timestamptz NOT NULL,
  FOREIGN KEY (grant_id, case_id) REFERENCES mcp_scope(grant_id, case_id) ON DELETE CASCADE,
  UNIQUE (grant_id, case_id, kind, starts_at)
);

CREATE VIEW mcp_access AS
  SELECT g.id AS grant_id, g.user_id, g.device_id, g.expires_at, g.token_hash,
    s.case_id, c.number, c.court, c.stage
  FROM mcp_grants g
  JOIN mcp_scope s ON s.grant_id = g.id
  JOIN members m ON m.case_id = s.case_id AND m.user_id = g.user_id
  JOIN cases c ON c.id = s.case_id
  JOIN devices d ON d.id = g.device_id AND d.user_id = g.user_id
  JOIN "user" u ON u.id = g.user_id
  WHERE u.lawyer AND m.role IN ('lead','lawyer')
    AND c.deleted_at IS NULL AND c.archived_at IS NULL
    AND d.approved_at IS NOT NULL AND d.revoked_at IS NULL
    AND g.expires_at > clock_timestamp();

CREATE FUNCTION mcp_invalidate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'devices' THEN
    DELETE FROM mcp_grants WHERE device_id = NEW.id;
  ELSIF TG_TABLE_NAME = 'cases' THEN
    DELETE FROM mcp_scope WHERE case_id = NEW.id;
  ELSIF TG_TABLE_NAME = 'members' THEN
    DELETE FROM mcp_scope WHERE case_id = NEW.case_id AND user_id = NEW.user_id;
  ELSE
    DELETE FROM mcp_grants WHERE user_id = NEW.id;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER mcp_drop_device AFTER UPDATE OF approved_at, revoked_at ON devices
  FOR EACH ROW WHEN (NEW.approved_at IS NULL OR NEW.revoked_at IS NOT NULL)
  EXECUTE FUNCTION mcp_invalidate();
CREATE TRIGGER mcp_drop_case AFTER UPDATE OF archived_at, deleted_at ON cases
  FOR EACH ROW WHEN (NEW.archived_at IS NOT NULL OR NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION mcp_invalidate();
CREATE TRIGGER mcp_drop_member AFTER UPDATE OF role ON members
  FOR EACH ROW WHEN (NEW.role = 'client') EXECUTE FUNCTION mcp_invalidate();
CREATE TRIGGER mcp_drop_lawyer AFTER UPDATE OF lawyer ON "user"
  FOR EACH ROW WHEN (NOT NEW.lawyer) EXECUTE FUNCTION mcp_invalidate();

CREATE FUNCTION mcp_signal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  recipient text;
BEGIN
  IF TG_TABLE_NAME = 'mcp_scope' THEN
    recipient := COALESCE(NEW.user_id, OLD.user_id);
  ELSIF TG_OP = 'INSERT' THEN
    SELECT user_id INTO recipient FROM mcp_grants WHERE id = NEW.grant_id;
    INSERT INTO notifications(user_id, case_id, kind, href, dedupe)
      VALUES (recipient, NEW.case_id, 'mcp', '/mcp', 'mcp:' || NEW.id);
  ELSE
    DELETE FROM notifications WHERE dedupe = 'mcp:' || OLD.id RETURNING user_id INTO recipient;
  END IF;
  IF recipient IS NOT NULL THEN
    PERFORM pg_notify('solomon',json_build_object('user',recipient,'topic','mcp')::text);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER mcp_scope_changed AFTER INSERT OR DELETE ON mcp_scope
  FOR EACH ROW EXECUTE FUNCTION mcp_signal();
CREATE TRIGGER mcp_proposal_changed AFTER INSERT OR DELETE ON mcp_proposals
  FOR EACH ROW EXECUTE FUNCTION mcp_signal();
