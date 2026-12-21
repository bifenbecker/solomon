ALTER TABLE mcp_grants ALTER COLUMN expires_at DROP NOT NULL;

CREATE VIEW mcp_active_grants AS
  SELECT g.id, g.user_id, g.device_id, g.expires_at, g.token_hash
  FROM mcp_grants g
  JOIN devices d ON d.id = g.device_id AND d.user_id = g.user_id
  JOIN "user" u ON u.id = g.user_id
  WHERE u.lawyer AND d.approved_at IS NOT NULL AND d.revoked_at IS NULL
    AND (g.expires_at IS NULL OR g.expires_at > clock_timestamp());

CREATE OR REPLACE VIEW mcp_access AS
  SELECT g.id AS grant_id, g.user_id, g.device_id, g.expires_at, g.token_hash,
    m.case_id, c.number, c.court, c.stage, c.proceeding, m.role
  FROM mcp_active_grants g
  JOIN members m ON m.user_id = g.user_id
  JOIN cases c ON c.id = m.case_id
  WHERE m.role IN ('lead','lawyer') AND c.deleted_at IS NULL AND c.archived_at IS NULL
    AND (g.expires_at IS NULL OR EXISTS (
      SELECT 1 FROM mcp_scope s WHERE s.grant_id = g.id AND s.case_id = m.case_id
    ));

CREATE TRIGGER mcp_grant_changed AFTER INSERT OR DELETE ON mcp_grants
  FOR EACH ROW EXECUTE FUNCTION signal_change('mcp');
