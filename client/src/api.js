// Configurable API base URL for split hosting (e.g. Frontend on Dewaweb, Backend on VPS/Tunnel)
const RAW_BASE = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/+$/, '');

export function apiUrl(path) {
  if (!path) return RAW_BASE;
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${RAW_BASE}${normalized}`;
}
