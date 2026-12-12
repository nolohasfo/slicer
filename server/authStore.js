import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const USER_STORAGE_DIR = path.join(DATA_DIR, 'users');
const DB_PATH = path.join(DATA_DIR, 'db.json');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(USER_STORAGE_DIR, { recursive: true });

// Security secrets (configurable via Railway env vars)
const AUTH_SECRET = process.env.AUTH_SECRET || 'mikon_slicer_lion_king_67_hmac_secret_2026';
export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'admin@mikon.slicer').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'lionking67admin';

const IPB_EMAIL_RE = /^[^@\s]+@apps\.ipb\.ac\.id$/i;

// Simple in-memory login rate limiter (anti brute-force)
const loginAttempts = new Map(); // ip -> { count, resetAt }

export function checkLoginRateLimit(ip) {
  const now = Date.now();
  const key = ip || 'unknown';
  const rec = loginAttempts.get(key);
  if (!rec || now > rec.resetAt) {
    loginAttempts.set(key, { count: 0, resetAt: now + 15 * 60 * 1000 });
    return { allowed: true };
  }
  if (rec.count >= 12) {
    const mins = Math.ceil((rec.resetAt - now) / 60000);
    return { allowed: false, message: `Terlalu banyak percobaan login. Coba lagi dalam ${mins} menit.` };
  }
  return { allowed: true };
}

export function recordLoginFailure(ip) {
  const key = ip || 'unknown';
  const rec = loginAttempts.get(key) || { count: 0, resetAt: Date.now() + 15 * 60 * 1000 };
  rec.count += 1;
  loginAttempts.set(key, rec);
}

export function clearLoginFailure(ip) {
  loginAttempts.delete(ip || 'unknown');
}

