const express = require('express');
const { authenticate, requireAdmin } = require('../middleware/auth');
const db = require('../database');

const router = express.Router();

// All admin routes require authentication + admin role
router.use(authenticate, requireAdmin);

// ─── GET /api/admin/stats ──────────────────────────────
router.get('/stats', (req, res) => {
  try {
    const stats = {
      totalUsers:     db.prepare('SELECT COUNT(*) as n FROM users').get().n,
      activeToday:    db.prepare("SELECT COUNT(*) as n FROM users WHERE last_seen > datetime('now','-1 day')").get().n,
      totalProfiles:  db.prepare('SELECT COUNT(*) as n FROM profiles').get().n,
      verifiedProfiles: db.prepare('SELECT COUNT(*) as n FROM profiles WHERE is_verified = 1').get().n,
      premiumUsers:   db.prepare('SELECT COUNT(*) as n FROM profiles WHERE is_premium = 1').get().n,
      totalMatches:   db.prepare('SELECT COUNT(*) as n FROM matches').get().n,
      totalMessages:  db.prepare('SELECT COUNT(*) as n FROM messages').get().n,
      pendingReports: db.prepare("SELECT COUNT(*) as n FROM reports WHERE status = 'pending'").get().n,
      newUsersWeek:   db.prepare("SELECT COUNT(*) as n FROM users WHERE created_at > datetime('now','-7 days')").get().n,
    };
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

// ─── GET /api/admin/users ──────────────────────────────
router.get('/users', (req, res) => {
  const { page = 1, limit = 50, q } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  try {
    let query = 'SELECT u.*, p.name, p.city, p.country, p.is_premium, p.is_verified FROM users u LEFT JOIN profiles p ON p.user_id = u.id';
    const params = [];
    if (q) { query += ' WHERE u.email LIKE ? OR p.name LIKE ?'; params.push(`%${q}%`, `%${q}%`); }
    query += ' ORDER BY u.created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), offset);
    const users = db.prepare(query).all(params);
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// ─── POST /api/admin/users/:id/ban ────────────────────
router.post('/users/:id/ban', (req, res) => {
  const { reason } = req.body;
  db.prepare('UPDATE users SET is_banned = 1 WHERE id = ?').run(req.params.id);
  res.json({ message: 'User banned' });
});

// ─── POST /api/admin/users/:id/unban ──────────────────
router.post('/users/:id/unban', (req, res) => {
  db.prepare('UPDATE users SET is_banned = 0 WHERE id = ?').run(req.params.id);
  res.json({ message: 'User unbanned' });
});

// ─── POST /api/admin/users/:id/verify ─────────────────
router.post('/users/:id/verify', (req, res) => {
  db.prepare('UPDATE profiles SET is_verified = 1 WHERE user_id = ?').run(req.params.id);
  res.json({ message: 'Profile verified' });
});

// ─── POST /api/admin/users/:id/premium ────────────────
router.post('/users/:id/premium', (req, res) => {
  const { days = 30 } = req.body;
  db.prepare(`UPDATE profiles SET is_premium = 1, premium_until = datetime('now','+${parseInt(days)} days') WHERE user_id = ?`).run(req.params.id);
  res.json({ message: `Premium granted for ${days} days` });
});

// ─── GET /api/admin/reports ────────────────────────────
router.get('/reports', (req, res) => {
  try {
    const reports = db.prepare(`
      SELECT r.*, 
        p1.name as reporter_name, 
        p2.name as reported_name
      FROM reports r
      LEFT JOIN profiles p1 ON p1.id = r.reporter_id
      LEFT JOIN profiles p2 ON p2.id = r.reported_id
      ORDER BY r.created_at DESC LIMIT 100
    `).all();
    res.json(reports);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch reports' });
  }
});

// ─── PUT /api/admin/reports/:id ────────────────────────
router.put('/reports/:id', (req, res) => {
  const { status } = req.body;
  db.prepare('UPDATE reports SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ message: 'Report updated' });
});

module.exports = router;
