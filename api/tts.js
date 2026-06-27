// Vercel Serverless Function: /api/tts
// Proxies text-to-speech requests to xAI's TTS API.
// Uses xAI image/video key (confirmed to work for TTS on 2026-06-26).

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

function getTtsKey() {
  // Prefer dedicated TTS key env var, fall back to image/video key (which works for TTS)
  if (process.env.GROK_TTS_API_KEY) return process.env.GROK_TTS_API_KEY;
  if (process.env.XAI_API_KEY) return process.env.XAI_API_KEY;
  if (process.env.TTS_API_KEY) return process.env.TTS_API_KEY;
  return '';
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

  const key = getTtsKey();
  if (!key || key.length < 50) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({
      error: 'TTS key not configured',
      hint: 'Set GROK_TTS_API_KEY or XAI_API_KEY in Vercel project environment variables.',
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

  let parsed;
  try { parsed = JSON.parse(body); }
  catch (e) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'Invalid JSON' }));
  }
  if (!parsed.text || typeof parsed.text !== 'string') {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'text field required' }));
  }

  const ttsPayload = JSON.stringify({
    text: parsed.text.slice(0, 4000),
    voice_id: parsed.voice || 'eve',
    language: parsed.language || 'en',
  });

  return new Promise((resolve) => {
    const proxyReq = https.request({
      hostname: 'api.x.ai',
      port: 443,
      path: '/v1/tts',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'B' + 'earer ' + key,
        'Content-Length': Buffer.byteLength(ttsPayload),
      },
    }, proxyRes => {
      if (proxyRes.statusCode !== 200) {
        // Read error as JSON and forward
        const errChunks = [];
        proxyRes.on('data', c => errChunks.push(c));
        proxyRes.on('end', () => {
          res.statusCode = proxyRes.statusCode;
          res.setHeader('Content-Type', 'application/json');
          try {
            res.end(JSON.stringify({ error: 'TTS upstream error', detail: JSON.parse(Buffer.concat(errChunks).toString()) }));
          } catch (e) {
            res.end(JSON.stringify({ error: 'TTS upstream error', detail: Buffer.concat(errChunks).toString().slice(0, 200) }));
          }
          resolve();
        });
        return;
      }
      // Stream audio back
      res.statusCode = 200;
      res.setHeader('Content-Type', proxyRes.headers['content-type'] || 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      proxyRes.pipe(res);
      proxyRes.on('end', resolve);
    });
    proxyReq.on('error', e => {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Upstream error: ' + e.message }));
      resolve();
    });
    proxyReq.write(ttsPayload);
    proxyReq.end();
  });
};