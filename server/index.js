import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

import {
  PRINTERS,
  DEFAULT_PRINTER_ID,
  DEFAULT_AMS_SLOTS,
  FILAMENTS,
  OPTIMIZATION_PRESETS,
  WATERMARK,
} from './profiles.js';
import {
  parseStlWithColors,
  parseStl,
  computeBounds,
  transformTriangles,
  transformStl,
  computeLayFlatRotation,
  analyzeMeshNeeds,
  combinePlacedStls,
  autoPackBeds,
} from './stlTransform.js';
import {
  analyzeGcode,
  retempGcode,
  speedupGcode,
  extractGcodePreview,
} from './gcodeHelper.js';
import { detectSlicerEngine, runOrcaSlice } from './orcaSlicer.js';
import {
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailure,
  signToken,
  verifyToken,
  registerUser,
  loginUser,
  loginAdmin,
  getUserById,
  getUserDirs,
  addStoredModel,
  getStoredModel,
  deleteStoredModel,
  addSliceHistory,
  getSliceHistoryByJobId,
  deleteSliceHistory,
  getUserStorageSummary,
  listUserPresets,
  saveUserPreset,
  deleteUserPreset,
  adminListUsers,
  adminGetUserDetail,
  adminResetUserPassword,
  adminClearUserStorage,
  adminDeleteUser,
} from './authStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const OUTPUTS_DIR = path.join(ROOT_DIR, 'outputs');
const DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

const app = express();
const allowedOrigins = (process.env.CORS_ORIGINS || 'https://sibi.uno,https://www.sibi.uno,https://slicer.sibi.uno,http://localhost:5173,http://localhost:3001')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Basic security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }
      return cb(new Error(`Origin ${origin} tidak diizinkan oleh CORS.`));
    },
  })
);
app.use(express.json({ limit: '25mb' }));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const id = crypto.randomBytes(6).toString('hex');
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${id}_${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024 },
});

function sanitizeId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

function sanitizeFilename(raw, fallback = 'model') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\.gcode$/i, '')
    .replace(/[^a-zA-Z0-9._-\s]/g, '_')
    .replace(/\s+/g, '_');
  return cleaned || fallback;
}

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (req.query?.token) return String(req.query.token).trim();
  return null;
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  const decoded = verifyToken(token);
  if (!decoded) {
    return res.status(401).json({ error: 'Sesi tidak valid atau belum login. Silakan login dengan email @apps.ipb.ac.id.' });
  }
  const user = getUserById(decoded.id);
  if (!user) {
    return res.status(401).json({ error: 'Akun tidak ditemukan atau telah dihapus.' });
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Akses ditolak. Hanya Admin yang diizinkan mengakses endpoint ini.' });
  }
  next();
}

// ==================== PUBLIC AUTH ROUTES ====================

