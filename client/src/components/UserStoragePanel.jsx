import React, { useEffect, useState } from 'react';
import {
  HardDrive,
  History,
  Download,
  Trash2,
  Eye,
  Upload,
  RefreshCw,
  Box,
  AlertTriangle,
} from 'lucide-react';
import { authFetch, authedUrl } from '../api.js';

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function UserStoragePanel({ user, onLoadModelToBed, onPreviewHistory }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchStorage = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/user/storage');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal memuat penyimpanan.');
      setData(json);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStorage();
  }, []);

  const handleDeleteModel = async (modelId) => {
    if (!window.confirm('Hapus file STL ini dari penyimpanan Anda?')) return;
    const res = await authFetch(`/api/user/models/${modelId}`, { method: 'DELETE' });
    if (res.ok) fetchStorage();
  };

  const handleDeleteHistory = async (jobId) => {
    if (!window.confirm('Hapus riwayat slice & file G-code ini?')) return;
    const res = await authFetch(`/api/user/history/${jobId}`, { method: 'DELETE' });
    if (res.ok) fetchStorage();
  };

  return (
    <div className="panel-page">
      <div className="panel-page-head">
        <div>
          <h2 style={{ fontSize: 16, fontWeight: 600 }}>Penyimpanan & History Slice</h2>
          <p className="note-text">
            Akun aktif: <span className="mono" style={{ color: 'var(--accent-gold)' }}>{user.email}</span> ({user.name})
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={fetchStorage} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertTriangle size={15} /> <span>{error}</span>
        </div>
      )}

      {data && (
        <div className="stat-grid-3">
          <div className="stat-box">
            <div className="stat-label">Total Penyimpanan Terpakai</div>
            <div className="stat-value">{data.totalMB} MB</div>
            <div className="note-text mono">{formatBytes(data.totalBytes)}</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">File STL Tersimpan</div>
            <div className="stat-value">{data.modelCount}</div>
            <div className="note-text">Bisa langsung dimuat ulang ke bed</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">Riwayat Slice G-code</div>
            <div className="stat-value">{data.historyCount}</div>
            <div className="note-text">Tersimpan permanen di akun Anda</div>
          </div>
        </div>
      )}

      <div className="panel-two-col">
        {/* Left: Saved STL Storage */}
        <div className="section-card">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <HardDrive size={14} /> Penyimpanan File STL ({data?.models?.length || 0})
            </span>
          </div>

          {!data?.models?.length ? (
            <div className="note-text" style={{ padding: '16px 0', textAlign: 'center' }}>
              Belum ada file STL tersimpan. Upload file STL di tab Slicer agar tersimpan otomatis di sini.
            </div>
          ) : (
            <div className="storage-list">
              {data.models.map((m) => (
                <div key={m.modelId} className="storage-item">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="storage-item-title">
                      <Box size={13} style={{ color: 'var(--accent-crimson)', flexShrink: 0 }} />
                      <span>{m.filename}</span>
                    </div>
                    <div className="note-text mono">
                      {m.bounds?.sizeX}×{m.bounds?.sizeY}×{m.bounds?.sizeZ} mm · {formatBytes(m.sizeBytes)} · {formatDate(m.uploadedAt)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => onLoadModelToBed(m)}
                      title="Muat STL ini ke Bed Slicer"
                    >
                      <Upload size={12} /> Muat
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleDeleteModel(m.modelId)}
                      title="Hapus STL"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Slice History */}
        <div className="section-card">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <History size={14} /> History Slice G-code ({data?.history?.length || 0})
            </span>
          </div>

          {!data?.history?.length ? (
            <div className="note-text" style={{ padding: '16px 0', textAlign: 'center' }}>
              Belum ada riwayat slice. Hasil slice G-code Anda akan tercatat otomatis di sini.
            </div>
          ) : (
            <div className="storage-list">
              {data.history.map((h) => (
                <div key={h.jobId} className="storage-item">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="storage-item-title mono">{h.downloadName}</div>
                    <div className="note-text mono">
                      {h.printerName || h.printerId} · {h.filamentId} · {h.analysis?.filamentWeightG ?? '—'}g ·{' '}
                      {h.analysis?.slicerTime || h.analysis?.estTimeFormatted || '—'} · {formatDate(h.createdAt)}
                    </div>
                    <div className="obj-badges" style={{ marginTop: 4 }}>
                      {h.effectiveSettings?.enableSupport && <span className="badge-mini info">Support</span>}
                      {h.effectiveSettings?.enableAutoEject && (
                        <span className="badge-mini ok">Auto-Eject ({h.effectiveSettings.ejectWaitMin || 15}m)</span>
                      )}
                      {h.effectiveSettings?.nonPlanarResult?.modifiedMoves > 0 && (
                        <span className="badge-mini info">Non-Planar</span>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <a
                      href={authedUrl(h.downloadUrl)}
                      download={h.downloadName}
                      className="btn btn-sm btn-primary"
                      title="Download G-code"
                    >
                      <Download size={12} />
                    </a>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onPreviewHistory(h)}
                      title="Preview G-code 3D"
                    >
                      <Eye size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleDeleteHistory(h.jobId)}
                      title="Hapus History"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
