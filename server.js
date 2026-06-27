// Standalone static file server for Lockdown Studios v2 site
// Bypasses OpenClaw control UI CSP restrictions
// Also serves /api/chat as a server-side proxy for the Grok API (keeps key off the client)
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');

// Try to load chat key from various sources
let CHAT_API_KEY = process.env.GROK_CHAT_API_KEY || '';
const KEY_FILE = path.join(__dirname, '.chat-key');
if (!CHAT_API_KEY && fs.existsSync(KEY_FILE)) {
  CHAT_API_KEY = fs.readFileSync(KEY_FILE, 'utf8').trim();
}
// Last resort: try openclaw.json (probably won't have chat access, but worth trying)
if (!CHAT_API_KEY) {
  const ocPath = '/root/.openclaw/openclaw.json';
  if (fs.existsSync(ocPath)) {
    try {
      const oc = JSON.parse(fs.readFileSync(ocPath, 'utf8'));
      CHAT_API_KEY = oc?.messages?.tts?.providers?.xai?.apiKey || '';
      // TTS keys are usually display-masked; only use if it looks like a full key (>= 50 chars)
      if (CHAT_API_KEY && CHAT_API_KEY.length < 50) CHAT_API_KEY = '';
    } catch (e) {}
  }
}

const PORT = 8893;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

// CORS / proxy headers
const PROXY_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function readBody(req, maxBytes = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > maxBytes) { reject(new Error('Payload too large')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleChat(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, PROXY_HEADERS);
    return res.end();
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    return res.end(JSON.stringify({ error: 'Method not allowed' }));
  }
  if (!CHAT_API_KEY || CHAT_API_KEY.length < 50) {
    res.writeHead(503, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    return res.end(JSON.stringify({
      error: 'Chat key not configured',
      hint: 'Set GROK_CHAT_API_KEY env var or write the key to .chat-key in the lockdown-improved/ directory.',
      contact: 'ai@lockdownstudios.com'
    }));
  }
  let body;
  try { body = await readBody(req); }
  catch (e) {
    res.writeHead(413, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    return res.end(JSON.stringify({ error: e.message }));
  }
  // Forward to xAI
  const proxyReq = https.request({
    hostname: 'api.x.ai',
    port: 443,
    path: '/v1/chat/completions',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + CHAT_API_KEY,
      'Content-Length': Buffer.byteLength(body),
    },
  }, proxyRes => {
    res.writeHead(proxyRes.statusCode, {
      'Content-Type': proxyRes.headers['content-type'] || 'application/json',
      ...PROXY_HEADERS,
    });
    proxyRes.pipe(res);
  });
  proxyReq.on('error', e => {
    res.writeHead(502, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    res.end(JSON.stringify({ error: 'Upstream error: ' + e.message }));
  });
  proxyReq.write(body);
  proxyReq.end();
}

// === TTS proxy ===
// xAI TTS uses the image/video key (works fine — different from chat)
async function handleTTS(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, PROXY_HEADERS);
    return res.end();
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    return res.end(JSON.stringify({ error: 'Method not allowed' }));
  }
  // TTS uses image/video key (image-key works for TTS too — confirmed 2026-06-26)
  let ttsKey = '';
  if (fs.existsSync('/root/.openclaw/openclaw.json')) {
    try {
      const oc = JSON.parse(fs.readFileSync('/root/.openclaw/openclaw.json', 'utf8'));
      ttsKey = oc?.models?.providers?.xai?.apiKey || '';
    } catch (e) {}
  }
  if (!ttsKey) {
    res.writeHead(503, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    return res.end(JSON.stringify({ error: 'TTS key not configured' }));
  }
  let body;
  try { body = await readBody(req); }
  catch (e) {
    res.writeHead(413, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    return res.end(JSON.stringify({ error: e.message }));
  }
  // Parse incoming request to validate
  let parsed;
  try { parsed = JSON.parse(body); }
  catch (e) {
    res.writeHead(400, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    return res.end(JSON.stringify({ error: 'Invalid JSON' }));
  }
  if (!parsed.text || typeof parsed.text !== 'string') {
    res.writeHead(400, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    return res.end(JSON.stringify({ error: 'text field required' }));
  }
  // Send to xAI TTS
  const ttsPayload = JSON.stringify({
    text: parsed.text.slice(0, 4000), // hard cap to control cost
    voice_id: parsed.voice || 'eve',
    language: parsed.language || 'en',
  });
  const proxyReq = https.request({
    hostname: 'api.x.ai',
    port: 443,
    path: '/v1/tts',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + ttsKey,
      'Content-Length': Buffer.byteLength(ttsPayload),
    },
  }, proxyRes => {
    if (proxyRes.statusCode !== 200) {
      // Forward error as JSON
      const chunks = [];
      proxyRes.on('data', c => chunks.push(c));
      proxyRes.on('end', () => {
        const errBody = Buffer.concat(chunks).toString();
        res.writeHead(proxyRes.statusCode, {
          'Content-Type': 'application/json',
          ...PROXY_HEADERS,
        });
        try {
          res.end(JSON.stringify({ error: 'TTS upstream error', detail: JSON.parse(errBody) }));
        } catch (e) {
          res.end(JSON.stringify({ error: 'TTS upstream error', detail: errBody.slice(0, 200) }));
        }
      });
      return;
    }
    // Stream audio bytes back to client
    res.writeHead(200, {
      'Content-Type': proxyRes.headers['content-type'] || 'audio/mpeg',
      'Cache-Control': 'no-store',
      ...PROXY_HEADERS,
    });
    proxyRes.pipe(res);
  });
  proxyReq.on('error', e => {
    res.writeHead(502, { 'Content-Type': 'application/json', ...PROXY_HEADERS });
    res.end(JSON.stringify({ error: 'Upstream error: ' + e.message }));
  });
  proxyReq.write(ttsPayload);
  proxyReq.end();
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url);
  let pathname = decodeURIComponent(parsed.pathname || '/');

  // API routes
  if (pathname === '/api/chat' || pathname === '/api/chat/') {
    return handleChat(req, res);
  }
  if (pathname === '/api/tts' || pathname === '/api/tts/') {
    return handleTTS(req, res);
  }

  if (pathname === '/') pathname = '/index.html';

  // Prevent path traversal
  const safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(ROOT, safePath);

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('404 Not Found');
    }

    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';

    // Cache control for assets
    const headers = { 'Content-Type': mime };
    if (safePath.startsWith('/assets/')) {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    }

    const range = req.headers.range;
    if (range && (ext === '.mp4' || ext === '.webm')) {
      // Support video range requests
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      headers['Content-Length'] = stat.size;
      headers['Accept-Ranges'] = 'bytes';
      res.writeHead(200, headers);
      fs.createReadStream(filePath).pipe(res);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  const masked = CHAT_API_KEY ? `${CHAT_API_KEY.slice(0, 8)}…(${CHAT_API_KEY.length} chars)` : 'NOT SET';
  console.log(`[lockdown-server] Listening on http://0.0.0.0:${PORT}`);
  console.log(`[lockdown-server] Serving: ${ROOT}`);
  console.log(`[lockdown-server] Chat proxy at /api/chat — key: ${masked}`);
});