app.post('/api/auth/register', (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress;
  const rl = checkLoginRateLimit(ip);
  if (!rl.allowed) return res.status(429).json({ error: rl.message });

  try {
    const user = registerUser(req.body || {});
    clearLoginFailure(ip);
    const token = signToken({ id: user.id, role: user.role, email: user.email });
    res.json({ token, user });
  } catch (err) {
    recordLoginFailure(ip);
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress;
  const rl = checkLoginRateLimit(ip);
  if (!rl.allowed) return res.status(429).json({ error: rl.message });

  try {
    const user = loginUser(req.body || {});
    clearLoginFailure(ip);
    const token = signToken({ id: user.id, role: user.role, email: user.email });
    res.json({ token, user });
  } catch (err) {
    recordLoginFailure(ip);
    res.status(401).json({ error: err.message });
  }
});

app.post('/api/auth/admin-login', (req, res) => {
  const ip = req.ip || req.socket?.remoteAddress;
  const rl = checkLoginRateLimit(ip);
  if (!rl.allowed) return res.status(429).json({ error: rl.message });

  try {
    const user = loginAdmin(req.body || {});
    clearLoginFailure(ip);
    const token = signToken({ id: user.id, role: 'admin', email: user.email });
    res.json({ token, user });
  } catch (err) {
    recordLoginFailure(ip);
    res.status(401).json({ error: err.message });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// ==================== HEALTH & PUBLIC CONFIG ====================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'Mikon Slicer', watermark: WATERMARK });
});

app.get('/api/config', (_req, res) => {
  const detected = detectSlicerEngine();
  res.json({
    watermark: WATERMARK,
    slicerAvailable: Boolean(detected),
    slicerEngine: detected ? detected.name : null,
    defaultPrinterId: DEFAULT_PRINTER_ID,
    printers: Object.values(PRINTERS),
    filaments: Object.values(FILAMENTS),
    presets: Object.values(OPTIMIZATION_PRESETS),
    defaultAmsSlots: DEFAULT_AMS_SLOTS,
  });
});

// ==================== USER STORAGE & HISTORY ====================

app.get('/api/user/storage', requireAuth, (req, res) => {
  try {
    res.json(getUserStorageSummary(req.user.id));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/user/models/:modelId', requireAuth, (req, res) => {
  const ok = deleteStoredModel(sanitizeId(req.params.modelId), req.user.id, req.user.role === 'admin');
  if (!ok) return res.status(404).json({ error: 'File STL tidak ditemukan.' });
  res.json({ deleted: true });
});

app.delete('/api/user/history/:jobId', requireAuth, (req, res) => {
  const ok = deleteSliceHistory(sanitizeId(req.params.jobId), req.user.id, req.user.role === 'admin');
  if (!ok) return res.status(404).json({ error: 'History slice tidak ditemukan.' });
  res.json({ deleted: true });
});

app.get('/api/user/presets', requireAuth, (req, res) => {
  res.json({ presets: listUserPresets(req.user.id) });
});

app.post('/api/user/presets', requireAuth, (req, res) => {
  try {
    const preset = saveUserPreset(req.user.id, req.body || {});
    res.json({ preset });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/user/presets/:presetId', requireAuth, (req, res) => {
  const ok = deleteUserPreset(sanitizeId(req.params.presetId), req.user.id);
  if (!ok) return res.status(404).json({ error: 'Preset tidak ditemukan.' });
  res.json({ deleted: true });
});

// ==================== ADMIN ONLY ROUTES ====================

app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
  res.json({ users: adminListUsers() });
});

app.get('/api/admin/users/:userId', requireAuth, requireAdmin, (req, res) => {
  const detail = adminGetUserDetail(sanitizeId(req.params.userId));
  if (!detail) return res.status(404).json({ error: 'User tidak ditemukan.' });
  res.json({ user: detail });
});

app.post('/api/admin/users/:userId/reset-password', requireAuth, requireAdmin, (req, res) => {
  try {
    const result = adminResetUserPassword(sanitizeId(req.params.userId), req.body?.newPassword);
    res.json({ ok: true, user: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/admin/users/:userId/storage', requireAuth, requireAdmin, (req, res) => {
  try {
    res.json(adminClearUserStorage(sanitizeId(req.params.userId)));
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

app.delete('/api/admin/users/:userId', requireAuth, requireAdmin, (req, res) => {
  try {
    res.json(adminDeleteUser(sanitizeId(req.params.userId)));
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// ==================== SLICER & STL ROUTES (PROTECTED) ====================

app.post('/api/upload-stl', requireAuth, upload.any(), (req, res) => {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'File STL tidak ditemukan.' });
    }

    const { stlsDir } = getUserDirs(req.user.id);
    const uploaded = [];

    for (const file of files) {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ext !== '.stl') {
        try { fs.unlinkSync(file.path); } catch {}
        continue;
      }

      const { triangles, hasEmbeddedColors, detectedColors } = parseStlWithColors(file.path);
      if (!triangles.length) {
        try { fs.unlinkSync(file.path); } catch {}
        continue;
      }

      const modelId = 'm_' + crypto.randomBytes(6).toString('hex');
      const safeOrig = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
      const permanentPath = path.join(stlsDir, `${modelId}_${safeOrig}`);
      fs.renameSync(file.path, permanentPath);

      const sizeBytes = fs.statSync(permanentPath).size;
      const normalized = transformTriangles(triangles, {});
      const bounds = computeBounds(normalized);
      const layFlat = computeLayFlatRotation(triangles);
      const analysis = analyzeMeshNeeds(normalized);

      const layFlatSlim = {
        rotateX: layFlat.rotateX,
        rotateY: layFlat.rotateY,
        rotateZ: layFlat.rotateZ,
        sizeX: layFlat.sizeX,
        sizeY: layFlat.sizeY,
        sizeZ: layFlat.sizeZ,
      };

      addStoredModel({
        id: modelId,
        userId: req.user.id,
        originalName: file.originalname,
        filePath: permanentPath,
        sizeBytes,
        bounds,
        layFlat: layFlatSlim,
        analysis,
        hasEmbeddedColors,
        detectedColors,
        uploadedAt: Date.now(),
      });

      uploaded.push({
        modelId,
        filename: file.originalname,
        sizeBytes,
        bounds,
        layFlat: layFlatSlim,
        analysis,
        hasEmbeddedColors,
        detectedColors,
        previewUrl: `/api/models/${modelId}`,
      });
    }

    if (!uploaded.length) {
      return res.status(400).json({ error: 'Tidak ada file .stl yang valid.' });
    }

    res.json({
      ...uploaded[0],
      models: uploaded,
    });
  } catch (err) {
    res.status(500).json({ error: `Gagal memproses STL: ${err.message}` });
  }
});

app.get('/api/models/:modelId', requireAuth, (req, res) => {
  const model = getStoredModel(sanitizeId(req.params.modelId));
  if (!model || !fs.existsSync(model.filePath)) {
    return res.status(404).json({ error: 'Model tidak ditemukan.' });
  }
  if (model.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Tidak punya izin mengakses file user lain.' });
  }
  res.sendFile(model.filePath);
});

app.post('/api/analyze-objects', requireAuth, (req, res) => {
  try {
    const { objects = [], filamentId = 'PLA' } = req.body || {};
    const results = [];
    for (const obj of objects) {
      const model = getStoredModel(sanitizeId(obj.modelId));
      if (!model || !fs.existsSync(model.filePath)) continue;
      if (model.userId !== req.user.id && req.user.role !== 'admin') continue;
      const tris = parseStl(model.filePath);
      const transformed = transformTriangles(tris, obj.transform || {});
      const analysis = analyzeMeshNeeds(transformed, { filamentId });
      results.push({ id: obj.id, modelId: obj.modelId, analysis });
    }
    res.json({ results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auto-arrange', requireAuth, (req, res) => {
  try {
    const {
      objects = [],
      printerId = DEFAULT_PRINTER_ID,
      filamentId = 'PLA',
      forceLayFlat = true,
      allowMultiBed = true,
      gap = 10,
    } = req.body || {};

    const printer = PRINTERS[printerId] || PRINTERS[DEFAULT_PRINTER_ID];
    const prepared = [];

    for (const obj of objects) {
      const model = getStoredModel(sanitizeId(obj.modelId));
      if (!model || !fs.existsSync(model.filePath)) continue;
      if (model.userId !== req.user.id && req.user.role !== 'admin') continue;

      const tris = parseStl(model.filePath);
      const baseTransform = {
        scaleX: Number(obj.transform?.scaleX) || 1,
        scaleY: Number(obj.transform?.scaleY) || 1,
        scaleZ: Number(obj.transform?.scaleZ) || 1,
        rotateX: Number(obj.transform?.rotateX) || 0,
        rotateY: Number(obj.transform?.rotateY) || 0,
        rotateZ: Number(obj.transform?.rotateZ) || 0,
        mirrorX: Boolean(obj.transform?.mirrorX),
      };

      let nextTransform = { ...baseTransform };
      let laidFlat = Boolean(obj.layFlat);

      if (forceLayFlat || obj.layFlat) {
        const lf = model.layFlat || computeLayFlatRotation(tris);
        nextTransform.rotateX = lf.rotateX;
        nextTransform.rotateY = lf.rotateY;
        nextTransform.rotateZ = lf.rotateZ;
        laidFlat = true;
      }

      const transformed = transformTriangles(tris, nextTransform);
      const bounds = computeBounds(transformed);
      const analysis = analyzeMeshNeeds(transformed, { filamentId });

      prepared.push({
        id: obj.id,
        modelId: obj.modelId,
        sizeX: bounds.sizeX,
        sizeY: bounds.sizeY,
        sizeZ: bounds.sizeZ,
        transform: nextTransform,
        layFlat: laidFlat,
        analysis,
      });
    }

    const packed = autoPackBeds(prepared, printer, {
      gap: Number(gap) || 10,
      margin: 10,
      allowMultiBed: Boolean(allowMultiBed),
    });

    const placements = packed.placements.map((p) => {
      const src = prepared.find((item) => item.id === p.id);
      const finalTransform = {
        ...src.transform,
        rotateZ: ((src.transform.rotateZ || 0) + (p.rotZAdd || 0)) % 360,
      };
      return {
        id: p.id,
        bedIndex: p.bedIndex,
        posX: p.posX,
        posY: p.posY,
        fits: p.fits,
        layFlat: src.layFlat,
        transform: finalTransform,
        analysis: src.analysis,
      };
    });

    res.json({
      bedCount: packed.bedCount,
      placements,
    });
  } catch (err) {
    res.status(500).json({ error: `Gagal auto-arrange: ${err.message}` });
  }
});

app.post('/api/slice-beds', requireAuth, async (req, res) => {
  try {
    const { beds = [], settings = {}, outputBaseName = '' } = req.body || {};
    if (!beds.length) {
      return res.status(400).json({ error: 'Tidak ada bed atau objek untuk di-slice.' });
    }

    const printer = PRINTERS[settings.printerId] || PRINTERS[DEFAULT_PRINTER_ID];
    const filament = FILAMENTS[settings.filamentId] || FILAMENTS.PLA;
    const { gcodesDir } = getUserDirs(req.user.id);
    const slicedBeds = [];

    for (const bed of beds) {
      const bedObjs = (bed.objects || []).filter((o) => {
        const m = getStoredModel(sanitizeId(o.modelId));
        return m && fs.existsSync(m.filePath) && (m.userId === req.user.id || req.user.role === 'admin');
      });
      if (!bedObjs.length) continue;

      const jobId = 'g_' + crypto.randomBytes(6).toString('hex');
      const jobDir = path.join(gcodesDir, jobId);
      fs.mkdirSync(jobDir, { recursive: true });

      const firstModel = getStoredModel(sanitizeId(bedObjs[0].modelId));
      const fallbackBase = path.basename(firstModel.originalName, path.extname(firstModel.originalName));
      const chosenBase = sanitizeFilename(bed.customName || outputBaseName, fallbackBase);
      const bedSuffix = beds.length > 1 ? `_bed${bed.bedIndex + 1}` : '';
      const preparedStlPath = path.join(jobDir, `${chosenBase}${bedSuffix}_prepared.stl`);

      const placedItems = bedObjs.map((o) => ({
        filePath: getStoredModel(sanitizeId(o.modelId)).filePath,
        transform: o.transform || {},
        posX: Number(o.posX) || 0,
        posY: Number(o.posY) || 0,
      }));

      const transformedBounds = combinePlacedStls(placedItems, preparedStlPath);

      if (
        transformedBounds.sizeX > printer.bedX + 1 ||
        transformedBounds.sizeY > printer.bedY + 1 ||
        transformedBounds.sizeZ > printer.bedZ + 1
      ) {
        return res.status(400).json({
          error: `Bed ${bed.bedIndex + 1}: ukuran gabungan (${transformedBounds.sizeX}×${transformedBounds.sizeY}×${transformedBounds.sizeZ} mm) melebihi bed ${printer.name} (${printer.bedX}×${printer.bedY}×${printer.bedZ} mm). Gunakan Auto Pecah Bed atau perkecil skala.`,
        });
      }

      const bedSettings = { ...settings };
      if (settings.autoBrimSupport !== false) {
        const anySupport = bedObjs.some((o) => Boolean(o.needsSupport));
        const maxBrim = bedObjs.reduce((acc, o) => Math.max(acc, o.needsBrim ? (Number(o.brimWidth) || 5) : 0), 0);
        bedSettings.enableSupport = Boolean(settings.enableSupport || anySupport);
        bedSettings.brimWidth = Math.max(Number(settings.brimWidth) || 0, maxBrim);
      }

      const sliceResult = await runOrcaSlice({
        stlPath: preparedStlPath,
        outputDir: jobDir,
        params: bedSettings,
      });

      // Remove intermediate prepared STL to save user storage space
      try { fs.rmSync(preparedStlPath, { force: true }); } catch {}

      const analysis = analyzeGcode(sliceResult.gcodePath, {
        filament: filament.id,
        bedX: printer.bedX,
        bedY: printer.bedY,
        bedZ: printer.bedZ,
      });

      const estCostIdr = Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr);
      const downloadName = `${chosenBase}${bedSuffix}_${printer.id}_${filament.id.toLowerCase()}.gcode`;
      const sizeBytes = fs.statSync(sliceResult.gcodePath).size;

      addSliceHistory({
        id: jobId,
        userId: req.user.id,
        bedIndex: bed.bedIndex,
        jobDir,
        filePath: sliceResult.gcodePath,
        downloadName,
        printerId: printer.id,
        printerName: printer.name,
        filamentId: filament.id,
        sizeBytes,
        effectiveSettings: sliceResult.effectiveSettings,
        analysis: { ...analysis, estCostIdr },
        createdAt: Date.now(),
      });

      slicedBeds.push({
        bedIndex: bed.bedIndex,
        jobId,
        downloadUrl: `/api/download/${jobId}`,
        previewUrl: `/api/gcode/${jobId}/preview`,
        downloadName,
        transformedBounds,
        effectiveSettings: sliceResult.effectiveSettings,
        analysis: { ...analysis, estCostIdr },
      });
    }

    if (!slicedBeds.length) {
      return res.status(400).json({ error: 'Tidak ada objek valid pada bed yang dipilih.' });
    }

    res.json({
      watermark: WATERMARK,
      beds: slicedBeds,
    });
  } catch (err) {
    console.error('[SLICE-BEDS ERROR]', err);
    res.status(500).json({ error: err.message || 'Gagal melakukan slicing multi-bed.' });
  }
});

app.get('/api/gcode/:jobId/preview', requireAuth, (req, res) => {
  try {
    const job = getSliceHistoryByJobId(sanitizeId(req.params.jobId));
    if (!job || !fs.existsSync(job.filePath)) {
      return res.status(404).json({ error: 'File G-code tidak ditemukan.' });
    }
    if (job.userId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Tidak punya izin mengakses G-code user lain.' });
    }
    const preview = extractGcodePreview(job.filePath);
    res.json({
      jobId: job.id,
      bedIndex: job.bedIndex ?? 0,
      downloadName: job.downloadName,
      ...preview,
    });
  } catch (err) {
    res.status(500).json({ error: `Gagal memuat preview G-code: ${err.message}` });
  }
});

app.post('/api/gcode/analyze', requireAuth, upload.single('file'), (req, res) => {
  try {
    const filamentId = req.body?.filamentId || 'PLA';
    const printerId = req.body?.printerId || DEFAULT_PRINTER_ID;
    const printer = PRINTERS[printerId] || PRINTERS[DEFAULT_PRINTER_ID];
    const filament = FILAMENTS[filamentId] || FILAMENTS.PLA;
    const { gcodesDir } = getUserDirs(req.user.id);

    let gcodePath;
    let jobId = sanitizeId(req.body?.jobId);
    let downloadName;

    if (req.file) {
      jobId = 'g_' + crypto.randomBytes(6).toString('hex');
      const jobDir = path.join(gcodesDir, jobId);
      fs.mkdirSync(jobDir, { recursive: true });
      downloadName = req.file.originalname;
      gcodePath = path.join(jobDir, downloadName.replace(/[^a-zA-Z0-9._-]/g, '_'));
      fs.renameSync(req.file.path, gcodePath);

      const analysis = analyzeGcode(gcodePath, {
        filament: filament.id,
        bedX: printer.bedX,
        bedY: printer.bedY,
        bedZ: printer.bedZ,
      });
      const estCostIdr = Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr);
      addSliceHistory({
        id: jobId,
        userId: req.user.id,
        bedIndex: 0,
        jobDir,
        filePath: gcodePath,
        downloadName,
        printerId: printer.id,
        printerName: printer.name,
        filamentId: filament.id,
        sizeBytes: fs.statSync(gcodePath).size,
        effectiveSettings: { printer: printer.name, filament: filament.name },
        analysis: { ...analysis, estCostIdr },
        createdAt: Date.now(),
      });
      return res.json({
        jobId,
        downloadName,
        downloadUrl: `/api/download/${jobId}`,
        previewUrl: `/api/gcode/${jobId}/preview`,
        analysis: { ...analysis, estCostIdr },
      });
    }

    const existing = jobId ? getSliceHistoryByJobId(jobId) : null;
    if (!existing || !fs.existsSync(existing.filePath)) {
      return res.status(400).json({ error: 'Upload file .gcode atau pilih hasil slice yang ada.' });
    }
    if (existing.userId !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Tidak punya izin mengakses file user lain.' });
    }

    const analysis = analyzeGcode(existing.filePath, {
      filament: filament.id,
      bedX: printer.bedX,
      bedY: printer.bedY,
      bedZ: printer.bedZ,
    });
    const estCostIdr = Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr);
    res.json({
      jobId: existing.id,
      downloadName: existing.downloadName,
      downloadUrl: `/api/download/${existing.id}`,
      previewUrl: `/api/gcode/${existing.id}/preview`,
      analysis: { ...analysis, estCostIdr },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/gcode/retemp', requireAuth, upload.single('file'), (req, res) => {
  try {
    const sourceJobId = sanitizeId(req.body?.jobId);
    const printerId = req.body?.printerId || DEFAULT_PRINTER_ID;
    const filamentId = req.body?.filamentId || 'PLA';
    const printer = PRINTERS[printerId] || PRINTERS[DEFAULT_PRINTER_ID];
    const filament = FILAMENTS[filamentId] || FILAMENTS.PLA;
    const { gcodesDir } = getUserDirs(req.user.id);

    let inPath;
    let baseName = 'model';
    if (req.file) {
      inPath = req.file.path;
      baseName = path.basename(req.file.originalname, path.extname(req.file.originalname));
    } else if (sourceJobId) {
      const job = getSliceHistoryByJobId(sourceJobId);
      if (!job || !fs.existsSync(job.filePath)) return res.status(400).json({ error: 'File G-code tidak ditemukan.' });
      if (job.userId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Akses ditolak.' });
      inPath = job.filePath;
      baseName = path.basename(job.downloadName, path.extname(job.downloadName));
    } else {
      return res.status(400).json({ error: 'File G-code tidak ditemukan.' });
    }

    const nozzle = Number(req.body.nozzle);
    const bed = Number(req.body.bed);
    const firstNozzle = req.body.firstNozzle ? Number(req.body.firstNozzle) : nozzle;
    const firstBed = req.body.firstBed ? Number(req.body.firstBed) : bed;
    if (!nozzle || !bed) return res.status(400).json({ error: 'Suhu nozzle dan bed wajib diisi.' });

    const newJobId = 'g_' + crypto.randomBytes(6).toString('hex');
    const outDir = path.join(gcodesDir, newJobId);
    fs.mkdirSync(outDir, { recursive: true });
    const downloadName = `${baseName}_retemp_${nozzle}C_${bed}C.gcode`;
    const outPath = path.join(outDir, downloadName);

    const summary = retempGcode(inPath, outPath, { nozzle, bed, firstNozzle, firstBed });
    if (req.file) try { fs.unlinkSync(req.file.path); } catch {}

    const analysis = analyzeGcode(outPath, { filament: filament.id, bedX: printer.bedX, bedY: printer.bedY, bedZ: printer.bedZ });
    const estCostIdr = Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr);

    addSliceHistory({
      id: newJobId,
      userId: req.user.id,
      bedIndex: 0,
      jobDir: outDir,
      filePath: outPath,
      downloadName,
      printerId: printer.id,
      printerName: printer.name,
      filamentId: filament.id,
      sizeBytes: fs.statSync(outPath).size,
      effectiveSettings: { printer: printer.name, filament: filament.name },
      analysis: { ...analysis, estCostIdr },
      createdAt: Date.now(),
    });

    res.json({
      jobId: newJobId,
      downloadUrl: `/api/download/${newJobId}`,
      previewUrl: `/api/gcode/${newJobId}/preview`,
      downloadName,
      summary,
      analysis: { ...analysis, estCostIdr },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/gcode/speedup', requireAuth, upload.single('file'), (req, res) => {
  try {
    const sourceJobId = sanitizeId(req.body?.jobId);
    const printerId = req.body?.printerId || DEFAULT_PRINTER_ID;
    const filamentId = req.body?.filamentId || 'PLA';
    const printer = PRINTERS[printerId] || PRINTERS[DEFAULT_PRINTER_ID];
    const filament = FILAMENTS[filamentId] || FILAMENTS.PLA;
    const { gcodesDir } = getUserDirs(req.user.id);

    let inPath;
    let baseName = 'model';
    if (req.file) {
      inPath = req.file.path;
      baseName = path.basename(req.file.originalname, path.extname(req.file.originalname));
    } else if (sourceJobId) {
      const job = getSliceHistoryByJobId(sourceJobId);
      if (!job || !fs.existsSync(job.filePath)) return res.status(400).json({ error: 'File G-code tidak ditemukan.' });
      if (job.userId !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'Akses ditolak.' });
      inPath = job.filePath;
      baseName = path.basename(job.downloadName, path.extname(job.downloadName));
    } else {
      return res.status(400).json({ error: 'File G-code tidak ditemukan.' });
    }

    const factor = Number(req.body.factor) || 1.25;
    const maxPrintMms = Number(req.body.maxPrintMms) || 150;
    const maxTravelMms = Number(req.body.maxTravelMms) || 250;
    const keepFirstLayer = req.body.keepFirstLayer !== 'false' && req.body.keepFirstLayer !== false;
    const accel = req.body.accel ? Number(req.body.accel) : null;
    const nozzleBump = Number(req.body.nozzleBump) || 0;

    const newJobId = 'g_' + crypto.randomBytes(6).toString('hex');
    const outDir = path.join(gcodesDir, newJobId);
    fs.mkdirSync(outDir, { recursive: true });
    const downloadName = `${baseName}_fast_x${factor}.gcode`;
    const outPath = path.join(outDir, downloadName);

    const summary = speedupGcode(inPath, outPath, { factor, maxPrintMms, maxTravelMms, keepFirstLayer, accel, nozzleBump });
    if (req.file) try { fs.unlinkSync(req.file.path); } catch {}

    const analysis = analyzeGcode(outPath, { filament: filament.id, bedX: printer.bedX, bedY: printer.bedY, bedZ: printer.bedZ });
    const estCostIdr = Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr);

    addSliceHistory({
      id: newJobId,
      userId: req.user.id,
      bedIndex: 0,
      jobDir: outDir,
      filePath: outPath,
      downloadName,
      printerId: printer.id,
      printerName: printer.name,
      filamentId: filament.id,
      sizeBytes: fs.statSync(outPath).size,
      effectiveSettings: { printer: printer.name, filament: filament.name },
      analysis: { ...analysis, estCostIdr },
      createdAt: Date.now(),
    });

    res.json({
      jobId: newJobId,
      downloadUrl: `/api/download/${newJobId}`,
      previewUrl: `/api/gcode/${newJobId}/preview`,
      downloadName,
      summary,
      analysis: { ...analysis, estCostIdr },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/download/:jobId', requireAuth, (req, res) => {
  const job = getSliceHistoryByJobId(sanitizeId(req.params.jobId));
  if (!job || !fs.existsSync(job.filePath)) {
    return res.status(404).json({ error: 'File G-code tidak ditemukan.' });
  }
  if (job.userId !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Tidak punya izin mengunduh file user lain.' });
  }
  const customName = req.query.name ? `${sanitizeFilename(req.query.name)}.gcode` : job.downloadName;
  res.download(job.filePath, customName);
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => {
  const detected = detectSlicerEngine();
  console.log(`\n[Mikon Slicer — ${WATERMARK}] Server berjalan di http://localhost:${PORT}`);
  console.log(`[Mikon Slicer] Slicer Engine: ${detected ? `${detected.name} (${detected.path})` : 'NOT FOUND'}`);
});
