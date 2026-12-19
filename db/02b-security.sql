CREATE FUNCTION enforce_passkey_limit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."userId" = OLD."userId" THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM "user" WHERE id = NEW."userId" FOR NO KEY UPDATE;
  IF (SELECT count(*) FROM passkey WHERE "userId" = NEW."userId") >= 10 THEN
    RAISE EXCEPTION 'key_limit' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER passkey_limit BEFORE INSERT OR UPDATE OF "userId" ON passkey
FOR EACH ROW EXECUTE FUNCTION enforce_passkey_limit();
