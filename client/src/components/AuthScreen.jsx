import React, { useState } from 'react';
import { LogIn, UserPlus, Shield, AlertTriangle, Loader2, Lock } from 'lucide-react';
import { apiUrl, setAuthToken } from '../api.js';

const IPB_RE = /^[^@\s]+@apps\.ipb\.ac\.id$/i;

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'admin'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim().toLowerCase();
    if (mode !== 'admin' && !IPB_RE.test(cleanEmail)) {
      setError('Wajib menggunakan email @apps.ipb.ac.id untuk mengakses Mikon Slicer.');
      return;
    }

    setLoading(true);
    try {
      const endpoint =
        mode === 'register'
          ? '/api/auth/register'
          : mode === 'admin'
            ? '/api/auth/admin-login'
            : '/api/auth/login';

      const payload =
        mode === 'register'
          ? { name: name.trim(), email: cleanEmail, password }
          : { email: cleanEmail, password };

      const res = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Autentikasi gagal.');

      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-header">
          <img src="./prc-logo.png" alt="PRC Logo" className="auth-logo" />
          <div>
            <div className="auth-brand-row">
              <h1>Mikon Slicer</h1>
              <span className="watermark-tag">by lion king 67</span>
            </div>
            <p className="note-text">3D CAD/CAM Web Slicer · Khusus Civitas IPB (@apps.ipb.ac.id)</p>
          </div>
        </div>

        <div className="sidebar-tabs" style={{ padding: 0, border: 'none', background: 'transparent' }}>
          <button
            type="button"
            className={`sidebar-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => { setMode('login'); setError(''); }}
          >
            <LogIn size={13} /> Login User
          </button>
          <button
            type="button"
            className={`sidebar-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => { setMode('register'); setError(''); }}
          >
            <UserPlus size={13} /> Daftar
          </button>
          <button
            type="button"
            className={`sidebar-tab ${mode === 'admin' ? 'active' : ''}`}
            onClick={() => { setMode('admin'); setError(''); }}
          >
            <Shield size={13} /> Admin
          </button>
        </div>

        {error && (
          <div className="alert alert-error">
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === 'register' && (
            <div className="field">
              <label>Nama Lengkap</label>
              <input
                type="text"
                required
                placeholder="Contoh: Julio Raditya"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <label>{mode === 'admin' ? 'Email / Username Admin' : 'Email IPB (@apps.ipb.ac.id)'}</label>
            <input
              type="text"
              required
              className="mono"
              placeholder={mode === 'admin' ? 'admin@mikon.slicer' : 'nama@apps.ipb.ac.id'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label>Password</label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 6 : 1}
              placeholder={mode === 'register' ? 'Minimal 6 karakter' : 'Masukkan password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button type="submit" className="btn btn-primary btn-full" disabled={loading}>
            {loading ? (
              <>
                <Loader2 size={15} className="spin" /> Memproses...
              </>
            ) : mode === 'register' ? (
              <>
                <UserPlus size={15} /> Daftar & Masuk
              </>
            ) : mode === 'admin' ? (
              <>
                <Shield size={15} /> Masuk Panel Admin
              </>
            ) : (
              <>
                <LogIn size={15} /> Masuk ke Mikon Slicer
              </>
            )}
          </button>
        </form>

        <div className="auth-footer note-text">
          <Lock size={12} style={{ color: 'var(--accent-gold)', flexShrink: 0 }} />
          <span>
            {mode === 'admin'
              ? 'Akses panel admin diproteksi token HMAC & rate-limiting khusus administrator.'
              : 'Hanya akun dengan email @apps.ipb.ac.id yang dapat membuka halaman slicer, penyimpanan, dan history.'}
          </span>
        </div>
      </div>
    </div>
  );
}
