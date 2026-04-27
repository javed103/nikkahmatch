# 🚀 NikkahMatch — VPS Deployment Guide
## Ubuntu 24.04 · Node 20 · Nginx · PM2 · Certbot

---

## WHAT YOU NEED BEFORE STARTING

- ✅ A VPS running Ubuntu 24.04 (you have this: baubridge-ai)
- ✅ Node 20.20.2 installed
- ✅ npm 10.8.2 installed
- ✅ Nginx 1.24 installed
- ✅ PM2 6.0.14 installed
- ✅ Certbot 2.9.0 installed
- ✅ A subdomain pointed at your VPS IP (e.g. match.yourdomain.com)
- ✅ A GitHub account to push your code

---

## STEP 1 — CREATE YOUR GITHUB REPO & PUSH CODE

Do this on your **local computer** (not the VPS):

```bash
# 1. Create a new repo on github.com called "nikkahmatch" (set to Private)

# 2. Enter the project folder you downloaded
cd nikkahmatch

# 3. Initialize git
git init
git add .
git commit -m "Initial commit - NikkahMatch v2.0"

# 4. Connect to your GitHub repo
git remote add origin https://github.com/YOURUSERNAME/nikkahmatch.git

# 5. Push
git branch -M main
git push -u origin main
```

---

## STEP 2 — POINT YOUR SUBDOMAIN TO THE VPS

In your **domain registrar** (Namecheap, Cloudflare, GoDaddy etc.):

1. Go to DNS settings for your domain
2. Add an **A Record**:
   - **Name/Host**: `match`  ← this creates match.yourdomain.com
   - **Value/Points to**: `YOUR_VPS_IP_ADDRESS`
   - **TTL**: 300 (or Auto)
3. Save and wait 2–10 minutes for DNS to propagate

**To check it worked:**
```bash
# On your local computer:
nslookup match.yourdomain.com
# Should show your VPS IP
```

---

## STEP 3 — CLONE THE REPO ON YOUR VPS

```bash
# SSH into your VPS
ssh root@baubridge-ai

# Create web directory
mkdir -p /var/www/nikkahmatch
cd /var/www/nikkahmatch

# Clone your repo
git clone https://github.com/YOURUSERNAME/nikkahmatch.git .

# Verify files are there
ls -la
```

---

## STEP 4 — CONFIGURE ENVIRONMENT VARIABLES

```bash
# Still inside /var/www/nikkahmatch
cp .env.example .env
nano .env
```

**Fill in these values** (the rest can stay blank for now):

```bash
PORT=3000
NODE_ENV=production

# Your subdomain URL — MUST match exactly
APP_URL=https://match.yourdomain.com

# Generate this secret:
# node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
JWT_SECRET=PASTE_YOUR_64_CHAR_RANDOM_STRING_HERE

DB_PATH=./data/nikkahmatch.db

ADMIN_EMAIL=admin@yourdomain.com
ADMIN_PASSWORD=YourStrongAdminPassword!

# Must match your subdomain exactly
ALLOWED_ORIGINS=https://match.yourdomain.com
```

**Save with:** `Ctrl+X` → `Y` → `Enter`

---

## STEP 5 — INSTALL DEPENDENCIES & SET UP DATABASE

```bash
cd /var/www/nikkahmatch

# Install all Node.js packages
npm install

# Create database + demo accounts
node setup.js
```

You should see output like:
```
✅ Database ready: /var/www/nikkahmatch/data/nikkahmatch.db
✅ Admin created: admin@yourdomain.com / YourPassword
✅ Created: Aisha Rahman
✅ Created: Fatima Khan
...
🎉 Setup complete!
```

---

## STEP 6 — START THE APP WITH PM2

```bash
cd /var/www/nikkahmatch

# Start using PM2 config (recommended)
pm2 start ecosystem.config.js

# Verify it's running — Status should be "online"
pm2 status

# Check the logs for errors
pm2 logs nikkahmatch --lines 20
```

**Expected log output:**
```
╔══════════════════════════════════════════════╗
║       🌙  NikkahMatch v2.0  Running          ║
║  App:   http://localhost:3000                 ║
║  Mode:  production                           ║
╚══════════════════════════════════════════════╝
✅ Database ready: /var/www/nikkahmatch/data/nikkahmatch.db
```

**Save PM2 to restart on server reboot:**
```bash
pm2 save
pm2 startup
# Copy and run the command it prints (it looks like: sudo env PATH=... pm2 startup ...)
```

---

## STEP 7 — CONFIGURE NGINX FOR YOUR SUBDOMAIN

```bash
# Copy the nginx config from the project
cp /var/www/nikkahmatch/nginx.conf /etc/nginx/sites-available/nikkahmatch

# Edit it — replace match.yourdomain.com with your REAL subdomain
nano /etc/nginx/sites-available/nikkahmatch
```

Change every occurrence of `match.yourdomain.com` to your actual subdomain, for example `match.baubridge.ai`:

```nginx
server_name match.baubridge.ai;
```

*(There are 3 places to change it — the `server_name` lines and the SSL cert paths)*

```bash
# Enable the site (symlink to sites-enabled)
ln -s /etc/nginx/sites-available/nikkahmatch /etc/nginx/sites-enabled/nikkahmatch

# Test config — must say "syntax is ok"
nginx -t

# Reload Nginx
systemctl reload nginx
```

