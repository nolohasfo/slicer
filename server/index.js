import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

import { CREALITY_PRINTERS, FILAMENTS, OPTIMIZATION_PRESETS } from './profiles.js';
import { parseStl, computeBounds, transformStl } from './stlTransform.js';
import { analyzeGcode, retempGcode, speedupGcode } from './gcodeHelper.js';
import { detectSlicerEngine, runOrcaSlice } from './orcaSlicer.js';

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
app.use(express.json({ limit: '10mb' }));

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
  limits: { fileSize: 150 * 1024 * 1024 }, // 150 MB
});

// In-memory index of uploaded models and generated G-code jobs
const models = new Map();
const gcodeJobs = new Map();

function sanitizeId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

app.get('/api/config', (_req, res) => {
  const detected = detectSlicerEngine();
  res.json({
    slicerAvailable: Boolean(detected),
    slicerEngine: detected ? detected.name : null,
    printers: Object.values(CREALITY_PRINTERS),
    filaments: Object.values(FILAMENTS),
    presets: Object.values(OPTIMIZATION_PRESETS),
  });
});

app.post('/api/upload-stl', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'File STL tidak ditemukan.' });
    }
    const ext = path.extname(req.file.originalname).toLowerCase();
    if (ext !== '.stl') {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Saat ini hanya mendukung file .stl' });
    }

    const triangles = parseStl(req.file.path);
    if (!triangles.length) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'File STL kosong atau tidak valid.' });
    }

    const bounds = computeBounds(triangles);
    const modelId = crypto.randomBytes(6).toString('hex');
    models.set(modelId, {
      id: modelId,
      originalName: req.file.originalname,
      filePath: req.file.path,
      bounds,
      uploadedAt: Date.now(),
    });

    res.json({
      modelId,
      filename: req.file.originalname,
      bounds,
      previewUrl: `/api/models/${modelId}`,
    });
  } catch (err) {
    res.status(500).json({ error: `Gagal memproses STL: ${err.message}` });
  }
});

app.get('/api/models/:modelId', (req, res) => {
  const model = models.get(sanitizeId(req.params.modelId));
  if (!model || !fs.existsSync(model.filePath)) {
    return res.status(404).json({ error: 'Model tidak ditemukan.' });
  }
  res.sendFile(model.filePath);
});

app.post('/api/slice', async (req, res) => {
  try {
    const { modelId, transform = {}, settings = {} } = req.body || {};
    const model = models.get(sanitizeId(modelId));
    if (!model || !fs.existsSync(model.filePath)) {
      return res.status(404).json({ error: 'Model STL tidak ditemukan. Upload ulang terlebih dahulu.' });
    }

    const jobId = crypto.randomBytes(6).toString('hex');
    const jobDir = path.join(OUTPUTS_DIR, jobId);
    fs.mkdirSync(jobDir, { recursive: true });

    const baseName = path.basename(model.originalName, path.extname(model.originalName));
    const preparedStlPath = path.join(jobDir, `${baseName}_prepared.stl`);

    // Always normalize/transform STL so it is centered & flat on Z=0
    const transformedBounds = transformStl(model.filePath, preparedStlPath, {
      scaleX: Number(transform.scaleX) || 1,
      scaleY: Number(transform.scaleY) || 1,
      scaleZ: Number(transform.scaleZ) || 1,
      rotateX: Number(transform.rotateX) || 0,
      rotateY: Number(transform.rotateY) || 0,
      rotateZ: Number(transform.rotateZ) || 0,
      mirrorX: Boolean(transform.mirrorX),
    });

    const printer = CREALITY_PRINTERS[settings.printerId] || CREALITY_PRINTERS.ender3_v3_se;
    const filament = FILAMENTS[settings.filamentId] || FILAMENTS.PLA;

    if (
      transformedBounds.sizeX > printer.bedX ||
      transformedBounds.sizeY > printer.bedY ||
      transformedBounds.sizeZ > printer.bedZ
    ) {
      return res.status(400).json({
        error: `Ukuran model (${transformedBounds.sizeX}×${transformedBounds.sizeY}×${transformedBounds.sizeZ} mm) melebihi bed ${printer.name} (${printer.bedX}×${printer.bedY}×${printer.bedZ} mm). Perkecil skala terlebih dahulu.`,
      });
    }

    const sliceResult = await runOrcaSlice({
      stlPath: preparedStlPath,
      outputDir: jobDir,
      params: settings,
    });

    const analysis = analyzeGcode(sliceResult.gcodePath, {
      filament: filament.id,
      bedX: printer.bedX,
      bedY: printer.bedY,
      bedZ: printer.bedZ,
    });

    const estCostIdr = Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr);
    const downloadName = `${baseName}_${printer.id}_${filament.id.toLowerCase()}.gcode`;

    gcodeJobs.set(jobId, {
      id: jobId,
      filePath: sliceResult.gcodePath,
      downloadName,
      printerId: printer.id,
      filamentId: filament.id,
      createdAt: Date.now(),
    });

    res.json({
      jobId,
      downloadUrl: `/api/download/${jobId}`,
      downloadName,
      transformedBounds,
      effectiveSettings: sliceResult.effectiveSettings,
      analysis: {
        ...analysis,
        estCostIdr,
      },
    });
  } catch (err) {
    console.error('[SLICE ERROR]', err);
    res.status(500).json({ error: err.message || 'Gagal melakukan slicing.' });
  }
});

