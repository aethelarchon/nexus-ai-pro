import { useMemo, useState, useRef } from 'react'
import { Copy, Check, Play, Loader2, Share2, Crown, KeyRound, AlertTriangle, Cpu, ChevronDown } from 'lucide-react'
import Modal from './Modal.jsx'
import { supabase } from '../lib/supabase.js'
import { extractVars, fillVars, asArray } from '../lib/vars.js'

/*
  Props (existing ones unchanged): prompt, session, onClose, onCredits, onNeedAuth, toast
  New optional props:
    keys     { gemini, groq } BYOK keys (falls back to the nexus:byok:* localStorage entries)
    model    initial model: 'auto' | 'gemini-2.5-flash' | 'gemini-3.5-flash-lite' | 'openai/gpt-oss-20b'
    onPro    opens the upgrade modal on out-of-credit errors
    onKeys   opens the BYOK dialog on key errors
*/

const MAX_PROMPT = 12000
const KEY_STORE = { gemini: 'nexus:byok:gemini', groq: 'nexus:byok:groq' }
const MODEL_OPTIONS = [
  { id: 'auto', label: 'Auto: Gemini, then Groq' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'openai/gpt-oss-20b', label: 'Groq GPT-OSS 20B' }
]
const LABEL = Object.fromEntries(MODEL_OPTIONS.map((m) => [m.id, m.label]))

const readLocalKey = (name) => {
  try { return window.localStorage.getItem(KEY_STORE[name]) || '' } catch { return '' }
}

async function callStep({ prompt, model, keys }) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) { const e = new Error('Sign in to run prompts.'); e.status = 401; throw e }
  const gemini = keys?.gemini || readLocalKey('gemini')
  const groq = keys?.groq || readLocalKey('groq')
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  if (model === 'auto' || model.startsWith('gemini')) { if (gemini) headers['x-gemini-key'] = gemini }
  if (model === 'auto' || !model.startsWith('gemini')) { if (groq) headers['x-groq-key'] = groq }
  const body = { prompt, ...(model === 'auto' ? { engine: 'auto' } : { model }) }
  const t0 = performance.now()
  let res
  try {
    res = await fetch('/api/generate', { method: 'POST', headers, body: JSON.stringify(body) })
  } catch {
    const e = new Error('Network error. Check your connection and try again.')
    e.status = 0
    throw e
  }
  const raw = await res.text()
  let parsed = {}
  try { parsed = JSON.parse(raw) } catch { parsed = {} }
  if (!res.ok) {
    const timedOut = res.status === 504 || res.status === 502 || /timeout|timed out/i.test(raw.slice(0, 200))
    const e = new Error(parsed.error || (timedOut ? 'The server took too long to answer. Try again or pick a faster model.' : `Request failed (${res.status})`))
    e.status = res.status
    e.code = parsed.code
    e.credits = parsed.credits
    throw e
  }
  return { ...parsed, ms: Math.round(performance.now() - t0) }
}

