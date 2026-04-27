const express = require('express');
const { v4: uuid } = require('uuid');
const { authenticate, requireProfile } = require('../middleware/auth');
const db = require('../database');

const router = express.Router();

// Verify user is part of conversation
function canAccessConversation(profileId, conversationId) {
  const conv = db.prepare(`
    SELECT c.*, m.user1_id, m.user2_id 
    FROM conversations c
    JOIN matches m ON m.id = c.match_id
    WHERE c.id = ?
  `).get(conversationId);
  if (!conv) return null;
  if (conv.user1_id !== profileId && conv.user2_id !== profileId) return null;
  return conv;
}

// ─── GET /api/messages/:conversationId ────────────────
router.get('/:conversationId', authenticate, requireProfile, (req, res) => {
  const { conversationId } = req.params;
  const { page = 1, limit = 50 } = req.query;

  try {
    const conv = canAccessConversation(req.profile.id, conversationId);
    if (!conv) return res.status(403).json({ error: 'Access denied' });

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const messages = db.prepare(`
      SELECT m.*, p.name as sender_name, p.avatar_url as sender_avatar
      FROM messages m
      JOIN profiles p ON p.id = m.sender_id
      WHERE m.conversation_id = ?
      ORDER BY m.created_at DESC
      LIMIT ? OFFSET ?
    `).all(conversationId, parseInt(limit), offset);

    // Mark messages as read
    db.prepare(`
      UPDATE messages SET read_at = datetime('now')
      WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL
    `).run(conversationId, req.profile.id);

    res.json(messages.reverse());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

// ─── POST /api/messages/:conversationId ───────────────
router.post('/:conversationId', authenticate, requireProfile, (req, res) => {
  const { conversationId } = req.params;
  const { content, type = 'text' } = req.body;

  if (!content?.trim()) return res.status(400).json({ error: 'Message cannot be empty' });

  try {
    const conv = canAccessConversation(req.profile.id, conversationId);
    if (!conv) return res.status(403).json({ error: 'Access denied' });

    // Check premium for unlimited messaging (demo: allow first 5 messages free)
    const msgCount = db.prepare('SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ? AND sender_id = ? AND type = "text"').get(conversationId, req.profile.id);
    if (!req.profile.is_premium && msgCount.cnt >= 5) {
      return res.status(403).json({ error: 'Upgrade to Premium to send unlimited messages', requiresPremium: true });
    }

    const msgId = uuid();
    db.prepare(`
      INSERT INTO messages (id, conversation_id, sender_id, content, type) VALUES (?, ?, ?, ?, ?)
    `).run(msgId, conversationId, req.profile.id, content.trim(), type);

    const message = db.prepare(`
      SELECT m.*, p.name as sender_name, p.avatar_url as sender_avatar
      FROM messages m JOIN profiles p ON p.id = m.sender_id
      WHERE m.id = ?
    `).get(msgId);

    res.status(201).json(message);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to send message' });
  }
});

module.exports = router;
