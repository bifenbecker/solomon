CREATE INDEX IF NOT EXISTS notifications_inbox ON notifications(user_id, created_at DESC, id DESC);

ALTER TABLE notifications
  ADD COLUMN event_id text REFERENCES events(id) ON DELETE CASCADE,
  ADD COLUMN minutes_before integer;
CREATE INDEX notifications_event ON notifications(event_id) WHERE event_id IS NOT NULL;

CREATE FUNCTION reset_event_reminders() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM notifications WHERE event_id = NEW.id
    AND (OLD.starts_at IS DISTINCT FROM NEW.starts_at OR NOT minutes_before = ANY(NEW.reminders));
  RETURN NEW;
END;
$$;
CREATE TRIGGER reset_event_reminders AFTER UPDATE OF starts_at, reminders ON events
  FOR EACH ROW EXECUTE FUNCTION reset_event_reminders();

CREATE VIEW visible_notifications AS
  SELECT n.*, e.starts_at, e.kind AS event_kind
  FROM notifications n
  LEFT JOIN events e ON e.id = n.event_id
  LEFT JOIN cases c ON c.id = n.case_id
  LEFT JOIN members m ON m.case_id = n.case_id AND m.user_id = n.user_id
  WHERE (n.case_id IS NULL OR n.kind = 'revoked' OR
    (c.deleted_at IS NULL AND m.user_id IS NOT NULL AND
      (n.kind <> 'message' OR n.created_at >= m.joined_at) AND
      (m.role <> 'client' OR (n.kind IN ('approved','message','registry') OR e.kind = 'hearing'))))
  AND (n.event_id IS NULL OR (c.archived_at IS NULL AND
    (e.kind <> 'personal' OR e.user_id = n.user_id)));

CREATE TABLE push_subscriptions (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  device_id text NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  locale text NOT NULL CHECK (locale IN ('uk','ru')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_id)
);

CREATE TABLE push_delivery (
  notification_id text NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  subscription_id text NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id,subscription_id)
);
CREATE INDEX push_delivery_due ON push_delivery(available_at);

CREATE FUNCTION enqueue_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO push_delivery(notification_id, subscription_id)
    SELECT NEW.id, id FROM push_subscriptions WHERE user_id = NEW.user_id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER enqueue_push AFTER INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION enqueue_push();

CREATE FUNCTION remove_push_subscription() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM push_subscriptions WHERE device_id = NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER remove_push_subscription AFTER UPDATE OF revoked_at, approved_at ON devices
  FOR EACH ROW WHEN (NEW.revoked_at IS NOT NULL OR NEW.approved_at IS NULL)
  EXECUTE FUNCTION remove_push_subscription();
