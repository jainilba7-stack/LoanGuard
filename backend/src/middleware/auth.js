import jwt from 'jsonwebtoken';
import User from '../models/User.js';

export const protect = async (req, res, next) => {
  try {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) return res.status(401).json({ message: 'Not authorized, token missing' });
    const user = await User.findById(jwt.verify(token, process.env.JWT_SECRET).id).select('-password');
    if (!user) return res.status(401).json({ message: 'User no longer exists' });
    req.user = user; next();
  } catch { res.status(401).json({ message: 'Not authorized, invalid token' }); }
};

export const authorize = (...roles) => (req, res, next) =>
  !req.user || !roles.includes(req.user.role)
    ? res.status(403).json({ message: 'Admin permission required' })
    : next();
