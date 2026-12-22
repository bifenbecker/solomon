CREATE TABLE session_access (
  session_id text NOT NULL REFERENCES "session"(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('browser','pwa')),
  access_hash bytea NOT NULL CHECK (octet_length(access_hash)=32),
  idle_until timestamptz NOT NULL,
  hidden_until timestamptz,
  PRIMARY KEY (session_id, mode, access_hash)
);
