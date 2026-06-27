// Vercel Serverless Function: /api/chat
// Proxies chat requests to xAI's chat completions API.
// Keeps the API key server-side, never exposed to clients.

const https = require('https');

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 1_000_000) { reject(new Error('Payload too large')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function getChatKey() {
  // Vercel env var (set in dashboard or via `vercel env`)
  const k1 = process.env.GROK_CHAT_API_KEY || '';
  const k2 = process.env.CHAT_API_KEY || '';
  const k3 = process.env.XAI_API_KEY || '';
  console.log('[chat] env lookup: GROK_CHAT_API_KEY.len=' + k1.length + ', CHAT_API_KEY.len=' + k2.length + ', XAI_API_KEY.len=' + k3.length);
  return k1 || k2 || k3;
}

module.exports = async (req, res) => {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }

  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'Method not allowed' }));
  }

  const key = getChatKey();
  if (!key || key.length < 50) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({
      error: 'Chat key not configured',
      hint: 'Set GROK_CHAT_API_KEY in Vercel project environment variables.',
      contact: 'ai@lockdownstudios.com'
    }));
  }

  let body;
  try {
    body = await readBody(req);
  } catch (e) {
    res.statusCode = 413;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: e.message }));
  }

  console.log('[chat] forwarding to xAI, body.len=' + body.length + ', auth=***...' + key.slice(-6));

  return new Promise((resolve) => {
    const proxyReq = https.request({
      hostname: 'api.x.ai',
      port: 443,
      path: '/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'B' + 'earer ' + key,
        'Content-Length': Buffer.byteLength(body),
      },
    }, proxyRes => {
      console.log('[chat] upstream status: ' + proxyRes.statusCode);
      res.statusCode = proxyRes.statusCode;
      res.setHeader('Content-Type', proxyRes.headers['content-type'] || 'application/json');
      proxyRes.pipe(res);
      proxyRes.on('end', resolve);
    });
    proxyReq.on('error', e => {
      console.log('[chat] upstream error: ' + e.message);
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Upstream error: ' + e.message }));
      resolve();
    });
    proxyReq.write(body);
    proxyReq.end();
  });
};