// Analyze uploaded G-code or existing jobId
app.post('/api/gcode/analyze', upload.single('file'), (req, res) => {
  try {
    const filamentId = req.body?.filamentId || 'PLA';
    const printerId = req.body?.printerId || 'ender3_v3_se';
    const printer = CREALITY_PRINTERS[printerId] || CREALITY_PRINTERS.ender3_v3_se;
    const filament = FILAMENTS[filamentId] || FILAMENTS.PLA;

    let gcodePath;
    let jobId = sanitizeId(req.body?.jobId);
    let downloadName;

    if (req.file) {
      gcodePath = req.file.path;
      jobId = crypto.randomBytes(6).toString('hex');
      downloadName = req.file.originalname;
      gcodeJobs.set(jobId, {
        id: jobId,
        filePath: gcodePath,
        downloadName,
        printerId: printer.id,
        filamentId: filament.id,
        createdAt: Date.now(),
      });
    } else if (jobId && gcodeJobs.has(jobId)) {
      const job = gcodeJobs.get(jobId);
      gcodePath = job.filePath;
      downloadName = job.downloadName;
    } else {
      return res.status(400).json({ error: 'Upload file .gcode atau pilih hasil slice yang ada.' });
    }

    const analysis = analyzeGcode(gcodePath, {
      filament: filament.id,
      bedX: printer.bedX,
      bedY: printer.bedY,
      bedZ: printer.bedZ,
    });

    const estCostIdr = Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr);
    res.json({
      jobId,
      downloadName,
      downloadUrl: `/api/download/${jobId}`,
      analysis: { ...analysis, estCostIdr },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Retemp existing job or uploaded G-code
app.post('/api/gcode/retemp', upload.single('file'), (req, res) => {
  try {
    const sourceJobId = sanitizeId(req.body?.jobId);
    const printerId = req.body?.printerId || 'ender3_v3_se';
    const filamentId = req.body?.filamentId || 'PLA';
    const printer = CREALITY_PRINTERS[printerId] || CREALITY_PRINTERS.ender3_v3_se;
    const filament = FILAMENTS[filamentId] || FILAMENTS.PLA;

    let inPath;
    let baseName = 'model';
    if (req.file) {
      inPath = req.file.path;
      baseName = path.basename(req.file.originalname, path.extname(req.file.originalname));
    } else if (sourceJobId && gcodeJobs.has(sourceJobId)) {
      const job = gcodeJobs.get(sourceJobId);
      inPath = job.filePath;
      baseName = path.basename(job.downloadName, path.extname(job.downloadName));
    } else {
      return res.status(400).json({ error: 'File G-code tidak ditemukan.' });
    }

    const nozzle = Number(req.body.nozzle);
    const bed = Number(req.body.bed);
    const firstNozzle = req.body.firstNozzle ? Number(req.body.firstNozzle) : nozzle;
    const firstBed = req.body.firstBed ? Number(req.body.firstBed) : bed;

    if (!nozzle || !bed) {
      return res.status(400).json({ error: 'Suhu nozzle dan bed wajib diisi.' });
    }

    const newJobId = crypto.randomBytes(6).toString('hex');
    const outDir = path.join(OUTPUTS_DIR, newJobId);
    fs.mkdirSync(outDir, { recursive: true });
    const downloadName = `${baseName}_retemp_${nozzle}C_${bed}C.gcode`;
    const outPath = path.join(outDir, downloadName);

    const summary = retempGcode(inPath, outPath, { nozzle, bed, firstNozzle, firstBed });
    const analysis = analyzeGcode(outPath, {
      filament: filament.id,
      bedX: printer.bedX,
      bedY: printer.bedY,
      bedZ: printer.bedZ,
    });

    gcodeJobs.set(newJobId, {
      id: newJobId,
      filePath: outPath,
      downloadName,
      printerId: printer.id,
      filamentId: filament.id,
      createdAt: Date.now(),
    });

    res.json({
      jobId: newJobId,
      downloadUrl: `/api/download/${newJobId}`,
      downloadName,
      summary,
      analysis: {
        ...analysis,
        estCostIdr: Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Speedup existing job or uploaded G-code
app.post('/api/gcode/speedup', upload.single('file'), (req, res) => {
  try {
    const sourceJobId = sanitizeId(req.body?.jobId);
    const printerId = req.body?.printerId || 'ender3_v3_se';
    const filamentId = req.body?.filamentId || 'PLA';
    const printer = CREALITY_PRINTERS[printerId] || CREALITY_PRINTERS.ender3_v3_se;
    const filament = FILAMENTS[filamentId] || FILAMENTS.PLA;

    let inPath;
    let baseName = 'model';
    if (req.file) {
      inPath = req.file.path;
      baseName = path.basename(req.file.originalname, path.extname(req.file.originalname));
    } else if (sourceJobId && gcodeJobs.has(sourceJobId)) {
      const job = gcodeJobs.get(sourceJobId);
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

    const newJobId = crypto.randomBytes(6).toString('hex');
    const outDir = path.join(OUTPUTS_DIR, newJobId);
    fs.mkdirSync(outDir, { recursive: true });
    const downloadName = `${baseName}_fast_x${factor}.gcode`;
    const outPath = path.join(outDir, downloadName);

    const summary = speedupGcode(inPath, outPath, {
      factor,
      maxPrintMms,
      maxTravelMms,
      keepFirstLayer,
      accel,
      nozzleBump,
    });
    const analysis = analyzeGcode(outPath, {
      filament: filament.id,
      bedX: printer.bedX,
      bedY: printer.bedY,
      bedZ: printer.bedZ,
    });

    gcodeJobs.set(newJobId, {
      id: newJobId,
      filePath: outPath,
      downloadName,
      printerId: printer.id,
      filamentId: filament.id,
      createdAt: Date.now(),
    });

    res.json({
      jobId: newJobId,
      downloadUrl: `/api/download/${newJobId}`,
      downloadName,
      summary,
      analysis: {
        ...analysis,
        estCostIdr: Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/download/:jobId', (req, res) => {
  const job = gcodeJobs.get(sanitizeId(req.params.jobId));
  if (!job || !fs.existsSync(job.filePath)) {
    return res.status(404).json({ error: 'File G-code tidak ditemukan.' });
  }
  res.download(job.filePath, job.downloadName);
});

// Serve built frontend if available
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// Periodic cleanup of temp uploads/outputs older than 2 hours
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, m] of models.entries()) {
    if (m.uploadedAt < cutoff) {
      try { fs.rmSync(m.filePath, { force: true }); } catch {}
      models.delete(id);
    }
  }
  for (const [id, j] of gcodeJobs.entries()) {
    if (j.createdAt < cutoff) {
      try { fs.rmSync(path.dirname(j.filePath), { recursive: true, force: true }); } catch {}
      gcodeJobs.delete(id);
    }
  }
}, 30 * 60 * 1000).unref();

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => {
  const detected = detectSlicerEngine();
  console.log(`\n[STL Slicer Web] Server berjalan di http://localhost:${PORT}`);
  console.log(`[STL Slicer Web] Slicer Engine: ${detected ? `${detected.name} (${detected.path})` : 'NOT FOUND'}`);
});
