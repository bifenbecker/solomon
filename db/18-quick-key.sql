ALTER TABLE "session" ADD COLUMN first_key_until timestamptz;

CREATE FUNCTION check_quick_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.name = 'solomon:first' THEN
    IF EXISTS (SELECT FROM passkey WHERE "userId" = NEW."userId") THEN
      RAISE EXCEPTION 'confirmation_failed' USING ERRCODE = '23514';
    END IF;
    UPDATE "session" SET first_key_until = NULL
      WHERE "userId" = NEW."userId" AND first_key_until IS NOT NULL;
  END IF;
  NEW.name := 'Solomon ' || NEW.id;
  RETURN NEW;
END
$$;

CREATE TRIGGER quick_key BEFORE INSERT ON passkey
FOR EACH ROW WHEN (NEW.name IN ('solomon:first', 'solomon:backup'))
EXECUTE FUNCTION check_quick_key();
