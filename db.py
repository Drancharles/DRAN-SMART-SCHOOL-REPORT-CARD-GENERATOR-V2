"""PostgreSQL access (psycopg2) + schema creation."""
import os
import re
from contextlib import contextmanager

import psycopg2
import psycopg2.extras
from psycopg2.pool import ThreadedConnectionPool

import auth

DATABASE_URL = os.environ.get("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/busagwa")
_pgssl = os.environ.get("PGSSL", "")
if _pgssl == "disable":
    SSLMODE = "disable"
elif _pgssl == "require" or (os.environ.get("DATABASE_URL") and not re.search(r"localhost|127\.0\.0\.1", DATABASE_URL)):
    SSLMODE = "require"
else:
    SSLMODE = "prefer"

_pool = None


def pool():
    global _pool
    if _pool is None:
        _pool = ThreadedConnectionPool(1, int(os.environ.get("DB_POOL_MAX", "10")), DATABASE_URL, sslmode=SSLMODE,
                                       connect_timeout=15, keepalives=1, keepalives_idle=30,
                                       keepalives_interval=10, keepalives_count=3)
    return _pool


def _healthy_conn():
    """Get a pooled connection that really works.

    Hosted databases (Neon, Supabase...) close idle connections, so a connection that
    was fine a few minutes ago can be dead now. Test it and throw away dead ones.
    """
    p = pool()
    for _ in range(4):
        conn = p.getconn()
        try:
            if conn.closed:
                raise psycopg2.OperationalError("connection closed")
            with conn.cursor() as c:
                c.execute("SELECT 1")
            conn.rollback()
            return conn
        except Exception:
            try:
                p.putconn(conn, close=True)
            except Exception:
                pass
    return p.getconn()


class Tx:
    """Thin wrapper around a cursor so route code stays short."""

    def __init__(self, cur):
        self.cur = cur

    def query(self, sql, params=None):
        self.cur.execute(sql, params or ())
        return list(self.cur.fetchall()) if self.cur.description else []

    def one(self, sql, params=None):
        rows = self.query(sql, params)
        return rows[0] if rows else None

    def execute(self, sql, params=None):
        self.cur.execute(sql, params or ())
        return self.cur.rowcount


@contextmanager
def tx():
    """Run several statements in one transaction (commit on success, rollback on error)."""
    p = pool()
    conn = _healthy_conn()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        yield Tx(cur)
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        try:
            p.putconn(conn, close=bool(conn.closed))
        except Exception:
            pass


def query(sql, params=None):
    with tx() as t:
        return t.query(sql, params)


def one(sql, params=None):
    with tx() as t:
        return t.one(sql, params)


def execute(sql, params=None):
    with tx() as t:
        return t.execute(sql, params)


