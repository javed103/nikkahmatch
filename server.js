require('dotenv').config();
const express      = require('express');
const http         = require('http');
const { Server }   = require('socket.io');
const cors         = require('cors');
const helmet       = require('helmet');
const path         = require('path');
const fs           = require('fs');
const rateLimit    = require('express-rate-limit');
const jwt          = require('jsonwebtoken');
const { v4: uuid } = require('uuid');
const compression  = require('compression');
const morgan       = require('morgan');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: {
    origin: (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(','),
    credentials: true
  }
});

const PORT = process.env.PORT || 3000;
const db   = require('./database');

// ── Ensure folders ─────────────────────────────────
['uploads', 'data'].forEach(d => {
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
});

// ── Stripe webhook needs raw body BEFORE json() ────
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));

// ── Middleware ─────────────────────────────────────
app.use(compression());
if (process.env.NODE_ENV !== 'test') app.use(morgan('combined'));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc:   ["'self'", "'unsafe-inline'", "fonts.googleapis.com"],
      fontSrc:    ["'self'", "fonts.gstatic.com"],
      imgSrc:     ["'self'", "data:", "blob:", "res.cloudinary.com", "*"],
      connectSrc: ["'self'", "ws:", "wss:"],
      scriptSrc:  ["'self'", "'unsafe-inline'"],
    }
  }
}));

const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',');
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin) || process.env.NODE_ENV !== 'production') {
      cb(null, true);
    } else {
      cb(new Error('CORS: origin not allowed'));
    }
  },
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── Rate limiters ──────────────────────────────────
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { error: 'Too many attempts, try again in 15 minutes' } });
const apiLimiter  = rateLimit({ windowMs: 60 * 1000,      max: 120 });

// ── Static files ───────────────────────────────────
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1d' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '30d' }));

// ── Routes ─────────────────────────────────────────
app.use('/api/auth',     authLimiter, require('./routes/auth'));
app.use('/api/profiles', apiLimiter,  require('./routes/profiles'));
app.use('/api/matches',  apiLimiter,  require('./routes/matches'));
app.use('/api/messages', apiLimiter,  require('./routes/messages'));
app.use('/api/boost',    apiLimiter,  require('./routes/boost'));
app.use('/api/payments', apiLimiter,  require('./routes/payments'));
app.use('/api/verify',   apiLimiter,  require('./routes/verify'));
app.use('/api/admin',    apiLimiter,  require('./routes/admin'));

// ── Health check ───────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: '2.0.0', uptime: Math.round(process.uptime()) + 's', time: new Date().toISOString() });
});

// ── SPA fallback ───────────────────────────────────
app.get('*', (req, res) => {
  if (!req.path.startsWith('/api') && !req.path.startsWith('/uploads')) {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  }
});

// ════════════════════════════════════════════════════
//   SOCKET.IO — Real-time chat
// ════════════════════════════════════════════════════
const onlineUsers = new Map();

io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) return next(new Error('No token'));
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user    = db.prepare('SELECT * FROM users WHERE id = ? AND is_active=1 AND is_banned=0').get(payload.userId);
    const profile = user ? db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(user.id) : null;
    if (!user || !profile) return next(new Error('User not found'));
    socket.userId     = user.id;
    socket.profileId  = profile.id;
    socket.profileName = profile.name;
    next();
  } catch { next(new Error('Invalid token')); }
});

io.on('connection', socket => {
  onlineUsers.set(socket.profileId, socket.id);

  // Join all existing conversation rooms
  const convs = db.prepare(`
    SELECT c.id FROM conversations c
    JOIN matches m ON m.id = c.match_id
    WHERE m.user1_id = ? OR m.user2_id = ?
  `).all(socket.profileId, socket.profileId);
  convs.forEach(c => socket.join(`conv:${c.id}`));

  io.emit('user:online', { profileId: socket.profileId });

  socket.on('message:send', async ({ conversationId, content }) => {
    if (!content?.trim() || !conversationId) return;

    const conv = db.prepare(`
      SELECT c.*, m.user1_id, m.user2_id FROM conversations c
      JOIN matches m ON m.id = c.match_id WHERE c.id = ?
    `).get(conversationId);
    if (!conv) return;
    if (conv.user1_id !== socket.profileId && conv.user2_id !== socket.profileId) return;

    const me = db.prepare('SELECT is_premium FROM profiles WHERE id = ?').get(socket.profileId);
    const cnt = db.prepare('SELECT COUNT(*) as n FROM messages WHERE conversation_id=? AND sender_id=? AND type="text"').get(conversationId, socket.profileId);
    if (!me.is_premium && cnt.n >= 5) {
      socket.emit('error:premium', { message: 'Upgrade to Premium for unlimited messages' });
      return;
    }

    const msgId = uuid();
    db.prepare('INSERT INTO messages (id, conversation_id, sender_id, content, type) VALUES (?,?,?,?,?)').run(msgId, conversationId, socket.profileId, content.trim(), 'text');
    const msg = db.prepare('SELECT m.*, p.name as sender_name, p.avatar_url as sender_avatar FROM messages m JOIN profiles p ON p.id=m.sender_id WHERE m.id=?').get(msgId);
    io.to(`conv:${conversationId}`).emit('message:new', msg);

    // Push notification if other user is offline
    try {
      const otherId = conv.user1_id === socket.profileId ? conv.user2_id : conv.user1_id;
      if (!onlineUsers.has(otherId)) {
        const otherUser = db.prepare('SELECT user_id FROM profiles WHERE id=?').get(otherId);
        if (otherUser) {
          const push = require('./services/push');
          await push.notifyNewMessage(otherUser.user_id, socket.profileName, content.trim());
        }
      }
    } catch (_) {}
  });

  socket.on('typing:start', ({ conversationId }) => socket.to(`conv:${conversationId}`).emit('typing:start', { profileId: socket.profileId, name: socket.profileName }));
  socket.on('typing:stop',  ({ conversationId }) => socket.to(`conv:${conversationId}`).emit('typing:stop',  { profileId: socket.profileId }));

  socket.on('messages:read', ({ conversationId }) => {
    db.prepare('UPDATE messages SET read_at=datetime("now") WHERE conversation_id=? AND sender_id!=? AND read_at IS NULL').run(conversationId, socket.profileId);
    socket.to(`conv:${conversationId}`).emit('messages:read', { conversationId, readBy: socket.profileId });
  });

  socket.on('join:conversation', ({ conversationId }) => socket.join(`conv:${conversationId}`));

  socket.on('disconnect', () => {
    onlineUsers.delete(socket.profileId);
    io.emit('user:offline', { profileId: socket.profileId });
  });
});

app.set('io', io);
app.set('onlineUsers', onlineUsers);

// ── Cron: expire premium daily at 2am ─────────────
try {
  require('node-cron').schedule('0 2 * * *', () => {
    const r = db.prepare("UPDATE profiles SET is_premium=0 WHERE is_premium=1 AND premium_until < datetime('now')").run();
    if (r.changes > 0) console.log(`[cron] Expired ${r.changes} premium subscription(s)`);
  });
} catch (_) {}

// ── Start ──────────────────────────────────────────
server.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════════╗
║       🌙  NikkahMatch v2.0  Running          ║
╠══════════════════════════════════════════════╣
║  App:   http://localhost:${PORT}                   ║
║  Admin: http://localhost:${PORT}/admin.html        ║
║  Mode:  ${(process.env.NODE_ENV || 'development').padEnd(36)}║
╚══════════════════════════════════════════════╝`);
});

module.exports = { app, server, io };
