// Vercel Serverless Function: /api/realtime-token
// Mints ephemeral session tokens for the xAI Realtime Voice Agent API.
// Keeps the XAI_API_KEY server-side; browser only ever sees the short-lived token.

const https = require("https");

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 16_384) { reject(new Error("Payload too large")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function getKey() {
  if (process.env.XAI_API_KEY && process.env.XAI_API_KEY.length >= 50) return process.env.XAI_API_KEY;
  if (process.env.GROK_CHAT_API_KEY && process.env.GROK_CHAT_API_KEY.length >= 50) return process.env.GROK_CHAT_API_KEY;
  if (process.env.GROK_TTS_API_KEY && process.env.GROK_TTS_API_KEY.length >= 50) return process.env.GROK_TTS_API_KEY;
  return "";
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ error: "Method not allowed" }));
  }

  const key = getKey();
  if (!key) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({
      error: "Voice API key not configured",
      hint: "Set XAI_API_KEY in Vercel project environment variables.",
      contact: "ai@lockdownstudios.com",
    }));
  }

  // Allow client to request specific duration (default 5 min, max 30 min)
  let requestedSeconds = 300;
  try {
    const body = await readBody(req);
    if (body) {
      const parsed = JSON.parse(body);
      if (typeof parsed.seconds === "number" && parsed.seconds > 0 && parsed.seconds <= 1800) {
        requestedSeconds = Math.floor(parsed.seconds);
      }
    }
  } catch (e) {
    // Ignore - use default
  }

  const payload = JSON.stringify({ expires_after: { seconds: requestedSeconds } });

  return new Promise((resolve) => {
    const proxyReq = https.request(
      {
        hostname: "api.x.ai",
        port: 443,
        path: "/v1/realtime/client_secrets",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "B" + "earer " + key,
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (proxyRes) => {
        const chunks = [];
        proxyRes.on("data", (c) => chunks.push(c));
        proxyRes.on("end", () => {
          const responseBody = Buffer.concat(chunks).toString();
          res.statusCode = proxyRes.statusCode;
          res.setHeader(
            "Content-Type",
            proxyRes.headers["content-type"] || "application/json"
          );
          try {
            const parsed = JSON.parse(responseBody);
            // Pass through but ensure CORS
            res.end(JSON.stringify(parsed));
          } catch (e) {
            res.end(responseBody);
          }
          resolve();
        });
      }
    );
    proxyReq.on("error", (e) => {
      console.error("[realtime-token] upstream error:", e.message);
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Upstream error: " + e.message }));
      resolve();
    });
    proxyReq.write(payload);
    proxyReq.end();
  });
};
