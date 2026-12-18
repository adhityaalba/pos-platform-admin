CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL CHECK (email = lower(email)),
  password_hash text NOT NULL,
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE admin_sessions (
  token_hash text PRIMARY KEY, admin_id uuid NOT NULL REFERENCES admin_users,
  expires_at timestamptz NOT NULL
);
CREATE TABLE attempt_windows (
  scope text PRIMARY KEY, bucket timestamptz NOT NULL, attempts integer NOT NULL
);
CREATE SEQUENCE client_numbers;
CREATE TABLE clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE DEFAULT ('KL-' || nextval('client_numbers')::text),
  name text NOT NULL, owner_contact text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','archived')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE features (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)+$'),
  name text NOT NULL, description text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('boolean','integer')),
  UNIQUE(key,kind), CHECK ((kind = 'integer') = (key LIKE 'limits.%'))
);
INSERT INTO features VALUES
  ('sales.qris','Pembayaran QRIS','Penerimaan pembayaran melalui QRIS.','boolean'),
  ('fnb.tables','Manajemen meja','Pengaturan meja untuk bisnis F&B.','boolean'),
  ('limits.branches','Cabang','Jumlah cabang untuk satu bisnis.','integer'),
  ('limits.terminals','Terminal','Jumlah terminal untuk seluruh bisnis.','integer');
CREATE TABLE plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL,
  name text NOT NULL, archived boolean NOT NULL DEFAULT false
);
CREATE TABLE plan_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plan_id uuid NOT NULL REFERENCES plans,
  version integer NOT NULL CHECK (version > 0), published_at timestamptz,
  UNIQUE(plan_id,version)
);
CREATE TABLE plan_feature_values (
  version_id uuid NOT NULL REFERENCES plan_versions,
  key text NOT NULL, kind text NOT NULL, bool_value boolean, int_value integer,
  PRIMARY KEY(version_id,key), FOREIGN KEY(key,kind) REFERENCES features(key,kind),
  CHECK ((kind='boolean' AND bool_value IS NOT NULL AND int_value IS NULL)
      OR (kind='integer' AND bool_value IS NULL AND int_value IS NOT NULL AND int_value>=0))
);
CREATE FUNCTION protect_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.published_at IS NOT NULL THEN
    RAISE EXCEPTION 'Published version is immutable' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER immutable_published BEFORE UPDATE OR DELETE ON plan_versions
  FOR EACH ROW EXECUTE FUNCTION protect_version();
CREATE FUNCTION protect_values() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE vid uuid;
BEGIN
  IF TG_OP='UPDATE' AND NEW.version_id <> OLD.version_id THEN
    RAISE EXCEPTION 'Version cannot move' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN vid := OLD.version_id; ELSE vid := NEW.version_id; END IF;
  PERFORM 1 FROM plan_versions WHERE id=vid AND published_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Version must be draft' USING ERRCODE='23514'; END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER immutable_values BEFORE INSERT OR UPDATE OR DELETE ON plan_feature_values
  FOR EACH ROW EXECUTE FUNCTION protect_values();

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients,
  version_id uuid NOT NULL REFERENCES plan_versions, starts_at timestamptz NOT NULL,
  ends_at timestamptz, created_by uuid NOT NULL REFERENCES admin_users,
  CHECK (ends_at IS NULL OR ends_at > starts_at),
  EXCLUDE USING gist (client_id WITH =, tstzrange(starts_at,ends_at,'[)') WITH &&)
);
CREATE FUNCTION require_published() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM plan_versions WHERE id=NEW.version_id AND published_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Subscription requires published version' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER published_subscription BEFORE INSERT OR UPDATE OF version_id ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION require_published();

CREATE TABLE activation_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients,
  code_hash text UNIQUE NOT NULL, expires_at timestamptz NOT NULL,
  used_at timestamptz, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES admin_users, UNIQUE(id,client_id),
  CHECK (used_at IS NULL OR revoked_at IS NULL)
);
CREATE TABLE installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients,
  activation_code_id uuid NOT NULL UNIQUE, token_hash text NOT NULL UNIQUE,
  app_version text NOT NULL, activated_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz, revoked_at timestamptz,
  FOREIGN KEY(activation_code_id,client_id) REFERENCES activation_codes(id,client_id)
);
CREATE UNIQUE INDEX one_live_installation ON installations(client_id) WHERE revoked_at IS NULL;
CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id uuid REFERENCES admin_users, client_id uuid REFERENCES clients,
  actor_type text NOT NULL CHECK (actor_type IN ('admin','installation')),
  action text NOT NULL, target_id text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((actor_type='admin') = (admin_id IS NOT NULL))
);
CREATE INDEX client_audit ON audit_logs(client_id,id DESC);
