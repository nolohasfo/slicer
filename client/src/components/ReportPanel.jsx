import React, { useState, useEffect } from 'react';
import { CheckCircle2, XCircle, Download, Wrench, Eye } from 'lucide-react';

export default function ReportPanel({
  result,
  bedResults = [],
  activeBedIndex = 0,
  onSelectBedResult,
  onOpenLab,
  onPreviewGcode,
}) {
  const activeResult =
    bedResults.find((b) => b.bedIndex === activeBedIndex) || bedResults[0] || result;
  const [customName, setCustomName] = useState(activeResult?.downloadName || '');

  useEffect(() => {
    setCustomName(activeResult?.downloadName || '');
  }, [activeResult?.jobId, activeResult?.downloadName]);

  if (!activeResult) return null;
  const { analysis, downloadUrl, effectiveSettings } = activeResult;

  const cleanName = (customName || activeResult.downloadName || 'model.gcode').trim();
  const finalDownloadHref = `${downloadUrl}${downloadUrl.includes('?') ? '&' : '?'}name=${encodeURIComponent(cleanName)}`;

  return (
    <div className="section-card report-card">
      <div className="section-title">
        <span style={{ color: 'var(--accent-gold)' }}>
          Hasil Slice {bedResults.length > 1 ? `(Bed ${activeResult.bedIndex + 1}/${bedResults.length})` : ''}
        </span>
        <span className="gold-readout">{analysis.filament}</span>
      </div>

      {/* Multi-bed switcher inside report */}
      {bedResults.length > 1 && onSelectBedResult && (
        <div className="bed-tabs">
          {bedResults.map((b) => (
            <button
              key={b.jobId}
              type="button"
              className={`bed-tab ${b.bedIndex === activeResult.bedIndex ? 'active' : ''}`}
              onClick={() => onSelectBedResult(b)}
            >
              Bed {b.bedIndex + 1} ({b.analysis.filamentWeightG}g)
            </button>
          ))}
        </div>
      )}

      {/* Editable download filename */}
      <div className="field">
        <label>Edit Nama File Download</label>
        <input
          type="text"
          className="mono"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
        />
      </div>

      <div className="stat-grid">
        <div className="stat-box">
          <div className="stat-label">Berat Filamen</div>
          <div className="stat-value">{analysis.filamentWeightG} g</div>
          <div className="note-text mono">
            {analysis.filamentLengthM} m · ~Rp {(analysis.estCostIdr || 0).toLocaleString('id-ID')}
          </div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Estimasi Waktu</div>
          <div className="stat-value">{analysis.slicerTime || analysis.estTimeFormatted}</div>
          <div className="note-text mono">{analysis.layers || '—'} layers</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Kecepatan Print</div>
          <div className="stat-value">
            {analysis.printSpeed ? `${analysis.printSpeed.avg} mm/s` : '—'}
          </div>
          <div className="note-text mono">
            {analysis.printSpeed
              ? `${analysis.printSpeed.min}–${analysis.printSpeed.max} mm/s`
              : '—'}
          </div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Suhu Aktif</div>
          <div className="stat-value">{analysis.nozzleTemps.join('/')}°C</div>
          <div className="note-text mono">Bed {analysis.bedTemps.join('/')}°C</div>
        </div>
      </div>

      {/* Feature badges */}
      <div className="obj-badges">
        {effectiveSettings?.enableSupport && <span className="badge-mini info">Easy-Remove Support</span>}
        {effectiveSettings?.brimWidth > 0 && (
          <span className="badge-mini warn">Brim {effectiveSettings.brimWidth} mm</span>
        )}
        {effectiveSettings?.amsResult?.toolChanges > 0 && (
          <span className="badge-mini ok">AMS {effectiveSettings.amsResult.toolChanges + 1} Warna</span>
        )}
        {effectiveSettings?.nonPlanarResult?.modifiedMoves > 0 && (
          <span className="badge-mini info">
            Non-Planar ({effectiveSettings.nonPlanarResult.modifiedMoves} moves)
          </span>
        )}
        {effectiveSettings?.enableAutoEject && (
          <span className="badge-mini ok">
            Auto-Eject ({effectiveSettings.ejectWaitMin || 15} mnt)
          </span>
        )}
      </div>

      <div className="check-list">
        <div className="check-item">
          {analysis.checks.bedBoundsOk ? (
            <CheckCircle2 size={15} className="check-ok" />
          ) : (
            <XCircle size={15} className="check-fail" />
          )}
          <span>
            Bed Bounds:{' '}
            {analysis.bounds ? (
              <span className="mono">
                X {analysis.bounds.minX}..{analysis.bounds.maxX}, Y {analysis.bounds.minY}..
                {analysis.bounds.maxY}, Z ≤ {analysis.bounds.maxZ} mm
              </span>
            ) : (
              'Tidak terdeteksi'
            )}
          </span>
        </div>
        <div className="check-item">
          {analysis.checks.tempsPresent ? (
            <CheckCircle2 size={15} className="check-ok" />
          ) : (
            <XCircle size={15} className="check-fail" />
          )}
          <span>Perintah suhu Nozzle & Bed valid</span>
        </div>
        <div className="check-item">
          {analysis.checks.safeEndGcode ? (
            <CheckCircle2 size={15} className="check-ok" />
          ) : (
            <XCircle size={15} className="check-fail" />
          )}
          <span>Safe End G-code (Heater & Fan OFF)</span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
        <a
          href={finalDownloadHref}
          download={cleanName.endsWith('.gcode') ? cleanName : `${cleanName}.gcode`}
          className="btn btn-primary"
          style={{ flex: 1 }}
        >
          <Download size={15} /> Download .gcode
        </a>
        {onPreviewGcode && (
          <button
            type="button"
            className="btn"
            onClick={() => onPreviewGcode(activeResult)}
            title="Preview toolpath G-code 3D di viewport"
          >
            <Eye size={15} /> Preview
          </button>
        )}
        {onOpenLab && (
          <button type="button" className="btn" onClick={onOpenLab} title="Retemp atau Speedup G-code ini">
            <Wrench size={15} /> Tune
          </button>
        )}
      </div>
    </div>
  );
}
