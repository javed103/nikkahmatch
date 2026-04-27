const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuid } = require('uuid');
const { authenticate, requireProfile } = require('../middleware/auth');
const db = require('../database');

const router = express.Router();

// ─── Multer Setup ─────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = `./uploads/${req.user.id}`;
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuid()}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: (parseInt(process.env.MAX_FILE_SIZE_MB) || 10) * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp'];
    if (allowed.includes(path.extname(file.originalname).toLowerCase())) cb(null, true);
    else cb(new Error('Only image files allowed'));
  }
});

// ─── Helpers ──────────────────────────────────────────
function parseProfile(p) {
  if (!p) return null;
  return {
    ...p,
    photos: JSON.parse(p.photos || '[]'),
    interests: JSON.parse(p.interests || '[]'),
    core_values: JSON.parse(p.core_values || '[]'),
  };
}

function isBlocked(profileId, targetId) {
  return db.prepare('SELECT id FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').get(profileId, targetId, targetId, profileId);
}

// ─── GET /api/profiles/discover ───────────────────────
// Returns profiles for the swipe deck
router.get('/discover', authenticate, requireProfile, (req, res) => {
  try {
    const me = req.profile;
    const { limit = 20 } = req.query;

    // Profiles the user hasn't already swiped on
    const swipedIds = db.prepare('SELECT to_id FROM likes WHERE from_id = ?')
      .all(me.id).map(r => r.to_id);
    const blockedIds = db.prepare('SELECT blocked_id FROM blocks WHERE blocker_id = ?')
      .all(me.id).map(r => r.blocked_id);

    const excludeIds = [...swipedIds, ...blockedIds, me.id];
    const placeholders = excludeIds.length > 0 ? excludeIds.map(() => '?').join(',') : "''";

    const profiles = db.prepare(`
      SELECT p.*, u.last_seen
      FROM profiles p
      JOIN users u ON u.id = p.user_id
      WHERE p.id NOT IN (${placeholders})
        AND p.gender = ?
        AND p.age BETWEEN ? AND ?
        AND u.is_active = 1
        AND u.is_banned = 0
      ORDER BY p.is_verified DESC, p.profile_score DESC, RANDOM()
      LIMIT ?
    `).all([...excludeIds, me.seeking_gender, me.seeking_age_min, me.seeking_age_max, parseInt(limit)]);

    res.json(profiles.map(parseProfile));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch profiles' });
  }
});