SCHEMA = """
CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS schools (
  id SERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  motto TEXT DEFAULT '',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  phone2 TEXT DEFAULT '',
  address TEXT DEFAULT '',
  district TEXT DEFAULT '',
  po_box TEXT DEFAULT '',
  website TEXT DEFAULT '',
  headteacher TEXT DEFAULT '',
  badge TEXT DEFAULT '',
  levels JSONB DEFAULT '[]'::jsonb,
  settings JSONB DEFAULT '{}'::jsonb,
  blocked BOOLEAN DEFAULT FALSE,
  block_reason TEXT DEFAULT '',
  login_count INT DEFAULT 0,
  last_login TIMESTAMPTZ,
  last_ip TEXT DEFAULT '',
  reg_ip TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS classes (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT DEFAULT '',
  level TEXT NOT NULL,
  stream TEXT DEFAULT '',
  scheme TEXT NOT NULL,
  class_teacher TEXT DEFAULT '',
  sort_order INT DEFAULT 0,
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS subjects (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT DEFAULT '',
  level TEXT NOT NULL,
  is_core BOOLEAN DEFAULT FALSE,
  is_subsidiary BOOLEAN DEFAULT FALSE,
  teacher TEXT DEFAULT '',
  sort_order INT DEFAULT 0,
  UNIQUE (school_id, level, name)
);

CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  admission_no TEXT NOT NULL,
  name TEXT NOT NULL,
  gender TEXT DEFAULT '',
  dob DATE,
  class_id INT REFERENCES classes(id) ON DELETE SET NULL,
  photo TEXT DEFAULT '',
  guardian TEXT DEFAULT '',
  guardian_phone TEXT DEFAULT '',
  address TEXT DEFAULT '',
  house TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (school_id, admission_no)
);
CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);

CREATE TABLE IF NOT EXISTS assessments (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  short TEXT DEFAULT '',
  out_of NUMERIC DEFAULT 100,
  weight NUMERIC DEFAULT 0,
  sort_order INT DEFAULT 0,
  UNIQUE (school_id, name)
);

CREATE TABLE IF NOT EXISTS marks (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id INT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  assessment_id INT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  term INT NOT NULL,
  year INT NOT NULL,
  score NUMERIC NOT NULL,
  out_of NUMERIC NOT NULL DEFAULT 100,
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (student_id, subject_id, assessment_id, term, year)
);
CREATE INDEX IF NOT EXISTS idx_marks_lookup ON marks(school_id, term, year, subject_id);

CREATE TABLE IF NOT EXISTS report_meta (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  term INT NOT NULL,
  year INT NOT NULL,
  data JSONB DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (student_id, term, year)
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  identifier TEXT DEFAULT '',
  school_id INT,
  ip TEXT DEFAULT '',
  success BOOLEAN DEFAULT FALSE,
  user_agent TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attempts_ip ON login_attempts(ip, created_at);
CREATE INDEX IF NOT EXISTS idx_attempts_time ON login_attempts(created_at DESC);

CREATE TABLE IF NOT EXISTS blocked_ips (
  ip TEXT PRIMARY KEY,
  reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now()
);
ALTER TABLE schools ADD COLUMN IF NOT EXISTS paid_until TIMESTAMPTZ;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS trial_until TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  school_id INT NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  amount INT NOT NULL,
  currency TEXT DEFAULT 'UGX',
  method TEXT DEFAULT 'manual',
  network TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  reference TEXT DEFAULT '',
  tx_ref TEXT,
  status TEXT DEFAULT 'pending',
  note TEXT DEFAULT '',
  days INT DEFAULT 365,
  created_at TIMESTAMPTZ DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_payments_school ON payments(school_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_ref ON payments (lower(reference)) WHERE reference <> '' AND status <> 'rejected';
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_txref ON payments (tx_ref) WHERE tx_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);
"""


def init():
    """Create tables and the admin account (safe to run on every start)."""
    def env(name, default):
        # tolerate spaces or quotation marks typed around the value in the Render dashboard
        v = os.environ.get(name, "").strip().strip("\"'").strip()
        return v or default

    admin_user = env("ADMIN_USER", "Busagwa")
    admin_pass = env("ADMIN_PASS", "112233")
    reset = os.environ.get("ADMIN_RESET", "").strip().strip("\"'") == "1"
    with tx() as t:
        # advisory lock so several gunicorn workers starting together don't clash
        t.execute("SELECT pg_advisory_xact_lock(190190)")
        t.execute(SCHEMA)
        if reset:
            # Set ADMIN_RESET=1 in Render, restart, log in, then delete ADMIN_RESET again.
            t.execute("DELETE FROM admins")
            print("[db] ADMIN_RESET=1: old admin accounts removed", flush=True)
        # schools that existed before subscriptions were added get a trial period
        t.execute("UPDATE schools SET trial_until = now() + interval '7 days' WHERE paid_until IS NULL AND trial_until IS NULL")
        if not t.one("SELECT id FROM admins WHERE lower(username)=lower(%s)", (admin_user,)):
            t.execute("INSERT INTO admins (username, pass_hash) VALUES (%s,%s)", (admin_user, auth.hash_password(admin_pass)))
            print(f"[db] Admin account created: {admin_user}", flush=True)
