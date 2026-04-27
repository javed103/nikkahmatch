require('dotenv').config();
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || './data/nikkahmatch.db';
const dbDir = path.dirname(path.resolve(DB_PATH));
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('cache_size = -32000');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id             TEXT PRIMARY KEY,
    email          TEXT UNIQUE NOT NULL,
    password       TEXT NOT NULL,
    role           TEXT DEFAULT 'user',
    is_active      INTEGER DEFAULT 1,
    is_banned      INTEGER DEFAULT 0,
    email_verified INTEGER DEFAULT 0,
    created_at     TEXT DEFAULT (datetime('now')),
    last_seen      TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS profiles (
    id               TEXT PRIMARY KEY,
    user_id          TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    gender           TEXT NOT NULL CHECK(gender IN ('brother','sister')),
    age              INTEGER NOT NULL CHECK(age >= 18 AND age <= 80),
    city             TEXT NOT NULL,
    country          TEXT NOT NULL,
    ethnicity        TEXT,
    practice         TEXT DEFAULT 'Practising',
    height           TEXT,
    education        TEXT,
    occupation       TEXT,
    marital_status   TEXT DEFAULT 'Single',
    languages        TEXT,
    about            TEXT,
    avatar_url       TEXT,
    photos           TEXT DEFAULT '[]',
    photo_public_ids TEXT DEFAULT '[]',
    interests        TEXT DEFAULT '[]',
    seeking_gender   TEXT NOT NULL,
    seeking_age_min  INTEGER DEFAULT 18,
    seeking_age_max  INTEGER DEFAULT 40,
    seeking_distance INTEGER DEFAULT 100,
    seeking_ethnicity TEXT DEFAULT 'any',
    is_verified      INTEGER DEFAULT 0,
    is_premium       INTEGER DEFAULT 0,
    premium_until    TEXT,
    privacy_mode     INTEGER DEFAULT 0,
    chaperone_email  TEXT,
    chaperone_active INTEGER DEFAULT 0,
    profile_score    INTEGER DEFAULT 0,
    likes_given      INTEGER DEFAULT 0,
    likes_received   INTEGER DEFAULT 0,
    matches_count    INTEGER DEFAULT 0,
    latitude         REAL,
    longitude        REAL,
    created_at       TEXT DEFAULT (datetime('now')),
    updated_at       TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS likes (
    id         TEXT PRIMARY KEY,
    from_id    TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    to_id      TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    type       TEXT DEFAULT 'like',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(from_id, to_id)
  );

  CREATE TABLE IF NOT EXISTS matches (
    id         TEXT PRIMARY KEY,
    user1_id   TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    user2_id   TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user1_id, user2_id)
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id         TEXT PRIMARY KEY,
    match_id   TEXT REFERENCES matches(id) ON DELETE CASCADE,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS messages (
    id              TEXT PRIMARY KEY,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id       TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    content         TEXT NOT NULL,
    type            TEXT DEFAULT 'text',
    read_at         TEXT,
    created_at      TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reports (
    id          TEXT PRIMARY KEY,
    reporter_id TEXT REFERENCES profiles(id),
    reported_id TEXT REFERENCES profiles(id),
    reason      TEXT NOT NULL,
    details     TEXT,
    status      TEXT DEFAULT 'pending',
    created_at  TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS blocks (
    id         TEXT PRIMARY KEY,
    blocker_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    blocked_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(blocker_id, blocked_id)
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id         TEXT PRIMARY KEY,
    user_id    TEXT REFERENCES users(id) ON DELETE CASCADE,
    endpoint   TEXT NOT NULL UNIQUE,
    p256dh     TEXT,
    auth       TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS boosts (
    id           TEXT PRIMARY KEY,
    profile_id   TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    activated_at TEXT DEFAULT (datetime('now')),
    expires_at   TEXT NOT NULL,
    views        INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS super_likes_daily (
    id          TEXT PRIMARY KEY,
    profile_id  TEXT UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
    used_count  INTEGER DEFAULT 0,
    reset_date  TEXT DEFAULT (date('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_profiles_gender ON profiles(gender);
  CREATE INDEX IF NOT EXISTS idx_profiles_score  ON profiles(profile_score DESC);
  CREATE INDEX IF NOT EXISTS idx_likes_from      ON likes(from_id);
  CREATE INDEX IF NOT EXISTS idx_likes_to        ON likes(to_id);
  CREATE INDEX IF NOT EXISTS idx_matches_u1      ON matches(user1_id);
  CREATE INDEX IF NOT EXISTS idx_matches_u2      ON matches(user2_id);
  CREATE INDEX IF NOT EXISTS idx_messages_conv   ON messages(conversation_id);
  CREATE INDEX IF NOT EXISTS idx_users_email     ON users(email);
`);

console.log('✅ Database ready:', path.resolve(DB_PATH));
module.exports = db;
