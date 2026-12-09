export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).json({ ok: false, error: 'Method not allowed' })
  }
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) return res.status(200).json({ ok: true, app: 'nexus-ai', database: 'not configured', time: new Date().toISOString() })
  try {
    const r = await fetch(`${url}/rest/v1/profiles?select=id&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
    return res.status(r.ok ? 200 : 503).json({ ok: r.ok, app: 'nexus-ai', database: r.ok ? 'awake' : `error ${r.status}`, time: new Date().toISOString() })
  } catch (err) {
    return res.status(503).json({ ok: false, app: 'nexus-ai', database: 'unreachable', error: err.message })
  }
}
