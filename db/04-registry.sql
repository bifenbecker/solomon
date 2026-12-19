CREATE TABLE registry_job (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  requested_at timestamptz,
  started_at timestamptz,
  checked_at timestamptz,
  heartbeat timestamptz,
  phase text NOT NULL DEFAULT 'idle' CHECK (phase IN ('idle','metadata','download','publish','sync','failed')),
  source text,
  progress integer NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  error text
);
INSERT INTO registry_job DEFAULT VALUES;

CREATE FUNCTION registry_progress() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('solomon', '{"lawyers":true,"topic":"registry"}');
  RETURN NEW;
END
$$;
CREATE TRIGGER registry_progress AFTER UPDATE ON registry_job
  FOR EACH ROW EXECUTE FUNCTION registry_progress();

CREATE TABLE registry_sources (
  source text PRIMARY KEY,
  dataset uuid NOT NULL,
  version text NOT NULL,
  published_at timestamptz NOT NULL,
  imported_at timestamptz,
  rows integer NOT NULL CHECK (rows >= 0),
  rejected integer NOT NULL CHECK (rejected >= 0)
);
CREATE TABLE registry_failures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  observed_at timestamptz NOT NULL DEFAULT now(),
  source text,
  code text NOT NULL
);

CREATE TABLE registry_stages (
  key text NOT NULL,
  number text NOT NULL,
  court text NOT NULL,
  proceeding text NOT NULL,
  judge text NOT NULL,
  category text NOT NULL,
  stage text NOT NULL,
  changed_on date,
  published_at timestamptz NOT NULL,
  PRIMARY KEY (key, court, proceeding)
);
CREATE TABLE registry_hearings (
  key text NOT NULL,
  number text NOT NULL,
  court text NOT NULL,
  starts_at timestamptz NOT NULL,
  judge text NOT NULL,
  room text NOT NULL,
  published_at timestamptz NOT NULL,
  PRIMARY KEY (key, court, starts_at)
);
CREATE INDEX registry_hearing_expiry ON registry_hearings (starts_at);

CREATE TABLE registry_tracking (
  case_id text PRIMARY KEY REFERENCES cases ON DELETE CASCADE,
  since timestamptz NOT NULL DEFAULT now(),
  matched_at timestamptz,
  ambiguous boolean NOT NULL DEFAULT false,
  chosen_court text,
  chosen_proceeding text,
  history_years integer[] NOT NULL DEFAULT '{}'
);
CREATE FUNCTION registry_track() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tracking AND NEW.deleted_at IS NULL THEN
    INSERT INTO registry_tracking(case_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM registry_tracking WHERE case_id = NEW.id;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER registry_track AFTER INSERT OR UPDATE OF tracking,deleted_at ON cases
  FOR EACH ROW EXECUTE FUNCTION registry_track();
INSERT INTO registry_tracking(case_id) SELECT id FROM cases WHERE tracking AND deleted_at IS NULL;

CREATE TABLE registry_history (
  case_id text NOT NULL REFERENCES cases ON DELETE CASCADE,
  observed_at timestamptz NOT NULL,
  stage text NOT NULL CHECK (stage <> ''),
  PRIMARY KEY (case_id, observed_at, stage)
);
CREATE TABLE registry_decisions (
  case_id text NOT NULL REFERENCES registry_tracking ON DELETE CASCADE,
  document text NOT NULL CHECK (document ~ '^[0-9]{1,20}$'),
  year integer NOT NULL,
  decided_on date,
  published text NOT NULL,
  withdrawn boolean NOT NULL,
  PRIMARY KEY (case_id, document),
  CHECK (withdrawn OR decided_on IS NOT NULL)
);
CREATE INDEX registry_decision_year ON registry_decisions(year,document);

CREATE FUNCTION registry_case_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('solomon',json_build_object('user',user_id,'topic',TG_ARGV[0])::text)
    FROM members WHERE case_id=NEW.case_id AND role IN ('lead','lawyer');
  RETURN NEW;
END
$$;
CREATE TRIGGER registry_match_changed AFTER UPDATE OF ambiguous ON registry_tracking
  FOR EACH ROW WHEN (OLD.ambiguous IS DISTINCT FROM NEW.ambiguous) EXECUTE FUNCTION registry_case_changed('cases');
CREATE TRIGGER registry_history_changed AFTER INSERT ON registry_history
  FOR EACH ROW EXECUTE FUNCTION registry_case_changed('registry');
