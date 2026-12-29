import axios from 'axios';

const isLocal = typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || (isLocal ? 'http://localhost:5000/api' : 'https://loanguard-8fyr.onrender.com/api'),
});

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem('vg_token');
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use((r) => r, (err) => {
  if (err.response?.status === 401 && !err.config?.url?.includes('/auth/login')) {
    localStorage.removeItem('vg_token');
    localStorage.removeItem('vg_user');
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') window.location.href = '/login';
  }
  return Promise.reject(err);
});

export default api;
