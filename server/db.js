'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DEFAULT_DB_PATH = path.join(__dirname, '..', 'data', 'app.db');

let _db = null;
let _txDepth = 0;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','head','planner','dean','teacher','observer')),
  pass_hash TEXT NOT NULL,
  teacher_id INTEGER NULL REFERENCES teachers(id),
  lang TEXT NOT NULL DEFAULT 'ru'
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS years (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS teachers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  name_key TEXT UNIQUE NOT NULL,
  tab_no TEXT NOT NULL DEFAULT '',
  position TEXT NOT NULL DEFAULT '',
  degree TEXT NOT NULL DEFAULT '',
  degree_profile TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  staff_status TEXT NOT NULL DEFAULT 'штатный' CHECK(staff_status IN ('штатный','совместитель','почасовик')),
  rate REAL NOT NULL DEFAULT 1.0,
  extra_rate REAL NOT NULL DEFAULT 0,
  is_head INTEGER NOT NULL DEFAULT 0,
  norm_override REAL NULL,
  min_override REAL NULL,
  max_override REAL NULL,
  education TEXT NOT NULL DEFAULT '',
  profile_areas TEXT NOT NULL DEFAULT '[]',
  languages TEXT NOT NULL DEFAULT '["RU"]',
  levels TEXT NOT NULL DEFAULT '["bachelor"]',
  allowed_kinds TEXT NOT NULL DEFAULT '["lecture","practice","lab","other"]',
  unavailable_semesters TEXT NOT NULL DEFAULT '[]',
  available_days TEXT NOT NULL DEFAULT '[]',
  restrictions_note TEXT NOT NULL DEFAULT '',
  admin_position TEXT NOT NULL DEFAULT '',
  reduction_hours REAL NOT NULL DEFAULT 0,
  reduction_reason TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  needs_review INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS disciplines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT UNIQUE NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  area TEXT NOT NULL DEFAULT '',
  generic INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year_id INTEGER NOT NULL REFERENCES years(id),
  file_name TEXT NOT NULL,
  file_sha TEXT NOT NULL,
  sheet TEXT NOT NULL,
  format TEXT NOT NULL CHECK(format IN ('department','template','teachers','etalon')),
  user_id INTEGER NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  rows_total INTEGER NOT NULL DEFAULT 0,
  rows_ok INTEGER NOT NULL DEFAULT 0,
  rows_dup INTEGER NOT NULL DEFAULT 0,
  rows_skipped INTEGER NOT NULL DEFAULT 0,
  protocol TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS load_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year_id INTEGER NOT NULL REFERENCES years(id),
  import_id INTEGER NULL REFERENCES imports(id),
  src_row INTEGER NULL,
  semester INTEGER NOT NULL CHECK(semester IN (1,2)),
  level TEXT NOT NULL CHECK(level IN ('bachelor','master','doctoral')),
  form TEXT NOT NULL DEFAULT 'очная',
  lang TEXT NOT NULL,
  lang_required TEXT NULL,
  program TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT 'Ақпараттық технологиялар',
  discipline_id INTEGER NOT NULL REFERENCES disciplines(id),
  code TEXT NOT NULL DEFAULT '',
  course INTEGER NULL,
  credits REAL NULL,
  group_code TEXT NOT NULL DEFAULT '',
  students INTEGER NOT NULL DEFAULT 0,
  is_uv INTEGER NOT NULL DEFAULT 0,
  stream TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  h_lecture REAL NOT NULL DEFAULT 0,
  h_practice REAL NOT NULL DEFAULT 0,
  h_studio REAL NOT NULL DEFAULT 0,
  h_lab REAL NOT NULL DEFAULT 0,
  h_office REAL NOT NULL DEFAULT 0,
  h_exam REAL NOT NULL DEFAULT 0,
  h_prereq REAL NOT NULL DEFAULT 0,
  h_written REAL NOT NULL DEFAULT 0,
  h_coursework REAL NOT NULL DEFAULT 0,
  h_practice_lead REAL NOT NULL DEFAULT 0,
  h_diploma REAL NOT NULL DEFAULT 0,
  h_review REAL NOT NULL DEFAULT 0,
  h_master REAL NOT NULL DEFAULT 0,
  h_doctoral REAL NOT NULL DEFAULT 0,
  h_commission REAL NOT NULL DEFAULT 0,
  h_total REAL NOT NULL DEFAULT 0,
  src_total REAL NOT NULL DEFAULT 0,
  dedup_key TEXT NOT NULL,
  UNIQUE(year_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS idx_load_rows_year ON load_rows(year_id);
CREATE INDEX IF NOT EXISTS idx_load_rows_disc ON load_rows(discipline_id);

CREATE TABLE IF NOT EXISTS variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year_id INTEGER NOT NULL REFERENCES years(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','imported','allocating','conflicts','submitted','returned','agreed','approved','archived')),
  kind TEXT NOT NULL DEFAULT 'working' CHECK(kind IN ('working','etalon')),
  parent_id INTEGER NULL REFERENCES variants(id),
  created_by INTEGER NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  approved_by INTEGER NULL REFERENCES users(id),
  approved_at TEXT NULL,
  last_protocol TEXT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  students INTEGER NOT NULL DEFAULT 0,
  discipline_id INTEGER NOT NULL REFERENCES disciplines(id),
  semester INTEGER NOT NULL,
  lang TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  load_row_id INTEGER NOT NULL REFERENCES load_rows(id) ON DELETE CASCADE,
  part TEXT NOT NULL CHECK(part IN ('L','P')),
  unit_key TEXT NOT NULL,
  teacher_id INTEGER NULL REFERENCES teachers(id),
  locked INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'auto' CHECK(source IN ('auto','manual','etalon')),
  score REAL NULL,
  explanation TEXT NULL,
  warning TEXT NULL,
  comment TEXT NULL,
  updated_by INTEGER NULL REFERENCES users(id),
  updated_at TEXT NOT NULL,
  UNIQUE(variant_id, load_row_id, part)
);

CREATE INDEX IF NOT EXISTS idx_assignments_var ON assignments(variant_id);
CREATE INDEX IF NOT EXISTS idx_assignments_unit ON assignments(variant_id, unit_key);
CREATE INDEX IF NOT EXISTS idx_assignments_teacher ON assignments(variant_id, teacher_id);

CREATE TABLE IF NOT EXISTS change_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  unit_key TEXT NOT NULL,
  user_id INTEGER NULL REFERENCES users(id),
  at TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('assign','unassign','lock','unlock','allocate','transition','undo')),
  before TEXT NULL,
  after TEXT NULL,
  comment TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'applied' CHECK(state IN ('applied','pending','rejected','undone'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NULL REFERENCES users(id),
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS remarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  teacher_id INTEGER NULL REFERENCES teachers(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('remark','agree')),
  text TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS competence (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  discipline_id INTEGER NOT NULL REFERENCES disciplines(id) ON DELETE CASCADE,
  lecture TEXT NOT NULL DEFAULT 'unknown' CHECK(lecture IN ('priority','allowed','approval','forbidden','unknown')),
  practice TEXT NOT NULL DEFAULT 'unknown' CHECK(practice IN ('priority','allowed','approval','forbidden','unknown')),
  lab TEXT NOT NULL DEFAULT 'unknown' CHECK(lab IN ('priority','allowed','approval','forbidden','unknown')),
  other TEXT NOT NULL DEFAULT 'unknown' CHECK(other IN ('priority','allowed','approval','forbidden','unknown')),
  level_master INTEGER NOT NULL DEFAULT 0,
  level_doctoral INTEGER NOT NULL DEFAULT 0,
  priority TEXT NOT NULL DEFAULT 'mid' CHECK(priority IN ('high','mid','low')),
  experience_years REAL NOT NULL DEFAULT 0,
  taught_before INTEGER NOT NULL DEFAULT 0,
  UNIQUE(teacher_id, discipline_id)
);
`;

function openDb(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (_db) return _db;
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);
  _db = db;
  _txDepth = 0;
  return _db;
}

function getDb() {
  return _db || openDb();
}

function closeDb() {
  if (_db) {
    _db.close();
    _db = null;
    _txDepth = 0;
  }
}

function bindArgs(params) {
  if (params === undefined || params === null) return [];
  if (Array.isArray(params)) return params;
  if (typeof params === 'object') return [params];
  return [params];
}

function q(sql, params) {
  const db = getDb();
  const stmt = db.prepare(sql);
  const args = bindArgs(params);
  return {
    all: () => stmt.all(...args),
    get: () => stmt.get(...args),
    run: () => stmt.run(...args),
  };
}

function tx(fn) {
  const db = getDb();
  if (_txDepth === 0) {
    db.exec('BEGIN IMMEDIATE');
    _txDepth++;
    try {
      const res = fn();
      db.exec('COMMIT');
      _txDepth--;
      return res;
    } catch (err) {
      _txDepth--;
      try { db.exec('ROLLBACK'); } catch (_) {}
      throw err;
    }
  } else {
    const sp = `sp_${_txDepth}`;
    db.exec(`SAVEPOINT ${sp}`);
    _txDepth++;
    try {
      const res = fn();
      db.exec(`RELEASE SAVEPOINT ${sp}`);
      _txDepth--;
      return res;
    } catch (err) {
      _txDepth--;
      try { db.exec(`ROLLBACK TO SAVEPOINT ${sp}`); } catch (_) {}
      throw err;
    }
  }
}

function nowIso() {
  return new Date().toISOString();
}

module.exports = {
  DEFAULT_DB_PATH,
  openDb,
  getDb,
  closeDb,
  q,
  tx,
  nowIso,
};
