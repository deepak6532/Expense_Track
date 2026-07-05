const path = require('path');
const dns = require('dns');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });

dns.setServers(['1.1.1.1', '8.8.8.8']);

const app = express();

const PORT = Number(process.env.PORT) || 5000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';
const MONGO_URI = process.env.MONGO_URI;
const JWT_SECRET = process.env.JWT_SECRET;

if (!MONGO_URI) {
  console.error('Missing MONGO_URI in backend/.env');
  process.exit(1);
}

if (!JWT_SECRET) {
  console.error('Missing JWT_SECRET in backend/.env');
  process.exit(1);
}

app.use(cors({
  origin(origin, callback) {
    if (!origin || origin === FRONTEND_URL) {
      callback(null, true);
      return;
    }

    callback(new Error(`CORS blocked for origin: ${origin}`));
  }
}));
app.use(express.json());

const { Schema } = mongoose;

const userSchema = new Schema({
  full_name: {
    type: String,
    required: true,
    trim: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  password_hash: {
    type: String,
    required: true
  },
  // Backward-compatible fields for databases created by older builds.
  name: {
    type: String,
    trim: true,
    select: false
  },
  passwordHash: {
    type: String,
    select: false
  }
}, { timestamps: true });

const salarySchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  month: {
    type: String,
    required: true
  },
  amount: {
    type: Number,
    required: true,
    min: 0
  }
}, { timestamps: true });

const familyTransferSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  month: {
    type: String,
    required: true
  },
  amount: {
    type: Number,
    required: true,
    min: 0
  },
  notes: {
    type: String,
    default: ''
  }
}, { timestamps: true });

const expenseSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  date: {
    type: String,
    required: true
  },
  category: {
    type: String,
    required: true
  },
  name: {
    type: String,
    required: true
  },
  amount: {
    type: Number,
    required: true,
    min: 0
  },
  notes: {
    type: String,
    default: ''
  }
}, { timestamps: true });

const User = mongoose.model('User', userSchema);
const Salary = mongoose.model('Salary', salarySchema);
const FamilyTransfer = mongoose.model('FamilyTransfer', familyTransferSchema);
const Expense = mongoose.model('Expense', expenseSchema);

function normalizeDoc(doc) {
  if (!doc) return null;

  const raw = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  raw.id = String(raw._id || raw.id);
  raw.full_name = raw.full_name || raw.name || '';
  delete raw._id;
  delete raw.__v;
  delete raw.name;
  delete raw.password_hash;
  delete raw.passwordHash;
  return raw;
}

function parsePositiveAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function createToken(user) {
  return jwt.sign(
    { userId: user._id.toString(), email: user.email },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';

    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const payload = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(payload.userId);

    if (!user) {
      return res.status(401).json({ error: 'Invalid session' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

async function updateOwnedDocument(Model, userId, id, data) {
  return Model.findOneAndUpdate(
    { _id: id, userId },
    data,
    { new: true, runValidators: true }
  );
}

async function deleteOwnedDocument(Model, userId, id) {
  return Model.findOneAndDelete({ _id: id, userId });
}

app.get('/api/health', (_, res) => {
  res.json({ ok: true, provider: 'mongo' });
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const full_name = String(req.body.full_name || req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!full_name || !email || !password) {
      return res.status(400).json({ error: 'Full name, email and password are required' });
    }

    if (full_name.length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long' });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ error: 'An account already exists for this email' });
    }

    const password_hash = await bcrypt.hash(password, 12);
    const user = await User.create({ full_name, email, password_hash });

    res.status(201).json({
      user: normalizeDoc(user)
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: 'An account already exists for this email' });
    }

    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address' });
    }

    const user = await User.findOne({ email }).select('+password_hash +passwordHash +name');
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const passwordHash = user.password_hash || user.passwordHash;
    const isPasswordValid = passwordHash ? await bcrypt.compare(password, passwordHash) : false;
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = createToken(user);
    res.json({
      token,
      user: normalizeDoc(user)
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  res.json({ user: normalizeDoc(req.user) });
});

app.get('/api/salaries', requireAuth, async (req, res) => {
  try {
    const docs = await Salary.find({ userId: req.user._id }).sort({ month: -1 });
    res.json(docs.map(normalizeDoc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/salaries', requireAuth, async (req, res) => {
  try {
    const month = String(req.body.month || '').trim();
    const amount = parsePositiveAmount(req.body.amount);

    if (!month || amount === null) {
      return res.status(400).json({ error: 'Month and a valid positive amount are required' });
    }

    const doc = await Salary.create({
      userId: req.user._id,
      month,
      amount
    });

    res.status(201).json(normalizeDoc(doc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/salaries/:id', requireAuth, async (req, res) => {
  try {
    const month = String(req.body.month || '').trim();
    const amount = parsePositiveAmount(req.body.amount);

    if (!month || amount === null) {
      return res.status(400).json({ error: 'Month and a valid positive amount are required' });
    }

    const doc = await updateOwnedDocument(Salary, req.user._id, req.params.id, { month, amount });
    if (!doc) {
      return res.status(404).json({ error: 'Salary record not found' });
    }

    res.json(normalizeDoc(doc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/salaries/:id', requireAuth, async (req, res) => {
  try {
    const doc = await deleteOwnedDocument(Salary, req.user._id, req.params.id);
    if (!doc) {
      return res.status(404).json({ error: 'Salary record not found' });
    }

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/family-transfers', requireAuth, async (req, res) => {
  try {
    const docs = await FamilyTransfer.find({ userId: req.user._id }).sort({ month: -1 });
    res.json(docs.map(normalizeDoc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/family-transfers', requireAuth, async (req, res) => {
  try {
    const month = String(req.body.month || '').trim();
    const amount = parsePositiveAmount(req.body.amount);
    const notes = String(req.body.notes || '').trim();

    if (!month || amount === null) {
      return res.status(400).json({ error: 'Month and a valid positive amount are required' });
    }

    const doc = await FamilyTransfer.create({
      userId: req.user._id,
      month,
      amount,
      notes
    });

    res.status(201).json(normalizeDoc(doc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/family-transfers/:id', requireAuth, async (req, res) => {
  try {
    const month = String(req.body.month || '').trim();
    const amount = parsePositiveAmount(req.body.amount);
    const notes = String(req.body.notes || '').trim();

    if (!month || amount === null) {
      return res.status(400).json({ error: 'Month and a valid positive amount are required' });
    }

    const doc = await updateOwnedDocument(FamilyTransfer, req.user._id, req.params.id, { month, amount, notes });
    if (!doc) {
      return res.status(404).json({ error: 'Family transfer record not found' });
    }

    res.json(normalizeDoc(doc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/family-transfers/:id', requireAuth, async (req, res) => {
  try {
    const doc = await deleteOwnedDocument(FamilyTransfer, req.user._id, req.params.id);
    if (!doc) {
      return res.status(404).json({ error: 'Family transfer record not found' });
    }

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/expenses', requireAuth, async (req, res) => {
  try {
    const docs = await Expense.find({ userId: req.user._id }).sort({ date: -1 });
    res.json(docs.map(normalizeDoc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/expenses', requireAuth, async (req, res) => {
  try {
    const date = String(req.body.date || '').trim();
    const category = String(req.body.category || '').trim();
    const name = String(req.body.name || '').trim();
    const amount = parsePositiveAmount(req.body.amount);
    const notes = String(req.body.notes || '').trim();

    if (!date || !category || !name || amount === null) {
      return res.status(400).json({ error: 'Date, category, name and a valid positive amount are required' });
    }

    const doc = await Expense.create({
      userId: req.user._id,
      date,
      category,
      name,
      amount,
      notes
    });

    res.status(201).json(normalizeDoc(doc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/expenses/:id', requireAuth, async (req, res) => {
  try {
    const date = String(req.body.date || '').trim();
    const category = String(req.body.category || '').trim();
    const name = String(req.body.name || '').trim();
    const amount = parsePositiveAmount(req.body.amount);
    const notes = String(req.body.notes || '').trim();

    if (!date || !category || !name || amount === null) {
      return res.status(400).json({ error: 'Date, category, name and a valid positive amount are required' });
    }

    const doc = await updateOwnedDocument(Expense, req.user._id, req.params.id, {
      date,
      category,
      name,
      amount,
      notes
    });

    if (!doc) {
      return res.status(404).json({ error: 'Expense record not found' });
    }

    res.json(normalizeDoc(doc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/expenses/:id', requireAuth, async (req, res) => {
  try {
    const doc = await deleteOwnedDocument(Expense, req.user._id, req.params.id);
    if (!doc) {
      return res.status(404).json({ error: 'Expense record not found' });
    }

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

async function start() {
  try {
    await mongoose.connect(MONGO_URI, {
      serverSelectionTimeoutMS: 8000
    });

    console.log(`MongoDB connected: ${MONGO_URI}`);
    app.listen(PORT, () => {
      console.log(`Backend listening on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start backend:', error.message);
    process.exit(1);
  }
}

start();
