import { createClient } from '@supabase/supabase-js'

const MAX_PROMPT = 12000
const RATE_LIMIT = 10
const DAILY_CREDITS = 5
const DAY_MS = 24 * 60 * 60 * 1000

const json = (res, status, body) => res.status(status).json(body)

async function withTimeout(url, options, ms = 25000) {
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

async function callGemini(prompt, system) {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error('GEMINI_API_KEY missing')
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.7, maxOutputTokens: 4096 }
  }
  if (system) body.systemInstruction = { parts: [{ text: system }] }
  const url = ['https:', '', 'generativelanguage.googleapis.com', 'v1beta', 'models', `${model}:generateContent`].join('/')
  const r = await withTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body)
  })
  if (!r.ok) throw new Error(`Gemini HTTP ${r.status} ${url} ${(await r.text()).slice(0, 300)}`)
  const data = await r.json()
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim()
  if (!text) throw new Error('Gemini returned empty output')
  return { output: text, engine: 'gemini', model }
}

async function callGroq(prompt, system) {
  const key = process.env.GROQ_API_KEY
  if (!key) throw new Error('GROQ_API_KEY missing')
  const model = process.env.GROQ_MODEL || 'openai/gpt-oss-20b'
  const messages = []
  if (system) messages.push({ role: 'system', content: system })
  messages.push({ role: 'user', content: prompt })
  const url = ['https:', '', 'api.groq.com', 'openai', 'v1', 'chat', 'completions'].join('/')
  const r = await withTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages, temperature: 0.7, max_tokens: 4096, reasoning_effort: 'low' })
  })
  if (!r.ok) throw new Error(`Groq HTTP ${r.status} ${url} ${(await r.text()).slice(0, 300)}`)
  const data = await r.json()
  const text = (data?.choices?.[0]?.message?.content || '').trim()
  if (!text) throw new Error('Groq returned empty output')
  return { output: text, engine: 'groq', model }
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
  if (!prompt) return json(res, 400, { error: 'Prompt text is required.' })
  if (prompt.length > MAX_PROMPT) return json(res, 400, { error: `Prompt is too long (max ${MAX_PROMPT} characters).` })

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

  let charged = false
  if (!profile.is_pro) {
    if (credits < 1) return json(res, 402, { error: 'You are out of credits. Credits reset every 24 hours, or upgrade to Pro.', credits: 0 })
    const { data: updated, error: chargeError } = await admin
      .from('profiles')
      .update({ credits: credits - 1 })
      .eq('id', userId)
      .eq('credits', credits)
      .select('credits')
    if (chargeError) return json(res, 500, { error: 'Could not deduct a credit.' })
    if (!updated || updated.length === 0) return json(res, 409, { error: 'Another run is in progress. Try again.' })
    credits -= 1
    charged = true
  }

  let result = null
  const errors = []
  for (const engine of [callGemini, callGroq]) {
    try {
      result = await engine(prompt, system)
      break
    } catch (err) {
      errors.push(err.message)
      console.warn('AI engine failed:', err.message)
    }
  }

  if (!result) {
    if (charged) {
      await admin.from('profiles').update({ credits: credits + 1 }).eq('id', userId)
      credits += 1
    }
    return json(res, 502, { error: 'Both AI engines are unavailable right now. Your credit was refunded.', credits: profile.is_pro ? null : credits })
  }

  return json(res, 200, { ...result, credits: profile.is_pro ? null : credits, is_pro: !!profile.is_pro })
}
