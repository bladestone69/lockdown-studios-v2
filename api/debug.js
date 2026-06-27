module.exports = (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const envKeys = Object.keys(process.env).filter(k => 
    k.includes('GROK') || k.includes('XAI') || k.includes('CHAT') || k.includes('TTS') || k.includes('API_KEY') || k.includes('VERCEL')
  );
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ 
    envKeys, 
    grokLen: process.env.GROK_CHAT_API_KEY?.length || 0,
    xaiLen: process.env.XAI_API_KEY?.length || 0,
    vercel: process.env.VERCEL_ENV || '?',
  }));
};
