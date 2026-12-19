CREATE TABLE cases (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  number text NOT NULL,
  court text NOT NULL DEFAULT '',
  judge text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT '',
  stage text NOT NULL DEFAULT '',
  proceeding text NOT NULL DEFAULT '',
  tags text[] NOT NULL DEFAULT '{}',
  parties text,
  manual_fields text[] NOT NULL DEFAULT '{}',
  tracking boolean NOT NULL DEFAULT true,
  registry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  deleted_at timestamptz
);
CREATE INDEX cases_tracking ON cases(number) WHERE tracking AND deleted_at IS NULL;
CREATE INDEX cases_deleted ON cases(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE TABLE members (
  case_id text NOT NULL REFERENCES cases ON DELETE CASCADE,
  user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('lead','lawyer','client')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(case_id,user_id)
);
CREATE INDEX members_scope ON members(user_id,case_id);
CREATE UNIQUE INDEX members_lead ON members(case_id) WHERE role='lead';
CREATE TABLE events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  case_id text REFERENCES cases ON DELETE CASCADE,
  user_id text,
  kind text NOT NULL CHECK (kind IN ('hearing','deadline','personal')),
  title text NOT NULL DEFAULT '',
  starts_at timestamptz NOT NULL,
  room text NOT NULL DEFAULT '',
  court text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','registry','mcp')),
  external_id text UNIQUE,
  reminders integer[] NOT NULL DEFAULT '{1440,60,15}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (case_id IS NOT NULL OR user_id IS NOT NULL)
);
CREATE INDEX events_case ON events(case_id,kind,starts_at);
CREATE INDEX events_owner ON events(user_id,starts_at);
CREATE INDEX events_reminder ON events(starts_at);
CREATE TABLE notifications (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL,
  case_id text REFERENCES cases ON DELETE CASCADE,
  kind text NOT NULL,
  href text NOT NULL DEFAULT '/',
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  dedupe text UNIQUE,
  urgent boolean NOT NULL DEFAULT false,
  pushed_at timestamptz
);
CREATE INDEX notifications_feed ON notifications(user_id,created_at DESC);
CREATE INDEX notifications_queue ON notifications(created_at) WHERE pushed_at IS NULL;

CREATE FUNCTION signal_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  record_data jsonb := COALESCE(to_jsonb(NEW),to_jsonb(OLD));
  case_ref text := record_data->>'case_id';
  account text;
BEGIN
  IF TG_TABLE_NAME='cases' THEN
    case_ref := record_data->>'id';
  ELSIF TG_TABLE_NAME IN ('members','notifications') OR record_data->>'kind'='personal' OR case_ref IS NULL THEN
    account := record_data->>'user_id';
  END IF;
  IF account IS NOT NULL THEN
    PERFORM pg_notify('solomon',json_build_object('user',account,'topic',TG_ARGV[0])::text);
  END IF;
  IF TG_TABLE_NAME='members' OR account IS NULL THEN
    IF TG_TABLE_NAME='events' AND record_data->>'kind'='deadline' THEN
      PERFORM pg_notify('solomon',json_build_object('user',user_id,'topic',TG_ARGV[0])::text)
        FROM members WHERE case_id=case_ref AND role IN ('lead','lawyer');
    ELSE
      PERFORM pg_notify('solomon',json_build_object('case',case_ref,'topic',TG_ARGV[0])::text);
    END IF;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER case_change AFTER INSERT OR UPDATE OR DELETE ON cases FOR EACH ROW EXECUTE FUNCTION signal_change('cases');
CREATE TRIGGER member_change AFTER INSERT OR UPDATE OR DELETE ON members FOR EACH ROW EXECUTE FUNCTION signal_change('members');
CREATE TRIGGER event_change AFTER INSERT OR UPDATE OR DELETE ON events FOR EACH ROW EXECUTE FUNCTION signal_change('calendar');
CREATE TRIGGER notice_change AFTER INSERT OR UPDATE OF read_at OR DELETE ON notifications FOR EACH ROW EXECUTE FUNCTION signal_change('notifications');
