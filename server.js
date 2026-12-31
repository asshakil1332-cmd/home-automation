const express = require('express');
const http = require('http');
const https = require('https');
const WebSocket = require('ws');
const cloudinary = require('cloudinary').v2;
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const ADMIN_PASS = process.env.APP_PASSWORD || "123456";
const TG_HOST = "api." + "telegram.org";
const DB_FILE = path.join('/tmp', 'home_automation_db.json');

app.use(express.json({ limit: '50mb' }));
app.use(express.static('public'));
app.get('/ping', (req, res) => res.status(200).send('OK'));

let db = {
  users: [],
  boards: {},
  requests: []
};

function loadDB() {
  try {
    if (fs.existsSync(DB_FILE)) {
      db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch (e) {}
}
function saveDB() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (e) {}
}
loadDB();

const sessions = new Map();
const espClients = new Map();
const boardViewers = new Map();

function hashPass(p) {
  return crypto.createHash('sha256').update(String(p)).digest('hex');
}

function getAuthUser(req) {
  const token = req.headers['x-token'];
  if (!token || !sessions.has(token)) return null;
  const email = sessions.get(token);
  return db.users.find(u => u.email === email) || null;
}

// কাস্টমার Sign Up এবং Login API
app.post('/api/auth/signup', (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'All fields required' });
  const cleanEmail = email.trim().toLowerCase();
  if (db.users.find(u => u.email === cleanEmail)) {
    return res.status(400).json({ error: 'Email already registered!' });
  }
  const user = { name: name.trim(), email: cleanEmail, passwordHash: hashPass(password), createdAt: new Date().toISOString() };
  db.users.push(user);
  saveDB();
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, cleanEmail);
  res.json({ success: true, token, user: { name: user.name, email: user.email } });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email & password required' });
  const cleanEmail = email.trim().toLowerCase();

  // সুপার অ্যাডমিন লগইন (admin@homeautomation.com)
  if (cleanEmail === 'admin@homeautomation.com' && password === ADMIN_PASS) {
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, 'ADMIN');
    return res.json({ success: true, token, isAdmin: true, user: { name: 'Super Admin', email: cleanEmail } });
  }

  const user = db.users.find(u => u.email === cleanEmail && u.passwordHash === hashPass(password));
  if (!user) return res.status(401).json({ error: 'Invalid email or password!' });

  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, cleanEmail);
  res.json({ success: true, token, isAdmin: false, user: { name: user.name, email: user.email } });
});

// কাস্টমার তার কেনা নতুন বোর্ড যোগ করবে
app.post('/api/boards/add', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  const { deviceId, boardName, boardType } = req.body;
  if (!deviceId || !boardName || !boardType) return res.status(400).json({ error: 'Missing fields' });
  const id = deviceId.trim().toUpperCase();

  if (db.boards[id] && db.boards[id].ownerEmail !== user.email) {
    return res.status(400).json({ error: 'This Device ID is already linked to another account!' });
  }

  db.boards[id] = {
    deviceId: id,
    ownerEmail: user.email,
    boardName: boardName.trim(),
    boardType,
    relays: {
      relay1: { name: 'Relay 1', state: false, switchMode: 'toggle' },
      relay2: { name: 'Relay 2', state: false, switchMode: 'toggle' }
    },
    settings: {
      motionThreshold: 28,
      motionPhotos: 3,
      motionIntervalSec: 30,
      cooldownMin: 30,
      tgBotToken: '',
      tgChatId: '',
      cloudName: '',
      cloudApiKey: '',
      cloudApiSecret: ''
    }
  };
  saveDB();
  res.json({ success: true, board: db.boards[id] });
});

app.get('/api/boards', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  const myBoards = Object.values(db.boards)
    .filter(b => b.ownerEmail === user.email)
    .map(b => ({ ...b, online: Boolean(espClients.get(b.deviceId)?.readyState === WebSocket.OPEN) }));
  res.json(myBoards);
});