export function isValidIpbEmail(email) {
  return IPB_EMAIL_RE.test(String(email || '').trim());
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

// Signed HMAC-SHA256 stateless token
export function signToken(payload) {
  const body = Buffer.from(
    JSON.stringify({
      ...payload,
      iat: Date.now(),
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

// Persistent JSON database
function loadDb() {
  if (!fs.existsSync(DB_PATH)) {
    const initial = { users: [], models: [], history: [], presets: [] };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    return {
      users: Array.isArray(raw.users) ? raw.users : [],
      models: Array.isArray(raw.models) ? raw.models : [],
      history: Array.isArray(raw.history) ? raw.history : [],
      presets: Array.isArray(raw.presets) ? raw.presets : [],
    };
  } catch {
    return { users: [], models: [], history: [], presets: [] };
  }
}

let db = loadDb();

function saveDb() {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

export function getUserDirs(userId) {
  const safeUid = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  const base = path.join(USER_STORAGE_DIR, safeUid);
  const stlsDir = path.join(base, 'stls');
  const gcodesDir = path.join(base, 'gcodes');
  fs.mkdirSync(stlsDir, { recursive: true });
  fs.mkdirSync(gcodesDir, { recursive: true });
  return { base, stlsDir, gcodesDir };
}

function calcDirBytes(dirPath) {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) total += calcDirBytes(full);
    else {
      try {
        total += fs.statSync(full).size;
      } catch {}
    }
  }
  return total;
}

// User operations
export function registerUser({ name, email, password }) {
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPass = String(password || '');

  if (cleanName.length < 2) throw new Error('Nama lengkap minimal 2 karakter.');
  if (!isValidIpbEmail(cleanEmail)) {
    throw new Error('Pendaftaran wajib menggunakan email @apps.ipb.ac.id');
  }
  if (cleanPass.length < 6) throw new Error('Password minimal 6 karakter.');
  if (db.users.some((u) => u.email === cleanEmail)) {
    throw new Error('Email @apps.ipb.ac.id ini sudah terdaftar. Silakan login.');
  }

  const user = {
    id: 'u_' + crypto.randomBytes(6).toString('hex'),
    name: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(cleanPass),
    role: 'user',
    createdAt: Date.now(),
    lastLoginAt: Date.now(),
  };

  db.users.push(user);
  getUserDirs(user.id);
  saveDb();

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function loginUser({ email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPass = String(password || '');

  if (!isValidIpbEmail(cleanEmail)) {
    throw new Error('Login user wajib menggunakan email @apps.ipb.ac.id');
  }

  const user = db.users.find((u) => u.email === cleanEmail);
  if (!user || !verifyPassword(cleanPass, user.passwordHash)) {
    throw new Error('Email atau password salah.');
  }

  user.lastLoginAt = Date.now();
  saveDb();

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

export function loginAdmin({ email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPass = String(password || '');

  const emailMatch = cleanEmail === ADMIN_EMAIL || cleanEmail === 'admin';
  const passA = Buffer.from(cleanPass);
  const passB = Buffer.from(ADMIN_PASSWORD);
  const passMatch = passA.length === passB.length && crypto.timingSafeEqual(passA, passB);

  if (!emailMatch || !passMatch) {
    throw new Error('Kredensial admin tidak valid.');
  }

  return {
    id: 'admin',
    name: 'Administrator',
    email: ADMIN_EMAIL,
    role: 'admin',
  };
}

export function getUserById(userId) {
  if (userId === 'admin') {
    return { id: 'admin', name: 'Administrator', email: ADMIN_EMAIL, role: 'admin' };
  }
  const u = db.users.find((item) => item.id === userId);
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}

// Model storage records
export function addStoredModel(record) {
  db.models.unshift(record);
  saveDb();
  return record;
}

export function getStoredModel(modelId) {
  return db.models.find((m) => m.id === modelId) || null;
}

export function listUserModels(userId) {
  return db.models
    .filter((m) => m.userId === userId && fs.existsSync(m.filePath))
    .map((m) => ({
      modelId: m.id,
      filename: m.originalName,
      sizeBytes: m.sizeBytes || 0,
      bounds: m.bounds,
      layFlat: m.layFlat,
      analysis: m.analysis,
      hasEmbeddedColors: m.hasEmbeddedColors,
      detectedColors: m.detectedColors,
      uploadedAt: m.uploadedAt,
      previewUrl: `/api/models/${m.id}`,
    }));
}

export function deleteStoredModel(modelId, userId, isAdmin = false) {
  const idx = db.models.findIndex((m) => m.id === modelId && (isAdmin || m.userId === userId));
  if (idx === -1) return false;
  const [removed] = db.models.splice(idx, 1);
  try {
    if (removed.filePath && fs.existsSync(removed.filePath)) fs.rmSync(removed.filePath, { force: true });
  } catch {}
  saveDb();
  return true;
}

// Slice history records
export function addSliceHistory(record) {
  db.history.unshift(record);
  saveDb();
  return record;
}

export function getSliceHistoryByJobId(jobId) {
  return db.history.find((h) => h.id === jobId) || null;
}

export function listUserHistory(userId) {
  return db.history
    .filter((h) => h.userId === userId && fs.existsSync(h.filePath))
    .map((h) => ({
      jobId: h.id,
      bedIndex: h.bedIndex ?? 0,
      downloadName: h.downloadName,
      printerId: h.printerId,
      printerName: h.printerName,
      filamentId: h.filamentId,
      sizeBytes: h.sizeBytes || 0,
      analysis: h.analysis,
      effectiveSettings: h.effectiveSettings,
      createdAt: h.createdAt,
      downloadUrl: `/api/download/${h.id}`,
      previewUrl: `/api/gcode/${h.id}/preview`,
    }));
}

export function deleteSliceHistory(jobId, userId, isAdmin = false) {
  const idx = db.history.findIndex((h) => h.id === jobId && (isAdmin || h.userId === userId));
  if (idx === -1) return false;
  const [removed] = db.history.splice(idx, 1);
  try {
    if (removed.jobDir && fs.existsSync(removed.jobDir)) {
      fs.rmSync(removed.jobDir, { recursive: true, force: true });
    } else if (removed.filePath && fs.existsSync(removed.filePath)) {
      fs.rmSync(removed.filePath, { force: true });
    }
  } catch {}
  saveDb();
  return true;
}

export function getUserStorageSummary(userId) {
  const { base } = getUserDirs(userId);
  const models = listUserModels(userId);
  const history = listUserHistory(userId);
  const totalBytes = calcDirBytes(base);
  return {
    totalBytes,
    totalMB: +(totalBytes / (1024 * 1024)).toFixed(2),
    modelCount: models.length,
    historyCount: history.length,
    models,
    history,
  };
}

// Per-user custom slicing presets
export function listUserPresets(userId) {
  return db.presets.filter((p) => p.userId === userId);
}

export function saveUserPreset(userId, { name, settings }) {
  const cleanName = String(name || '').trim();
  if (cleanName.length < 2) throw new Error('Nama preset minimal 2 karakter.');
  if (!settings || typeof settings !== 'object') throw new Error('Data preset tidak valid.');

  const preset = {
    id: 'p_' + crypto.randomBytes(5).toString('hex'),
    userId,
    name: cleanName.slice(0, 48),
    settings,
    createdAt: Date.now(),
  };
  db.presets.unshift(preset);
  saveDb();
  return preset;
}

export function deleteUserPreset(presetId, userId) {
  const idx = db.presets.findIndex((p) => p.id === presetId && p.userId === userId);
  if (idx === -1) return false;
  db.presets.splice(idx, 1);
  saveDb();
  return true;
}

// Admin operations
export function adminListUsers() {
  return db.users.map((u) => {
    const { base } = getUserDirs(u.id);
    const models = listUserModels(u.id);
    const history = listUserHistory(u.id);
    const totalBytes = calcDirBytes(base);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      modelCount: models.length,
      historyCount: history.length,
      totalBytes,
      totalMB: +(totalBytes / (1024 * 1024)).toFixed(2),
    };
  });
}

export function adminGetUserDetail(userId) {
  const u = db.users.find((item) => item.id === userId);
  if (!u) return null;
  const summary = getUserStorageSummary(u.id);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    ...summary,
  };
}

export function adminResetUserPassword(userId, newPassword) {
  const u = db.users.find((item) => item.id === userId);
  if (!u) throw new Error('User tidak ditemukan.');
  const cleanPass = String(newPassword || '').trim();
  if (cleanPass.length < 6) throw new Error('Password baru minimal 6 karakter.');
  u.passwordHash = hashPassword(cleanPass);
  saveDb();
  return { id: u.id, email: u.email, name: u.name };
}

export function adminClearUserStorage(userId) {
  const u = db.users.find((item) => item.id === userId);
  if (!u) throw new Error('User tidak ditemukan.');

  db.models = db.models.filter((m) => m.userId !== userId);
  db.history = db.history.filter((h) => h.userId !== userId);

  const { base } = getUserDirs(userId);
  try {
    fs.rmSync(base, { recursive: true, force: true });
  } catch {}
  getUserDirs(userId);
  saveDb();
  return { cleared: true, userId };
}

export function adminDeleteUser(userId) {
  const idx = db.users.findIndex((item) => item.id === userId);
  if (idx === -1) throw new Error('User tidak ditemukan.');

  db.users.splice(idx, 1);
  db.models = db.models.filter((m) => m.userId !== userId);
  db.history = db.history.filter((h) => h.userId !== userId);

  const safeUid = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
  const base = path.join(USER_STORAGE_DIR, safeUid);
  try {
    fs.rmSync(base, { recursive: true, force: true });
  } catch {}
  saveDb();
  return { deleted: true, userId };
}
