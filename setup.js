// setup.js — Run once to create admin + demo profiles
// Usage: node setup.js
require('dotenv').config();
const bcrypt       = require('bcryptjs');
const { v4: uuid } = require('uuid');
const db           = require('./database');

async function seed() {
  console.log('\n🌱 Setting up NikkahMatch database...\n');

  // ── Admin ────────────────────────────────────────
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@nikkahmatch.com';
  const adminPass  = process.env.ADMIN_PASSWORD || 'Admin123!';

  if (!db.prepare('SELECT id FROM users WHERE email=?').get(adminEmail)) {
    const hash    = await bcrypt.hash(adminPass, 12);
    const adminId = uuid();
    db.prepare('INSERT INTO users (id,email,password,role,email_verified) VALUES (?,?,?,"admin",1)').run(adminId, adminEmail, hash);
    db.prepare('INSERT INTO profiles (id,user_id,name,gender,age,city,country,seeking_gender,is_verified,is_premium,practice,profile_score) VALUES (?,?,"Admin","brother",30,"London","UK","sister",1,1,"Practising",100)').run(uuid(), adminId);
    console.log(`✅  Admin created: ${adminEmail} / ${adminPass}`);
  } else {
    console.log('ℹ️   Admin already exists');
  }

  // ── Demo profiles ─────────────────────────────────
  const demos = [
    { email:'aisha@demo.com',    name:'Aisha Rahman',     gender:'sister', age:24, city:'Berlin',     country:'Germany',     eth:'Arab',          practice:'Practising',            about:'Graphic designer who loves Arabic calligraphy and Yemeni cooking. Looking for a kind, practising brother inshaAllah.' },
    { email:'fatima@demo.com',   name:'Fatima Khan',      gender:'sister', age:26, city:'London',     country:'UK',          eth:'South Asian',   practice:'Practising',            about:'Junior doctor from Lahore. Serious about finding a deen-conscious partner.' },
    { email:'maryam@demo.com',   name:'Maryam Yilmaz',   gender:'sister', age:23, city:'Rotterdam',  country:'Netherlands', eth:'Turkish',       practice:'Practising',            about:'Architecture student. I wear hijab and value strong faith above all else.' },
    { email:'zainab@demo.com',   name:'Zainab Benali',   gender:'sister', age:28, city:'Paris',      country:'France',      eth:'North African', practice:'Moderately Practising', about:'Entrepreneur running a modest fashion brand. Looking for a mature, ambitious partner.' },
    { email:'khadijah@demo.com', name:'Khadijah Okonkwo',gender:'sister', age:25, city:'Dubai',      country:'UAE',         eth:'African',       practice:'Practising',            about:'Aspiring lawyer in Dubai. Ready for Nikkah inshaAllah.' },
    { email:'omar@demo.com',     name:'Omar Hassan',     gender:'brother', age:27, city:'Amsterdam',  country:'Netherlands', eth:'Arab',          practice:'Practising',            about:'Software engineer passionate about sustainable tech and family values.' },
    { email:'ibrahim@demo.com',  name:'Ibrahim Malik',   gender:'brother', age:29, city:'Birmingham', country:'UK',          eth:'South Asian',   practice:'Practising',            about:'Doctor who loves cooking, hiking and community work. Ready to start a family inshaAllah.' },
    { email:'yusuf@demo.com',    name:'Yusuf Al-Rashid', gender:'brother', age:31, city:'Toronto',    country:'Canada',      eth:'Arab',          practice:'Practising',            about:'Software architect born in Jordan, living in Toronto. Practising and family-oriented.' },
  ];

  const demoPass = await bcrypt.hash('Demo123!', 12);
  for (const d of demos) {
    if (db.prepare('SELECT id FROM users WHERE email=?').get(d.email)) {
      console.log(`ℹ️   ${d.name} already exists`);
      continue;
    }
    const uid = uuid(), pid = uuid();
    db.prepare('INSERT INTO users (id,email,password,email_verified) VALUES (?,?,?,1)').run(uid, d.email, demoPass);
    db.prepare(`
      INSERT INTO profiles (id,user_id,name,gender,age,city,country,ethnicity,practice,seeking_gender,about,is_verified,profile_score)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,1,80)
    `).run(pid, uid, d.name, d.gender, d.age, d.city, d.country, d.eth, d.practice, d.gender==='brother'?'sister':'brother', d.about);
    console.log(`✅  Created: ${d.name}`);
  }

  console.log('\n🎉 Setup complete!\n');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('  Admin:   ' + adminEmail);
  console.log('  Pass:    ' + adminPass);
  console.log('  ─────────────────────────────────');
  console.log('  Demo accounts (password: Demo123!):');
  demos.forEach(d => console.log(`  ${d.email}`));
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
  process.exit(0);
}

seed().catch(err => { console.error('Setup failed:', err); process.exit(1); });
