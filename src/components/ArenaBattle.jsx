import { useState, useMemo, useRef, useCallback, useEffect } from 'react'
import {
  Swords, Play, Loader2, Copy, Check, Share2, Crown, Trophy, Zap, AlertTriangle, KeyRound, RotateCcw, Library, ChevronDown
} from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { extractVars, fillVars } from '../lib/vars.js'

/*
  Props:
    uid, onNeedAuth, onPro, toast, setCredits   same meaning as in App.jsx
    keys             optional { gemini, groq } BYOK keys (falls back to the nexus:byok:* localStorage entries)
    prompts          optional list of library prompts the user can load into the arena
    defaultModel     model id for fighter A (ignored when it is 'auto')
    onKeys           optional, opens the BYOK dialog from error cards
*/

const MAX_PROMPT = 12000
const WINS_KEY = 'nexus:arena:wins'
const KEY_STORE = { gemini: 'nexus:byok:gemini', groq: 'nexus:byok:groq' }

const MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', engine: 'gemini' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', engine: 'gemini' },
  { id: 'openai/gpt-oss-20b', label: 'Groq GPT-OSS 20B', engine: 'groq' }
]
const LABEL = Object.fromEntries(MODELS.map((m) => [m.id, m.label]))

const readLocalKey = (name) => {
  try { return window.localStorage.getItem(KEY_STORE[name]) || '' } catch { return '' }
}
const readWins = () => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(WINS_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch { return {} }
}
const writeWins = (wins) => {
  try { window.localStorage.setItem(WINS_KEY, JSON.stringify(wins)) } catch {
    /* storage blocked: the scoreboard just will not persist */
  }
}

/* One single-model request. Each call is its own serverless invocation, so no function ever waits on two AI calls. */
async function callModel({ prompt, system, model, keys }) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) { const e = new Error('Sign in to run prompts.'); e.status = 401; throw e }
  const gemini = keys?.gemini || readLocalKey('gemini')
  const groq = keys?.groq || readLocalKey('groq')
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  if (model.startsWith('gemini') && gemini) headers['x-gemini-key'] = gemini
  if (!model.startsWith('gemini') && groq) headers['x-groq-key'] = groq
  const t0 = performance.now()
  let res
  try {
    res = await fetch('/api/generate', { method: 'POST', headers, body: JSON.stringify({ prompt, system: system || undefined, model }) })
  } catch {
    const e = new Error('Network error. Check your connection and try again.')
    e.status = 0
    throw e
  }
  const raw = await res.text()
  let body = {}
  try { body = JSON.parse(raw) } catch { body = {} }
  if (!res.ok) {
    const timedOut = res.status === 504 || res.status === 502 || /timeout|timed out/i.test(raw.slice(0, 200))
    const e = new Error(body.error || (timedOut ? 'The server took too long to answer. Try again.' : `Request failed (${res.status})`))
    e.status = res.status
    e.code = body.code
    e.credits = body.credits
    throw e
  }
  return { ...body, ms: Math.round(performance.now() - t0) }
}

async function shareText(text, title, toast) {
  try {
    if (typeof navigator.share === 'function') { await navigator.share({ title, text }); return }
    await navigator.clipboard.writeText(text)
    toast('Copied. Paste it anywhere to share.')
  } catch (e) {
    if (e && e.name === 'AbortError') return
    toast('Share failed. Copy the output instead.')
  }
}

function ModelPick({ label, value, onChange, disabled, accent }) {
  return (
    <label className="block min-w-0">
      <span className={`text-[11px] uppercase tracking-wider font-semibold ${accent}`}>{label}</span>
      <span className="relative mt-1 flex items-center">
        <select className="field appearance-none pr-9 min-h-[44px]" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} aria-label={`${label} model`}>
          {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <ChevronDown size={14} className="absolute right-3 text-zinc-500 pointer-events-none" />
      </span>
    </label>
  )
}

