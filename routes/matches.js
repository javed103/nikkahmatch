const express = require('express');
const { v4: uuid } = require('uuid');
const { authenticate, requireProfile } = require('../middleware/auth');
const db = require('../database');

const router = express.Router();

// ─── POST /api/matches/like ────────────────────────────
router.post('/like', authenticate, requireProfile, (req, res) => {
  const { targetId, type = 'like' } = req.body;
  const me = req.profile;

  if (!targetId) return res.status(400).json({ error: 'targetId is required' });
  if (targetId === me.id) return res.status(400).json({ error: 'Cannot like yourself' });

  try {
    const target = db.prepare('SELECT * FROM profiles WHERE id = ?').get(targetId);
    if (!target) return res.status(404).json({ error: 'Profile not found' });

    // Check premium for super likes
    if (type === 'superlike' && !me.is_premium) {
      return res.status(403).json({ error: 'Super Likes require Premium membership', requiresPremium: true });
    }

    // Record the like/pass
    db.prepare(`
      INSERT OR REPLACE INTO likes (id, from_id, to_id, type) VALUES (?, ?, ?, ?)
    `).run(uuid(), me.id, targetId, type);

    // Update counters
    db.prepare('UPDATE profiles SET likes_given = likes_given + 1 WHERE id = ?').run(me.id);

    let isMatch = false;
    let conversation = null;

    if (type !== 'pass') {
      // Update target's likes_received
      db.prepare('UPDATE profiles SET likes_received = likes_received + 1 WHERE id = ?').run(targetId);

      // Check if target already liked me (mutual like = match)
      const theyLikedMe = db.prepare(`
        SELECT * FROM likes WHERE from_id = ? AND to_id = ? AND type != 'pass'
      `).get(targetId, me.id);

      if (theyLikedMe) {
        // It's a match! Create match + conversation
        isMatch = true;

        // Check if match already exists
        const existingMatch = db.prepare(`
          SELECT * FROM matches WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?)
        `).get(me.id, targetId, targetId, me.id);

        let matchId;
        if (!existingMatch) {
          matchId = uuid();
          const convId = uuid();

          db.prepare('INSERT INTO matches (id, user1_id, user2_id) VALUES (?, ?, ?)').run(matchId, me.id, targetId);
          db.prepare('INSERT INTO conversations (id, match_id) VALUES (?, ?)').run(convId, matchId);

          // Update match counts
          db.prepare('UPDATE profiles SET matches_count = matches_count + 1 WHERE id = ? OR id = ?').run(me.id, targetId);

          // Add system message
          db.prepare(`
            INSERT INTO messages (id, conversation_id, sender_id, content, type)
            VALUES (?, ?, ?, ?, 'system')
          `).run(uuid(), convId, me.id, `You and ${target.name} matched! Say As-salamu alaykum 🌙`);

          conversation = { id: convId, matchId };
        } else {
          const conv = db.prepare('SELECT * FROM conversations WHERE match_id = ?').get(existingMatch.id);
          conversation = conv ? { id: conv.id, matchId: existingMatch.id } : null;
        }
      }
    }

    res.json({ success: true, isMatch, conversation, message: isMatch ? `It's a match with ${target.name}!` : 'Like recorded' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to record like' });
  }
});

// ─── GET /api/matches ──────────────────────────────────
router.get('/', authenticate, requireProfile, (req, res) => {
  try {
    const me = req.profile;
    const matches = db.prepare(`
      SELECT 
        m.id as match_id,
        m.created_at as matched_at,
        c.id as conversation_id,
        CASE WHEN m.user1_id = ? THEN m.user2_id ELSE m.user1_id END as other_profile_id
      FROM matches m
      LEFT JOIN conversations c ON c.match_id = m.id
      WHERE m.user1_id = ? OR m.user2_id = ?
      ORDER BY m.created_at DESC
    `).all(me.id, me.id, me.id);

    const result = matches.map(m => {
      const other = db.prepare('SELECT * FROM profiles WHERE id = ?').get(m.other_profile_id);
      if (!other) return null;

      // Get last message
      const lastMsg = m.conversation_id ? db.prepare(`
        SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1
      `).get(m.conversation_id) : null;

      // Unread count
      const unread = m.conversation_id ? db.prepare(`
        SELECT COUNT(*) as cnt FROM messages 
        WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL
      `).get(m.conversation_id, me.id)?.cnt || 0 : 0;

      other.photos = JSON.parse(other.photos || '[]');
      other.interests = JSON.parse(other.interests || '[]');

      return {
        matchId: m.match_id,
        conversationId: m.conversation_id,
        matchedAt: m.matched_at,
        profile: other,
        lastMessage: lastMsg,
        unreadCount: unread
      };
    }).filter(Boolean);

    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch matches' });
  }
});

// ─── GET /api/matches/who-liked-me ─────────────────────
router.get('/who-liked-me', authenticate, requireProfile, (req, res) => {
  try {
    const me = req.profile;
    if (!me.is_premium) {
      return res.status(403).json({ error: 'Premium required to see who liked you', requiresPremium: true, count: db.prepare('SELECT COUNT(*) as cnt FROM likes WHERE to_id = ? AND type != ?').get(me.id, 'pass')?.cnt || 0 });
    }

    const likers = db.prepare(`
      SELECT p.*, l.type, l.created_at as liked_at
      FROM likes l
      JOIN profiles p ON p.id = l.from_id
      WHERE l.to_id = ? AND l.type != 'pass'
      AND l.from_id NOT IN (SELECT to_id FROM likes WHERE from_id = ?)
      ORDER BY l.created_at DESC
    `).all(me.id, me.id);

    res.json(likers.map(p => ({ ...p, photos: JSON.parse(p.photos || '[]'), interests: JSON.parse(p.interests || '[]') })));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch' });
  }
});

// ─── POST /api/matches/report ──────────────────────────
router.post('/report', authenticate, requireProfile, (req, res) => {
  const { targetId, reason, details } = req.body;
  if (!targetId || !reason) return res.status(400).json({ error: 'targetId and reason are required' });
  try {
    db.prepare('INSERT INTO reports (id, reporter_id, reported_id, reason, details) VALUES (?, ?, ?, ?, ?)')
      .run(uuid(), req.profile.id, targetId, reason, details || null);
    res.json({ message: 'Report submitted. Our team will review it.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit report' });
  }
});

// ─── POST /api/matches/block ───────────────────────────
router.post('/block', authenticate, requireProfile, (req, res) => {
  const { targetId } = req.body;
  if (!targetId) return res.status(400).json({ error: 'targetId is required' });
  try {
    db.prepare('INSERT OR IGNORE INTO blocks (id, blocker_id, blocked_id) VALUES (?, ?, ?)')
      .run(uuid(), req.profile.id, targetId);
    res.json({ message: 'User blocked' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to block user' });
  }
});

module.exports = router;
