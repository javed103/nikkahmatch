// services/push.js — Web Push Notification Service
const db = require('../database');

let webpush = null;

function getWebPush() {
  if (webpush) return webpush;
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    console.warn('⚠️  VAPID keys not set — push notifications disabled');
    return null;
  }
  webpush = require('web-push');
  webpush.setVapidDetails(
    process.env.VAPID_EMAIL || 'mailto:admin@nikkahmatch.com',
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
  return webpush;
}

// ── Save push subscription ──────────────────────────
function saveSubscription(userId, subscription) {
  const { endpoint, keys } = subscription;
  const { v4: uuid } = require('uuid');
  // Upsert by endpoint
  const existing = db.prepare('SELECT id FROM push_subscriptions WHERE endpoint = ?').get(endpoint);
  if (existing) {
    db.prepare('UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ? WHERE endpoint = ?')
      .run(userId, keys?.p256dh || null, keys?.auth || null, endpoint);
  } else {
    db.prepare('INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?, ?)')
      .run(uuid(), userId, endpoint, keys?.p256dh || null, keys?.auth || null);
  }
}

// ── Remove subscription ────────────────────────────
function removeSubscription(endpoint) {
  db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
}

// ── Send to one user ───────────────────────────────
async function sendToUser(userId, payload) {
  const wp = getWebPush();
  if (!wp) return;

  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(userId);
  if (!subs.length) return;

  const data = JSON.stringify(payload);
  const results = await Promise.allSettled(subs.map(async sub => {
    try {
      await wp.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        data,
        { TTL: 60 * 60 * 24 } // 24 hour TTL
      );
    } catch (err) {
      if (err.statusCode === 410 || err.statusCode === 404) {
        // Subscription expired — remove it
        removeSubscription(sub.endpoint);
      }
      throw err;
    }
  }));
  return results;
}

// ── Notification helpers ───────────────────────────
async function notifyNewMatch(userId, matchedName) {
  return sendToUser(userId, {
    title: 'NikkahMatch 🌙',
    body: `💛 It's a match with ${matchedName}! Say Salam!`,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    url: '/?tab=matches',
    tag: 'match'
  });
}

async function notifyNewMessage(userId, senderName, preview) {
  return sendToUser(userId, {
    title: `New message from ${senderName}`,
    body: preview.length > 80 ? preview.slice(0, 80) + '...' : preview,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    url: '/?tab=matches',
    tag: 'message'
  });
}

async function notifyLike(userId, likerName) {
  return sendToUser(userId, {
    title: 'NikkahMatch 🌙',
    body: `💛 Someone liked your profile!`,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    url: '/?tab=discover',
    tag: 'like'
  });
}

module.exports = { saveSubscription, removeSubscription, sendToUser, notifyNewMatch, notifyNewMessage, notifyLike };
