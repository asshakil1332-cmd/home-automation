const styleEl = document.createElement('style');
styleEl.textContent = `
  :root { --bg: #0f172a; --card: #1e293b; --sub: #273549; --text: #f8fafc; --muted: #94a3b8; --border: #334155; --accent: #3b82f6; --ok: #10b981; --err: #ef4444; }
  body.light { --bg: #f1f5f9; --card: #ffffff; --sub: #f8fafc; --text: #0f172a; --muted: #64748b; --border: #cbd5e1; --accent: #2563eb; --ok: #059669; --err: #dc2626; }
  * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  body { background: var(--bg); color: var(--text); margin: 0; padding: 14px; }
  .wrap { max-width: 720px; margin: auto; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 16px; margin-bottom: 12px; }
  .auth-box { max-width: 400px; margin: 50px auto; text-align: center; }
  .field { width: 100%; padding: 11px 13px; margin: 8px 0; border-radius: 9px; border: 1px solid var(--border); background: var(--sub); color: var(--text); font-size: 14px; outline: none; }
  .btn { padding: 10px 15px; border: none; border-radius: 9px; background: var(--accent); color: #fff; font-weight: 600; font-size: 14px; cursor: pointer; }
  .btn-sub { background: var(--sub); color: var(--text); border: 1px solid var(--border); }
  .btn-ok { background: var(--ok); color: #fff; }
  .btn-err { background: var(--err); color: #fff; }
  .header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
  .board-bar { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; }
  .board-pill { padding: 9px 14px; border-radius: 10px; border: 1px solid var(--border); background: var(--sub); color: var(--text); cursor: pointer; white-space: nowrap; font-size: 13px; font-weight: 600; }
  .board-pill.active { background: var(--accent); border-color: var(--accent); color: #fff; }
  .video-box { position: relative; background: #000; border-radius: 12px; overflow: hidden; border: 1px solid var(--border); margin-top: 10px; }
  canvas { width: 100%; display: block; background: #000; }
  .zoom-bar { position: absolute; top: 10px; right: 10px; display: flex; gap: 5px; }
  .z-btn { background: rgba(0,0,0,0.65); color: #fff; border: 1px solid rgba(255,255,255,0.25); padding: 4px 8px; border-radius: 6px; font-size: 12px; cursor: pointer; }
  .z-btn.active { background: var(--accent); }
  .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 10px; }
  .relay-row { display: flex; justify-content: space-between; align-items: center; background: var(--sub); border: 1px solid var(--border); padding: 12px 14px; border-radius: 11px; margin-top: 8px; }
  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  @media(max-width: 520px) { .grid-2 { grid-template-columns: 1fr; } }
`;
document.head.appendChild(styleEl);

