import React, { useEffect, useState } from 'react';
import {
  Shield,
  Users,
  Trash2,
  HardDrive,
  KeyRound,
  RefreshCw,
  AlertTriangle,
  Search,
  UserX,
} from 'lucide-react';
import { authFetch } from '../api.js';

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

export default function AdminPanel() {
  const [users, setUsers] = useState([]);
  const [query, setQuery] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadUsers = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/users');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat daftar user.');
      setUsers(data.users || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const inspectUser = async (userId) => {
    setError('');
    setMessage('');
    try {
      const res = await authFetch(`/api/admin/users/${userId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat detail user.');
      setSelectedUser(data.user);
      setNewPassword('');
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!selectedUser || newPassword.trim().length < 6) {
      setError('Password baru minimal 6 karakter.');
      return;
    }
    setError('');
    setMessage('');
    try {
      const res = await authFetch(`/api/admin/users/${selectedUser.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: newPassword.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal reset password.');
      setMessage(`Password akun ${selectedUser.email} berhasil direset. Sampaikan password baru ke user.`);
      setNewPassword('');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleClearStorage = async (userId, email) => {
    if (!window.confirm(`Hapus SEMUA file STL & history slice milik ${email}? (Akun tetap ada)`)) return;
    setError('');
    setMessage('');
    try {
      const res = await authFetch(`/api/admin/users/${userId}/storage`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus penyimpanan user.');
      setMessage(`Semua isi penyimpanan & history milik ${email} berhasil dihapus.`);
      await loadUsers();
      if (selectedUser?.id === userId) await inspectUser(userId);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteUser = async (userId, email) => {
    if (!window.confirm(`HAPUS PERMANEN akun ${email} beserta seluruh file & history-nya? Tindakan ini tidak bisa dibatalkan!`)) return;
    setError('');
    setMessage('');
    try {
      const res = await authFetch(`/api/admin/users/${userId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus user.');
      setMessage(`User ${email} beserta seluruh penyimpanannya telah dihapus permanen.`);
      if (selectedUser?.id === userId) setSelectedUser(null);
      await loadUsers();
    } catch (err) {
      setError(err.message);
    }
  };

  const filtered = users.filter(
    (u) =>
      u.name.toLowerCase().includes(query.toLowerCase()) ||
      u.email.toLowerCase().includes(query.toLowerCase())
  );

  const totalStorageMb = users.reduce((acc, u) => acc + (u.totalMB || 0), 0).toFixed(2);

  return (
    <div className="panel-page">
      <div className="panel-page-head">
        <div>
          <h2 style={{ fontSize: 16, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={17} style={{ color: 'var(--accent-crimson)' }} /> Panel Administrator
          </h2>
          <p className="note-text">
            Kelola akun user @apps.ipb.ac.id, bantu reset akun lupa password, hapus penyimpanan, atau hapus user permanen.
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={loadUsers} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertTriangle size={15} /> <span>{error}</span>
        </div>
      )}
      {message && <div className="alert alert-ok">{message}</div>}

      <div className="stat-grid-3">
        <div className="stat-box">
          <div className="stat-label">Total User Terdaftar</div>
          <div className="stat-value">{users.length}</div>
          <div className="note-text">Akun @apps.ipb.ac.id</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Total Penyimpanan Semua User</div>
          <div className="stat-value">{totalStorageMb} MB</div>
          <div className="note-text">STL + G-code History</div>
        </div>
        <div className="stat-box">
          <div className="stat-label">Keamanan Akses</div>
          <div className="stat-value">ADMIN ONLY</div>
          <div className="note-text">HMAC Token + Rate Limit</div>
        </div>
      </div>

      <div className="panel-two-col">
        {/* Left: User Directory */}
        <div className="section-card">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={14} /> Daftar Akun User ({filtered.length})
            </span>
          </div>

          <div style={{ position: 'relative' }}>
            <Search size={13} style={{ position: 'absolute', left: 10, top: 9, color: 'var(--text-muted)' }} />
            <input
              type="text"
              placeholder="Cari nama atau email @apps.ipb.ac.id..."
              style={{ paddingLeft: 30 }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {!filtered.length ? (
            <div className="note-text" style={{ padding: '16px 0', textAlign: 'center' }}>
              Belum ada user terdaftar.
            </div>
          ) : (
            <div className="storage-list">
              {filtered.map((u) => (
                <div
                  key={u.id}
                  className={`storage-item ${selectedUser?.id === u.id ? 'active' : ''}`}
                  style={{ cursor: 'pointer' }}
                  onClick={() => inspectUser(u.id)}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="storage-item-title">{u.name}</div>
                    <div className="note-text mono" style={{ color: 'var(--accent-gold)' }}>
                      {u.email}
                    </div>
                    <div className="note-text mono">
                      {u.modelCount} STL · {u.historyCount} Slice · {u.totalMB} MB
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClearStorage(u.id, u.email);
                      }}
                      title="Hapus isi penyimpanan user"
                    >
                      <HardDrive size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteUser(u.id, u.email);
                      }}
                      title="Hapus user permanen"
                    >
                      <UserX size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: User Account Inspector & Recovery */}
        <div className="section-card">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <KeyRound size={14} /> Inspeksi Akun & Bantuan Lupa Akun
            </span>
          </div>

          {!selectedUser ? (
            <div className="note-text" style={{ padding: '24px 0', textAlign: 'center' }}>
              Klik salah satu user di sebelah kiri untuk melihat detail akun, isi penyimpanan, reset password, atau hapus akun.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="stat-grid">
                <div className="stat-box">
                  <div className="stat-label">Nama Lengkap</div>
                  <div style={{ fontWeight: 600, marginTop: 2 }}>{selectedUser.name}</div>
                  <div className="note-text mono">ID: {selectedUser.id}</div>
                </div>
                <div className="stat-box">
                  <div className="stat-label">Email IPB</div>
                  <div className="mono" style={{ color: 'var(--accent-gold)', fontSize: 12, marginTop: 2, wordBreak: 'break-all' }}>
                    {selectedUser.email}
                  </div>
                  <div className="note-text mono">Login terakhir: {formatDate(selectedUser.lastLoginAt)}</div>
                </div>
              </div>

              {/* Reset Password Form */}
              <form onSubmit={handleResetPassword} style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  className="mono"
                  placeholder="Set password baru untuk user ini (min 6 char)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <button type="submit" className="btn btn-primary btn-sm" style={{ whiteSpace: 'nowrap' }}>
                  <KeyRound size={12} /> Reset Password
                </button>
              </form>

              {/* Danger Actions */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => handleClearStorage(selectedUser.id, selectedUser.email)}
                >
                  <Trash2 size={12} /> Hapus Isi Penyimpanan ({selectedUser.totalMB} MB)
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => handleDeleteUser(selectedUser.id, selectedUser.email)}
                >
                  <UserX size={12} /> Hapus User Permanen
                </button>
              </div>

              {/* User's Stored Files */}
              <div>
                <div className="note-text" style={{ marginBottom: 6, fontWeight: 600 }}>
                  File STL ({selectedUser.models?.length || 0}) & History Slice ({selectedUser.history?.length || 0})
                </div>
                <div className="storage-list" style={{ maxHeight: 220 }}>
                  {(selectedUser.models || []).map((m) => (
                    <div key={m.modelId} className="storage-item">
                      <span className="mono" style={{ fontSize: 11.5 }}>[STL] {m.filename}</span>
                      <span className="note-text mono">{formatDate(m.uploadedAt)}</span>
                    </div>
                  ))}
                  {(selectedUser.history || []).map((h) => (
                    <div key={h.jobId} className="storage-item">
                      <span className="mono" style={{ fontSize: 11.5 }}>[GCODE] {h.downloadName}</span>
                      <span className="note-text mono">{h.analysis?.filamentWeightG ?? '—'}g</span>
                    </div>
                  ))}
                  {!selectedUser.models?.length && !selectedUser.history?.length && (
                    <div className="note-text">Penyimpanan user kosong.</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
