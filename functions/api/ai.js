/* 任意：自分のサーバー経由で使いたい人だけ（Cloudflare Pages Functions → /api/ai）
   環境変数のどちらかを入れる：
     GEMINI_API_KEY    … Google AI Studio の無料キー（費用0円）
     ANTHROPIC_API_KEY … Claude を使う場合（従量課金）
   任意：APP_KEY … 合いことば（URLが漏れても他人に使われないようにする） */

export async function onRequestPost({ request, env }) {
  if (env.APP_KEY && request.headers.get('x-app-key') !== env.APP_KEY) {
    return json({ error: 'unauthorized' }, 401);
  }
  let prompt = '';
  try { ({ prompt } = await request.json()); } catch (e) {}
  if (!prompt || prompt.length > 4000) return json({ error: 'bad request' }, 400);

  try {
    if (env.GEMINI_API_KEY) return json({ text: await gemini(prompt, env.GEMINI_API_KEY) });
    if (env.ANTHROPIC_API_KEY) return json({ text: await claude(prompt, env.ANTHROPIC_API_KEY) });
    return json({ error: 'no key configured' }, 500);
  } catch (e) {
    return json({ error: String(e.message || e) }, e.status || 502);
  }
}

async function gemini(prompt, key) {
  const models = ['gemini-3-flash', 'gemini-2.5-flash', 'gemini-3.1-flash-lite'];
  let last;
  for (const m of models) {
    const r = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent?key=' + encodeURIComponent(key),
      { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.9, maxOutputTokens: 1400, responseMimeType: 'application/json' }
        }) });
    if (r.status === 429) { const e = new Error('429'); e.status = 429; throw e; }
    if (!r.ok) { last = new Error('gemini ' + r.status); continue; }
    const d = await r.json();
    const parts = (((d.candidates || [])[0] || {}).content || {}).parts || [];
    const text = parts.map(p => p.text || '').join('');
    if (text) return text;
    last = new Error('empty');
  }
  throw last || new Error('gemini');
}

async function claude(prompt, key) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-sonnet-5', max_tokens: 1200, messages: [{ role: 'user', content: prompt }] })
  });
  if (!r.ok) { const e = new Error('claude ' + r.status); e.status = r.status; throw e; }
  const d = await r.json();
  return (d.content || []).map(c => (c.type === 'text' ? c.text : '')).join('');
}

const json = (o, s) => new Response(JSON.stringify(o),
  { status: s || 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
