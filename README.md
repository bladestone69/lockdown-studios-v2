# Lockdown Studios — Local Dev Server

Standalone Node server for the v2 site. Bypasses OpenClaw control UI CSP restrictions and includes a server-side Grok chat proxy.

## Start (local dev)

```bash
cd ~/.openclaw/workspace/lockdown-improved/local-dev
nohup node server.js > ../server.log 2>&1 &
```

## Deploy (Vercel)

```bash
cd ~/.openclaw/workspace/lockdown-improved
vercel --prod --token <your-token>
```

Vercel uses `api/chat.js` and `api/tts.js` serverless functions. Env vars:
- `GROK_CHAT_API_KEY` (required for chat)
- `XAI_API_KEY` (required for TTS, can be the same image/video key)

Open: **http://127.0.0.1:8893/**

The server dies on gateway/tab restart — relaunch after every reboot.

## Chat (Aura AI) — Key Setup

The site calls `/api/chat` on this server, which forwards to xAI's API with the key kept server-side (never exposed to clients).

**To enable chat, do ONE of these:**

1. **Env var** (recommended):
   ```bash
   export GROK_CHAT_API_KEY="xai-...your full key..."
   nohup node server.js > server.log 2>&1 &
   ```

2. **Key file** (auto-loaded, gitignored):
   ```bash
   echo "xai-...your full key..." > ~/.openclaw/workspace/lockdown-improved/.chat-key
   nohup node server.js > server.log 2>&1 &
   ```

The key MUST be chat-capable. The image/video key in `openclaw.json` (`xai-GIuOxYBN...`) does **not** have chat model access — confirmed via direct test (404 on all grok chat models).

## Architecture

- Static files served from `index.html` + `assets/img/`
- `/api/chat` (POST) — server-side proxy to `https://api.x.ai/v1/chat/completions`
- Range-request support for `.mp4` video streaming
- `.chat-key` and `.env` are gitignored — never commit API keys

## Files

- `index.html` — full site (hero video, capabilities, projects, services, contact, Aura chat modal)
- `server.js` — Node static server + chat proxy
- `vercel.json` — production deployment config (no chat proxy — needs serverless function)
- `robots.txt`, `sitemap.xml` — SEO
- `assets/img/` — 5 videos + 5 images

## TODO

- Deploy to Vercel (vercel.json ready, but chat needs a serverless function instead of bare static)
- Push to GitHub
- Replace client-side chat with the proxy path (already done — `/api/chat`)# ensure deployment uses updated framework settings
