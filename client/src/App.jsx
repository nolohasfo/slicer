import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Upload,
  Play,
  Wrench,
  RotateCcw,
  AlertTriangle,
  Loader2,
  FlipHorizontal2,
} from 'lucide-react';
import { apiUrl } from './api.js';
import Viewport3D from './components/Viewport3D.jsx';
import SlicePanel from './components/SlicePanel.jsx';
import ReportPanel from './components/ReportPanel.jsx';
import GcodeTools from './components/GcodeTools.jsx';

const DEFAULT_TRANSFORM = {
  scaleX: 1,
  scaleY: 1,
  scaleZ: 1,
  rotateX: 0,
  rotateY: 0,
  rotateZ: 0,
  mirrorX: false,
};

export default function App() {
  const [tab, setTab] = useState('slicer'); // 'slicer' | 'lab'
  const [config, setConfig] = useState(null);
  const [model, setModel] = useState(null);
  const [transform, setTransform] = useState(DEFAULT_TRANSFORM);
  const [computedSize, setComputedSize] = useState(null);
  const [dragging, setDragging] = useState(false);

  const [settings, setSettings] = useState({
    printerId: 'ender3_v3_se',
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
    enableSupport: false,
    brimWidth: 0,
  });

  const [uploading, setUploading] = useState(false);
  const [slicing, setSlicing] = useState(false);
  const [error, setError] = useState('');
  const [sliceResult, setSliceResult] = useState(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    fetch(apiUrl('/api/config'))
      .then((r) => r.json())
      .then((data) => setConfig(data))
      .catch(() => setError('Gagal terhubung ke server slicer backend.'));
  }, []);

  const selectedPrinter = config?.printers.find((p) => p.id === settings.printerId);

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

  const uploadStlFile = async (file) => {
    if (!file) return;
    setUploading(true);
    setError('');
    setSliceResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(apiUrl('/api/upload-stl'), { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload STL gagal.');
      setModel({ ...data, previewUrl: apiUrl(data.previewUrl) });
      setTransform(DEFAULT_TRANSFORM);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleSlice = async () => {
    if (!model) return;
    setSlicing(true);
    setError('');
    try {
      const res = await fetch(apiUrl('/api/slice'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: model.modelId,
          transform,
          settings,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Slicing gagal.');
      setSliceResult({
        ...data,
        downloadUrl: apiUrl(data.downloadUrl),
        printerId: settings.printerId,
        filamentId: settings.filamentId,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setSlicing(false);
    }
  };

  const setUniformScalePct = (pct) => {
    const s = Math.max(0.05, Number(pct) / 100);
    setTransform((prev) => ({ ...prev, scaleX: s, scaleY: s, scaleZ: s }));
  };

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Box size={17} />
          </div>
          <span>Creality Web Slicer</span>
        </div>

        <nav className="nav-tabs">
          <button
            type="button"
            className={`nav-tab ${tab === 'slicer' ? 'active' : ''}`}
            onClick={() => setTab('slicer')}
          >
            <Box size={14} /> STL ke G-code
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === 'lab' ? 'active' : ''}`}
            onClick={() => setTab('lab')}
          >
            <Wrench size={14} /> G-code Lab (Retemp / Speed-Up)
          </button>
        </nav>

        <div className="engine-badge">
          <span className={`engine-dot ${config?.slicerAvailable ? '' : 'offline'}`} />
          {config?.slicerAvailable ? config.slicerEngine : 'Slicer Offline'}
        </div>
      </header>

      {!config ? (
        <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: '#8b95a7' }}>
          Memuat konfigurasi slicer...
        </div>
      ) : tab === 'lab' ? (
        <GcodeTools
          config={config}
          activeJob={sliceResult}
          onJobUpdated={(updated) => setSliceResult(updated)}
        />
      ) : (
        <main className="studio-layout">
          {/* Left: 3D Build Plate Viewport */}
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
              const f = e.dataTransfer.files?.[0];
              if (f) uploadStlFile(f);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".stl"
              style={{ display: 'none' }}
              onChange={(e) => uploadStlFile(e.target.files?.[0])}
            />

            <div className="viewport-overlay-top">
              <div className="overlay-pill">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  <Upload size={13} /> {model ? 'Ganti STL' : 'Upload STL'}
                </button>
                {model && (
                  <span style={{ color: '#e6eaf2', fontWeight: 500 }}>
                    {model.filename}{' '}
                    <span className="note-text mono">
                      ({model.bounds.triangles.toLocaleString('id-ID')} tris)
                    </span>
                  </span>
                )}
              </div>

              {computedSize && (
                <div
                  className="overlay-pill mono"
                  style={
                    computedSize.outOfBounds
                      ? { borderColor: '#ef4444', color: '#fca5a5' }
                      : undefined
                  }
                >
                  {computedSize.outOfBounds && <AlertTriangle size={14} />}
                  {computedSize.sizeX} × {computedSize.sizeY} × {computedSize.sizeZ} mm
                </div>
              )}
            </div>

            <div className="viewport-canvas-wrap">
              <Viewport3D
                previewUrl={model?.previewUrl}
                printer={selectedPrinter}
                transform={transform}
                onComputedSize={setComputedSize}
              />

              {!model && (
                <div className="dropzone-empty">
                  <div
                    className={`dropzone-card ${dragging ? 'dragging' : ''}`}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={32} style={{ color: '#10b981', margin: '0 auto' }} />
                    <h2>{uploading ? 'Mengunggah STL...' : 'Drop file .STL di sini'}</h2>
                    <p>atau klik untuk memilih model 3D. Otomatis diletakkan rata di Z = 0.</p>
                  </div>
                </div>
              )}
            </div>

            {/* Transform Toolbar */}
            <div className="transform-bar">
              <div className="transform-group">
                <label>Skala (%)</label>
                <input
                  type="number"
                  min="10"
                  max="500"
                  step="5"
                  style={{ width: 72 }}
                  value={Math.round(transform.scaleX * 100)}
                  onChange={(e) => setUniformScalePct(e.target.value)}
                  disabled={!model}
                />
              </div>

              <div className="transform-group">
                <label>Rotasi X/Y/Z (°)</label>
                <input
                  type="number"
                  step="15"
                  style={{ width: 62 }}
                  value={transform.rotateX}
                  onChange={(e) => setTransform({ ...transform, rotateX: Number(e.target.value) })}
                  disabled={!model}
                  title="Rotate X"
                />
                <input
                  type="number"
                  step="15"
                  style={{ width: 62 }}
                  value={transform.rotateY}
                  onChange={(e) => setTransform({ ...transform, rotateY: Number(e.target.value) })}
                  disabled={!model}
                  title="Rotate Y"
                />
                <input
                  type="number"
                  step="15"
                  style={{ width: 62 }}
                  value={transform.rotateZ}
                  onChange={(e) => setTransform({ ...transform, rotateZ: Number(e.target.value) })}
                  disabled={!model}
                  title="Rotate Z"
                />
              </div>

              <button
                type="button"
                className={`btn btn-sm ${transform.mirrorX ? 'btn-primary' : ''}`}
                disabled={!model}
                onClick={() => setTransform({ ...transform, mirrorX: !transform.mirrorX })}
              >
                <FlipHorizontal2 size={13} /> Mirror X
              </button>

              <button
                type="button"
                className="btn btn-sm"
                disabled={!model}
                onClick={() => setTransform(DEFAULT_TRANSFORM)}
              >
                <RotateCcw size={13} /> Reset
              </button>
            </div>
          </section>

          {/* Right: /slice Controls & Report */}
          <aside className="sidebar">
            <div className="sidebar-scroll">
              {error && (
                <div className="alert alert-error">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{error}</span>
                </div>
              )}

              {sliceResult && (
                <ReportPanel result={sliceResult} onOpenLab={() => setTab('lab')} />
              )}

              <SlicePanel
                config={config}
                settings={settings}
                onChange={setSettings}
                onSelectFilament={handleSelectFilament}
                onSelectPreset={handleSelectPreset}
              />
            </div>

            <div className="sidebar-footer">
              <button
                type="button"
                className="btn btn-primary btn-full"
                disabled={!model || slicing || computedSize?.outOfBounds || !config.slicerAvailable}
                onClick={handleSlice}
              >
                {slicing ? (
                  <>
                    <Loader2 size={16} className="spin" /> Sedang Slicing di OrcaSlicer...
                  </>
                ) : (
                  <>
                    <Play size={16} /> Slice ke Creality G-code
                  </>
                )}
              </button>
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}
