require('dotenv').config();
'use strict';
const express = require('express');
const session = require('express-session');
const SQLiteStore = require('connect-sqlite3')(session);
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const UPLOADS = path.join(ROOT, 'uploads');
for (const dir of [DATA, UPLOADS]) fs.mkdirSync(dir, { recursive: true });
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  console.error('Brak SESSION_SECRET (minimum 32 znaki). Skopiuj .env.example do .env i ustaw własny sekret.');
  process.exit(1);
}
if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12) {
  console.error('Ustaw ADMIN_PASSWORD o długości co najmniej 12 znaków.');
  process.exit(1);
}

const db = new Database(path.join(DATA, '306.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    image TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS admin (id INTEGER PRIMARY KEY CHECK(id=1), password_hash TEXT NOT NULL);
`);
const count = db.prepare('SELECT COUNT(*) AS n FROM projects').get().n;
if (!count) {
  const insert = db.prepare('INSERT INTO projects (title,category,description,image) VALUES (?,?,?,?)');
  insert.run('Forma / 01','Branding','Koncepcja identyfikacji wizualnej','');
  insert.run('Obiekt cyfrowy','Digital','Eksploracja formy i koloru','');
  insert.run('Rytm typografii','Plakat','Seria plakatów eksperymentalnych','');
}
const passwordHash = bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12);
const currentAdmin = db.prepare('SELECT password_hash FROM admin WHERE id=1').get();
if (!currentAdmin) db.prepare('INSERT INTO admin (id,password_hash) VALUES (1,?)').run(passwordHash);
else if (process.env.RESET_ADMIN_PASSWORD === 'true') db.prepare('UPDATE admin SET password_hash=? WHERE id=1').run(passwordHash);

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(session({
  store: new SQLiteStore({ db: 'sessions.sqlite', dir: DATA }),
  name: '306.sid', secret: process.env.SESSION_SECRET,
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 60 * 60 * 1000 }
}));
app.use('/uploads', express.static(UPLOADS, { maxAge: '7d', immutable: true }));
app.use(express.static(path.join(ROOT, 'public')));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false, message: { error: 'Zbyt wiele prób logowania. Spróbuj ponownie za 15 minut.' } });
const requireAdmin = (req, res, next) => req.session && req.session.admin ? next() : res.status(401).json({ error: 'Wymagane logowanie administratora.' });
const imageStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${require('crypto').randomBytes(8).toString('hex')}${file.safeExt}`)
});
const upload = multer({ storage: imageStorage, limits: { fileSize: 8 * 1024 * 1024 }, fileFilter: (_req, file, cb) => {
  const allowed = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
  if (!allowed[file.mimetype]) return cb(new Error('Dozwolone formaty: JPG, PNG, WEBP, GIF.'));
  file.safeExt = allowed[file.mimetype]; cb(null, true);
} });

app.get('/api/public', (_req, res) => {
  const settings = db.prepare('SELECT value FROM settings WHERE id=1').get();
  const projects = db.prepare('SELECT id,title,category,description AS desc,image FROM projects ORDER BY id DESC').all();
  res.json({ settings: settings ? JSON.parse(settings.value) : null, projects });
});
app.get('/api/auth/status', (req, res) => res.json({ authenticated: !!(req.session && req.session.admin) }));
app.post('/api/auth/login', loginLimiter, (req, res, next) => {
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const admin = db.prepare('SELECT password_hash FROM admin WHERE id=1').get();
  if (!bcrypt.compareSync(password, admin.password_hash)) return res.status(401).json({ error: 'Nieprawidłowe hasło.' });
  req.session.regenerate(err => {
    if (err) return next(err);
    req.session.admin = true;
    req.session.save(err2 => err2 ? next(err2) : res.json({ ok: true }));
  });
});
app.post('/api/auth/logout', requireAdmin, (req, res, next) => req.session.destroy(err => err ? next(err) : res.clearCookie('306.sid', { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production' }).json({ ok: true })));
app.put('/api/settings', requireAdmin, (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ error: 'Nieprawidłowe ustawienia.' });
  const value = JSON.stringify(req.body);
  if (value.length > 100000) return res.status(413).json({ error: 'Konfiguracja jest za duża.' });
  db.prepare('INSERT INTO settings (id,value) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(value);
  res.json({ ok: true });
});
app.post('/api/projects', requireAdmin, upload.single('image'), (req, res) => {
  const title = String(req.body.title || '').trim();
  if (!title || title.length > 140) return res.status(400).json({ error: 'Nazwa pracy jest wymagana (maks. 140 znaków).' });
  const category = String(req.body.category || 'Inne').trim().slice(0, 60) || 'Inne';
  const description = String(req.body.description || '').trim().slice(0, 500);
  const image = req.file ? `/uploads/${req.file.filename}` : '';
  const info = db.prepare('INSERT INTO projects (title,category,description,image) VALUES (?,?,?,?)').run(title, category, description, image);
  res.status(201).json({ id: Number(info.lastInsertRowid), title, category, desc: description, image });
});
app.put('/api/projects/:id', requireAdmin, upload.single('image'), (req, res) => {
  const id = Number(req.params.id);
  const old = db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  if (!old) return res.status(404).json({ error: 'Nie znaleziono projektu.' });
  const title = String(req.body.title || '').trim();
  if (!title || title.length > 140) return res.status(400).json({ error: 'Nazwa pracy jest wymagana (maks. 140 znaków).' });
  const category = String(req.body.category || 'Inne').trim().slice(0, 60) || 'Inne';
  const description = String(req.body.description || '').trim().slice(0, 500);
  const image = req.file ? `/uploads/${req.file.filename}` : old.image;
  db.prepare('UPDATE projects SET title=?,category=?,description=?,image=? WHERE id=?').run(title, category, description, image, id);
  res.json({ id, title, category, desc: description, image });
});
app.delete('/api/projects/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const old = db.prepare('SELECT image FROM projects WHERE id=?').get(id);
  if (!old) return res.status(404).json({ error: 'Nie znaleziono projektu.' });
  db.prepare('DELETE FROM projects WHERE id=?').run(id);
  if (old.image.startsWith('/uploads/')) fs.unlink(path.join(UPLOADS, path.basename(old.image)), () => {});
  res.json({ ok: true });
});
app.use((err, _req, res, _next) => {
  console.error(err.message);
  const status = err instanceof multer.MulterError ? (err.code === 'LIMIT_FILE_SIZE' ? 413 : 400) : 400;
  res.status(status).json({ error: err.message || 'Wystąpił błąd serwera.' });
});
app.listen(PORT, () => console.log(`306 portfolio działa: http://localhost:${PORT}`));
