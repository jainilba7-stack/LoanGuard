import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from './src/config/db.js';
import User from './src/models/User.js';

const USERS = [
  { name: 'Senior Auditor (Admin)', email: 'admin@loanguard.com', password: '123456', role: 'admin' },
  { name: 'Junior Credit Officer', email: 'officer@loanguard.com', password: '123456', role: 'user' },
];

connectDB().then(async () => {
  for (const u of USERS) {
    if (!(await User.findOne({ email: u.email }))) { await User.create(u); console.log(`Seeded ${u.role}: ${u.email}`); }
    else console.log(`Exists ${u.role}: ${u.email}`);
  }
  await mongoose.disconnect();
}).catch((e) => { console.error(e); process.exit(1); });
