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

const models = new Map();
const gcodeJobs = new Map();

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

// Upload 1 or multiple STL files
app.post('/api/upload-stl', upload.any(), (req, res) => {
  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'File STL tidak ditemukan.' });
    }

    const uploaded = [];
    for (const file of files) {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ext !== '.stl') {
        fs.unlinkSync(file.path);
        continue;
      }

      const { triangles, hasEmbeddedColors, detectedColors } = parseStlWithColors(file.path);
      if (!triangles.length) {
        fs.unlinkSync(file.path);
        continue;
      }

      const normalized = transformTriangles(triangles, {});
      const bounds = computeBounds(normalized);
      const layFlat = computeLayFlatRotation(triangles);
      const analysis = analyzeMeshNeeds(normalized);
      const modelId = crypto.randomBytes(6).toString('hex');

      models.set(modelId, {
        id: modelId,
        originalName: file.originalname,
        filePath: file.path,
        bounds,
        layFlat,
        hasEmbeddedColors,
        detectedColors,
        uploadedAt: Date.now(),
      });

      uploaded.push({
        modelId,
        filename: file.originalname,
        bounds,
        layFlat: {
          rotateX: layFlat.rotateX,
          rotateY: layFlat.rotateY,
          rotateZ: layFlat.rotateZ,
          sizeX: layFlat.sizeX,
          sizeY: layFlat.sizeY,
          sizeZ: layFlat.sizeZ,
        },
        analysis,
        hasEmbeddedColors,
        detectedColors,
        previewUrl: `/api/models/${modelId}`,
      });
    }

    if (!uploaded.length) {
      return res.status(400).json({ error: 'Tidak ada file .stl yang valid.' });
    }

    // Backwards-compatible: spread first model fields + include `models` array
    res.json({
      ...uploaded[0],
      models: uploaded,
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

// Re-analyze brim & support needs for objects after transform/rotation/filament change
app.post('/api/analyze-objects', (req, res) => {
  try {
    const { objects = [], filamentId = 'PLA' } = req.body || {};
    const results = [];
    for (const obj of objects) {
      const model = models.get(sanitizeId(obj.modelId));
      if (!model || !fs.existsSync(model.filePath)) continue;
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

// Auto Placement (with Auto Lay-Flat) & Auto Multi-Bed Split
app.post('/api/auto-arrange', (req, res) => {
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
      const model = models.get(sanitizeId(obj.modelId));
      if (!model || !fs.existsSync(model.filePath)) continue;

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

// Slice 1 or multiple beds into separate G-code files
app.post('/api/slice-beds', async (req, res) => {
  try {
    const { beds = [], settings = {}, outputBaseName = '' } = req.body || {};
    if (!beds.length) {
      return res.status(400).json({ error: 'Tidak ada bed atau objek untuk di-slice.' });
    }

    const printer = PRINTERS[settings.printerId] || PRINTERS[DEFAULT_PRINTER_ID];
    const filament = FILAMENTS[settings.filamentId] || FILAMENTS.PLA;
    const slicedBeds = [];

    for (const bed of beds) {
      const bedObjs = (bed.objects || []).filter((o) => models.has(sanitizeId(o.modelId)));
      if (!bedObjs.length) continue;

      const jobId = crypto.randomBytes(6).toString('hex');
      const jobDir = path.join(OUTPUTS_DIR, jobId);
      fs.mkdirSync(jobDir, { recursive: true });

      const firstModel = models.get(sanitizeId(bedObjs[0].modelId));
      const fallbackBase = path.basename(firstModel.originalName, path.extname(firstModel.originalName));
      const chosenBase = sanitizeFilename(bed.customName || outputBaseName, fallbackBase);
      const bedSuffix = beds.length > 1 ? `_bed${bed.bedIndex + 1}` : '';
      const preparedStlPath = path.join(jobDir, `${chosenBase}${bedSuffix}_prepared.stl`);

      const placedItems = bedObjs.map((o) => ({
        filePath: models.get(sanitizeId(o.modelId)).filePath,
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

      // Auto Brim & Auto Support per bed (if auto mode enabled or object flags set)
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

      const analysis = analyzeGcode(sliceResult.gcodePath, {
        filament: filament.id,
        bedX: printer.bedX,
        bedY: printer.bedY,
        bedZ: printer.bedZ,
      });

      const estCostIdr = Math.round((analysis.filamentWeightG / 1000) * filament.costPerKgIdr);
      const downloadName = `${chosenBase}${bedSuffix}_${printer.id}_${filament.id.toLowerCase()}.gcode`;

      gcodeJobs.set(jobId, {
        id: jobId,
        bedIndex: bed.bedIndex,
        filePath: sliceResult.gcodePath,
        downloadName,
        printerId: printer.id,
        filamentId: filament.id,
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

// Single-model legacy endpoint (kept for compatibility)
app.post('/api/slice', async (req, res) => {
  try {
    const { modelId, transform = {}, settings = {}, outputBaseName = '' } = req.body || {};
    const model = models.get(sanitizeId(modelId));
    if (!model || !fs.existsSync(model.filePath)) {
      return res.status(404).json({ error: 'Model STL tidak ditemukan. Upload ulang terlebih dahulu.' });
    }

    const jobId = crypto.randomBytes(6).toString('hex');
    const jobDir = path.join(OUTPUTS_DIR, jobId);
    fs.mkdirSync(jobDir, { recursive: true });

    const fallbackBase = path.basename(model.originalName, path.extname(model.originalName));
    const baseName = sanitizeFilename(outputBaseName, fallbackBase);
    const preparedStlPath = path.join(jobDir, `${baseName}_prepared.stl`);

    const transformedBounds = transformStl(model.filePath, preparedStlPath, {
      scaleX: Number(transform.scaleX) || 1,
      scaleY: Number(transform.scaleY) || 1,
      scaleZ: Number(transform.scaleZ) || 1,
      rotateX: Number(transform.rotateX) || 0,
      rotateY: Number(transform.rotateY) || 0,
      rotateZ: Number(transform.rotateZ) || 0,
      mirrorX: Boolean(transform.mirrorX),
    });

    const printer = PRINTERS[settings.printerId] || PRINTERS[DEFAULT_PRINTER_ID];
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
      bedIndex: 0,
      filePath: sliceResult.gcodePath,
      downloadName,
      printerId: printer.id,
      filamentId: filament.id,
      createdAt: Date.now(),
    });

    res.json({
      jobId,
      downloadUrl: `/api/download/${jobId}`,
      previewUrl: `/api/gcode/${jobId}/preview`,
      downloadName,
      transformedBounds,
      effectiveSettings: sliceResult.effectiveSettings,
      analysis: { ...analysis, estCostIdr },
    });
  } catch (err) {
    console.error('[SLICE ERROR]', err);
    res.status(500).json({ error: err.message || 'Gagal melakukan slicing.' });
  }
});

// G-code 3D toolpath preview endpoint
app.get('/api/gcode/:jobId/preview', (req, res) => {
  try {
    const job = gcodeJobs.get(sanitizeId(req.params.jobId));
    if (!job || !fs.existsSync(job.filePath)) {
      return res.status(404).json({ error: 'File G-code tidak ditemukan.' });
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

// Analyze uploaded G-code or existing jobId
app.post('/api/gcode/analyze', upload.single('file'), (req, res) => {
  try {
    const filamentId = req.body?.filamentId || 'PLA';
    const printerId = req.body?.printerId || DEFAULT_PRINTER_ID;
    const printer = PRINTERS[printerId] || PRINTERS[DEFAULT_PRINTER_ID];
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
      previewUrl: `/api/gcode/${jobId}/preview`,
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
    const printerId = req.body?.printerId || DEFAULT_PRINTER_ID;
    const filamentId = req.body?.filamentId || 'PLA';
    const printer = PRINTERS[printerId] || PRINTERS[DEFAULT_PRINTER_ID];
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
      previewUrl: `/api/gcode/${newJobId}/preview`,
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
    const printerId = req.body?.printerId || DEFAULT_PRINTER_ID;
    const filamentId = req.body?.filamentId || 'PLA';
    const printer = PRINTERS[printerId] || PRINTERS[DEFAULT_PRINTER_ID];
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
      previewUrl: `/api/gcode/${newJobId}/preview`,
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

// Download G-code with optional custom filename override (?name=...)
app.get('/api/download/:jobId', (req, res) => {
  const job = gcodeJobs.get(sanitizeId(req.params.jobId));
  if (!job || !fs.existsSync(job.filePath)) {
    return res.status(404).json({ error: 'File G-code tidak ditemukan.' });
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
  console.log(`\n[${WATERMARK} Web Slicer] Server berjalan di http://localhost:${PORT}`);
  console.log(`[${WATERMARK} Web Slicer] Slicer Engine: ${detected ? `${detected.name} (${detected.path})` : 'NOT FOUND'}`);
});