function el(tag, props, children) {
  const node = document.createElement(tag);
  if (props) Object.assign(node, props);
  if (children) children.forEach(c => node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
  return node;
}

const root = document.getElementById('appRoot');
let token = localStorage.getItem('ha_token') || '';
let currentUser = JSON.parse(localStorage.getItem('ha_user') || 'null');
let isAdmin = localStorage.getItem('ha_admin') === 'true';
let boards = new Array();
let activeBoard = null;
let ws = null;
let zoomLevel = 1;
let isDrawing = false;
let isRecording = false;
let mediaRecorder = null;
let recordedChunks = new Array();
let lang = 'en';

const T = {
  en: { title: 'Home Automation', lang: 'বাংলা', addBoard: '+ Add Board', settings: '⚙️ Board Settings', videos: '📂 Saved Videos', demand: '💬 Custom Feature Request', saveSync: '💾 Save & Auto-Sync to Board', sendReq: '📩 Send Request to Admin', logout: 'Logout', online: '🟢 Online', offline: '🔴 Offline', snap: '📸 Photo', full: '⛶ Full', rec: '🔴 Record', stop: '⏹️ Save' },
  bn: { title: 'হোম অটোমেশন', lang: 'English', addBoard: '+ বোর্ড যোগ করুন', settings: '⚙️ বোর্ড সেটিংস', videos: '📂 সেভ ভিডিও', demand: '💬 নতুন ফিচার ডিমান্ড', saveSync: '💾 সেভ ও বোর্ডে সিঙ্ক করুন', sendReq: '📩 অ্যাডমিনকে পাঠান', logout: 'লগআউট', online: '🟢 অনলাইন', offline: '🔴 অফলাইন', snap: '📸 ছবি', full: '⛶ ফুল স্ক্রিন', rec: '🔴 রেকর্ড', stop: '⏹️ সেভ' }
};

async function api(url, method, body) {
  const opts = { method: method || 'GET', headers: { 'Content-Type': 'application/json', 'x-token': token } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  return res.json();
}

function renderAuth() {
  root.innerHTML = '';
  let isSignUp = false;
  const box = el('div', { className: 'card auth-box' });
  const h2 = el('h2', { innerText: '🏠 Home Automation' });
  const sub = el('p', { innerText: 'Smart Security & Two-Way Switch Control', style: 'color:var(--muted);font-size:13px;' });
  const nameIn = el('input', { className: 'field', placeholder: 'Full Name', style: 'display:none;' });
  const emailIn = el('input', { className: 'field', type: 'email', placeholder: 'Email Address' });
  const passIn = el('input', { className: 'field', type: 'password', placeholder: 'Password' });
  const errP = el('p', { style: 'color:var(--err);font-size:13px;' });

  const submitBtn = el('button', { className: 'btn', style: 'width:100%;margin-top:8px;', innerText: 'Login' });
  const toggleBtn = el('button', { className: 'btn btn-sub', style: 'width:100%;margin-top:8px;', innerText: 'Create New Account (Sign Up)' });

  toggleBtn.onclick = () => {
    isSignUp = !isSignUp;
    nameIn.style.display = isSignUp ? 'block' : 'none';
    submitBtn.innerText = isSignUp ? 'Create Account' : 'Login';
    toggleBtn.innerText = isSignUp ? 'Already have an account? Login' : 'Create New Account (Sign Up)';
    errP.innerText = '';
  };

  submitBtn.onclick = async () => {
    const endpoint = isSignUp ? '/api/auth/signup' : '/api/auth/login';
    const data = await api(endpoint, 'POST', { name: nameIn.value, email: emailIn.value, password: passIn.value });
    if (data.success) {
      token = data.token;
      currentUser = data.user;
      isAdmin = Boolean(data.isAdmin);
      localStorage.setItem('ha_token', token);
      localStorage.setItem('ha_user', JSON.stringify(currentUser));
      localStorage.setItem('ha_admin', String(isAdmin));
      initApp();
    } else {
      errP.innerText = data.error || 'Failed!';
    }
  };

  box.append(h2, sub, nameIn, emailIn, passIn, submitBtn, toggleBtn, errP);
  root.appendChild(box);
}

async function renderAdminPanel() {
  root.innerHTML = '';
  const wrap = el('div', { className: 'wrap' });
  const data = await api('/api/admin/overview');
  const head = el('div', { className: 'card header' }, [
    el('strong', { innerText: '👑 Home Automation — Super Admin' }),
    el('button', { className: 'btn btn-err', innerText: 'Logout', onclick: logout })
  ]);
  const stats = el('div', { className: 'card' }, [
    el('p', { innerText: `Total Customers: ${data.totalUsers || 0} | Total Active Boards: ${data.totalBoards || 0}` })
  ]);
  const reqCard = el('div', { className: 'card' }, [el('h3', { innerText: '📩 Customer Feature Demands' })]);
  (data.requests || new Array()).forEach(r => {
    reqCard.appendChild(el('div', { className: 'relay-row', style: 'flex-direction:column;align-items:flex-start;' }, [
      el('strong', { innerText: `${r.userName} (${r.userEmail}) — Board: ${r.deviceId}` }),
      el('p', { innerText: r.message, style: 'margin:6px 0;color:var(--ok);' }),
      el('small', { innerText: new Date(r.createdAt).toLocaleString(), style: 'color:var(--muted);' })
    ]));
  });
  wrap.append(head, stats, reqCard);
  root.appendChild(wrap);
}

function logout() {
  localStorage.clear();
  location.reload();
}

async function initApp() {
  if (!token) return renderAuth();
  if (isAdmin) return renderAdminPanel();

  boards = await api('/api/boards');
  if (!Array.isArray(boards)) return renderAuth();
  if (boards.length > 0 && !activeBoard) activeBoard = boards.at(0);
  if (activeBoard) activeBoard = boards.find(b => b.deviceId === activeBoard.deviceId) || boards.at(0);
  renderDashboard();
}

function renderDashboard() {
  const t = T[lang];
  root.innerHTML = '';
  const wrap = el('div', { className: 'wrap' });

  const header = el('div', { className: 'card header' }, [
    el('strong', { innerText: `🏠 ${t.title}`, style: 'font-size:17px;' }),
    el('div', { style: 'display:flex;gap:6px;' }, [
      el('button', { className: 'btn btn-sub', innerText: '☀️/🌙', onclick: () => document.body.classList.toggle('light') }),
      el('button', { className: 'btn btn-sub', innerText: t.lang, onclick: () => { lang = lang === 'en' ? 'bn' : 'en'; renderDashboard(); } }),
      el('button', { className: 'btn btn-err', innerText: t.logout, onclick: logout })
    ])
  ]);

  const boardBar = el('div', { className: 'card board-bar' });
  boards.forEach(b => {
    const isSel = activeBoard && activeBoard.deviceId === b.deviceId;
    boardBar.appendChild(el('button', {
      className: `board-pill ${isSel ? 'active' : ''}`,
      innerText: `${b.online ? '🟢' : '🔴'} ${b.boardName} (${b.boardType})`,
      onclick: () => { activeBoard = b; renderDashboard(); }
    }));
  });
  boardBar.appendChild(el('button', { className: 'board-pill btn-ok', innerText: t.addBoard, onclick: showAddBoardModal }));
  wrap.append(header, boardBar);

  if (!activeBoard) {
    wrap.appendChild(el('div', { className: 'card', style: 'text-align:center;padding:30px;' }, [
      el('h3', { innerText: 'Welcome to Home Automation!' }),
      el('p', { innerText: 'Click "+ Add Board" above to connect your ESP32-S3 CAM, ESP32-CAM, or Relay Board.', style: 'color:var(--muted);' })
    ]));
    root.appendChild(wrap);
    return;
  }

  const mainCard = el('div', { className: 'card' });
  const statusSpan = el('span', { id: 'liveStatus', innerText: activeBoard.online ? t.online : t.offline, style: 'font-weight:700;' });
  mainCard.appendChild(el('div', { className: 'header' }, [
    el('strong', { innerText: `${activeBoard.boardName} [${activeBoard.deviceId}]` }),
    statusSpan
  ]));

  const hasCamera = activeBoard.boardType !== 'ESP32-RELAY';
  let canvas = null;
  if (hasCamera) {
    canvas = el('canvas', { width: 800, height: 600 });
    const vBox = el('div', { className: 'video-box' }, [canvas]);
    const zBar = el('div', { className: 'zoom-bar' }, [1, 1.5, 2].map(z => el('button', {
      className: `z-btn ${zoomLevel === z ? 'active' : ''}`, innerText: `${z}x`,
      onclick: () => { zoomLevel = z; renderDashboard(); }
    })));
    vBox.appendChild(zBar);
    mainCard.appendChild(vBox);

    const recBtn = el('button', { className: 'btn btn-sub', innerText: isRecording ? t.stop : t.rec });
    recBtn.onclick = () => toggleRecord(canvas, recBtn);

    mainCard.appendChild(el('div', { className: 'grid-4' }, [
      el('button', { className: 'btn btn-sub', innerText: t.full, onclick: () => vBox.requestFullscreen && vBox.requestFullscreen() }),
      el('button', { className: 'btn btn-sub', innerText: t.snap, onclick: () => { const a = el('a', { download: 'snap.jpg', href: canvas.toDataURL('image/jpeg', 0.95) }); a.click(); } }),
      recBtn,
      el('button', { className: 'btn btn-sub', innerText: t.videos, onclick: () => loadBoardVideos(wrap) })
    ]));
  }

  ['relay1', 'relay2'].forEach(rk => {
    const r = activeBoard.relays[rk];
    const rBtn = el('button', {
      id: `btn_${rk}`, className: `btn ${r.state ? 'btn-ok' : 'btn-sub'}`,
      innerText: r.state ? 'ON' : 'OFF',
      onclick: async () => {
        const res = await api(`/api/boards/${activeBoard.deviceId}/relay`, 'POST', { relay: rk, state: !r.state });
        if (res.success) { activeBoard.relays = res.relays; renderDashboard(); }
      }
    });
    mainCard.appendChild(el('div', { className: 'relay-row' }, [
      el('div', {}, [
        el('strong', { innerText: `⚡ ${r.name}` }),
        el('div', { innerText: `Two-Way Switch Mode: ${r.switchMode.toUpperCase()}`, style: 'font-size:11px;color:var(--muted);' })
      ]),
      rBtn
    ]));
  });
  wrap.appendChild(mainCard);

  const s = activeBoard.settings;
  const setCard = el('div', { className: 'card' }, [el('h4', { innerText: t.settings, style: 'margin:0 0 8px 0;' })]);
  const r1NameIn = el('input', { className: 'field', value: activeBoard.relays.relay1.name, placeholder: 'Relay 1 Name' });
  const r2NameIn = el('input', { className: 'field', value: activeBoard.relays.relay2.name, placeholder: 'Relay 2 Name' });
  const motThreshIn = el('input', { className: 'field', type: 'number', value: s.motionThreshold, placeholder: 'Motion % (e.g. 28)' });
  const motCountIn = el('input', { className: 'field', type: 'number', value: s.motionPhotos, placeholder: 'Alert Photos Count' });
  const tgTokIn = el('input', { className: 'field', value: s.tgBotToken, placeholder: 'Your Telegram Bot Token' });
  const tgChatIn = el('input', { className: 'field', value: s.tgChatId, placeholder: 'Your Telegram Chat ID' });
  const cNameIn = el('input', { className: 'field', value: s.cloudName, placeholder: 'Cloudinary Cloud Name' });
  const cKeyIn = el('input', { className: 'field', value: s.cloudApiKey, placeholder: 'Cloudinary API Key' });
  const cSecIn = el('input', { className: 'field', value: s.cloudApiSecret, placeholder: 'Cloudinary API Secret' });

  const saveSetBtn = el('button', {
    className: 'btn btn-ok', style: 'width:100%;margin-top:10px;', innerText: t.saveSync,
    onclick: async () => {
      const res = await api(`/api/boards/${activeBoard.deviceId}/settings`, 'POST', {
        relay1Name: r1NameIn.value, relay2Name: r2NameIn.value,
        settings: {
          motionThreshold: Number(motThreshIn.value), motionPhotos: Number(motCountIn.value),
          tgBotToken: tgTokIn.value.trim(), tgChatId: tgChatIn.value.trim(),
          cloudName: cNameIn.value.trim(), cloudApiKey: cKeyIn.value.trim(), cloudApiSecret: cSecIn.value.trim()
        }
      });
      if (res.success) { activeBoard = res.board; alert('✅ Saved & Synced to Board!'); renderDashboard(); }
    }
  });

  setCard.append(
    el('div', { className: 'grid-2' }, [r1NameIn, r2NameIn]),
    hasCamera ? el('div', { className: 'grid-2' }, [motThreshIn, motCountIn]) : el('div'),
    el('div', { className: 'grid-2' }, [tgTokIn, tgChatIn]),
    hasCamera ? el('div', { className: 'grid-2' }, [cNameIn, cKeyIn]) : el('div'),
    hasCamera ? cSecIn : el('div'),
    saveSetBtn
  );
  wrap.appendChild(setCard);

  const reqIn = el('input', { className: 'field', placeholder: 'Write any custom feature you want for this board...' });
  const reqBtn = el('button', {
    className: 'btn', style: 'width:100%;', innerText: t.sendReq,
    onclick: async () => {
      if (!reqIn.value.trim()) return;
      const res = await api('/api/requests', 'POST', { deviceId: activeBoard.deviceId, message: reqIn.value });
      if (res.success) { reqIn.value = ''; alert('✅ Your feature demand has been sent to Admin!'); }
    }
  });
  wrap.appendChild(el('div', { className: 'card' }, [el('h4', { innerText: t.demand, style: 'margin:0 0 6px 0;' }), reqIn, reqBtn]));

  root.appendChild(wrap);
  connectBoardWS(activeBoard.deviceId, canvas);
}

function showAddBoardModal() {
  const box = el('div', { className: 'card auth-box' });
  const idIn = el('input', { className: 'field', placeholder: 'Board Device ID (e.g. CAM-1001)' });
  const nameIn = el('input', { className: 'field', placeholder: 'Room / Location Name (e.g. Main Room)' });
  const typeSel = el('select', { className: 'field' }, [
    el('option', { value: 'ESP32-S3-CAM', innerText: 'ESP32-S3 CAM (Wide Camera + Relays)' }),
    el('option', { value: 'ESP32-CAM', innerText: 'ESP32-CAM AI-Thinker (Camera + Relays)' }),
    el('option', { value: 'ESP32-RELAY', innerText: 'ESP32 Smart Relay Board (Switches Only)' })
  ]);
  const addBtn = el('button', {
    className: 'btn btn-ok', style: 'width:100%;margin-top:8px;', innerText: 'Connect Board',
    onclick: async () => {
      const res = await api('/api/boards/add', 'POST', { deviceId: idIn.value, boardName: nameIn.value, boardType: typeSel.value });
      if (res.success) { activeBoard = res.board; initApp(); }
      else alert(res.error || 'Error adding board');
    }
  });
  const cancelBtn = el('button', { className: 'btn btn-sub', style: 'width:100%;margin-top:6px;', innerText: 'Cancel', onclick: renderDashboard });
  box.append(el('h3', { innerText: '+ Add New Hardware Board' }), idIn, nameIn, typeSel, addBtn, cancelBtn);
  root.innerHTML = '';
  root.appendChild(box);
}

function connectBoardWS(deviceId, canvas) {
  if (ws) { try { ws.close(); } catch (e) {} }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/?role=viewer&deviceId=${deviceId}`);
  ws.binaryType = 'arraybuffer';
  const ctx = canvas ? canvas.getContext('2d') : null;

  ws.onmessage = (ev) => {
    if (typeof ev.data === 'string') {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'BOARD_STATE') {
          const st = document.getElementById('liveStatus');
          if (st) st.innerText = msg.online ? T[lang].online : T[lang].offline;
          if (msg.relays && activeBoard) {
            activeBoard.relays = msg.relays;
            ['relay1', 'relay2'].forEach(rk => {
              const b = document.getElementById(`btn_${rk}`);
              if (b) { b.innerText = msg.relays[rk].state ? 'ON' : 'OFF'; b.className = `btn ${msg.relays[rk].state ? 'btn-ok' : 'btn-sub'}`; }
            });
          }
        }
      } catch (e) {}
      return;
    }
    if (!ctx || isDrawing) return;
    isDrawing = true;
    const view = new Uint8Array(ev.data);
    const blob = new Blob([view.at(0) === 1 ? ev.data.slice(1) : ev.data], { type: 'image/jpeg' });
    createImageBitmap(blob).then(bmp => {
      const sw = bmp.width / zoomLevel, sh = bmp.height / zoomLevel;
      ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
      bmp.close();
      isDrawing = false;
    }).catch(() => { isDrawing = false; });
  };
}

function toggleRecord(canvas, btn) {
  if (!isRecording) {
    recordedChunks = new Array();
    mediaRecorder = new MediaRecorder(canvas.captureStream(15));
    mediaRecorder.ondataavailable = e => { if (e.data && e.data.size > 0) recordedChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      const reader = new FileReader();
      reader.readAsDataURL(new Blob(recordedChunks, { type: 'video/webm' }));
      reader.onloadend = async () => {
        const res = await api(`/api/boards/${activeBoard.deviceId}/upload-video`, 'POST', { videoData: reader.result });
        alert(res.success ? '✅ Video Saved to Your Cloud!' : (res.error || 'Upload failed'));
      };
    };
    mediaRecorder.start(500);
    isRecording = true;
    btn.innerText = T[lang].stop;
  } else {
    mediaRecorder.stop();
    isRecording = false;
    btn.innerText = T[lang].rec;
  }
}

async function loadBoardVideos(wrap) {
  const list = await api(`/api/boards/${activeBoard.deviceId}/recordings`);
  const box = el('div', { className: 'card' }, [el('h4', { innerText: `📂 Saved Videos (${list.length || 0})` })]);
  if (!list || list.length === 0) box.appendChild(el('p', { innerText: 'No videos found. Make sure Cloudinary keys are saved in Board Settings.' }));
  (list || new Array()).forEach(v => {
    box.appendChild(el('div', { className: 'relay-row', style: 'flex-direction:column;align-items:stretch;' }, [
      el('small', { innerText: new Date(v.created_at).toLocaleString() }),
      el('video', { src: v.secure_url, controls: true, style: 'width:100%;border-radius:8px;margin:6px 0;' }),
      el('div', { className: 'grid-2' }, [
        el('a', { href: v.secure_url.replace('/upload/', '/upload/fl_attachment/'), className: 'btn', style: 'text-align:center;text-decoration:none;', innerText: '⬇️ Download' }),
        el('button', { className: 'btn btn-err', innerText: '🗑️ Delete', onclick: async () => { await api(`/api/boards/${activeBoard.deviceId}/delete-video`, 'POST', { public_id: v.public_id }); box.remove(); } })
      ])
    ]));
  });
  wrap.appendChild(box);
}

initApp();
