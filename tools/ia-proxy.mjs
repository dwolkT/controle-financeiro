// Serviço mínimo de IA para o Controle Financeiro (Node 18+, sem dependências).
// Repassa as chamadas do app para a API do Claude, guardando a chave no servidor.
//
//   ANTHROPIC_API_KEY=sk-ant-... ALLOWED_ORIGINS=http://localhost:8080 node ia-proxy.mjs
//
// No app: Exportar › Serviço de IA › endereço http://localhost:8787/v1/messages
import http from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const KEY = process.env.ANTHROPIC_API_KEY || '';
const TOKEN = process.env.PROXY_TOKEN || '';                      // opcional: exige "Authorization: Bearer <token>"
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:8080').split(',').map(s => s.trim());
const UPSTREAM = process.env.UPSTREAM || 'https://api.anthropic.com/v1/messages';
const MAX_BODY = 25 * 1024 * 1024;                                // PDFs em base64
const MAX_TOKENS = 4096;

function cors(req, res) {
  const origin = req.headers.origin;
  if (origin && (ORIGINS.includes('*') || ORIGINS.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
}
function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method !== 'POST' || req.url.split('?')[0] !== '/v1/messages') return send(res, 404, { error: { message: 'Use POST /v1/messages' } });
  const origin = req.headers.origin;
  if (origin && !(ORIGINS.includes('*') || ORIGINS.includes(origin))) return send(res, 403, { error: { message: 'Origem não permitida' } });
  if (TOKEN && req.headers.authorization !== 'Bearer ' + TOKEN) return send(res, 401, { error: { message: 'Token inválido' } });
  if (!KEY) return send(res, 500, { error: { message: 'ANTHROPIC_API_KEY não configurada no servidor' } });

  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > MAX_BODY) return send(res, 413, { error: { message: 'Arquivo muito grande' } }); chunks.push(c); }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { error: { message: 'JSON inválido' } }); }
  body.max_tokens = Math.min(Number(body.max_tokens) || 1000, MAX_TOKENS);

  try {
    const up = await fetch(UPSTREAM, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body)
    });
    res.writeHead(up.status, { 'Content-Type': up.headers.get('content-type') || 'application/json' });
    res.end(Buffer.from(await up.arrayBuffer()));
  } catch (e) {
    send(res, 502, { error: { message: 'Falha ao falar com a API: ' + e.message } });
  }
}).listen(PORT, () => console.log(`Serviço de IA em http://localhost:${PORT}/v1/messages (origens: ${ORIGINS.join(', ')})`));
