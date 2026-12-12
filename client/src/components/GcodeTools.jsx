import React, { useState } from 'react';
import { Upload, Flame, Zap, Search, Download } from 'lucide-react';
import { authFetch, authedUrl } from '../api.js';
import ReportPanel from './ReportPanel.jsx';

export default function GcodeTools({ config, activeJob, onJobUpdated }) {
  const [gcodeFile, setGcodeFile] = useState(null);
  const [printerId, setPrinterId] = useState(
    activeJob?.printerId || config?.defaultPrinterId || 'creality_ender3_v2'
  );
  const [filamentId, setFilamentId] = useState(activeJob?.filamentId || 'PLA');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  // Retemp state
  const [nozzle, setNozzle] = useState(210);
  const [bed, setBed] = useState(60);
  const [firstNozzle, setFirstNozzle] = useState(215);
  const [firstBed, setFirstBed] = useState(65);

  // Speedup state
  const [factor, setFactor] = useState(1.25);
  const [maxPrint, setMaxPrint] = useState(150);
  const [maxTravel, setMaxTravel] = useState(250);
  const [accel, setAccel] = useState(1500);
  const [nozzleBump, setNozzleBump] = useState(5);
  const [keepFirstLayer, setKeepFirstLayer] = useState(true);

  const buildForm = (extra = {}) => {
    const fd = new FormData();
    if (gcodeFile) fd.append('file', gcodeFile);
    else if (activeJob?.jobId) fd.append('jobId', activeJob.jobId);
    fd.append('printerId', printerId);
    fd.append('filamentId', filamentId);
    Object.entries(extra).forEach(([k, v]) => {
      if (v !== null && v !== undefined && v !== '') fd.append(k, String(v));
    });
    return fd;
  };

  const runAction = async (endpoint, extra, successText) => {
    if (!gcodeFile && !activeJob?.jobId) {
      setError('Upload file .gcode terlebih dahulu atau lakukan slice dari tab STL Slicer.');
      return;
    }
    setLoading(true);
    setError('');
    setMessage('');
    try {
      const res = await authFetch(endpoint, { method: 'POST', body: buildForm(extra) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memproses G-code');
      onJobUpdated({ ...data, downloadUrl: authedUrl(data.downloadUrl), printerId, filamentId });
      setGcodeFile(null);
      setMessage(typeof successText === 'function' ? successText(data) : successText);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="lab-layout">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Source G-code Card */}
        <div className="section-card">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Upload size={14} /> Sumber File G-code
            </span>
          </div>
          <div className="note-text">
            {gcodeFile
              ? `File terpilih: ${gcodeFile.name}`
              : activeJob
                ? `Aktif dari hasil slice/edit: ${activeJob.downloadName}`
                : 'Belum ada file .gcode. Upload file .gcode untuk dianalisis, retemp, atau speedup.'}
          </div>
          <input
            type="file"
            accept=".gcode,.gco,.g"
            onChange={(e) => setGcodeFile(e.target.files?.[0] || null)}
            style={{ color: 'var(--text-primary)' }}
          />
          <div className="field-grid">
            <div className="field">
              <label>Target Printer (Bounds Check)</label>
              <select value={printerId} onChange={(e) => setPrinterId(e.target.value)}>
                {config.printers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Filamen (Hitung Gramasi)</label>
              <select value={filamentId} onChange={(e) => setFilamentId(e.target.value)}>
                {config.filaments.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="button"
            className="btn"
            disabled={loading}
            onClick={() => runAction('/api/gcode/analyze', {}, 'Analisis G-code selesai.')}
          >
            <Search size={14} /> Analisis G-code & Cek Keamanan
          </button>
        </div>

        {/* Retemp Tool */}
        <div className="section-card">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Flame size={14} /> Retemp G-code (Ubah Suhu Aman)
            </span>
          </div>
          <div className="field-grid">
            <div className="field">
              <label>Nozzle Layer 1 (°C)</label>
              <input type="number" value={firstNozzle} onChange={(e) => setFirstNozzle(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Nozzle Print (°C)</label>
              <input type="number" value={nozzle} onChange={(e) => setNozzle(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Bed Layer 1 (°C)</label>
              <input type="number" value={firstBed} onChange={(e) => setFirstBed(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Bed Print (°C)</label>
              <input type="number" value={bed} onChange={(e) => setBed(Number(e.target.value))} />
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading}
            onClick={() =>
              runAction(
                '/api/gcode/retemp',
                { nozzle, bed, firstNozzle, firstBed },
                (d) =>
                  `Berhasil update ${d.summary.changedLines} perintah suhu (L1 ${d.summary.firstNozzle}°C/${d.summary.firstBed}°C → Print ${d.summary.nozzle}°C/${d.summary.bed}°C).`
              )
            }
          >
            <Flame size={14} /> Terapkan Suhu Baru
          </button>
        </div>

        {/* Speed-up Tool */}
        <div className="section-card">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Zap size={14} /> Speed-Up G-code (Percepat Cetak)
            </span>
          </div>
          <div className="field-grid-3">
            <div className="field">
              <label>Faktor (x)</label>
              <input
                type="number"
                step="0.05"
                min="0.5"
                max="2.5"
                value={factor}
                onChange={(e) => setFactor(Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Max Print (mm/s)</label>
              <input type="number" value={maxPrint} onChange={(e) => setMaxPrint(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Max Travel (mm/s)</label>
              <input type="number" value={maxTravel} onChange={(e) => setMaxTravel(Number(e.target.value))} />
            </div>
          </div>
          <div className="field-grid">
            <div className="field">
              <label>Akselerasi M204 (mm/s²)</label>
              <input type="number" value={accel} onChange={(e) => setAccel(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Nozzle Bump (+°C)</label>
              <input type="number" value={nozzleBump} onChange={(e) => setNozzleBump(Number(e.target.value))} />
            </div>
          </div>
          <label className="toggle-row">
            <span>Lindungi Layer 1 (jangan percepat layer pertama)</span>
            <input
              type="checkbox"
              checked={keepFirstLayer}
              onChange={(e) => setKeepFirstLayer(e.target.checked)}
            />
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading}
            onClick={() =>
              runAction(
                '/api/gcode/speedup',
                {
                  factor,
                  maxPrintMms: maxPrint,
                  maxTravelMms: maxTravel,
                  accel,
                  nozzleBump,
                  keepFirstLayer,
                },
                (d) =>
                  `Speed-up selesai! ${d.summary.beforeTime} → ${d.summary.afterTime} (hemat ${d.summary.savedPct}%, ${d.summary.scaledMoves} gerakan disesuaikan).`
              )
            }
          >
            <Zap size={14} /> Percepat G-code
          </button>
        </div>
      </div>

      {/* Right Column: Live Report */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {error && <div className="alert alert-error">{error}</div>}
        {message && <div className="alert alert-ok">{message}</div>}
        {activeJob ? (
          <ReportPanel result={activeJob} />
        ) : (
          <div className="section-card" style={{ padding: 28, textAlign: 'center' }}>
            <Download size={28} style={{ margin: '0 auto 10px', color: 'var(--text-secondary)' }} />
            <div style={{ fontWeight: 600 }}>Belum ada laporan G-code</div>
            <div className="note-text" style={{ marginTop: 6 }}>
              Upload file .gcode di sebelah kiri atau slice model STL terlebih dahulu untuk melihat gramasi, waktu cetak, dan validasi keamanan.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