// ─── GET /api/profiles/explore ─────────────────────────
// Search/browse all profiles
router.get('/explore', authenticate, requireProfile, (req, res) => {
  try {
    const me = req.profile;
    const { q, ethnicity, practice, page = 1, limit = 20 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let query = `
      SELECT p.*, u.last_seen
      FROM profiles p
      JOIN users u ON u.id = p.user_id
      WHERE p.id != ?
        AND p.gender = ?
        AND u.is_active = 1
        AND u.is_banned = 0
    `;
    const params = [me.id, me.seeking_gender];

    if (q) { query += ' AND (p.name LIKE ? OR p.city LIKE ? OR p.country LIKE ?)'; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    if (ethnicity && ethnicity !== 'all') { query += ' AND p.ethnicity = ?'; params.push(ethnicity); }
    if (practice) { query += ' AND p.practice = ?'; params.push(practice); }

    query += ' ORDER BY p.is_verified DESC, p.profile_score DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), offset);

    const profiles = db.prepare(query).all(params);
    res.json(profiles.map(parseProfile));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch profiles' });
  }
});

// ─── GET /api/profiles/:id ─────────────────────────────
router.get('/:id', authenticate, (req, res) => {
  try {
    const profile = db.prepare(`
      SELECT p.*, u.last_seen FROM profiles p
      JOIN users u ON u.id = p.user_id
      WHERE p.id = ? AND u.is_active = 1
    `).get(req.params.id);

    if (!profile) return res.status(404).json({ error: 'Profile not found' });
    if (isBlocked(req.profile?.id, profile.id)) return res.status(403).json({ error: 'This profile is unavailable' });

    res.json(parseProfile(profile));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

// ─── PUT /api/profiles/me ──────────────────────────────
router.put('/me', authenticate, requireProfile, (req, res) => {
  try {
    const {
      name, age, city, country, ethnicity, practice, height, education,
      occupation, marital_status, languages, about, interests, core_values,
      seeking_age_min, seeking_age_max, seeking_distance, seeking_ethnicity,
      privacy_mode, chaperone_email, chaperone_active, latitude, longitude
    } = req.body;

    db.prepare(`
      UPDATE profiles SET
        name = COALESCE(?, name),
        age = COALESCE(?, age),
        city = COALESCE(?, city),
        country = COALESCE(?, country),
        ethnicity = COALESCE(?, ethnicity),
        practice = COALESCE(?, practice),
        height = COALESCE(?, height),
        education = COALESCE(?, education),
        occupation = COALESCE(?, occupation),
        marital_status = COALESCE(?, marital_status),
        languages = COALESCE(?, languages),
        about = COALESCE(?, about),
        interests = COALESCE(?, interests),
        core_values = COALESCE(?, core_values),
        seeking_age_min = COALESCE(?, seeking_age_min),
        seeking_age_max = COALESCE(?, seeking_age_max),
        seeking_distance = COALESCE(?, seeking_distance),
        seeking_ethnicity = COALESCE(?, seeking_ethnicity),
        privacy_mode = COALESCE(?, privacy_mode),
        chaperone_email = COALESCE(?, chaperone_email),
        chaperone_active = COALESCE(?, chaperone_active),
        latitude = COALESCE(?, latitude),
        longitude = COALESCE(?, longitude),
        updated_at = datetime('now')
      WHERE user_id = ?
    `).run(
      name, age ? parseInt(age) : null, city, country, ethnicity, practice,
      height, education, occupation, marital_status, languages, about,
      interests ? JSON.stringify(interests) : null,
      core_values ? JSON.stringify(core_values) : null,
      seeking_age_min, seeking_age_max, seeking_distance, seeking_ethnicity,
      privacy_mode !== undefined ? (privacy_mode ? 1 : 0) : null,
      chaperone_email, chaperone_active !== undefined ? (chaperone_active ? 1 : 0) : null,
      latitude, longitude,
      req.user.id
    );

    // Recalculate profile score
    const p = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.user.id);
    let score = 0;
    if (p.about) score += 20;
    if (p.photos && JSON.parse(p.photos).length > 0) score += 30;
    if (p.interests && JSON.parse(p.interests).length >= 3) score += 15;
    if (p.education) score += 10;
    if (p.occupation) score += 10;
    if (p.height) score += 5;
    if (p.is_verified) score += 10;
    db.prepare('UPDATE profiles SET profile_score = ? WHERE user_id = ?').run(score, req.user.id);

    const updated = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.user.id);
    res.json(parseProfile(updated));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// ─── POST /api/profiles/photo ──────────────────────────
router.post('/photo', authenticate, requireProfile, upload.single('photo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  try {
    const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.user.id);
    const photos = JSON.parse(profile.photos || '[]');
    const photoUrl = `/uploads/${req.user.id}/${req.file.filename}`;
    photos.push(photoUrl);

    // Set first photo as avatar
    const avatarUrl = photos[0];
    db.prepare('UPDATE profiles SET photos = ?, avatar_url = ?, updated_at = datetime("now") WHERE user_id = ?')
      .run(JSON.stringify(photos), avatarUrl, req.user.id);

    res.json({ url: photoUrl, photos });
  } catch (err) {
    res.status(500).json({ error: 'Failed to upload photo' });
  }
});

// ─── DELETE /api/profiles/photo ────────────────────────
router.delete('/photo', authenticate, requireProfile, (req, res) => {
  const { url } = req.body;
  try {
    const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.user.id);
    let photos = JSON.parse(profile.photos || '[]').filter(p => p !== url);
    const avatarUrl = photos[0] || null;
    db.prepare('UPDATE profiles SET photos = ?, avatar_url = ? WHERE user_id = ?')
      .run(JSON.stringify(photos), avatarUrl, req.user.id);

    // Delete file
    const filePath = '.' + url;
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

    res.json({ photos });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete photo' });
  }
});

module.exports = router;
