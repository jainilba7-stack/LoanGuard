import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import connectDB from './src/config/db.js';
import apiRoutes from './src/routes/api.js';

const app = express();
app.use(cors({ origin: 'https://loanguard1.netlify.app'||process.env.CLIENT_URL ||'https://loanguard1.netlify.app'|| 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '5mb' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'LoanGuard Backend' }));
app.use('/api', apiRoutes);
app.use((err, _req, res, _next) => {
  if (err?.code === 11000) return res.status(400).json({ message: 'Duplicate entry blocked by unique index', keyValue: err.keyValue });
  res.status(err.status || (err.name === 'ValidationError' ? 400 : 500)).json({ message: err.message || 'Server error' });
});

const PORT = Number(process.env.PORT || 5000);
connectDB()
  .then(() => app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`)))
  .catch((e) => { console.error('MongoDB error:', e.message); process.exit(1); });