At this point visiting http://match.yourdomain.com should show the app (HTTP only, not yet HTTPS).

---

## STEP 8 — ADD FREE SSL WITH CERTBOT

```bash
# Get SSL certificate for your subdomain
certbot --nginx -d match.yourdomain.com
```

When prompted:
1. Enter your **email address** (for renewal reminders)
2. Agree to Terms of Service: **Y**
3. Share email with EFF (optional): **N**
4. Certbot will automatically edit your nginx config and install the cert

**Test that HTTPS works:**
```bash
nginx -t && systemctl reload nginx
```

Now visit: **https://match.yourdomain.com** — you should see your app with a green padlock 🔒

---

## STEP 9 — VERIFY EVERYTHING WORKS

```bash
# Test the API health endpoint
curl https://match.yourdomain.com/api/health

# Expected response:
# {"status":"ok","version":"2.0.0","uptime":"...","time":"..."}

# Check PM2 is running
pm2 status

# Check Nginx is running
systemctl status nginx
```

Open your browser:
- **App**: https://match.yourdomain.com
- **Admin panel**: https://match.yourdomain.com/admin.html
- Login with your `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env`

---

## STEP 10 — UPDATING THE APP (after pushing new code)

When you make changes, push to GitHub and then pull on the VPS:

```bash
ssh root@baubridge-ai
cd /var/www/nikkahmatch
git pull origin main
npm install          # only needed if package.json changed
pm2 restart nikkahmatch
```

---

## TROUBLESHOOTING

### App won't start
```bash
pm2 logs nikkahmatch --lines 50
# Look for the error message at the bottom
```

### "Cannot find module" error
```bash
cd /var/www/nikkahmatch && npm install
pm2 restart nikkahmatch
```

### Nginx "502 Bad Gateway"
```bash
# The Node app isn't running — check:
pm2 status
pm2 restart nikkahmatch
```

### Nginx "syntax error"
```bash
nginx -t
# It will tell you exactly which line is wrong
```

### SSL certificate fails
```bash
# Make sure DNS is pointing to your VPS before running certbot
nslookup match.yourdomain.com
# Then retry:
certbot --nginx -d match.yourdomain.com
```

### App works but Socket.io chat doesn't connect
```bash
# Check ALLOWED_ORIGINS in .env matches your domain EXACTLY
# e.g. ALLOWED_ORIGINS=https://match.yourdomain.com
# No trailing slash, correct protocol (https not http)
nano /var/www/nikkahmatch/.env
pm2 restart nikkahmatch
```

### Port 3000 already in use
```bash
lsof -ti:3000 | xargs kill
pm2 restart nikkahmatch
```

---

## DAILY MANAGEMENT COMMANDS

```bash
# View live logs
pm2 logs nikkahmatch

# Restart app
pm2 restart nikkahmatch

# Stop app
pm2 stop nikkahmatch

# See memory & CPU usage
pm2 monit

# Pull new code and restart
cd /var/www/nikkahmatch && git pull && pm2 restart nikkahmatch

# Check disk usage
df -h

# Check database size
ls -lh /var/www/nikkahmatch/data/
```

---

## BACKUP YOUR DATABASE (Important!)

```bash
# Manual backup
cp /var/www/nikkahmatch/data/nikkahmatch.db /root/backup-$(date +%Y%m%d).db

# Automatic daily backup at 3am — add to crontab:
crontab -e
```

Add this line:
```
0 3 * * * cp /var/www/nikkahmatch/data/nikkahmatch.db /root/backups/nm-$(date +\%Y\%m\%d).db
```

```bash
# Create backups folder
mkdir -p /root/backups
```

---

## OPTIONAL SERVICES (Add When Ready)

### Stripe Payments
1. Create account at https://stripe.com
2. Create 3 products (weekly €7, monthly €15, 3-months €39)
3. Add to `.env`: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_*`
4. Add webhook in Stripe dashboard → `https://match.yourdomain.com/api/payments/webhook`
5. `pm2 restart nikkahmatch`

### Email (Resend — free 3000/month)
1. Create account at https://resend.com → verify your domain
2. Add to `.env`: `RESEND_API_KEY=re_xxxx` and `EMAIL_FROM=NikkahMatch <noreply@yourdomain.com>`
3. `pm2 restart nikkahmatch`

### Push Notifications
```bash
# Generate VAPID keys on VPS:
cd /var/www/nikkahmatch
node -e "require('web-push').generateVAPIDKeys().then(k=>{console.log('VAPID_PUBLIC_KEY='+k.publicKey+'\nVAPID_PRIVATE_KEY='+k.privateKey)})"
```
Copy output → paste into `.env` → `pm2 restart nikkahmatch`

---

## QUICK REFERENCE

| Thing | Location |
|-------|----------|
| App files | `/var/www/nikkahmatch/` |
| Environment config | `/var/www/nikkahmatch/.env` |
| Database | `/var/www/nikkahmatch/data/nikkahmatch.db` |
| Uploaded photos | `/var/www/nikkahmatch/uploads/` |
| Nginx config | `/etc/nginx/sites-available/nikkahmatch` |
| PM2 app logs | `pm2 logs nikkahmatch` |
| Nginx error log | `/var/log/nginx/error.log` |
| SSL certs | `/etc/letsencrypt/live/match.yourdomain.com/` |

---

*Bismillah. May Allah bless your project. 🌙*
