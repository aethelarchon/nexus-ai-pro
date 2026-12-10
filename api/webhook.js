import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

export const config = { api: { bodyParser: false } }

async function readRawBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  return Buffer.concat(chunks)
}

function validSignature(rawBody, signature, secret) {
  if (!signature || !secret) return false
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex')
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(String(signature).trim(), 'utf8')
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const secret = process.env.LEMON_SQUEEZY_WEBHOOK_SECRET
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret || !supabaseUrl || !serviceKey) {
    console.error('Webhook is missing environment variables')
    return res.status(500).json({ error: 'Server is not configured' })
  }

  const rawBody = await readRawBody(req)
  if (!validSignature(rawBody, req.headers['x-signature'], secret)) {
    return res.status(401).json({ error: 'Invalid signature' })
  }

  let event
  try {
    event = JSON.parse(rawBody.toString('utf8'))
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' })
  }

  const eventName = event?.meta?.event_name
  const email = String(event?.data?.attributes?.user_email || '').trim().toLowerCase()

  let isPro
  if (eventName === 'order_created' || eventName === 'subscription_created') isPro = true
  else if (eventName === 'subscription_expired') isPro = false
  else return res.status(200).json({ ok: true, ignored: eventName || 'unknown' })

  if (!email) return res.status(400).json({ error: 'No customer email in payload' })

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await admin.from('profiles').update({ is_pro: isPro }).eq('email', email).select('id')
  if (error) {
    console.error('Supabase update failed:', error.message)
    return res.status(500).json({ error: 'Database update failed' })
  }
  if (!data || data.length === 0) console.warn(`Webhook ${eventName}: no profile found for ${email}`)

  return res.status(200).json({ ok: true, event: eventName, updated: data ? data.length : 0 })
}
