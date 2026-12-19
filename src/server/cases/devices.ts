export const trustedDevice = `d.approved_at IS NOT NULL AND d.revoked_at IS NULL
  AND (d.last_seen_at >= now()-interval '45 days' OR d.id=(
    SELECT id FROM devices WHERE user_id=d.user_id AND approved_at IS NOT NULL AND revoked_at IS NULL
    ORDER BY last_seen_at DESC,id LIMIT 1
  ))`
