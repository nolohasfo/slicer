import React, { useEffect, useRef, useState, useMemo } from 'react';
import {
  Box,
  Upload,
  Play,
  Wrench,
  RotateCcw,
  AlertTriangle,
  Loader2,
  FlipHorizontal2,
  LayoutGrid,
  SplitSquareHorizontal,
  ArrowDownToLine,
  Eye,
  Plus,
  Trash2,
  Copy,
  Layers,
  FileEdit,
  Printer,
  Sliders,
  HardDrive,
  Shield,
  LogOut,
} from 'lucide-react';
import { authFetch, authedUrl, getAuthToken, setAuthToken } from './api.js';
import Viewport3D from './components/Viewport3D.jsx';
import SlicePanel from './components/SlicePanel.jsx';
import ReportPanel from './components/ReportPanel.jsx';
import GcodeTools from './components/GcodeTools.jsx';
import BgmPlayer from './components/BgmPlayer.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import UserStoragePanel from './components/UserStoragePanel.jsx';
import AdminPanel from './components/AdminPanel.jsx';

const DEFAULT_TRANSFORM = {
  scaleX: 1,
  scaleY: 1,
  scaleZ: 1,
  rotateX: 0,
  rotateY: 0,
  rotateZ: 0,
  mirrorX: false,
};