function Fighter({ side, accent, modelId, state, crowned, fastest, onCrown, onKeys, onPro, toast }) {
  const [copied, setCopied] = useState(false)
  const { status, output, error, ms, engine, byok, errStatus, errCode } = state
  const copy = async () => {
    try { await navigator.clipboard.writeText(output); setCopied(true); toast('Output copied'); setTimeout(() => setCopied(false), 1500) } catch { toast('Copy failed. Select the text manually.') }
  }
  return (
    <div className={`pane glass min-w-0 flex flex-col ${crowned ? 'ring-2 ring-amber-300/70' : ''}`} style={crowned ? { boxShadow: '0 0 30px rgba(252,211,77,0.25)' } : undefined}>
      <div className="flex-none flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-white/10">
        <span className={`font-display text-sm font-bold uppercase tracking-wider ${accent}`}>{side}</span>
        <span className={`chip ${engine === 'groq' || (!engine && !modelId.startsWith('gemini')) ? 'chip-magenta' : 'chip-cyan'}`}>{LABEL[modelId] || modelId}</span>
        {byok && <span className="chip chip-dim">BYOK</span>}
        {crowned && <span className="chip chip-dim !text-amber-300 flex items-center gap-1"><Crown size={11} />Winner</span>}
        <span className="ml-auto flex items-center gap-1.5 font-mono text-xs min-w-0">
          {status === 'running' && <Loader2 size={13} className="animate-spin text-[#00f0ff]" />}
          {status === 'done' && (
            <span className={`flex items-center gap-1 ${fastest ? 'text-emerald' : 'text-zinc-300'}`}>
              {fastest && <Zap size={12} />}{ms} ms
            </span>
          )}
        </span>
      </div>
      <div className="flex-1 min-h-[220px] max-h-[60vh] lg:max-h-none lg:min-h-[320px] overflow-y-auto scroll-thin p-3">
        {status === 'idle' && <p className="text-sm text-zinc-500">Waiting for the battle to start.</p>}
        {status === 'running' && (
          <div className="space-y-2" aria-live="polite">
            <div className="h-4 w-2/5 rounded shimmer" /><div className="h-4 rounded shimmer" /><div className="h-4 w-4/5 rounded shimmer" /><div className="h-4 w-3/5 rounded shimmer" />
          </div>
        )}
        {status === 'error' && (
          <div className="rounded-xl border border-[#ff007f]/40 bg-[#ff007f]/[0.07] p-3 space-y-3">
            <p className="flex gap-2 text-sm text-[#ff7ab5] break-words min-w-0"><AlertTriangle size={16} className="shrink-0 mt-0.5" /><span className="min-w-0">{error}</span></p>
            <div className="flex flex-wrap gap-2">
              {errStatus === 402 && onPro && <button onClick={onPro} className="neon-btn rounded-lg px-3 min-h-[38px] text-sm flex items-center gap-1.5"><Crown size={14} />Go Pro</button>}
              {(errStatus === 402 || errCode === 'invalid_byok_key' || errCode === 'no_engine') && onKeys && (
                <button onClick={onKeys} className="ghost-btn rounded-lg px-3 min-h-[38px] text-sm flex items-center gap-1.5"><KeyRound size={14} />{errStatus === 402 ? 'Use my own key' : 'Edit keys'}</button>
              )}
            </div>
          </div>
        )}
        {status === 'done' && <pre className="out-pre font-sans text-sm leading-relaxed text-zinc-100 whitespace-pre-wrap break-words">{output}</pre>}
      </div>
      {status === 'done' && (
        <div className="flex-none grid grid-cols-3 gap-2 border-t border-white/10 p-3">
          <button onClick={copy} className="ghost-btn min-h-[44px] rounded-lg text-sm flex items-center justify-center gap-1.5">{copied ? <Check size={14} /> : <Copy size={14} />}<span className="truncate">{copied ? 'Copied' : 'Copy'}</span></button>
          <button onClick={() => shareText(`${LABEL[modelId] || modelId} (${ms} ms)\n\n${output}`, `NEXUS Arena: ${LABEL[modelId] || modelId}`, toast)} className="ghost-btn min-h-[44px] rounded-lg text-sm flex items-center justify-center gap-1.5"><Share2 size={14} /><span className="truncate">Share</span></button>
          <button onClick={onCrown} aria-pressed={crowned} className={`min-h-[44px] rounded-lg text-sm flex items-center justify-center gap-1.5 border transition ${crowned ? 'border-amber-300/70 bg-amber-300/15 text-amber-300' : 'border-white/10 text-zinc-200 hover:border-amber-300/60 hover:text-amber-300'}`}>
            <Crown size={14} /><span className="truncate">{crowned ? 'Crowned' : 'Crown'}</span>
          </button>
        </div>
      )}
    </div>
  )
}

const IDLE = { status: 'idle', output: '', error: '', ms: 0, engine: '', byok: false, errStatus: 0, errCode: '' }

