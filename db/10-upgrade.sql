ALTER TABLE "session" ADD COLUMN legacy boolean NOT NULL DEFAULT true;
ALTER TABLE "session" ALTER COLUMN legacy SET DEFAULT false;

CREATE OR REPLACE FUNCTION revoke_device_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "session" WHERE device_id=NEW.id OR ("userId"=NEW.user_id AND legacy AND device_id IS NULL);
  RETURN NEW;
END
$$;

UPDATE events SET scheduled_at=updated_at
WHERE source IN ('manual','mcp') AND scheduled_at IS NULL AND updated_at > created_at AND starts_at > now();