app.post('/api/boards/:id/settings', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  const board = db.boards[req.params.id];
  if (!board || board.ownerEmail !== user.email) return res.status(404).json({ error: 'Board not found' });

  const { boardName, relay1Name, relay2Name, relay1Mode, relay2Mode, settings } = req.body;
  if (boardName) board.boardName = boardName;
  if (relay1Name) board.relays.relay1.name = relay1Name;
  if (relay2Name) board.relays.relay2.name = relay2Name;
  if (relay1Mode) board.relays.relay1.switchMode = relay1Mode;
  if (relay2Mode) board.relays.relay2.switchMode = relay2Mode;
  if (settings) board.settings = { ...board.settings, ...settings };

  if (board.settings.tgBotToken) {
    const host = req.headers.host;
    const hookUrl = `https://${host}/api/telegram-webhook/${board.deviceId}`;
    https.get(`https://${TG_HOST}/bot${board.settings.tgBotToken}/setWebhook?url=${encodeURIComponent(hookUrl)}`).on('error', () => {});
  }

  saveDB();
  pushConfigToBoard(board.deviceId);
  broadcastBoardState(board.deviceId);
  res.json({ success: true, board });
});

app.post('/api/boards/:id/relay', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  const board = db.boards[req.params.id];
  if (!board || board.ownerEmail !== user.email) return res.status(404).json({ error: 'Board not found' });

  const { relay, state } = req.body;
  if (relay === 'relay1' || relay === 'relay2') {
    board.relays[relay].state = Boolean(state);
    saveDB();
    const ws = espClients.get(board.deviceId);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'SET_RELAY', relay, state: board.relays[relay].state }));
    }
    broadcastBoardState(board.deviceId);
  }
  res.json({ success: true, relays: board.relays });
});

app.post('/api/requests', (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  const { deviceId, message } = req.body;
  if (!message) return res.status(400).json({ error: 'Message required' });

  db.requests.unshift({
    id: Date.now(),
    userName: user.name,
    userEmail: user.email,
    deviceId: deviceId || 'General',
    message: message.trim(),
    createdAt: new Date().toISOString()
  });
  saveDB();
  res.json({ success: true });
});

app.get('/api/admin/overview', (req, res) => {
  const token = req.headers['x-token'];
  if (sessions.get(token) !== 'ADMIN') return res.status(403).json({ error: 'Admin only' });
  res.json({
    totalUsers: db.users.length,
    totalBoards: Object.keys(db.boards).length,
    users: db.users.map(u => ({ name: u.name, email: u.email, createdAt: u.createdAt })),
    boards: Object.values(db.boards).map(b => ({ ...b, online: Boolean(espClients.get(b.deviceId)?.readyState === WebSocket.OPEN) })),
    requests: db.requests
  });
});

function configureUserCloudinary(board) {
  const s = board.settings;
  if (!s.cloudName || !s.cloudApiKey || !s.cloudApiSecret) return false;
  cloudinary.config({ cloud_name: s.cloudName, api_key: s.cloudApiKey, api_secret: s.cloudApiSecret });
  return true;
}

