// services/email.js — Email service using Resend
// Falls back to console.log if RESEND_API_KEY is not set (dev mode)

const FROM = process.env.EMAIL_FROM || 'NikkahMatch <noreply@nikkahmatch.com>';
const APP_URL = process.env.APP_URL || 'http://localhost:3000';

// Lazy-load Resend only when API key is present
function getResend() {
  if (!process.env.RESEND_API_KEY) return null;
  const { Resend } = require('resend');
  return new Resend(process.env.RESEND_API_KEY);
}

// ── Base HTML template ──────────────────────────────
function baseTemplate(content) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
  body{font-family:'DM Sans',Arial,sans-serif;background:#0d0500;color:#f5ead8;margin:0;padding:0}
  .wrapper{max-width:560px;margin:0 auto;padding:40px 20px}
  .card{background:#1a0a00;border:1px solid rgba(201,146,42,.2);border-radius:20px;padding:40px;text-align:center}
  .logo{font-size:32px;font-weight:700;color:#f5ead8;margin-bottom:4px}
  .logo span{color:#c9922a}
  .logo-sub{font-size:12px;letter-spacing:3px;color:#c9922a;text-transform:uppercase;margin-bottom:32px}
  .icon{font-size:48px;margin:16px 0}
  h1{font-size:24px;font-weight:700;color:#f5ead8;margin:16px 0 8px}
  p{font-size:15px;color:rgba(245,234,216,.7);line-height:1.7;margin:8px 0}
  .btn{display:inline-block;background:linear-gradient(135deg,#c9922a,#e8b84b);color:#1a0a00;font-weight:700;font-size:16px;padding:16px 32px;border-radius:12px;text-decoration:none;margin:24px 0}
  .code{background:#2a1505;border:1px solid rgba(201,146,42,.3);border-radius:12px;padding:20px;font-size:32px;font-weight:700;letter-spacing:8px;color:#e8b84b;margin:20px 0}
  .footer{font-size:12px;color:rgba(245,234,216,.3);margin-top:32px;line-height:1.7}
  hr{border:none;border-top:1px solid rgba(201,146,42,.15);margin:24px 0}
</style>
</head>
<body><div class="wrapper"><div class="card">
  <div class="logo">Nikkah<span>Match</span></div>
  <div class="logo-sub">Halal Matchmaking</div>
  ${content}
  <hr/>
  <div class="footer">
    NikkahMatch — ${APP_URL}<br/>
    You received this because you registered on NikkahMatch.<br/>
    If you didn't, please ignore this email.
  </div>
</div></div></body></html>`;
}

// ── Send function ───────────────────────────────────
async function sendEmail({ to, subject, html }) {
  const resend = getResend();
  if (!resend) {
    console.log(`\n📧 [EMAIL — Dev Mode — Would send to ${to}]\nSubject: ${subject}\n`);
    return { success: true, dev: true };
  }
  try {
    const result = await resend.emails.send({ from: FROM, to, subject, html });
    console.log(`✅ Email sent to ${to}: ${subject}`);
    return { success: true, id: result.id };
  } catch (err) {
    console.error(`❌ Email failed to ${to}:`, err.message);
    return { success: false, error: err.message };
  }
}

// ═══════════════════════════════════════════════════
//   EMAIL TEMPLATES
// ═══════════════════════════════════════════════════

// Welcome email after registration
async function sendWelcomeEmail(user, profile) {
  return sendEmail({
    to: user.email,
    subject: `As-salamu alaykum ${profile.name}! Welcome to NikkahMatch 🌙`,
    html: baseTemplate(`
      <div class="icon">🌙</div>
      <h1>As-salamu alaykum, ${profile.name}!</h1>
      <p>Welcome to NikkahMatch — the halal matchmaking app for Muslim singles worldwide.</p>
      <p>Your profile is now live. Start discovering potential matches today, inshaAllah.</p>
      <a href="${APP_URL}" class="btn">Start Discovering →</a>
      <p style="font-size:13px;color:rgba(245,234,216,.4)">
        💡 Tip: Complete your profile and add a photo to get 3× more matches
      </p>
    `)
  });
}

// Email verification
async function sendVerificationEmail(user, code) {
  return sendEmail({
    to: user.email,
    subject: 'Verify your NikkahMatch email ✉️',
    html: baseTemplate(`
      <div class="icon">✉️</div>
      <h1>Verify Your Email</h1>
      <p>Enter this code to verify your email address:</p>
      <div class="code">${code}</div>
      <p style="font-size:13px;color:rgba(245,234,216,.4)">This code expires in 15 minutes.</p>
    `)
  });
}

// New match notification
async function sendMatchEmail(user, profile, matchedProfile) {
  return sendEmail({
    to: user.email,
    subject: `💛 You matched with ${matchedProfile.name}!`,
    html: baseTemplate(`
      <div class="icon">💛</div>
      <h1>It's a Match!</h1>
      <p>As-salamu alaykum ${profile.name},</p>
      <p>You and <strong>${matchedProfile.name}</strong> have liked each other — say salam and start a conversation!</p>
      <a href="${APP_URL}/?tab=matches" class="btn">Send a Message →</a>
      <p style="font-size:13px;color:rgba(245,234,216,.4)">May Allah bless this connection 🤲</p>
    `)
  });
}

// New message notification
async function sendMessageEmail(user, profile, senderName, preview) {
  return sendEmail({
    to: user.email,
    subject: `💬 New message from ${senderName}`,
    html: baseTemplate(`
      <div class="icon">💬</div>
      <h1>New Message</h1>
      <p>As-salamu alaykum ${profile.name},</p>
      <p><strong>${senderName}</strong> sent you a message:</p>
      <div style="background:#2a1505;border-left:3px solid #c9922a;border-radius:0 12px 12px 0;padding:16px 20px;text-align:left;margin:16px 0;font-style:italic;color:rgba(245,234,216,.8)">
        "${preview.length > 100 ? preview.slice(0, 100) + '...' : preview}"
      </div>
      <a href="${APP_URL}/?tab=matches" class="btn">Reply Now →</a>
    `)
  });
}

// Password reset
async function sendPasswordResetEmail(user, resetToken) {
  const resetUrl = `${APP_URL}/reset-password?token=${resetToken}`;
  return sendEmail({
    to: user.email,
    subject: '🔐 Reset your NikkahMatch password',
    html: baseTemplate(`
      <div class="icon">🔐</div>
      <h1>Reset Your Password</h1>
      <p>You requested a password reset. Click the button below — this link expires in 1 hour.</p>
      <a href="${resetUrl}" class="btn">Reset Password →</a>
      <p style="font-size:13px;color:rgba(245,234,216,.4)">If you didn't request this, ignore this email — your password is unchanged.</p>
    `)
  });
}

// Premium subscription confirmation
async function sendPremiumConfirmEmail(user, profile, planName, expiresAt) {
  return sendEmail({
    to: user.email,
    subject: '👑 Welcome to NikkahMatch Premium!',
    html: baseTemplate(`
      <div class="icon">👑</div>
      <h1>You're Premium!</h1>
      <p>As-salamu alaykum ${profile.name},</p>
      <p>Your <strong>${planName}</strong> subscription is now active until <strong>${new Date(expiresAt).toLocaleDateString()}</strong>.</p>
      <p>You now have access to:</p>
      <div style="text-align:left;background:#2a1505;border-radius:12px;padding:20px;margin:16px 0">
        <p style="color:#e8b84b;margin:6px 0">✅ See who liked your profile</p>
        <p style="color:#e8b84b;margin:6px 0">✅ Unlimited likes & messages</p>
        <p style="color:#e8b84b;margin:6px 0">✅ 5 Super Likes per day</p>
        <p style="color:#e8b84b;margin:6px 0">✅ Advanced search filters</p>
        <p style="color:#e8b84b;margin:6px 0">✅ Profile boost included</p>
        <p style="color:#e8b84b;margin:6px 0">✅ Read receipts</p>
      </div>
      <a href="${APP_URL}" class="btn">Start Discovering →</a>
    `)
  });
}

// Wali/Chaperone invite
async function sendWaliInviteEmail(waliEmail, memberName, memberProfile) {
  return sendEmail({
    to: waliEmail,
    subject: `${memberName} has invited you as their Wali on NikkahMatch`,
    html: baseTemplate(`
      <div class="icon">👨‍👩‍👧</div>
      <h1>Wali / Chaperone Invitation</h1>
      <p>As-salamu alaykum,</p>
      <p><strong>${memberName}</strong> has invited you to act as their Wali (guardian) on NikkahMatch and oversee their conversations.</p>
      <p>As a Wali, you can view (but not send) messages in their conversations, ensuring their interactions remain appropriate and respectful of Islamic values.</p>
      <a href="${APP_URL}/wali?member=${memberProfile}" class="btn">Accept Wali Invitation →</a>
      <p style="font-size:13px;color:rgba(245,234,216,.4)">
        This is a free, read-only role. No account is required to get started.
      </p>
    `)
  });
}

module.exports = {
  sendWelcomeEmail,
  sendVerificationEmail,
  sendMatchEmail,
  sendMessageEmail,
  sendPasswordResetEmail,
  sendPremiumConfirmEmail,
  sendWaliInviteEmail,
};
