import React from 'react';
import { CheckCircle2, XCircle, Download, Wrench } from 'lucide-react';

export default function ReportPanel({ result, onOpenLab }) {
  if (!result) return null;
  const { analysis, downloadUrl, downloadName } = result;

  return (
    <div className="section-card" style={{ borderColor: 'rgba(16, 185, 129, 0.45)' }}>
      <div className="section-title">
        <span style={{ color: '#10b981' }}>Hasil Slice & Pre-Print Report</span>
        <span className="mono" style={{ fontSize: 11 }}>{analysis.filament}</span>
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
          <div className="stat-value">
            {analysis.nozzleTemps.join('/')}°C
          </div>
          <div className="note-text mono">Bed {analysis.bedTemps.join('/')}°C</div>
        </div>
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
          <span>Perintah suhu Nozzle (M104/M109) & Bed (M140/M190) valid</span>
        </div>
        <div className="check-item">
          {analysis.checks.safeEndGcode ? (
            <CheckCircle2 size={15} className="check-ok" />
          ) : (
            <XCircle size={15} className="check-fail" />
          )}
          <span>Safe End G-code (Heater & Fan OFF di akhir cetak)</span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <a href={downloadUrl} download={downloadName} className="btn btn-primary" style={{ flex: 1 }}>
          <Download size={15} /> Download .gcode
        </a>
        {onOpenLab && (
          <button type="button" className="btn" onClick={onOpenLab} title="Retemp atau Speedup G-code ini">
            <Wrench size={15} /> Tune
          </button>
        )}
      </div>
    </div>
  );
}
