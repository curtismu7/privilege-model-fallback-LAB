// The lab's one outbound path: an explicitly configured, read-only OpenAI-compatible lane to the AI Gateway in PingOne Privilege.
// Based on the sibling semantic-cache lab's local implementation, adapted here without a cross-repo import.
// The virtual key stays in this closure and is scrubbed from every returned or logged value. Real never invokes the mock engine.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { isLoopbackHost } from './safety.js';

export const URL_NAME = 'PMF_LLM_GATEWAY_URL';
export const KEY_NAME = 'PMF_LLM_VIRTUAL_KEY';
export const LANE_PATH = '/llm/openai/v1/chat/completions';
export const DEFAULT_MODEL = 'gpt-4o-mini';
export const REAL_LIMITS = Object.freeze({ perMinute: 10, perDay: 100, maxTokens: 128, timeoutMs: 20_000, maxPromptChars: 2000, maxRequestBytes: 64 * 1024, maxResponseBytes: 256 * 1024, textChars: 2000, errorChars: 300, headerValueChars: 300 });
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
const S = (rest) => `https://${rest}`;
const PRIVATE = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVATE.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 96], ['::1', 128], ['2002::', 16], ['2001::', 32], ['fec0::', 10], ['100::', 64], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32]]) PRIVATE.addSubnet(a, p, 'ipv6');
export function isPrivateAddress(address) {
  const a = String(address).replace(/^\[|\]$/g, '');
  const kind = net.isIP(a);
  if (!kind) return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(a);
  return mapped ? PRIVATE.check(mapped[1], 'ipv4') : PRIVATE.check(a, kind === 4 ? 'ipv4' : 'ipv6');
}
export function parseGatewayUrl(raw, { allowLoopbackHttp = false } = {}) {
  const s = String(raw ?? '').trim();
  const no = (reason) => ({ ok: false, reason: `${URL_NAME} ${reason}` });
  if (!s) return no('is empty.');
  if (s.length > 300 || /[\s\u0000-\u001f\u007f]/.test(s)) return no('is not a plain URL.');
  let u; try { u = new URL(s); } catch { return no('is not a URL.'); }
  const loopbackTest = allowLoopbackHttp === true && u.protocol === 'http:' && isLoopbackHost(u.hostname);
  if (u.protocol !== 'https:' && !loopbackTest) return no('must be an https URL.');
  if (u.username || u.password) return no('must not carry a user name or password.');
  if (u.search || u.hash) return no('must not carry a query or fragment.');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host.endsWith('.') || u.port === '0') return no('has an invalid host or port.');
  if (!loopbackTest && (net.isIP(host) ? isPrivateAddress(host) : (host === 'localhost' || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host) || !host.includes('.')))) return no('must name a public host.');
  return { ok: true, host, origin: u.origin, base: `${u.origin}${u.pathname.replace(/\/+$/, '')}`, loopbackTest };
}
export function readRealSettings(env = {}, opts = {}) {
  const rawUrl = String(env[URL_NAME] ?? '').trim();
  const key = String(env[KEY_NAME] ?? '').trim();
  const model = MODEL.test(String(env.PMF_LLM_MODEL ?? '').trim()) ? String(env.PMF_LLM_MODEL).trim() : DEFAULT_MODEL;
  const how = 'Put both in this lab\'s own .env beside docker-compose.yml and recreate the container. Mock keeps working.';
  const off = (reason) => ({ available: false, reason, host: null, origin: null, base: null, model, secret: null });
  if (!rawUrl || !key) return off(`Real needs ${URL_NAME} (the AI Gateway's https origin) and ${KEY_NAME} (an llm-scoped virtual key). ${how}`);
  if (!/^[\x21-\x7e]+$/.test(key)) return off(`${KEY_NAME} contains a space, line break or character that cannot go in a header.`);
  const url = parseGatewayUrl(rawUrl, opts);
  return url.ok ? { available: true, reason: null, ...url, model, secret: key } : off(`${url.reason} Real stays off until it is fixed.`);
}
export function makeLookup(lookup = (...a) => dns.lookup(...a)) {
  return (hostname, opts, cb) => lookup(hostname, opts, (err, address, family) => {
    if (err) return cb(err, address, family);
    const list = Array.isArray(address) ? address.map((a) => a.address) : [address];
    if (list.some(isPrivateAddress)) { const e = new Error('private address'); e.code = 'PMF_PRIVATE_ADDRESS'; return cb(e); }
    return cb(null, address, family);
  });
}
export function decideGatewayCall(input, { mode, origin = null, loopbackTest = false } = {}) {
  let url; try { url = new URL(String(input)); } catch { return { allow: false, code: 'bad_url', reason: 'Not a valid URL.' }; }
  if (mode !== 'real') return { allow: false, code: 'blocked_mock', reason: 'Mock makes no outbound AI Gateway call.' };
  if (!origin) return { allow: false, code: 'real_not_configured', reason: 'Real is not configured.' };
  if (url.protocol !== 'https:' && !(loopbackTest && url.protocol === 'http:')) return { allow: false, code: 'blocked_scheme', reason: 'The AI Gateway call allows https only.' };
  if (url.username || url.password || url.origin !== origin) return { allow: false, code: 'blocked_origin', reason: 'Only the configured AI Gateway origin may be reached.' };
  return { allow: true };
}
export function gatewaySelfTest() {
  const checks = [
    ['https public origin', parseGatewayUrl('https://gateway.example').ok === true],
    ['http refused', parseGatewayUrl('http://gateway.example').ok === false],
    ['userinfo refused', parseGatewayUrl('https://u:p@gateway.example').ok === false],
    ['private refused', parseGatewayUrl(S('10.1.2.3')).ok === false],
    ['Mock blocked', decideGatewayCall('https://gateway.example/x', { mode: 'mock', origin: 'https://gateway.example' }).allow === false],
    ['one origin only', decideGatewayCall('https://other.example/x', { mode: 'real', origin: 'https://gateway.example' }).code === 'blocked_origin'],
  ].map(([name, ok]) => ({ name, ok }));
  return { ok: checks.every((c) => c.ok), checks };
}
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f‪-‮⁦-⁩]/g;
export const headerAllowed = (name) => ['x-llmgw-model-fallback', 'x-llmgw-model-served', 'x-model-served', 'x-served-by', 'x-request-id', 'request-id', 'x-correlation-id'].includes(String(name).toLowerCase());
function numericUsage(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out = {};
  for (const [k, v] of Object.entries(value)) if (Object.keys(out).length < 12 && /^[a-z][a-z0-9_]{0,39}$/.test(k) && typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  return Object.keys(out).length ? out : null;
}
export function createRealGateway({ env = {}, now = Date.now, log = () => {}, testOverride = null } = {}) {
  const test = testOverride && typeof testOverride === 'object' ? testOverride : {};
  const settings = readRealSettings(env, { allowLoopbackHttp: test.allowLoopbackHttp === true });
  const secret = settings.secret;
  const timeoutMs = Number.isInteger(test.timeoutMs) && test.timeoutMs > 0 ? test.timeoutMs : REAL_LIMITS.timeoutMs;
  const loopbackTest = test.allowLoopbackHttp === true && settings.available && /^http:/.test(settings.origin ?? '');
  // Target/provider configuration and availability are process settings; source and displayed call counters belong to a workspace.
  // The safety ceilings and in-flight lock are process-wide: a new tab, arbitrary X-Workspace id or workspace eviction never resets them.
  const processCalls = [];
  let processBusy = false;
  const used = (calls) => {
    const t = now();
    while (calls.length && calls[0] <= t - 86_400_000) calls.shift();
    return { minute: calls.filter((c) => c > t - 60_000).length, day: calls.length };
  };
  const scrub = (v, max = 600) => {
    let s = String(v ?? ''); if (secret) s = s.split(secret).join('[key removed]');
    s = s.replace(HIDDEN, '?'); return s.length > max ? `${s.slice(0, max)}...` : s;
  };
  function send(url, bodyText) {
    return new Promise((resolve, reject) => {
      const mod = url.protocol === 'http:' ? http : https;
      const signal = AbortSignal.timeout(timeoutMs);
      const failure = (e) => { const out = new Error('request failed'); out.code = signal.aborted ? 'PMF_TIMEOUT' : (e?.code && /^[A-Z0-9_]{3,40}$/.test(e.code) ? e.code : 'PMF_NETWORK'); return out; };
      const lookup = loopbackTest ? undefined : makeLookup(test.lookup);
      const req = mod.request(url, { method: 'POST', agent: false, signal, ...(lookup ? { lookup } : {}), headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${secret}`, 'content-length': Buffer.byteLength(bodyText), connection: 'close', 'user-agent': 'privilege-model-fallback-lab' } }, (res) => {
        const chunks = []; let size = 0; let tooLarge = false; let finished = false;
        const finish = () => { if (finished) return; finished = true; resolve({ status: res.statusCode, headers: res.headers, text: tooLarge ? '' : Buffer.concat(chunks).toString('utf8'), tooLarge }); };
        res.on('data', (c) => { size += c.length; if (size > REAL_LIMITS.maxResponseBytes) { tooLarge = true; finish(); req.destroy(); return; } chunks.push(c); });
        res.on('end', finish); res.on('close', () => { if (tooLarge) finish(); }); res.on('error', (e) => { if (!tooLarge) reject(failure(e)); });
      });
      req.on('error', (e) => reject(failure(e))); req.end(bodyText);
    });
  }
  return {
    mode: {
      get: (ws) => ws?.source ?? (settings.available ? 'real' : 'mock'),
      set(next, ws) {
        if (next === 'mock') { ws.source = 'mock'; return { ok: true, source: ws.source, realAvailable: settings.available }; }
        if (next !== 'real') return { ok: false, status: 400, error: 'bad_source', message: 'source must be "mock" or "real"' };
        if (!settings.available) return { ok: false, status: 409, error: 'real_unavailable', message: settings.reason, source: ws.source };
        ws.source = 'real'; return { ok: true, source: ws.source, realAvailable: true };
      },
    },
    available: () => settings.available,
    reason: () => settings.reason,
    // Netguard is called with the current request's workspace: one tab selecting Real never opens egress for another tab's Mock work.
    allowedHost: (ws) => settings.available && ws?.source === 'real' ? settings.host : null,
    status(ws) {
      return ws ? { available: settings.available, reason: settings.reason, active: ws.source === 'real', via: settings.base, model: settings.model, lane: LANE_PATH, limits: { ...REAL_LIMITS, timeoutMs }, used: used(ws.realCalls), processUsed: used(processCalls), headerRule: 'Serving-model/fallback and request/correlation headers only.' } : { available: settings.available, reason: settings.reason };
    },
    async run(prompt, ws) {
      if (ws.source !== 'real') return { refused: { status: 409, code: 'real_not_active', message: 'Real is not on. Select Real in the header first.' } };
      if (processBusy) return { refused: { status: 409, code: 'busy', message: 'Another Real request is running. Wait for it to finish; this is not fallback permission.' } };
      const workspaceUsed = used(ws.realCalls);
      const allUsed = used(processCalls);
      if (workspaceUsed.minute >= REAL_LIMITS.perMinute) return { refused: { status: 429, code: 'minute_cap', message: 'This workspace used its 10 Real calls in the last minute.' } };
      if (workspaceUsed.day >= REAL_LIMITS.perDay) return { refused: { status: 429, code: 'day_cap', message: 'This workspace used its 100 Real calls in the last 24 hours.' } };
      if (allUsed.minute >= REAL_LIMITS.perMinute) return { refused: { status: 429, code: 'process_minute_cap', message: 'The whole lab used its 10 Real calls in the last minute. Opening another workspace does not reset this safety cap.' } };
      if (allUsed.day >= REAL_LIMITS.perDay) return { refused: { status: 429, code: 'process_day_cap', message: 'The whole lab used its 100 Real calls in the last 24 hours. Opening another workspace does not reset this safety cap.' } };
      const body = JSON.stringify({ model: settings.model, max_tokens: REAL_LIMITS.maxTokens, stream: false, messages: [{ role: 'user', content: prompt }] });
      if (Buffer.byteLength(body) > REAL_LIMITS.maxRequestBytes) return { refused: { status: 400, code: 'request_too_large', message: 'The Real request would be too large.' } };
      const startedAt = now(); ws.realCalls.push(startedAt); processCalls.push(startedAt);
      const base = { source: 'real', sent: true, request: { model: settings.model, maxTokens: REAL_LIMITS.maxTokens, stream: false, messages: [{ role: 'user', content: scrub(prompt, REAL_LIMITS.maxPromptChars) }] }, status: null, latencyMs: null, headers: [], text: null, response: null, usage: null, model: null, finishReason: null, servingModel: null, fallbackHeader: null, error: null };
      try {
        processBusy = true;
        const target = new URL(`${settings.base}${LANE_PATH}`);
        const verdict = decideGatewayCall(target.href, { mode: ws.source, origin: settings.origin, loopbackTest });
        if (!verdict.allow) return { result: { ...base, sent: false, error: { code: verdict.code, message: verdict.reason } } };
        let r;
        try { r = await send(target, body); } catch (e) {
          const error = e.code === 'PMF_TIMEOUT' ? { code: 'timeout', message: 'The AI Gateway did not answer before the deadline.' } : e.code === 'PMF_PRIVATE_ADDRESS' ? { code: 'private_address', message: 'The AI Gateway resolves to a private or loopback address; the connection was refused.' } : { code: 'unreachable', message: `The AI Gateway could not be reached (${scrub(e.code, 40)}).` };
          return { result: { ...base, latencyMs: Math.max(0, now() - startedAt), error } };
        }
        const headers = Object.entries(r.headers).filter(([k]) => headerAllowed(k)).slice(0, 12).map(([name, v]) => ({ name: scrub(name, 80), value: scrub(Array.isArray(v) ? v.join(', ') : v, REAL_LIMITS.headerValueChars) }));
        const serving = headers.find((h) => ['x-llmgw-model-served', 'x-model-served', 'x-served-by'].includes(h.name.toLowerCase()));
        const fallback = headers.find((h) => h.name.toLowerCase() === 'x-llmgw-model-fallback');
        const seen = { ...base, status: r.status, latencyMs: Math.max(0, now() - startedAt), headers, servingModel: serving?.value ?? null, fallbackHeader: fallback?.value ?? null };
        log(`${new Date(startedAt).toISOString()} privilege-model-fallback-lab real-call status=${r.status} latencyMs=${seen.latencyMs}`);
        let json = null; try { json = JSON.parse(r.text); } catch { /* named below */ }
        const apiMessage = json && typeof json === 'object' ? (json.error?.message ?? json.message) : r.text;
        const said = scrub(typeof apiMessage === 'string' ? apiMessage : '', REAL_LIMITS.errorChars);
        if (r.tooLarge) return { result: { ...seen, error: { code: 'response_too_large', message: 'The AI Gateway response exceeded the size cap and was not parsed.' } } };
        if (r.status >= 300 && r.status < 400) return { result: { ...seen, error: { code: 'redirect_not_followed', message: `The AI Gateway answered HTTP ${r.status}; redirects are not followed.` } } };
        if (r.status === 401 || r.status === 403) return { result: { ...seen, error: { code: 'key_rejected', message: `The AI Gateway rejected the key (HTTP ${r.status}). ${said}` } } };
        if (r.status === 429) return { result: { ...seen, observation: 'rate_limited_observed', error: { code: 'rate_limited_observed', message: `The AI Gateway answered HTTP 429: rate_limited_observed. This observed response does not establish fallback behavior or which control produced it. ${said}` } } };
        if (r.status < 200 || r.status >= 300) return { result: { ...seen, error: { code: 'gateway_error', message: `The AI Gateway answered HTTP ${r.status}. ${said}` } } };
        if (!json) return { result: { ...seen, error: { code: 'bad_response', message: 'The AI Gateway response was not JSON.' } } };
        if (json.error !== null && json.error !== undefined) return { result: { ...seen, error: { code: 'gateway_error', message: `The AI Gateway returned an error in its HTTP ${r.status} response. ${said}` } } };
        const choice = Array.isArray(json.choices) ? json.choices[0] : null;
        const text = choice?.message?.content;
        if (typeof text !== 'string') return { result: { ...seen, error: { code: 'bad_response', message: 'The AI Gateway JSON had no assistant text in choices[0].message.content.' } } };
        const full = scrub(text, Number.MAX_SAFE_INTEGER);
        return { result: { ...seen, text: full.slice(0, REAL_LIMITS.textChars), response: { text: full.slice(0, REAL_LIMITS.textChars), truncated: full.length > REAL_LIMITS.textChars }, usage: numericUsage(json.usage), model: typeof json.model === 'string' ? scrub(json.model, 120) : null, servingModel: seen.servingModel ?? (typeof json.model === 'string' ? scrub(json.model, 120) : null), finishReason: typeof choice.finish_reason === 'string' ? scrub(choice.finish_reason, 50) : null } };
      } finally { processBusy = false; }
    },
  };
}
