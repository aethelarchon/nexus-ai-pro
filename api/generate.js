import { createClient } from '@supabase/supabase-js'

const MAX_PROMPT = 12000
const RATE_LIMIT = 10
const DAILY_CREDITS = 5
const DAY_MS = 24 * 60 * 60 * 1000
const FUNCTION_BUDGET_MS = 27000
const PER_CALL_MS = 25000
const MIN_CALL_MS = 3000

// Verified active models only. Anything else is rejected before any provider is called.
const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-3.5-flash-lite']
const GROQ_MODELS = ['openai/gpt-oss-20b']
const ALL_MODELS = [...GEMINI_MODELS, ...GROQ_MODELS]
const AUTO_ORDER = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'openai/gpt-oss-20b']
const KEY_RE = /^[\x21-\x7e]{16,512}$/

const json = (res, status, body) => res.status(status).json(body)
const engineOf = (model) => (GEMINI_MODELS.includes(model) ? 'gemini' : 'groq')

class EngineError extends Error {
  constructor(message, { auth = false, status = 0 } = {}) {
    super(message)
    this.auth = auth
    this.status = status
  }
}

async function withTimeout(url, options, ms = PER_CALL_MS) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetch(url, { ...options, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function rateLimit(userId) {
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) return { allowed: true }
  const key = `nexus:rl:${userId}:${Math.floor(Date.now() / 60000)}`
  try {
    const r = await withTimeout(`${url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([['INCR', key], ['EXPIRE', key, 70]])
    }, 4000)
    if (!r.ok) return { allowed: true }
    const data = await r.json()
    const count = Number(data?.[0]?.result ?? 0)
    return { allowed: count <= RATE_LIMIT, count }
  } catch (err) {
    console.warn('Upstash unavailable, skipping rate limit:', err.message)
    return { allowed: true }
  }
}

async function callGemini({ model, key, prompt, system, timeoutMs }) {
  const generationConfig = { temperature: 0.7, maxOutputTokens: 4096 }
  if (model === 'gemini-2.5-flash') generationConfig.thinkingConfig = { thinkingBudget: 0 }
  const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }
  if (system) body.systemInstruction = { parts: [{ text: system }] }
  const url = ['https:', '', 'generativelanguage.googleapis.com', 'v1beta', 'models', `${model}:generateContent`].join('/')
  let r
  try {
    r = await withTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body)
    }, timeoutMs)
  } catch (err) {
    throw new EngineError(err.name === 'AbortError' ? `${model} timed out` : `${model} network error: ${err.message}`)
  }
  if (!r.ok) {
    const detail = (await r.text().catch(() => '')).slice(0, 300)
    const auth = r.status === 401 || r.status === 403 || (r.status === 400 && /api key|API_KEY_INVALID/i.test(detail))
    throw new EngineError(`${model} HTTP ${r.status} ${detail}`, { auth, status: r.status })
  }
  const data = await r.json()
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim()
  if (!text) throw new EngineError(`${model} returned empty output`)
  return text
}

async function callGroq({ model, key, prompt, system, timeoutMs }) {
  const messages = []
  if (system) messages.push({ role: 'system', content: system })
  messages.push({ role: 'user', content: prompt })
  const url = ['https:', '', 'api.groq.com', 'openai', 'v1', 'chat', 'completions'].join('/')
  let r
  try {
    r = await withTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages, temperature: 0.7, max_tokens: 4096, reasoning_effort: 'low' })
    }, timeoutMs)
  } catch (err) {
    throw new EngineError(err.name === 'AbortError' ? `${model} timed out` : `${model} network error: ${err.message}`)
  }
  if (!r.ok) {
    const detail = (await r.text().catch(() => '')).slice(0, 300)
    throw new EngineError(`${model} HTTP ${r.status} ${detail}`, { auth: r.status === 401 || r.status === 403, status: r.status })
  }
  const data = await r.json()
  const text = (data?.choices?.[0]?.message?.content || '').trim()
  if (!text) throw new EngineError(`${model} returned empty output`)
  return text
}

const headerKey = (req, name) => {
  const v = req.headers[name]
  return (Array.isArray(v) ? v[0] : v || '').trim()
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return json(res, 405, { error: 'Method not allowed' })
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) return json(res, 500, { error: 'Server is not configured: Supabase keys are missing.' })

  const auth = req.headers.authorization || ''
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!jwt) return json(res, 401, { error: 'Sign in to run prompts.' })

  let payload = req.body
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload) } catch { payload = null }
  }
  const prompt = typeof payload?.prompt === 'string' ? payload.prompt.trim() : ''
  const system = typeof payload?.system === 'string' ? payload.system.trim().slice(0, 4000) : ''
  const requested = typeof payload?.model === 'string' ? payload.model.trim() : ''
  if (!prompt) return json(res, 400, { error: 'Prompt text is required.' })
  if (prompt.length > MAX_PROMPT) return json(res, 400, { error: `Prompt is too long (max ${MAX_PROMPT} characters).` })
  if (requested && !ALL_MODELS.includes(requested)) {
    return json(res, 400, { error: `Unsupported model. Use one of: ${ALL_MODELS.join(', ')}.`, code: 'invalid_model' })
  }

  const byokKeys = { gemini: headerKey(req, 'x-gemini-key'), groq: headerKey(req, 'x-groq-key') }
  for (const name of ['gemini', 'groq']) {
    if (byokKeys[name] && !KEY_RE.test(byokKeys[name])) {
      return json(res, 400, { error: `Your ${name === 'gemini' ? 'Gemini' : 'Groq'} key looks malformed. Re-paste it in Keys.`, code: 'invalid_byok_key' })
    }
  }
  const serverKeys = { gemini: process.env.GEMINI_API_KEY || '', groq: process.env.GROQ_API_KEY || '' }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  const { data: userData, error: userError } = await admin.auth.getUser(jwt)
  if (userError || !userData?.user) return json(res, 401, { error: 'Your session expired. Sign in again.' })
  const userId = userData.user.id

  const limit = await rateLimit(userId)
  if (!limit.allowed) {
    res.setHeader('Retry-After', '60')
    return json(res, 429, { error: 'Rate limit reached: 10 runs per minute. Try again in a minute.' })
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id, credits, is_pro, last_credit_reset')
    .eq('id', userId)
    .single()
  if (profileError || !profile) return json(res, 404, { error: 'Profile not found. Sign out and sign in again.' })

  let credits = profile.credits ?? 0
  const lastReset = profile.last_credit_reset ? new Date(profile.last_credit_reset).getTime() : 0
  if (!profile.is_pro && Date.now() - lastReset >= DAY_MS) {
    const { error: resetError } = await admin
      .from('profiles')
      .update({ credits: DAILY_CREDITS, last_credit_reset: new Date().toISOString() })
      .eq('id', userId)
    if (resetError) return json(res, 500, { error: 'Could not refresh daily credits.' })
    credits = DAILY_CREDITS
  }

  // Build the attempt plan: one model when requested, otherwise Gemini first, then Groq.
  const plan = requested ? [requested] : AUTO_ORDER
  const attempts = plan
    .map((model) => {
      const engine = engineOf(model)
      const own = byokKeys[engine]
      return { model, engine, key: own || serverKeys[engine], byok: Boolean(own) }
    })
    .filter((a) => a.key)

  if (attempts.length === 0) {
    return json(res, 503, {
      error: requested
        ? 'No API key is configured for this model. Add your own key in Keys or pick another model.'
        : 'No AI engine is configured. Add your own key in Keys.',
      code: 'no_engine',
      credits: profile.is_pro ? null : credits
    })
  }

  let charged = false
  const charge = async () => {
    const { data: updated, error: chargeError } = await admin
      .from('profiles')
      .update({ credits: credits - 1 })
      .eq('id', userId)
      .eq('credits', credits)
      .select('credits')
    if (chargeError) return { status: 500, body: { error: 'Could not deduct a credit.' } }
    if (!updated || updated.length === 0) return { status: 409, body: { error: 'Another run is in progress. Try again.' } }
    credits -= 1
    charged = true
    return null
  }

  const started = Date.now()
  let result = null
  let rejectedKey = false
  let lastError = ''

  for (const attempt of attempts) {
    const remaining = FUNCTION_BUDGET_MS - (Date.now() - started)
    if (remaining < MIN_CALL_MS) break

    // Own-key runs are free. Server-key runs cost one credit, charged once and only when first needed.
    if (!attempt.byok && !profile.is_pro && !charged) {
      if (credits < 1) {
        return json(res, 402, { error: 'You are out of credits. Credits reset every 24 hours, add your own key in Keys, or upgrade to Pro.', credits: 0 })
      }
      const failed = await charge()
      if (failed) return json(res, failed.status, failed.body)
    }

    const t0 = Date.now()
    try {
      const run = attempt.engine === 'gemini' ? callGemini : callGroq
      const output = await run({ model: attempt.model, key: attempt.key, prompt, system, timeoutMs: Math.min(PER_CALL_MS, remaining) })
      result = { output, engine: attempt.engine, model: attempt.model, ms: Date.now() - t0, byok: attempt.byok }
      break
    } catch (err) {
      lastError = err.message
      console.warn('AI engine failed:', err.message)
      if (attempt.byok && err.auth) rejectedKey = true
    }
  }

  if (!result) {
    if (charged) {
      await admin.from('profiles').update({ credits: credits + 1 }).eq('id', userId)
      credits += 1
      charged = false
    }
    const shownCredits = profile.is_pro ? null : credits
    if (rejectedKey) {
      return json(res, 401, { error: 'Your API key was rejected by the provider. Check it in Keys.', code: 'invalid_byok_key', credits: shownCredits })
    }
    const refundNote = !profile.is_pro && !attempts.every((a) => a.byok) ? ' Your credit was refunded.' : ''
    return json(res, 502, {
      error: requested ? `${requested} is unavailable right now. Try another model.${refundNote}` : `All AI engines are unavailable right now.${refundNote}`,
      code: 'engines_unavailable',
      detail: lastError ? lastError.slice(0, 120) : undefined,
      credits: shownCredits
    })
  }

  // Auto mode can fall back from an own key to a server key; a charge on a free own-key win is returned.
  if (charged && result.byok) {
    await admin.from('profiles').update({ credits: credits + 1 }).eq('id', userId)
    credits += 1
  }

  return json(res, 200, { ...result, credits: profile.is_pro ? null : credits, is_pro: !!profile.is_pro })
}
