import { sendNotification } from "web-push"
import { getConfig, getVapidPrivateKey } from "../config.ts"
import { query } from "../db.ts"
import { describeNotice, type Notice } from "./notice.ts"
import { endpointSchema } from "./subscriptions.ts"

const batchSize = 24
const pushEligible = `n.read_at IS NULL AND n.created_at > now()-interval '24 hours'
  AND (n.starts_at IS NULL OR n.starts_at>now())
  AND NOT EXISTS (SELECT 1 FROM notifications newer WHERE newer.event_id=n.event_id
    AND newer.user_id=n.user_id AND newer.minutes_before<n.minutes_before)`

type Delivery = Notice & {
  notification_id: string
  subscription_id: string
  endpoint: string
  auth: string
  p256dh: string
  locale: "uk" | "ru"
  urgent: boolean
  ttl: number
}

async function deliver(row: Delivery) {
  const config = getConfig()
  const discard = () =>
    query("DELETE FROM push_subscriptions WHERE id=$1 AND endpoint=$2", [
      row.subscription_id,
      row.endpoint,
    ])
  if (!endpointSchema.safeParse(row.endpoint).success) {
    await discard()
    return
  }
  const payload = JSON.stringify({
    title: "Solomon",
    body: describeNotice(row, row.locale).title,
    url: "/notifications",
  })
  try {
    await sendNotification(
      {
        endpoint: row.endpoint,
        keys: { auth: row.auth, p256dh: row.p256dh },
      },
      payload,
      {
        TTL: row.ttl,
        topic: row.notification_id.replaceAll("-", ""),
        urgency: row.urgent ? "high" : "normal",
        timeout: 8000,
        vapidDetails: {
          subject: config.vapidSubject,
          publicKey: config.vapidPublicKey,
          privateKey: getVapidPrivateKey(),
        },
      },
    )
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "statusCode" in error &&
      (error.statusCode === 410 || error.statusCode === 404)
    ) {
      await discard()
    }
    return
  }
  await query(
    `WITH sent AS (DELETE FROM push_delivery WHERE notification_id=$1 AND subscription_id=$2 RETURNING notification_id)
     UPDATE notifications SET pushed_at=now() FROM sent WHERE id=sent.notification_id AND pushed_at IS NULL`,
    [row.notification_id, row.subscription_id],
  )
}

export async function runReminders(): Promise<void> {
  const deadline = performance.now() + 50_000
  await query(
    `WITH upcoming AS (
       SELECT id,kind,case_id,user_id,starts_at,reminders,
         coalesce(scheduled_at,created_at) AS scheduled_at FROM events
       WHERE starts_at > now() AND starts_at <= now() + interval '24 hours' FOR SHARE
     ), due AS (
       SELECT e.*,r.minutes FROM upcoming e
       JOIN LATERAL (
         SELECT min(minutes) AS minutes FROM unnest(e.reminders) minutes
         WHERE e.starts_at - minutes * interval '1 minute' BETWEEN e.scheduled_at - interval '1 minute' AND now()
       ) r ON r.minutes IS NOT NULL
     ), recipients AS (
       SELECT e.id,e.kind,e.starts_at,e.case_id,e.minutes,e.user_id FROM due e
         WHERE e.kind='personal' AND e.case_id IS NULL AND e.user_id IS NOT NULL
       UNION ALL
       SELECT e.id,e.kind,e.starts_at,e.case_id,e.minutes,m.user_id FROM due e
         JOIN cases c ON c.id=e.case_id AND c.deleted_at IS NULL AND c.archived_at IS NULL
         JOIN members m ON m.case_id=e.case_id
         WHERE e.kind='hearing' OR (e.kind='deadline' AND m.role IN ('lead','lawyer'))
     )
     INSERT INTO notifications(user_id,case_id,kind,href,urgent,dedupe,event_id,minutes_before)
     SELECT user_id,case_id,'reminder',
       '/calendar?date='||to_char(starts_at AT TIME ZONE 'Europe/Kyiv','YYYY-MM-DD'),
       minutes<=60, concat_ws(':','reminder',id,extract(epoch FROM starts_at),minutes,user_id),id,minutes
     FROM recipients ON CONFLICT(dedupe) DO NOTHING`,
  )
  await query(
    `DELETE FROM push_delivery p WHERE (p.attempts>=5 AND p.available_at<=now()) OR NOT EXISTS (
       SELECT 1 FROM visible_notifications n WHERE n.id=p.notification_id AND ${pushEligible}
     )`,
  )
  while (performance.now() < deadline) {
    const rows = await claimBatch()
    await Promise.all(rows.map(deliver))
    if (rows.length < batchSize) break
  }
}

function claimBatch() {
  return query<Delivery>(
    `WITH jobs AS (
       SELECT p.notification_id,p.subscription_id,s.endpoint,s.auth,s.p256dh,s.locale,n.urgent,
         n.kind,n.href,n.event_kind AS "eventKind",n.starts_at AS "startsAt",
         (SELECT detail FROM notifications WHERE id=n.id) AS detail,
         floor(extract(epoch FROM least(n.starts_at, n.created_at + interval '24 hours',
           now() + interval '1 hour') - now()))::integer AS ttl
       FROM push_delivery p
       JOIN visible_notifications n ON n.id=p.notification_id
       JOIN push_subscriptions s ON s.id=p.subscription_id AND s.user_id=n.user_id
       JOIN "session" login ON login.id=s.session_id AND login."userId"=s.user_id
         AND login.device_id=s.device_id AND login."expiresAt">now()
       JOIN devices d ON d.id=s.device_id AND d.user_id=s.user_id
       CROSS JOIN (SELECT extract(hour FROM now() AT TIME ZONE 'Europe/Kyiv') AS hr) local_time
       WHERE d.approved_at IS NOT NULL AND d.revoked_at IS NULL AND p.available_at<=now()
         AND p.attempts<5 AND ${pushEligible}
         AND (d.last_seen_at>=now()-interval '45 days' OR d.id=(
           SELECT id FROM devices WHERE user_id=d.user_id AND approved_at IS NOT NULL AND revoked_at IS NULL
           ORDER BY last_seen_at DESC,id LIMIT 1
         ))
         AND (n.urgent OR NOT CASE WHEN $1::integer>$2::integer
           THEN hr>=$1 OR hr<$2 ELSE hr>=$1 AND hr<$2 END)
       ORDER BY n.urgent DESC,n.starts_at,p.available_at LIMIT $3 FOR UPDATE OF p SKIP LOCKED
     )
     UPDATE push_delivery p SET attempts=p.attempts+1,
       available_at=now() + interval '2 minutes' * (2 ^ p.attempts)
     FROM jobs j WHERE p.notification_id=j.notification_id AND p.subscription_id=j.subscription_id
     RETURNING j.*`,
    [getConfig().quietStart, getConfig().quietEnd, batchSize],
  )
}
