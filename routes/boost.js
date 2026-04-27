// routes/boost.js — Profile Boost & Super Like management
const express = require('express');
const { v4: uuid } = require('uuid');
const { authenticate, requireProfile } = require('../middleware/auth');
const db = require('../database');

const router = express.Router();

// Boosts table added to schema dynamically if not exists
db.exec(`
  CREATE TABLE IF NOT EXISTS boosts (
    id          TEXT PRIMARY KEY,
    profile_id  TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    activated_at TEXT DEFAULT (datetime('now')),
    expires_at  TEXT NOT NULL,
    views       INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS super_likes_daily (
    id          TEXT PRIMARY KEY,
    profile_id  TEXT REFERENCES profiles(id) ON DELETE CASCADE,
    used_count  INTEGER DEFAULT 0,
    reset_date  TEXT DEFAULT (date('now'))
  );
`);

// ─── POST /api/boost/activate ────────────────────
// Activate a 30-minute profile boost
router.post('/activate', authenticate, requireProfile, (req, res) => {
  const me = req.profile;

  if (!me.is_premium) {
    return res.status(403).json({
      error: 'Profile boosts require Premium membership',
      requiresPremium: true
    });
  }

  // Check if boost already active
  const existing = db.prepare(`
    SELECT * FROM boosts WHERE profile_id = ? AND expires_at > datetime('now')
  `).get(me.id);
  if (existing) {
    return res.status(400).json({
      error: 'You already have an active boost',
      expiresAt: existing.expires_at
    });
  }

  const boostId = uuid();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO boosts (id, profile_id, expires_at) VALUES (?, ?, ?)').run(boostId, me.id, expiresAt);

  res.json({
    message: '🚀 Profile boosted for 30 minutes! You\'ll appear at the top of discover for nearby members.',
    expiresAt
  });
});

// ─── GET /api/boost/status ────────────────────────
router.get('/status', authenticate, requireProfile, (req, res) => {
  const boost = db.prepare(`
    SELECT * FROM boosts WHERE profile_id = ? AND expires_at > datetime('now') ORDER BY expires_at DESC LIMIT 1
  `).get(req.profile.id);

  const superLikes = getSuperLikeStatus(req.profile.id, req.profile.is_premium);

  res.json({
    boosted: !!boost,
    boostExpiresAt: boost?.expires_at || null,
    boostViews: boost?.views || 0,
    superLikesRemaining: superLikes.remaining,
    superLikesTotal: superLikes.total,
    superLikesResetsAt: superLikes.resetsAt
  });
});

// ─── POST /api/boost/super-like ──────────────────
// Check and record a super like use
router.post('/super-like', authenticate, requireProfile, (req, res) => {
  const me = req.profile;
  const dailyLimit = me.is_premium ? 5 : 1;

  const today = new Date().toISOString().slice(0, 10);
  let record = db.prepare('SELECT * FROM super_likes_daily WHERE profile_id = ?').get(me.id);

  if (!record) {
    const id = uuid();
    db.prepare('INSERT INTO super_likes_daily (id, profile_id, used_count, reset_date) VALUES (?, ?, 0, ?)').run(id, me.id, today);
    record = { used_count: 0, reset_date: today };
  }

  // Reset count if it's a new day
  if (record.reset_date !== today) {
    db.prepare('UPDATE super_likes_daily SET used_count = 0, reset_date = ? WHERE profile_id = ?').run(today, me.id);
    record.used_count = 0;
  }

  if (record.used_count >= dailyLimit) {
    return res.status(403).json({
      error: `You've used all ${dailyLimit} Super Like${dailyLimit > 1 ? 's' : ''} for today. ${me.is_premium ? 'Come back tomorrow!' : 'Upgrade to Premium for 5 per day!'}`,
      requiresPremium: !me.is_premium,
      resetsAt: tomorrow()
    });
  }

  db.prepare('UPDATE super_likes_daily SET used_count = used_count + 1 WHERE profile_id = ?').run(me.id);
  const remaining = dailyLimit - record.used_count - 1;

  res.json({ success: true, remaining, total: dailyLimit });
});

// ─── Helpers ──────────────────────────────────────
function tomorrow() {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); return d.toISOString();
}

function getSuperLikeStatus(profileId, isPremium) {
  const dailyLimit = isPremium ? 5 : 1;
  const today = new Date().toISOString().slice(0, 10);
  const record = db.prepare('SELECT * FROM super_likes_daily WHERE profile_id = ?').get(profileId);
  const usedToday = (record && record.reset_date === today) ? record.used_count : 0;
  return { remaining: Math.max(0, dailyLimit - usedToday), total: dailyLimit, resetsAt: tomorrow() };
}

// ─── Middleware: add boost context to discover ────
// Call this to check if a profile is currently boosted
function isProfileBoosted(profileId) {
  const boost = db.prepare(`SELECT id FROM boosts WHERE profile_id = ? AND expires_at > datetime('now')`).get(profileId);
  return !!boost;
}

module.exports = router;
module.exports.isProfileBoosted = isProfileBoosted;
