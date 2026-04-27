const jwt = require('jsonwebtoken');
const db  = require('../database');

function authenticate(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return res.status(401).json({ error: 'No token provided' });
  try {
    const payload = jwt.verify(auth.slice(7), process.env.JWT_SECRET);
    const user    = db.prepare('SELECT * FROM users WHERE id=? AND is_active=1 AND is_banned=0').get(payload.userId);
    if (!user) return res.status(401).json({ error: 'Account not found or suspended' });
    req.user    = user;
    req.profile = db.prepare('SELECT * FROM profiles WHERE user_id=?').get(user.id);
    db.prepare('UPDATE users SET last_seen=datetime("now") WHERE id=?').run(user.id);
    next();
  } catch { return res.status(401).json({ error: 'Invalid or expired token' }); }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  next();
}

function requireProfile(req, res, next) {
  if (!req.profile) return res.status(400).json({ error: 'Profile not found' });
  next();
}

module.exports = { authenticate, requireAdmin, requireProfile };
