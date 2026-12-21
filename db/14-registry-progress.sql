CREATE OR REPLACE FUNCTION registry_progress() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.phase = OLD.phase AND NEW.phase NOT IN ('idle','failed')
    AND NEW.source IS NOT DISTINCT FROM OLD.source
    AND NEW.requested_at IS NOT DISTINCT FROM OLD.requested_at THEN
    PERFORM pg_notify('solomon', '{"lawyers":true,"topic":"registry-progress"}');
  ELSE
    PERFORM pg_notify('solomon', '{"lawyers":true,"topic":"registry"}');
  END IF;
  RETURN NEW;
END
$$;