const DEFAULT_AMS_SLOTS = [
  { slot: 0, name: 'Slot 1 (Crimson)', color: '#D90429', filamentId: 'PLA' },
  { slot: 1, name: 'Slot 2 (Royal Gold)', color: '#D4AF37', filamentId: 'PLA' },
  { slot: 2, name: 'Slot 3 (Alabaster)', color: '#F4F4F6', filamentId: 'PLA' },
  { slot: 3, name: 'Slot 4 (Steel)', color: '#71717A', filamentId: 'PLA' },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [tab, setTab] = useState('slicer'); // 'slicer' | 'lab' | 'storage' | 'admin'
  const [sidebarTab, setSidebarTab] = useState('file'); // 'file' | 'printer' | 'slice'
  const [config, setConfig] = useState(null);

  // Multi-object & Multi-bed state
  const [objects, setObjects] = useState([]);
  const [selectedObjectId, setSelectedObjectId] = useState(null);
  const [bedCount, setBedCount] = useState(1);
  const [activeBedIndex, setActiveBedIndex] = useState(0);
  const [bedStats, setBedStats] = useState(null);
  const [dragging, setDragging] = useState(false);

  // Output filename (editable)
  const [outputBaseName, setOutputBaseName] = useState('');

  // G-code 3D preview state (supports multiple beds!)
  const [viewMode, setViewMode] = useState('model'); // 'model' | 'gcode'
  const [gcodePreviews, setGcodePreviews] = useState({}); // bedIndex -> preview data
  const [gcodeMaxLayer, setGcodeMaxLayer] = useState(0);
  const [showTravel, setShowTravel] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [settings, setSettings] = useState({
    printerId: 'creality_ender3_v2',
    filamentId: 'PLA',
    presetId: 'balanced',
    firstLayerNozzle: 210,
    nozzleTemp: 205,
    firstLayerBed: 60,
    bedTemp: 60,
    layerHeight: 0.2,
    lineWidth: 0.42,
    wallLoops: 3,
    topShellLayers: 4,
    bottomShellLayers: 3,
    infillDensity: 15,
    infillPattern: 'gyroid',
    combineInfill: false,
    speedMultiplier: 1.0,
    nozzleBump: 0,
    autoBrimSupport: true,
    enableSupport: false,
    brimWidth: 0,
    // AMS Multi-Color
    amsEnabled: false,
    amsSlots: DEFAULT_AMS_SLOTS,
    colorBands: [
      { id: 1, minZ: 0, slot: 0 },
      { id: 2, minZ: 10, slot: 1 },
    ],
    // Non-Planar System
    enableNonPlanar: false,
    nonPlanarAmplitude: 0.4,
    nonPlanarMaxAngle: 12,
    nonPlanarStartPct: 70,
    // Auto-Eject (Nozzle pushes finished print after cooldown timer)
    enableAutoEject: false,
    ejectWaitMin: 15,
    ejectSweepZ: 3,
    ejectPasses: 2,
  });

  const [uploading, setUploading] = useState(false);
  const [arranging, setArranging] = useState(false);
  const [slicing, setSlicing] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [bedResults, setBedResults] = useState([]); // array of sliced bed results
  const [activeLabJob, setActiveLabJob] = useState(null);
  const [userPresets, setUserPresets] = useState([]);
  const fileInputRef = useRef(null);

  // Verify existing auth session on mount
  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    authFetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data) => {
        setUser(data.user);
        if (data.user?.role === 'admin') setTab('admin');
      })
      .catch(() => {
        setAuthToken('');
        setUser(null);
      })
      .finally(() => setAuthChecking(false));
  }, []);

  // Load slicer config only after authenticated
  useEffect(() => {
    if (!user) return;
    authFetch('/api/config')
      .then((r) => r.json())
      .then((data) => {
        setConfig(data);
        setSettings((prev) => ({
          ...prev,
          printerId: data.defaultPrinterId || data.printers?.[0]?.id || 'creality_ender3_v2',
          amsSlots: data.defaultAmsSlots || prev.amsSlots,
        }));
      })
      .catch(() => setError('Gagal terhubung ke server slicer backend.'));

    authFetch('/api/user/presets')
      .then((r) => (r.ok ? r.json() : { presets: [] }))
      .then((d) => setUserPresets(d.presets || []))
      .catch(() => {});
  }, [user]);

  const handleSaveUserPreset = async (name) => {
    try {
      const res = await authFetch('/api/user/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, settings }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan preset.');
      setUserPresets((prev) => [data.preset, ...prev]);
      setStatusMsg(`Preset pribadi "${data.preset.name}" berhasil disimpan!`);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleApplyUserPreset = (preset) => {
    if (!preset?.settings) return;
    setSettings((prev) => ({ ...prev, ...preset.settings, presetId: preset.id }));
    setStatusMsg(`Preset pribadi "${preset.name}" diterapkan.`);
  };

  const handleDeleteUserPreset = async (presetId) => {
    const res = await authFetch(`/api/user/presets/${presetId}`, { method: 'DELETE' });
    if (res.ok) {
      setUserPresets((prev) => prev.filter((p) => p.id !== presetId));
    }
  };

  const handleLogout = () => {
    setAuthToken('');
    setUser(null);
    setConfig(null);
    setObjects([]);
    setBedResults([]);
    setGcodePreviews({});
    setTab('slicer');
  };

  const selectedPrinter = config?.printers.find((p) => p.id === settings.printerId);

  const activeBedObjects = useMemo(
    () => objects.filter((o) => o.bedIndex === activeBedIndex),
    [objects, activeBedIndex]
  );

  const selectedObject = useMemo(
    () => objects.find((o) => o.id === selectedObjectId) || activeBedObjects[0] || null,
    [objects, selectedObjectId, activeBedObjects]
  );

  const hasEmbeddedColors = useMemo(
    () => objects.some((o) => o.hasEmbeddedColors),
    [objects]
  );

  const activeGcodePreview = gcodePreviews[activeBedIndex] || null;

  // Keep gcodeMaxLayer synced when switching bed preview
  useEffect(() => {
    if (activeGcodePreview) {
      setGcodeMaxLayer(Math.max(0, activeGcodePreview.totalLayers - 1));
    }
  }, [activeGcodePreview]);

  const handleSelectFilament = (filamentId) => {
    const f = config?.filaments.find((item) => item.id === filamentId);
    if (!f) return;
    setSettings((prev) => ({
      ...prev,
      filamentId: f.id,
      firstLayerNozzle: f.firstLayerNozzle,
      nozzleTemp: f.nozzle,
      firstLayerBed: f.firstLayerBed,
      bedTemp: f.bed,
      brimWidth: ['ABS', 'ASA'].includes(f.id) ? Math.max(prev.brimWidth, 5) : prev.brimWidth,
    }));
  };

  const handleSelectPreset = (presetId) => {
    const p = config?.presets.find((item) => item.id === presetId);
    if (!p) return;
    setSettings((prev) => ({
      ...prev,
      presetId: p.id,
      layerHeight: p.layerHeight,
      lineWidth: p.lineWidth,
      wallLoops: p.wallLoops,
      topShellLayers: p.topShellLayers,
      bottomShellLayers: p.bottomShellLayers,
      infillDensity: p.infillDensity,
      infillPattern: p.infillPattern,
      combineInfill: p.combineInfill,
      speedMultiplier: p.speedMultiplier,
      nozzleBump: p.nozzleBump,
    }));
  };

  const uploadStlFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f.name.toLowerCase().endsWith('.stl'));
    if (!files.length) return;

    setUploading(true);
    setError('');
    setStatusMsg('');
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      const res = await authFetch('/api/upload-stl', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload STL gagal.');

      const uploadedModels = data.models || [data];
      const newObjs = uploadedModels.map((m, idx) => ({
        id: `${m.modelId}_${Date.now()}_${idx}`,
        modelId: m.modelId,
        filename: m.filename,
        previewUrl: authedUrl(m.previewUrl),
        bounds: m.bounds,
        layFlatRot: m.layFlat,
        layFlat: false,
        bedIndex: activeBedIndex,
        posX: 0,
        posY: 0,
        transform: { ...DEFAULT_TRANSFORM },
        analysis: m.analysis,
        needsSupport: Boolean(m.analysis?.needsSupport),
        needsBrim: Boolean(m.analysis?.needsBrim),
        brimWidth: m.analysis?.recommendedBrimWidth || 0,
        amsSlot: (objects.length + idx) % 4,
        hasEmbeddedColors: Boolean(m.hasEmbeddedColors),
        detectedColors: m.detectedColors || [],
      }));

      setObjects((prev) => [...prev, ...newObjs]);
      setSelectedObjectId(newObjs[0].id);
      if (!outputBaseName && newObjs[0]) {
        setOutputBaseName(newObjs[0].filename.replace(/\.stl$/i, ''));
      }
      setViewMode('model');
      setStatusMsg(`${newObjs.length} file STL ditambahkan ke Bed ${activeBedIndex + 1}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const updateObject = (id, updater) => {
    setObjects((prev) =>
      prev.map((o) => (o.id === id ? (typeof updater === 'function' ? updater(o) : { ...o, ...updater }) : o))
    );
  };

  const reAnalyzeObject = async (obj) => {
    try {
      const res = await authFetch('/api/analyze-objects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objects: [{ id: obj.id, modelId: obj.modelId, transform: obj.transform }],
          filamentId: settings.filamentId,
        }),
      });
      const data = await res.json();
      const hit = data.results?.[0];
      if (hit?.analysis) {
        updateObject(obj.id, {
          analysis: hit.analysis,
          needsSupport: hit.analysis.needsSupport,
          needsBrim: hit.analysis.needsBrim,
          brimWidth: hit.analysis.recommendedBrimWidth || 0,
        });
      }
    } catch {}
  };

  // Toggle "Tidurkan" (Lay Flat) vs Upright for selected object
  const toggleLayFlat = (obj) => {
    if (!obj) return;
    const nextLayFlat = !obj.layFlat;
    const lf = obj.layFlatRot || { rotateX: 0, rotateY: 0, rotateZ: 0 };
    const nextTransform = nextLayFlat
      ? { ...obj.transform, rotateX: lf.rotateX, rotateY: lf.rotateY, rotateZ: lf.rotateZ }
      : { ...obj.transform, rotateX: 0, rotateY: 0, rotateZ: 0 };

    const updated = { ...obj, layFlat: nextLayFlat, transform: nextTransform };
    updateObject(obj.id, updated);
    reAnalyzeObject(updated);
  };

  // Auto Placement (automatically lays flat!) OR Auto Split Multi-Bed
  const runAutoArrange = async ({ allowMultiBed }) => {
    if (!objects.length) return;
    setArranging(true);
    setError('');
    setStatusMsg('');
    try {
      const res = await authFetch('/api/auto-arrange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          objects: objects.map((o) => ({
            id: o.id,
            modelId: o.modelId,
            transform: o.transform,
            layFlat: true,
          })),
          printerId: settings.printerId,
          filamentId: settings.filamentId,
          forceLayFlat: true, // Rule #7: Auto placement always auto-lays-flat!
          allowMultiBed,
          gap: 10,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Auto arrange gagal.');

      const mapById = new Map(data.placements.map((p) => [p.id, p]));
      setObjects((prev) =>
        prev.map((o) => {
          const p = mapById.get(o.id);
          if (!p) return o;
          return {
            ...o,
            bedIndex: p.bedIndex,
            posX: p.posX,
            posY: p.posY,
            layFlat: true,
            transform: p.transform,
            analysis: p.analysis || o.analysis,
            needsSupport: p.analysis ? p.analysis.needsSupport : o.needsSupport,
            needsBrim: p.analysis ? p.analysis.needsBrim : o.needsBrim,
            brimWidth: p.analysis ? p.analysis.recommendedBrimWidth : o.brimWidth,
          };
        })
      );

      setBedCount(Math.max(1, data.bedCount));
      setActiveBedIndex(0);
      setViewMode('model');
      const unplaced = data.placements.filter((p) => !p.fits).length;
      if (allowMultiBed) {
        setStatusMsg(
          `Auto Pecah selesai: ${objects.length} objek ditidurkan & dibagi ke ${data.bedCount} bed.` +
            (unplaced ? ` (${unplaced} objek melebihi ukuran bed tunggal)` : '')
        );
      } else {
        setStatusMsg(
          `Auto Placement selesai: ${objects.length} objek otomatis ditidurkan & disusun rapi.` +
            (unplaced ? ` (${unplaced} objek tidak muat di 1 bed — klik Auto Pecah Bed)` : '')
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setArranging(false);
    }
  };

  const duplicateObject = (obj) => {
    if (!obj) return;
    const copy = {
      ...obj,
      id: `${obj.modelId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      posX: +(obj.posX + 25).toFixed(1),
      posY: +(obj.posY + 15).toFixed(1),
    };
    setObjects((prev) => [...prev, copy]);
    setSelectedObjectId(copy.id);
  };

  const removeObject = (id) => {
    setObjects((prev) => prev.filter((o) => o.id !== id));
    if (selectedObjectId === id) setSelectedObjectId(null);
  };

  const loadGcodePreview = async (bedResult) => {
    if (!bedResult?.jobId) return;
    setLoadingPreview(true);
    setError('');
    try {
      const res = await authFetch(bedResult.previewUrl || `/api/gcode/${bedResult.jobId}/preview`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat preview G-code.');
      setGcodePreviews((prev) => ({ ...prev, [bedResult.bedIndex]: data }));
      setActiveBedIndex(bedResult.bedIndex);
      setGcodeMaxLayer(Math.max(0, data.totalLayers - 1));
      setViewMode('gcode');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingPreview(false);
    }
  };

  // Slice either only the active bed OR all populated beds
  const handleSliceBeds = async (mode = 'active') => {
    if (!objects.length) return;
    setSlicing(true);
    setError('');
    setStatusMsg('');
    try {
      const targetBedIndices =
        mode === 'all'
          ? Array.from(new Set(objects.map((o) => o.bedIndex))).sort((a, b) => a - b)
          : [activeBedIndex];

      const bedsPayload = targetBedIndices
        .map((bIdx) => ({
          bedIndex: bIdx,
          customName: outputBaseName,
          objects: objects
            .filter((o) => o.bedIndex === bIdx)
            .map((o) => ({
              modelId: o.modelId,
              transform: o.transform,
              posX: o.posX,
              posY: o.posY,
              needsBrim: o.needsBrim,
              brimWidth: o.brimWidth,
              needsSupport: o.needsSupport,
            })),
        }))
        .filter((b) => b.objects.length > 0);

      if (!bedsPayload.length) {
        throw new Error(`Bed ${activeBedIndex + 1} kosong. Tambahkan STL atau pilih bed lain.`);
      }

      const res = await authFetch('/api/slice-beds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          beds: bedsPayload,
          settings,
          outputBaseName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Slicing gagal.');

      const formatted = (data.beds || []).map((b) => ({
        ...b,
        downloadUrl: authedUrl(b.downloadUrl),
        previewUrl: b.previewUrl,
        printerId: settings.printerId,
        filamentId: settings.filamentId,
      }));

      setBedResults((prev) => {
        const merged = new Map(prev.map((item) => [item.bedIndex, item]));
        formatted.forEach((item) => merged.set(item.bedIndex, item));
        return Array.from(merged.values()).sort((a, b) => a.bedIndex - b.bedIndex);
      });

      if (formatted[0]) {
        setActiveLabJob(formatted[0]);
        setStatusMsg(
          `Berhasil slice ${formatted.length} bed! Klik "Preview" untuk melihat toolpath 3D atau langsung Download .gcode.`
        );
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSlicing(false);
    }
  };

  const populatedBedCount = useMemo(
    () => new Set(objects.map((o) => o.bedIndex)).size,
    [objects]
  );

  const setSelectedTransform = (patch) => {
    if (!selectedObject) return;
    const nextTransform = { ...selectedObject.transform, ...patch };
    updateObject(selectedObject.id, { transform: nextTransform, layFlat: false });
  };

  const handleLoadModelFromStorage = (m) => {
    const obj = {
      id: `${m.modelId}_${Date.now()}`,
      modelId: m.modelId,
      filename: m.filename,
      previewUrl: authedUrl(m.previewUrl),
      bounds: m.bounds,
      layFlatRot: m.layFlat,
      layFlat: false,
      bedIndex: activeBedIndex,
      posX: 0,
      posY: 0,
      transform: { ...DEFAULT_TRANSFORM },
      analysis: m.analysis,
      needsSupport: Boolean(m.analysis?.needsSupport),
      needsBrim: Boolean(m.analysis?.needsBrim),
      brimWidth: m.analysis?.recommendedBrimWidth || 0,
      amsSlot: objects.length % 4,
      hasEmbeddedColors: Boolean(m.hasEmbeddedColors),
      detectedColors: m.detectedColors || [],
    };
    setObjects((prev) => [...prev, obj]);
    setSelectedObjectId(obj.id);
    if (!outputBaseName) setOutputBaseName(m.filename.replace(/\.stl$/i, ''));
    setViewMode('model');
    setTab('slicer');
    setStatusMsg(`"${m.filename}" dimuat dari penyimpanan ke Bed ${activeBedIndex + 1}.`);
  };

  const handlePreviewFromHistory = (h) => {
    setTab('slicer');
    loadGcodePreview({ ...h, bedIndex: activeBedIndex });
  };

  if (authChecking) {
    return (
      <div className="auth-shell">
        <div className="note-text mono">Memeriksa sesi Mikon Slicer...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(u) => {
          setUser(u);
          setTab(u.role === 'admin' ? 'admin' : 'slicer');
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="brand">
          <img src="./prc-logo.png" alt="PRC Logo" className="brand-logo" />
          <span>Mikon Slicer</span>
          <span className="watermark-tag">by lion king 67</span>
        </div>

        <nav className="nav-tabs">
          <button
            type="button"
            className={`nav-tab ${tab === 'slicer' ? 'active' : ''}`}
            onClick={() => setTab('slicer')}
          >
            <Box size={14} /> STL Slicer
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'lab' ? 'active' : ''}`}
            onClick={() => setTab('lab')}
          >
            <Wrench size={14} /> G-code Lab
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'storage' ? 'active' : ''}`}
            onClick={() => setTab('storage')}
          >
            <HardDrive size={14} /> Penyimpanan & History
          </button>
          {user.role === 'admin' && (
            <button
              type="button"
              className={`nav-tab ${tab === 'admin' ? 'active' : ''}`}
              onClick={() => setTab('admin')}
            >
              <Shield size={14} /> Admin
            </button>
          )}
        </nav>

        <div className="topbar-right">
          <BgmPlayer />
          <div className="engine-badge">
            <span className={`engine-dot ${config?.slicerAvailable ? '' : 'offline'}`} />
            {config?.slicerAvailable ? config.slicerEngine : 'Slicer Offline'}
          </div>
          <div className="user-pill" title={user.email}>
            <span className="mono" style={{ color: user.role === 'admin' ? 'var(--accent-crimson)' : 'var(--accent-gold)', fontWeight: 600 }}>
              {user.role === 'admin' ? 'ADMIN' : user.name.split(' ')[0]}
            </span>
            <button type="button" className="bgm-btn" onClick={handleLogout} title="Keluar / Logout">
              <LogOut size={12} />
            </button>
          </div>
        </div>
      </header>

      {!config ? (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--text-secondary)' }}>
          Memuat konfigurasi Mikon Slicer...
        </div>
      ) : tab === 'admin' && user.role === 'admin' ? (
        <AdminPanel />
      ) : tab === 'storage' ? (
        <UserStoragePanel
          user={user}
          onLoadModelToBed={handleLoadModelFromStorage}
          onPreviewHistory={handlePreviewFromHistory}
        />
      ) : tab === 'lab' ? (
        <GcodeTools
          config={config}
          activeJob={activeLabJob || bedResults[0]}
          onJobUpdated={(updated) => setActiveLabJob(updated)}
        />
      ) : (
        <main className="studio-layout">
          {/* Left: Multi-Bed 3D Viewport */}
          <section
            className="viewport-pane"
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files?.length) uploadStlFiles(e.dataTransfer.files);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".stl"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                uploadStlFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {/* Bed Selector & Mode Bar */}
            <div className="bed-bar">
              <div className="bed-tabs">
                {Array.from({ length: bedCount }, (_, idx) => {
                  const count = objects.filter((o) => o.bedIndex === idx).length;
                  const sliced = bedResults.some((b) => b.bedIndex === idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`bed-tab ${activeBedIndex === idx ? 'active' : ''}`}
                      onClick={() => {
                        setActiveBedIndex(idx);
                        const resForBed = bedResults.find((b) => b.bedIndex === idx);
                        if (viewMode === 'gcode' && resForBed && !gcodePreviews[idx]) {
                          loadGcodePreview(resForBed);
                        }
                      }}
                    >
                      <span>Bed {idx + 1}</span>
                      <span className="bed-tab-count">{count}</span>
                      {sliced && <span className="bed-sliced-dot">●</span>}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="bed-tab"
                  onClick={() => {
                    setBedCount((c) => c + 1);
                    setActiveBedIndex(bedCount);
                  }}
                  title="Tambah bed baru"
                >
                  <Plus size={12} /> Bed
                </button>
              </div>

              <div className="bed-tabs">
                <button
                  type="button"
                  className={`bed-tab ${viewMode === 'model' ? 'active' : ''}`}
                  onClick={() => setViewMode('model')}
                >
                  <Box size={12} /> Model 3D
                </button>
                <button
                  type="button"
                  className={`bed-tab ${viewMode === 'gcode' ? 'active' : ''}`}
                  disabled={!bedResults.length || loadingPreview}
                  onClick={() => {
                    const target =
                      bedResults.find((b) => b.bedIndex === activeBedIndex) || bedResults[0];
                    if (target) loadGcodePreview(target);
                  }}
                >
                  {loadingPreview ? <Loader2 size={12} className="spin" /> : <Eye size={12} />}
                  Preview G-code
                </button>
              </div>
            </div>

            <div className="viewport-canvas-wrap">
              <div className="viewport-overlay-top">
                <div className="overlay-pill" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                  >
                    <Upload size={13} /> {objects.length ? '+ Tambah STL' : 'Upload STL (Bisa Banyak)'}
                  </button>

                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!objects.length || arranging}
                    onClick={() => runAutoArrange({ allowMultiBed: false })}
                    title="Susun otomatis + otomatis tidurkan semua objek di bed"
                  >
                    <LayoutGrid size={13} /> Auto Placement
                  </button>

                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!objects.length || arranging}
                    onClick={() => runAutoArrange({ allowMultiBed: true })}
                    title="Auto tidurkan & pecah objek besar/banyak ke beberapa bed & G-code"
                  >
                    <SplitSquareHorizontal size={13} /> Auto Pecah Bed
                  </button>
                </div>

                {bedStats && viewMode === 'model' && (
                  <div className={`overlay-pill mono ${bedStats.outOfBounds ? 'bounds-warn' : ''}`}>
                    {bedStats.outOfBounds && <AlertTriangle size={14} />}
                    Bed {activeBedIndex + 1}: {bedStats.sizeX} × {bedStats.sizeY} × {bedStats.sizeZ} mm
                  </div>
                )}

                {viewMode === 'gcode' && activeGcodePreview && (
                  <div className="overlay-pill mono">
                    <Layers size={14} style={{ color: 'var(--accent-gold)' }} />
                    G-code Bed {activeBedIndex + 1} · {activeGcodePreview.totalLayers} layers
                    {activeGcodePreview.hasNonPlanar && (
                      <span className="badge-mini info">Non-Planar</span>
                    )}
                  </div>
                )}
              </div>

              <Viewport3D
                objects={activeBedObjects}
                selectedObjectId={selectedObject?.id}
                onSelectObject={setSelectedObjectId}
                printer={selectedPrinter}
                amsEnabled={settings.amsEnabled}
                amsSlots={settings.amsSlots}
                colorBands={settings.colorBands}
                viewMode={viewMode}
                gcodePreview={activeGcodePreview}
                gcodeMaxLayer={gcodeMaxLayer}
                showTravel={showTravel}
                onBedStats={setBedStats}
              />

              {/* G-code Layer Slider Overlay */}
              {viewMode === 'gcode' && activeGcodePreview && (
                <div className="gcode-slider-bar">
                  <span className="mono" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                    Layer {gcodeMaxLayer + 1} / {activeGcodePreview.totalLayers}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, activeGcodePreview.totalLayers - 1)}
                    value={gcodeMaxLayer}
                    onChange={(e) => setGcodeMaxLayer(Number(e.target.value))}
                  />
                  <label className="toggle-row" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                    <input
                      type="checkbox"
                      checked={showTravel}
                      onChange={(e) => setShowTravel(e.target.checked)}
                    />
                    Travel
                  </label>
                </div>
              )}

              {!objects.length && (
                <div className="dropzone-empty">
                  <div
                    className={`dropzone-card ${dragging ? 'dragging' : ''}`}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={32} style={{ color: 'var(--accent-crimson)', margin: '0 auto' }} />
                    <h2>{uploading ? 'Mengunggah STL...' : 'Drop 1 atau banyak file .STL di sini'}</h2>
                    <p>
                      Mendukung Multi-Bed, Auto Placement (Auto Tidurkan), Auto Brim/Support, AMS Multi-Warna & Non-Planar.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Transform Toolbar for Selected Object */}
            <div className="transform-bar">
              <button
                type="button"
                className={`btn btn-sm ${selectedObject?.layFlat ? 'btn-primary' : ''}`}
                disabled={!selectedObject}
                onClick={() => toggleLayFlat(selectedObject)}
                title="Pilih apakah objek mau ditidurkan rata di bed atau berdiri asli"
              >
                <ArrowDownToLine size={13} />
                {selectedObject?.layFlat ? 'Ditidurkan (ON)' : 'Tidurkan Objek'}
              </button>

              <div className="transform-group">
                <label>Skala (%)</label>
                <input
                  type="number"
                  min="10"
                  max="500"
                  step="5"
                  style={{ width: 66 }}
                  value={Math.round((selectedObject?.transform?.scaleX || 1) * 100)}
                  onChange={(e) => {
                    const s = Math.max(0.05, Number(e.target.value) / 100);
                    setSelectedTransform({ scaleX: s, scaleY: s, scaleZ: s });
                  }}
                  disabled={!selectedObject}
                />
              </div>

              <div className="transform-group">
                <label>Rot X/Y/Z (°)</label>
                <input
                  type="number"
                  step="15"
                  style={{ width: 56 }}
                  value={selectedObject?.transform?.rotateX || 0}
                  onChange={(e) => setSelectedTransform({ rotateX: Number(e.target.value) })}
                  disabled={!selectedObject}
                />
                <input
                  type="number"
                  step="15"
                  style={{ width: 56 }}
                  value={selectedObject?.transform?.rotateY || 0}
                  onChange={(e) => setSelectedTransform({ rotateY: Number(e.target.value) })}
                  disabled={!selectedObject}
                />
                <input
                  type="number"
                  step="15"
                  style={{ width: 56 }}
                  value={selectedObject?.transform?.rotateZ || 0}
                  onChange={(e) => setSelectedTransform({ rotateZ: Number(e.target.value) })}
                  disabled={!selectedObject}
                />
              </div>

              <div className="transform-group">
                <label>Pos X/Y</label>
                <input
                  type="number"
                  step="5"
                  style={{ width: 56 }}
                  value={selectedObject?.posX || 0}
                  onChange={(e) =>
                    selectedObject && updateObject(selectedObject.id, { posX: Number(e.target.value) })
                  }
                  disabled={!selectedObject}
                />
                <input
                  type="number"
                  step="5"
                  style={{ width: 56 }}
                  value={selectedObject?.posY || 0}
                  onChange={(e) =>
                    selectedObject && updateObject(selectedObject.id, { posY: Number(e.target.value) })
                  }
                  disabled={!selectedObject}
                />
              </div>

              <button
                type="button"
                className={`btn btn-sm ${selectedObject?.transform?.mirrorX ? 'btn-primary' : ''}`}
                disabled={!selectedObject}
                onClick={() =>
                  setSelectedTransform({ mirrorX: !selectedObject?.transform?.mirrorX })
                }
              >
                <FlipHorizontal2 size={13} /> Mirror
              </button>

              <button
                type="button"
                className="btn btn-sm"
                disabled={!selectedObject}
                onClick={() =>
                  selectedObject &&
                  updateObject(selectedObject.id, {
                    transform: { ...DEFAULT_TRANSFORM },
                    layFlat: false,
                    posX: 0,
                    posY: 0,
                  })
                }
              >
                <RotateCcw size={13} /> Reset
              </button>
            </div>
          </section>

          {/* Right Sidebar: 3-Tab Pages (File, Printer & Filamen, Slicing) */}
          <aside className="sidebar">
            <div className="sidebar-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === 'file'}
                className={`sidebar-tab ${sidebarTab === 'file' ? 'active' : ''}`}
                onClick={() => setSidebarTab('file')}
              >
                <FileEdit size={13} /> 1. File
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === 'printer'}
                className={`sidebar-tab ${sidebarTab === 'printer' ? 'active' : ''}`}
                onClick={() => setSidebarTab('printer')}
              >
                <Printer size={13} /> 2. Printer
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === 'slice'}
                className={`sidebar-tab ${sidebarTab === 'slice' ? 'active' : ''}`}
                onClick={() => setSidebarTab('slice')}
              >
                <Sliders size={13} /> 3. Slicing
              </button>
            </div>

            <div className="sidebar-scroll">
              {error && (
                <div className="alert alert-error">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{error}</span>
                </div>
              )}

              {statusMsg && <div className="alert alert-ok">{statusMsg}</div>}

              {bedResults.length > 0 && (
                <ReportPanel
                  bedResults={bedResults}
                  activeBedIndex={activeBedIndex}
                  onSelectBedResult={(b) => {
                    setActiveBedIndex(b.bedIndex);
                    setActiveLabJob(b);
                    if (viewMode === 'gcode') loadGcodePreview(b);
                  }}
                  onPreviewGcode={loadGcodePreview}
                  onOpenLab={() => setTab('lab')}
                />
              )}

              {/* Objects on Bed + Auto Brim & Support Status (Tab 1: File) */}
              {sidebarTab === 'file' && objects.length > 0 && (
                <div className="section-card">
                  <div className="section-title">
                    <span>Objek di Bed {activeBedIndex + 1} ({activeBedObjects.length}/{objects.length} total)</span>
                  </div>
                  <div className="obj-list">
                    {activeBedObjects.map((obj) => (
                      <div
                        key={obj.id}
                        className={`obj-row ${selectedObject?.id === obj.id ? 'active' : ''}`}
                        onClick={() => setSelectedObjectId(obj.id)}
                      >
                        <div className="obj-row-head">
                          <span style={{ fontWeight: 500, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {obj.filename}
                          </span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <select
                              value={obj.bedIndex}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                const targetBed = Number(e.target.value);
                                updateObject(obj.id, { bedIndex: targetBed });
                              }}
                              style={{ width: 66, padding: '2px 4px', fontSize: 11 }}
                              title="Pindah ke Bed lain"
                            >
                              {Array.from({ length: bedCount }, (_, i) => (
                                <option key={i} value={i}>
                                  Bed {i + 1}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ padding: '3px 5px' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                duplicateObject(obj);
                              }}
                              title="Duplikat objek"
                            >
                              <Copy size={11} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ padding: '3px 5px' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeObject(obj.id);
                              }}
                              title="Hapus objek"
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>

                        <div className="obj-badges">
                          {obj.layFlat && <span className="badge-mini ok">Tidur</span>}
                          <button
                            type="button"
                            className={`badge-mini ${obj.needsBrim ? 'warn' : ''}`}
                            style={{ cursor: 'pointer', background: 'transparent' }}
                            title={obj.analysis?.brimReason || 'Klik untuk toggle Brim objek ini'}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateObject(obj.id, {
                                needsBrim: !obj.needsBrim,
                                brimWidth: !obj.needsBrim ? 5 : 0,
                              });
                            }}
                          >
                            {obj.needsBrim ? `Auto Brim ${obj.brimWidth || 5}mm` : 'No Brim'}
                          </button>
                          <button
                            type="button"
                            className={`badge-mini ${obj.needsSupport ? 'info' : ''}`}
                            style={{ cursor: 'pointer', background: 'transparent' }}
                            title={obj.analysis?.supportReason || 'Klik untuk toggle Support objek ini'}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateObject(obj.id, { needsSupport: !obj.needsSupport });
                            }}
                          >
                            {obj.needsSupport ? 'Auto Support' : 'No Support'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <SlicePanel
                activeTab={sidebarTab}
                config={config}
                settings={settings}
                onChange={setSettings}
                onSelectFilament={handleSelectFilament}
                onSelectPreset={handleSelectPreset}
                outputBaseName={outputBaseName}
                onOutputBaseNameChange={setOutputBaseName}
                hasEmbeddedColors={hasEmbeddedColors}
                userPresets={userPresets}
                onSaveUserPreset={handleSaveUserPreset}
                onApplyUserPreset={handleApplyUserPreset}
                onDeleteUserPreset={handleDeleteUserPreset}
              />

              <div className="sidebar-step-nav">
                {sidebarTab !== 'file' ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSidebarTab(sidebarTab === 'slice' ? 'printer' : 'file')}
                  >
                    ← Sebelumnya
                  </button>
                ) : (
                  <span />
                )}
                {sidebarTab !== 'slice' && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSidebarTab(sidebarTab === 'file' ? 'printer' : 'slice')}
                  >
                    Lanjut →
                  </button>
                )}
              </div>
            </div>

            <div className="sidebar-footer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary btn-full"
                disabled={!activeBedObjects.length || slicing || !config.slicerAvailable}
                onClick={() => handleSliceBeds('active')}
              >
                {slicing ? (
                  <>
                    <Loader2 size={16} className="spin" /> Sedang Slicing...
                  </>
                ) : (
                  <>
                    <Play size={16} /> Slice Bed {activeBedIndex + 1} ke G-code
                  </>
                )}
              </button>

              {populatedBedCount > 1 && (
                <button
                  type="button"
                  className="btn btn-full"
                  disabled={slicing || !config.slicerAvailable}
                  onClick={() => handleSliceBeds('all')}
                >
                  <SplitSquareHorizontal size={15} /> Slice Semua Bed ({populatedBedCount} File G-code)
                </button>
              )}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