export default function PlaygroundModal({ prompt, session, onClose, onCredits, onNeedAuth, toast, keys, model: initialModel = 'auto', onPro, onKeys }) {
  const steps = useMemo(() => {
    if (!prompt) return []
    const extra = asArray(prompt.workflow_steps).map((s, i) => ({ title: (s && s.title) || `Step ${i + 2}`, prompt: (s && s.prompt) || '' }))
    return [{ title: 'Step 1', prompt: prompt.prompt_text }, ...extra]
  }, [prompt])
  const names = useMemo(() => [...new Set(steps.flatMap((s) => extractVars(s.prompt)))].filter((n) => n !== 'prev_output'), [steps])
  const [values, setValues] = useState({})
  const [results, setResults] = useState([])
  const [running, setRunning] = useState(false)
  const [current, setCurrent] = useState(0)
  const [failure, setFailure] = useState(null)
  const [copied, setCopied] = useState(-1)
  const [model, setModel] = useState(MODEL_OPTIONS.some((m) => m.id === initialModel) ? initialModel : 'auto')
  const busy = useRef(false)

  const run = async () => {
    if (busy.current) return
    if (!session) { onNeedAuth(); return }
    const missing = names.filter((n) => !(values[n] || '').trim())
    if (missing.length) { setFailure({ message: `Fill in: ${missing.join(', ')}` }); return }
    busy.current = true
    setFailure(null); setResults([]); setRunning(true)
    let prev = ''
    const out = []
    for (let i = 0; i < steps.length; i += 1) {
      setCurrent(i)
      try {
        const filled = fillVars(steps[i].prompt, { ...values, prev_output: prev })
        if (filled.trim().length > MAX_PROMPT) throw new Error(`Step ${i + 1} is too long after filling in variables (max ${MAX_PROMPT} characters).`)
        const r = await callStep({ prompt: filled, model, keys })
        prev = r.output
        out.push({ ...r, title: steps[i].title })
        setResults([...out])
        if (typeof r.credits === 'number') onCredits(r.credits)
      } catch (e) {
        setFailure({ message: i > 0 ? `Step ${i + 1} failed: ${e.message}` : e.message, status: e.status, code: e.code })
        if (typeof e.credits === 'number') onCredits(e.credits)
        break
      }
    }
    busy.current = false
    setRunning(false)
  }

  const copy = async (text, i) => {
    try { await navigator.clipboard.writeText(text); setCopied(i); toast('Output copied'); setTimeout(() => setCopied(-1), 1500) } catch { toast('Copy failed. Select the text manually.') }
  }

  const share = async (text) => {
    try {
      if (typeof navigator.share === 'function') { await navigator.share({ title: prompt?.title || 'NEXUS AI output', text }); return }
      await navigator.clipboard.writeText(text)
      toast('Copied. Paste it anywhere to share.')
    } catch (e) {
      if (e && e.name === 'AbortError') return
      toast('Share failed. Copy the output instead.')
    }
  }

  const finalText = results.length === steps.length && results.length > 0 ? results[results.length - 1].output : ''

  return (
    <Modal open={!!prompt} onClose={onClose} title={prompt?.title || 'Playground'} wide>
      <div className="grid md:grid-cols-2 gap-5 min-w-0">
        <div className="space-y-3 min-w-0">
          <pre className="whitespace-pre-wrap break-words font-mono text-xs bg-black/50 border border-white/10 rounded-xl p-3 max-h-40 overflow-auto text-zinc-300">{steps.map((s, i) => (steps.length > 1 ? `[${s.title}]\n` : '') + s.prompt + (i < steps.length - 1 ? '\n\n' : '')).join('')}</pre>

          <label className="relative flex items-center">
            <span className="sr-only">AI model</span>
            <Cpu size={14} className="absolute left-3 text-cyan pointer-events-none" />
            <select className="field appearance-none pl-9 pr-9 min-h-[44px]" value={model} disabled={running} onChange={(e) => setModel(e.target.value)}>
              {MODEL_OPTIONS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            <ChevronDown size={14} className="absolute right-3 text-zinc-500 pointer-events-none" />
          </label>

          {names.length === 0 && <p className="text-sm text-zinc-500">This prompt has no variables. Press run.</p>}
          {names.map((n) => (
            <label key={n} className="block text-xs text-zinc-400">{n.replace(/_/g, ' ')}
              <textarea rows={2} className="field mt-1" value={values[n] || ''} disabled={running} onChange={(e) => setValues({ ...values, [n]: e.target.value })} />
            </label>
          ))}
          {steps.length > 1 && <p className="text-xs text-zinc-500">Each step receives the previous step&apos;s result as {'{{prev_output}}'}. Running uses {steps.length} credits, or none with your own key.</p>}
          <button onClick={run} disabled={running} className="neon-btn w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl py-3">
            {running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}{running ? `Running step ${current + 1} of ${steps.length}…` : 'Run prompt'}
          </button>
          {failure && (
            <div className="rounded-xl border border-[#ff007f]/40 bg-[#ff007f]/[0.07] p-3 space-y-3">
              <p className="flex gap-2 text-sm text-[#ff7ab5] break-words min-w-0"><AlertTriangle size={16} className="shrink-0 mt-0.5" /><span className="min-w-0">{failure.message}</span></p>
              <div className="flex flex-wrap gap-2">
                {failure.status === 402 && onPro && <button onClick={onPro} className="neon-btn rounded-lg px-3 min-h-[38px] text-sm flex items-center gap-1.5"><Crown size={14} />Go Pro</button>}
                {(failure.status === 402 || failure.code === 'invalid_byok_key' || failure.code === 'no_engine') && onKeys && <button onClick={onKeys} className="ghost-btn rounded-lg px-3 min-h-[38px] text-sm flex items-center gap-1.5"><KeyRound size={14} />{failure.status === 402 ? 'Use my own key' : 'Edit keys'}</button>}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-3 min-h-[200px] min-w-0">
          {results.length === 0 && !running && <p className="text-sm text-zinc-500">Results appear here with the engine that answered.</p>}
          {results.map((r, i) => (
            <div key={i} className="bg-black/50 border border-white/10 rounded-xl p-3 min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-2 text-xs">
                <span className="text-zinc-400 truncate">{r.title}</span>
                <span className="ml-auto flex items-center gap-1.5">
                  {r.byok && <span className="px-2 py-0.5 rounded font-mono bg-white/10 text-zinc-300">BYOK</span>}
                  <span className="font-mono text-zinc-500">{(r.ms / 1000).toFixed(1)}s</span>
                  <span className={`px-2 py-0.5 rounded font-mono ${r.engine === 'gemini' ? 'bg-cyan/15 text-cyan' : 'bg-violet/15 text-violet'}`}>{LABEL[r.model] || r.model || (r.engine === 'gemini' ? 'Gemini' : 'Groq')}</span>
                </span>
              </div>
              <pre className="whitespace-pre-wrap break-words font-sans text-sm text-zinc-200 max-h-72 overflow-auto">{r.output}</pre>
              <div className="mt-2 flex items-center gap-4">
                <button onClick={() => copy(r.output, i)} className="min-h-[36px] text-xs flex items-center gap-1.5 text-emerald">{copied === i ? <Check size={13} /> : <Copy size={13} />}{copied === i ? 'Copied' : 'Copy output'}</button>
                <button onClick={() => share(r.output)} className="min-h-[36px] text-xs flex items-center gap-1.5 text-cyan"><Share2 size={13} />Share</button>
              </div>
            </div>
          ))}
          {running && <div className="h-24 rounded-xl shimmer" />}
          {steps.length > 1 && finalText && (
            <button onClick={() => share(finalText)} className="ghost-btn w-full min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"><Share2 size={15} />Share final result</button>
          )}
        </div>
      </div>
    </Modal>
  )
}
