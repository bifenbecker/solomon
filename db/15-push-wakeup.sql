CREATE FUNCTION wake_push_worker() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('solomon_push', '');
  RETURN NULL;
END
$$;

CREATE TRIGGER wake_push_worker AFTER INSERT ON push_delivery
  FOR EACH ROW EXECUTE FUNCTION wake_push_worker();