app.post('/api/boards/:id/upload-video', async (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  const board = db.boards[req.params.id];
  if (!board || board.ownerEmail !== user.email) return res.status(404).json({ error: 'Board not found' });
  if (!configureUserCloudinary(board)) return res.status(400).json({ error: 'Please add your Cloudinary keys in Board Settings first!' });

  try {
    const result = await cloudinary.uploader.upload(req.body.videoData, { resource_type: 'video', folder: `ha_${board.deviceId}` });
    res.json({ success: true, url: result.secure_url });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/boards/:id/recordings', async (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  const board = db.boards[req.params.id];
  if (!board || board.ownerEmail !== user.email) return res.status(404).json({ error: 'Board not found' });
  if (!configureUserCloudinary(board)) return res.json([]);

  try {
    const result = await cloudinary.api.resources({ type: 'upload', resource_type: 'video', prefix: `ha_${board.deviceId}/`, max_results: 30 });
    res.json(result.resources);
  } catch (err) { res.json([]); }
});

app.post('/api/boards/:id/delete-video', async (req, res) => {
  const user = getAuthUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  const board = db.boards[req.params.id];
  if (!board || board.ownerEmail !== user.email) return res.status(404).json({ error: 'Board not found' });
  if (!configureUserCloudinary(board)) return res.status(400).json({ error: 'Cloudinary not set' });

  try {
    await cloudinary.api.delete_resources([req.body.public_id], { resource_type: 'video' });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/telegram-webhook/:deviceId', (req, res) => {
  const board = db.boards[req.params.deviceId];
  const msg = req.body && req.body.message;
  if (board && msg && msg.text && msg.chat) {
    const text = msg.text.toLowerCase();
    const ws = espClients.get(board.deviceId);
    if (text.includes('pic') || text.includes('photo')) {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'TAKE_PHOTO' }));
    } else if (text.includes('r1 on')) {
      board.relays.relay1.state = true; saveDB();
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'SET_RELAY', relay: 'relay1', state: true }));
      broadcastBoardState(board.deviceId);
    } else if (text.includes('r1 off')) {
      board.relays.relay1.state = false; saveDB();
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'SET_RELAY', relay: 'relay1', state: false }));
      broadcastBoardState(board.deviceId);
    } else if (text.includes('r2 on')) {
      board.relays.relay2.state = true; saveDB();
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'SET_RELAY', relay: 'relay2', state: true }));
      broadcastBoardState(board.deviceId);
    } else if (text.includes('r2 off')) {
      board.relays.relay2.state = false; saveDB();
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'SET_RELAY', relay: 'relay2', state: false }));
      broadcastBoardState(board.deviceId);
    }
  }
  res.sendStatus(200);
});

function pushConfigToBoard(deviceId) {
  const board = db.boards[deviceId];
  const ws = espClients.get(deviceId);
  if (board && ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'SYNC_CONFIG',
      relays: board.relays,
      settings: board.settings
    }));
  }
}

function broadcastBoardState(deviceId) {
  const board = db.boards[deviceId];
  const set = boardViewers.get(deviceId);
  if (!board || !set) return;
  const payload = JSON.stringify({
    type: 'BOARD_STATE',
    online: Boolean(espClients.get(deviceId)?.readyState === WebSocket.OPEN),
    relays: board.relays
  });
  set.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(payload); });
}

wss.on('connection', (ws, req) => {
  const urlObj = new URL(req.url, `http://${req.headers.host}`);
  const role = urlObj.searchParams.get('role');
  const deviceId = (urlObj.searchParams.get('deviceId') || '').toUpperCase();

  if (role === 'esp32' && deviceId) {
    espClients.set(deviceId, ws);
    pushConfigToBoard(deviceId);
    broadcastBoardState(deviceId);

    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'MANUAL_RELAY_SYNC' && db.boards[deviceId]) {
            if (msg.relay === 'relay1' || msg.relay === 'relay2') {
              db.boards[deviceId].relays[msg.relay].state = Boolean(msg.state);
              saveDB();
              broadcastBoardState(deviceId);
            }
          }
        } catch (e) {}
        return;
      }

      const viewers = boardViewers.get(deviceId);
      if (viewers) {
        viewers.forEach(c => {
          if (c.readyState === WebSocket.OPEN && c.bufferedAmount < 30000) c.send(data);
        });
      }
    });

    ws.on('close', () => {
      if (espClients.get(deviceId) === ws) espClients.delete(deviceId);
      broadcastBoardState(deviceId);
    });
  } else if (role === 'viewer' && deviceId) {
    if (!boardViewers.has(deviceId)) boardViewers.set(deviceId, new Set());
    boardViewers.get(deviceId).add(ws);
    broadcastBoardState(deviceId);
    ws.on('close', () => boardViewers.get(deviceId)?.delete(ws));
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Home Automation Server running on port ${PORT}`));
