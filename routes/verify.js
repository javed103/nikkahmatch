// routes/verify.js — Email verification & Password reset
const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { v4: uuid } = require('uuid');
const { body, validationResult } = require('express-validator');
const db = require('../database');
const { sendVerificationEmail, sendPasswordResetEmail } = require('../services/email');

const router = express.Router();

// In-memory token store (replace with DB table for multi-instance deployments)
const verifyTokens = new Map();  // token -> { userId, email, expires }
const resetTokens  = new Map();  // token -> { userId, expires }

function generateCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function generateToken(len = 32) {
  return crypto.randomBytes(len).toString('hex');
}

// ─── POST /api/verify/send-code ───────────────────
// Send email verification code
router.post('/send-code', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email is required' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.email_verified) return res.json({ message: 'Email already verified' });

  const code = generateCode();
  const token = `verify_${user.id}_${code}`;
  verifyTokens.set(token, { userId: user.id, code, expires: Date.now() + 15 * 60 * 1000 });

  await sendVerificationEmail(user, code);
  res.json({ message: 'Verification code sent to your email' });
});

// ─── POST /api/verify/confirm-code ───────────────
router.post('/confirm-code', (req, res) => {
  const { email, code } = req.body;
  if (!email || !code) return res.status(400).json({ error: 'Email and code are required' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) return res.status(404).json({ error: 'User not found' });

  // Find matching token
  let found = false;
  for (const [key, data] of verifyTokens.entries()) {
    if (data.userId === user.id && data.code === code) {
      if (Date.now() > data.expires) {
        verifyTokens.delete(key);
        return res.status(400).json({ error: 'Code has expired. Request a new one.' });
      }
      found = true;
      verifyTokens.delete(key);
      break;
    }
  }

  if (!found) return res.status(400).json({ error: 'Invalid code' });

  db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
  // Give +5 profile score for verified email
  db.prepare('UPDATE profiles SET profile_score = MIN(100, profile_score + 5) WHERE user_id = ?').run(user.id);

  res.json({ message: 'Email verified successfully! ✅' });
});

// ─── POST /api/verify/forgot-password ────────────
router.post('/forgot-password', [
  body('email').isEmail().normalizeEmail()
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Valid email required' });

  const { email } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

  // Always respond success to prevent email enumeration
  res.json({ message: 'If that email is registered, you will receive a reset link.' });

  if (!user) return;

  const token = generateToken();
  resetTokens.set(token, { userId: user.id, expires: Date.now() + 60 * 60 * 1000 }); // 1 hour

  await sendPasswordResetEmail(user, token);
});

// ─── POST /api/verify/reset-password ─────────────
router.post('/reset-password', [
  body('token').notEmpty(),
  body('newPassword').isLength({ min: 8 })
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: errors.array()[0].msg });

  const { token, newPassword } = req.body;
  const data = resetTokens.get(token);

  if (!data) return res.status(400).json({ error: 'Invalid or expired reset link' });
  if (Date.now() > data.expires) {
    resetTokens.delete(token);
    return res.status(400).json({ error: 'Reset link has expired. Please request a new one.' });
  }

  const hash = await bcrypt.hash(newPassword, 12);
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash, data.userId);
  resetTokens.delete(token);

  res.json({ message: 'Password reset successfully. You can now sign in. ✅' });
});

// ─── GET /api/verify/status ───────────────────────
router.get('/status', (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'Email required' });
  const user = db.prepare('SELECT email_verified FROM users WHERE email = ?').get(email);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ verified: !!user.email_verified });
});

module.exports = router;
