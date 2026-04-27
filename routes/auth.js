const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuid } = require('uuid');
const { body, validationResult } = require('express-validator');
const db = require('../database');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// ─── Helpers ──────────────────────────────────────────
function generateToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '30d'
  });
}

function safeUser(user, profile) {
  const { password, ...u } = user;
  return { ...u, profile: profile || null };
}

// ─── POST /api/auth/register ───────────────────────────
router.post('/register', [
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  body('name').trim().isLength({ min: 2 }).withMessage('Name must be at least 2 characters'),
  body('gender').isIn(['brother', 'sister']),
  body('age').isInt({ min: 18, max: 80 }),
  body('city').trim().notEmpty(),
  body('country').trim().notEmpty(),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });

  const { email, password, name, gender, age, city, country, ethnicity, practice, seekingGender } = req.body;

  try {
    // Check if email already exists
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) return res.status(409).json({ error: 'Email already registered' });

    const hash = await bcrypt.hash(password, 12);
    const userId = uuid();
    const profileId = uuid();

    // Create user and profile in a transaction
    const create = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, email, password) VALUES (?, ?, ?)
      `).run(userId, email, hash);

      db.prepare(`
        INSERT INTO profiles 
        (id, user_id, name, gender, age, city, country, ethnicity, practice, seeking_gender)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        profileId, userId, name, gender, parseInt(age), city, country,
        ethnicity || null, practice || 'Practising',
        seekingGender || (gender === 'brother' ? 'sister' : 'brother')
      );
    });

    create();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(userId);
    const token = generateToken(userId);

    res.status(201).json({ token, user: safeUser(user, profile), message: 'Account created successfully' });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
});

// ─── POST /api/auth/login ──────────────────────────────
router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Invalid email or password' });

  const { email, password } = req.body;

  try {
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) return res.status(401).json({ error: 'Invalid email or password' });
    if (user.is_banned) return res.status(403).json({ error: 'Account has been suspended' });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ error: 'Invalid email or password' });

    const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(user.id);
    const token = generateToken(user.id);

    res.json({ token, user: safeUser(user, profile) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// ─── GET /api/auth/me ──────────────────────────────────
router.get('/me', authenticate, (req, res) => {
  try {
    const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.user.id);
    // Parse JSON fields
    if (profile) {
      profile.photos = JSON.parse(profile.photos || '[]');
      profile.interests = JSON.parse(profile.interests || '[]');
      profile.core_values = JSON.parse(profile.core_values || '[]');
    }
    res.json(safeUser(req.user, profile));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

// ─── PUT /api/auth/password ────────────────────────────
router.put('/password', authenticate, [
  body('currentPassword').notEmpty(),
  body('newPassword').isLength({ min: 8 }),
], async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) return res.status(400).json({ error: 'Current password is incorrect' });
    const hash = await bcrypt.hash(newPassword, 12);
    db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, req.user.id);
    res.json({ message: 'Password updated successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update password' });
  }
});

module.exports = router;