export default function ArenaBattle({ uid, onNeedAuth = () => {}, onPro, onKeys, toast = () => {}, setCredits = () => {}, keys, prompts = [], defaultModel }) {
  const [text, setText] = useState('')
  const [system, setSystem] = useState('')
  const [vals, setVals] = useState({})
  const [modelA, setModelA] = useState(MODELS.some((m) => m.id === defaultModel) ? defaultModel : 'gemini-2.5-flash')
  const [modelB, setModelB] = useState('openai/gpt-oss-20b')
  const [a, setA] = useState(IDLE)
  const [b, setB] = useState(IDLE)
  const [running, setRunning] = useState(false)
  const [crown, setCrown] = useState('')
  const [wins, setWins] = useState({})
  const [pickOpen, setPickOpen] = useState(false)
  const [lastModels, setLastModels] = useState({ a: '', b: '' })
  const runId = useRef(0)

  useEffect(() => { setWins(readWins()) }, [])

  const names = useMemo(() => extractVars(text).filter((n) => n !== 'prev_output'), [text])
  const filled = useMemo(() => fillVars(text, vals), [text, vals])
  const library = useMemo(() => prompts.filter((p) => p && (p.is_public || p.user_id === uid)).slice(0, 60), [prompts, uid])

  const finish = useCallback((set, id) => (settle) => {
    if (runId.current !== id) return
    set(settle)
  }, [])

  const runOne = useCallback(async (model, prompt, id, set) => {
    const apply = finish(set, id)
    try {
      const r = await callModel({ prompt, system: system.trim(), model, keys })
      apply({ status: 'done', output: r.output, error: '', ms: r.ms, engine: r.engine, byok: Boolean(r.byok), errStatus: 0, errCode: '' })
      if (typeof r.credits === 'number' && runId.current === id) setCredits(r.credits)
    } catch (e) {
      apply({ status: 'error', output: '', error: e.message, ms: 0, engine: '', byok: false, errStatus: e.status || 0, errCode: e.code || '' })
      if (typeof e.credits === 'number' && runId.current === id) setCredits(e.credits)
    }
  }, [finish, system, keys, setCredits])

  const battle = async () => {
    if (running) return
    if (!uid) { onNeedAuth(); return }
    if (!text.trim()) { toast('Write a prompt first'); return }
    const missing = names.filter((n) => !(vals[n] || '').trim())
    if (missing.length) { toast(`Fill in: ${missing.join(', ')}`); return }
    if (filled.trim().length > MAX_PROMPT) { toast(`Prompt is too long (max ${MAX_PROMPT} characters)`); return }
    runId.current += 1
    const id = runId.current
    setRunning(true)
    setCrown('')
    setLastModels({ a: modelA, b: modelB })
    setA({ ...IDLE, status: 'running' })
    setB({ ...IDLE, status: 'running' })
    // Two independent browser requests: each is a separate, short serverless invocation.
    await Promise.all([runOne(modelA, filled, id, setA), runOne(modelB, filled, id, setB)])
    if (runId.current === id) setRunning(false)
  }

  const crownWinner = (side) => {
    const winner = side === 'a' ? lastModels.a : lastModels.b
    if (crown === side) return
    const next = { ...wins }
    if (crown) {
      const prev = crown === 'a' ? lastModels.a : lastModels.b
      next[prev] = Math.max(0, (next[prev] || 0) - 1)
    }
    next[winner] = (next[winner] || 0) + 1
    setWins(next)
    writeWins(next)
    setCrown(side)
    toast(`${LABEL[winner] || winner} wins this round`)
  }

  const resetScores = () => { setWins({}); writeWins({}); toast('Scoreboard reset') }

  const loadPrompt = (p) => {
    setText(p.prompt_text || '')
    setVals({})
    setPickOpen(false)
    toast(`Loaded "${p.title}"`)
  }

  const bothDone = a.status === 'done' && b.status === 'done'
  const fastest = bothDone ? (a.ms <= b.ms ? 'a' : 'b') : ''
  const showArena = a.status !== 'idle' || b.status !== 'idle'
  const totalWins = Object.values(wins).reduce((s, n) => s + n, 0)
  const sameModel = modelA === modelB
  const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); battle() } }

  return (
    <div className="relative z-10 w-full max-w-[1800px] mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-4 min-w-0 fade-up" style={{ paddingBottom: 'calc(6.5rem + env(safe-area-inset-bottom, 0px))' }}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white flex items-center gap-2"><Swords className="text-[#ff007f] shrink-0" size={26} />Arena <span className="grad-text">Battle</span></h1>
          <p className="text-sm text-zinc-400 mt-1">One prompt, two models, side by side. Compare speed and quality, then crown a winner.</p>
        </div>
        {totalWins > 0 && (
          <div className="ml-auto glass rounded-xl px-3 py-2 min-w-0 max-w-full">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-zinc-500"><Trophy size={12} className="text-amber-300" />Scoreboard
              <button onClick={resetScores} aria-label="Reset scoreboard" className="ml-auto text-zinc-500 hover:text-white"><RotateCcw size={12} /></button>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs font-mono">
              {MODELS.filter((m) => wins[m.id]).map((m) => <span key={m.id} className="text-zinc-200 whitespace-nowrap">{m.label}: <span className="text-amber-300">{wins[m.id]}</span></span>)}
            </div>
          </div>
        )}
      </div>

      <div className="glass rounded-2xl p-3 sm:p-4 space-y-3 min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModelPick label="Fighter A" value={modelA} onChange={setModelA} disabled={running} accent="text-[#00f0ff]" />
          <ModelPick label="Fighter B" value={modelB} onChange={setModelB} disabled={running} accent="text-[#ff007f]" />
        </div>
        {sameModel && <p className="text-xs text-amber-300">Both fighters use the same model. Pick two different ones for a real comparison.</p>}

        {library.length > 0 && (
          <div>
            <button onClick={() => setPickOpen((v) => !v)} aria-expanded={pickOpen} className="ghost-btn min-h-[40px] px-3 rounded-xl text-sm flex items-center gap-1.5"><Library size={14} />Load from library<ChevronDown size={13} className={`transition ${pickOpen ? 'rotate-180' : ''}`} /></button>
            {pickOpen && (
              <div className="mt-2 max-h-56 overflow-y-auto scroll-thin rounded-xl border border-white/10 bg-black/40 p-1.5 space-y-1">
                {library.map((p) => (
                  <button key={p.id} onClick={() => loadPrompt(p)} className="w-full min-w-0 text-left p-2.5 rounded-lg hover:bg-white/5 border border-transparent hover:border-[#00f0ff]/30">
                    <div className="text-sm text-white truncate">{p.title}</div>
                    <div className="text-xs text-zinc-500 truncate">{p.category || 'General'}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <details>
          <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-zinc-500 hover:text-zinc-300 select-none">System instructions (optional)</summary>
          <textarea rows={2} className="field mt-2 font-mono" placeholder="e.g. You are a senior editor. Be concise." value={system} maxLength={4000} onChange={(e) => setSystem(e.target.value)} />
        </details>

        <div>
          <textarea rows={6} className="field font-mono leading-relaxed resize-y min-h-[140px]" placeholder="Write the prompt both models will answer. Use {{variables}} for inputs that change." value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} aria-label="Battle prompt" />
          <div className="flex justify-between mt-1 text-[11px] font-mono">
            <span className="text-zinc-500">{names.length} {names.length === 1 ? 'variable' : 'variables'}</span>
            <span className={text.length > MAX_PROMPT ? 'text-[#ff007f]' : 'text-zinc-500'}>{text.length}/{MAX_PROMPT}</span>
          </div>
        </div>

        {names.length > 0 && (
          <div className="grid sm:grid-cols-2 gap-2">
            {names.map((n) => (
              <label key={n} className="block text-xs text-zinc-400 min-w-0">
                <span className="text-[#00f0ff] font-mono">{`{{${n}}}`}</span>
                <textarea rows={2} className="field mt-1" value={vals[n] || ''} onChange={(e) => setVals({ ...vals, [n]: e.target.value })} />
              </label>
            ))}
          </div>
        )}
        <p className="text-xs text-zinc-500">A battle makes two runs: 2 credits, or free for each model where you use your own key.</p>
      </div>

      {showArena && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
          <Fighter side="Fighter A" accent="text-[#00f0ff]" modelId={lastModels.a || modelA} state={a} crowned={crown === 'a'} fastest={fastest === 'a'} onCrown={() => crownWinner('a')} onKeys={onKeys} onPro={onPro} toast={toast} />
          <Fighter side="Fighter B" accent="text-[#ff007f]" modelId={lastModels.b || modelB} state={b} crowned={crown === 'b'} fastest={fastest === 'b'} onCrown={() => crownWinner('b')} onKeys={onKeys} onPro={onPro} toast={toast} />
        </div>
      )}
      {bothDone && !crown && <p className="text-center text-sm text-zinc-400">Both answers are in. Tap <span className="text-amber-300">Crown</span> on the better one.</p>}

      <div className="fixed inset-x-0 bottom-0 z-30 px-3 pt-2 bg-gradient-to-t from-[#05050a] via-[#05050a]/95 to-transparent pointer-events-none" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="max-w-[1800px] mx-auto pointer-events-auto">
          <button onClick={battle} disabled={running} className="neon-btn w-full sm:w-auto sm:min-w-[260px] sm:mx-auto sm:flex min-h-[52px] rounded-xl flex items-center justify-center gap-2 text-base">
            {running ? <Loader2 size={18} className="animate-spin" /> : <Play size={18} />}{running ? 'Battle in progress…' : 'Start battle'}
            <span className="hidden lg:inline text-[10px] opacity-70 font-mono">Ctrl+Enter</span>
          </button>
        </div>
      </div>
    </div>
  )
}
