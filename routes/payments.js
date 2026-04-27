// routes/payments.js — Stripe Subscription + Webhook
const express = require('express');
const { authenticate, requireProfile } = require('../middleware/auth');
const db = require('../database');

const router = express.Router();

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  return require('stripe')(process.env.STRIPE_SECRET_KEY);
}

const PLANS = {
  weekly:   { name: '1 Week Premium',   days: 7,   priceId: process.env.STRIPE_PRICE_WEEKLY,   amount: '€7' },
  monthly:  { name: '1 Month Premium',  days: 30,  priceId: process.env.STRIPE_PRICE_MONTHLY,  amount: '€15' },
  '3months':{ name: '3 Month Premium',  days: 90,  priceId: process.env.STRIPE_PRICE_3MONTHS,  amount: '€39' },
};

// ─── GET /api/payments/plans ──────────────────────
router.get('/plans', (req, res) => {
  res.json({
    plans: Object.entries(PLANS).map(([id, p]) => ({ id, ...p, priceId: undefined })),
    stripeConfigured: !!process.env.STRIPE_SECRET_KEY
  });
});

// ─── GET /api/payments/vapid-public-key ──────────
router.get('/vapid-public-key', (req, res) => {
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY || null });
});

// ─── POST /api/payments/create-checkout ──────────
// Creates a Stripe Checkout session and returns the URL
router.post('/create-checkout', authenticate, requireProfile, async (req, res) => {
  const { plan } = req.body;
  const stripe = getStripe();

  if (!stripe) {
    return res.status(503).json({ error: 'Payments not configured yet. Set STRIPE_SECRET_KEY in .env' });
  }

  const planData = PLANS[plan];
  if (!planData) return res.status(400).json({ error: 'Invalid plan' });
  if (!planData.priceId) return res.status(503).json({ error: `Price ID for ${plan} not configured in .env` });

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{ price: planData.priceId, quantity: 1 }],
      mode: 'payment', // Use 'subscription' for recurring
      success_url: `${process.env.APP_URL || 'http://localhost:3000'}/?premium=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.APP_URL || 'http://localhost:3000'}/?premium=cancelled`,
      customer_email: req.user.email,
      metadata: {
        userId: req.user.id,
        profileId: req.profile.id,
        plan,
        days: planData.days,
      },
      locale: 'auto',
    });

    res.json({ url: session.url, sessionId: session.id });
  } catch (err) {
    console.error('Stripe checkout error:', err);
    res.status(500).json({ error: 'Failed to create checkout session: ' + err.message });
  }
});

// ─── POST /api/payments/webhook ──────────────────
// Stripe calls this after successful payment
// Must use raw body — configured in server.js before json middleware
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const stripe = getStripe();
  if (!stripe) return res.status(503).send('Stripe not configured');

  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Handle the event
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const { userId, plan, days } = session.metadata || {};

    if (userId && days) {
      const daysInt = parseInt(days);
      db.prepare(`
        UPDATE profiles 
        SET is_premium = 1, premium_until = datetime('now', '+${daysInt} days')
        WHERE user_id = ?
      `).run(userId);

      console.log(`✅ Premium activated for user ${userId} — ${plan} (${days} days)`);

      // Send confirmation email
      try {
        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
        const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(userId);
        if (user && profile) {
          const planData = PLANS[plan];
          const expiresAt = new Date(Date.now() + daysInt * 86400000).toISOString();
          const { sendPremiumConfirmEmail } = require('../services/email');
          await sendPremiumConfirmEmail(user, profile, planData?.name || plan, expiresAt);
        }
      } catch (emailErr) {
        console.error('Premium email error:', emailErr.message);
      }
    }
  }

  if (event.type === 'customer.subscription.deleted') {
    // Subscription cancelled — revoke premium
    const sub = event.data.object;
    const userId = sub.metadata?.userId;
    if (userId) {
      db.prepare('UPDATE profiles SET is_premium = 0, premium_until = NULL WHERE user_id = ?').run(userId);
      console.log(`Premium removed for user ${userId} — subscription cancelled`);
    }
  }

  res.json({ received: true });
});

// ─── POST /api/payments/push-subscribe ───────────
router.post('/push-subscribe', authenticate, async (req, res) => {
  const { subscription } = req.body;
  if (!subscription) return res.status(400).json({ error: 'No subscription data' });
  try {
    const { saveSubscription } = require('../services/push');
    saveSubscription(req.user.id, subscription);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save subscription' });
  }
});

// ─── DELETE /api/payments/push-subscribe ─────────
router.delete('/push-subscribe', authenticate, (req, res) => {
  const { endpoint } = req.body;
  if (endpoint) {
    const { removeSubscription } = require('../services/push');
    removeSubscription(endpoint);
  }
  res.json({ success: true });
});

// ─── POST /api/payments/check-premium ────────────
// Called on return from Stripe to verify premium status
router.get('/verify-premium', authenticate, requireProfile, (req, res) => {
  const profile = db.prepare('SELECT is_premium, premium_until FROM profiles WHERE user_id = ?').get(req.user.id);

  // Check if premium has expired
  if (profile.is_premium && profile.premium_until) {
    const expired = new Date(profile.premium_until) < new Date();
    if (expired) {
      db.prepare('UPDATE profiles SET is_premium = 0 WHERE user_id = ?').run(req.user.id);
      profile.is_premium = 0;
    }
  }

  res.json({
    isPremium: !!profile.is_premium,
    premiumUntil: profile.premium_until,
  });
});

module.exports = router;
