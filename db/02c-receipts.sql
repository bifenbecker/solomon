ALTER TABLE cases ADD COLUMN parties_received_at timestamptz;
CREATE FUNCTION record_parties_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parties IS DISTINCT FROM OLD.parties THEN
    NEW.parties_received_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER record_parties_receipt BEFORE INSERT OR UPDATE OF parties ON cases
FOR EACH ROW EXECUTE FUNCTION record_parties_receipt();
