import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import {
  Workflow, Play, Square, Plus, Trash2, ArrowUp, ArrowDown, Loader2, Check, AlertTriangle, Circle, Copy, Share2,
  Save, Library, ChevronDown, ChevronRight, KeyRound, Crown, RotateCcw, Braces, Cpu
} from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { extractVars, fillVars, asArray } from '../lib/vars.js'

/*
  Props:
    uid, isPro, onNeedAuth, onPro, onKeys, toast, setCredits   same meaning as in App.jsx
    keys             optional { gemini, groq } BYOK keys (falls back to the nexus:byok:* localStorage entries)
    prompts          optional already-loaded library prompts (the component also reads Supabase itself)
    defaultModel     'auto' | 'gemini-2.5-flash' | 'gemini-3.5-flash-lite' | 'openai/gpt-oss-20b'
*/

const MAX_PROMPT = 12000
const MAX_STEPS = 8
const KEY_STORE = { gemini: 'nexus:byok:gemini', groq: 'nexus:byok:groq' }
const MODEL_OPTIONS = [
  { id: 'auto', label: 'Auto: Gemini, then Groq' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'openai/gpt-oss-20b', label: 'Groq GPT-OSS 20B' }
]
const LABEL = Object.fromEntries(MODEL_OPTIONS.map((m) => [m.id, m.label]))

let stepCounter = 0
const newStep = (title, prompt = '') => { stepCounter += 1; return { id: `s${Date.now().toString(36)}${stepCounter}`, title, prompt } }
const starterSteps = () => [newStep('Step 1', ''), newStep('Step 2', 'Improve and expand this:\n\n{{prev_output}}')]

const readLocalKey = (name) => {
  try { return window.localStorage.getItem(KEY_STORE[name]) || '' } catch { return '' }
}
const keysForModel = (keys, model) => {
  const gemini = keys?.gemini || readLocalKey('gemini')
  const groq = keys?.groq || readLocalKey('groq')
  if (!model || model === 'auto') return { gemini, groq }
  return model.startsWith('gemini') ? { gemini } : { groq }
}

/* One single-model request per step, fired from the browser, so a serverless call never chains several AI calls. */
async function callStep({ prompt, system, model, keys }) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) { const e = new Error('Sign in to run prompts.'); e.status = 401; throw e }
  const k = keysForModel(keys, model)
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  if (k.gemini) headers['x-gemini-key'] = k.gemini
  if (k.groq) headers['x-groq-key'] = k.groq
  const body = { prompt, system: system || undefined, ...(model === 'auto' ? { engine: 'auto' } : { model }) }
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

function StatusDot({ status }) {
  if (status === 'running') return <Loader2 size={18} className="animate-spin text-[#00f0ff] shrink-0" aria-label="Running" />
  if (status === 'done') return <Check size={18} className="text-emerald shrink-0" aria-label="Done" />
  if (status === 'error') return <AlertTriangle size={18} className="text-[#ff007f] shrink-0" aria-label="Failed" />
  return <Circle size={18} className="text-zinc-600 shrink-0" aria-label="Waiting" />
}

function StepCard({ step, index, total, res, locked, onChange, onMove, onRemove, onInsertPrev, toast }) {
  const [open, setOpen] = useState(true)
  const status = res?.status || 'idle'
  const border = status === 'running' ? 'border-[#00f0ff]/60' : status === 'done' ? 'border-emerald/40' : status === 'error' ? 'border-[#ff007f]/60' : 'border-white/10'
  const copy = async () => {
    try { await navigator.clipboard.writeText(res.output); toast('Step output copied') } catch { toast('Copy failed. Select the text manually.') }
  }
  return (
    <div className="min-w-0">
      {index > 0 && (
        <div className="flex flex-col items-center py-1" aria-hidden="true">
          <div className={`w-px h-4 ${res?.status === 'done' || status === 'running' ? 'bg-[#00f0ff]' : 'bg-white/15'}`} />
          <span className="chip chip-dim !text-[10px] font-mono">{'{{prev_output}}'}</span>
          <div className={`w-px h-4 ${status === 'running' || status === 'done' ? 'bg-[#00f0ff]' : 'bg-white/15'}`} />
        </div>
      )}
      <div className={`glass rounded-2xl border ${border} transition min-w-0`}>
        <div className="flex items-center gap-2 px-3 py-2.5">
          <StatusDot status={status} />
          <span className="w-6 h-6 shrink-0 rounded-md bg-gradient-to-br from-[#00f0ff] to-[#ff007f] text-[#05050a] text-xs font-bold grid place-items-center">{index + 1}</span>
          <input className="field !py-1.5 min-w-0 flex-1 font-semibold" value={step.title} maxLength={60} disabled={locked} onChange={(e) => onChange({ title: e.target.value })} aria-label={`Step ${index + 1} title`} />
          <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={open ? 'Collapse step' : 'Expand step'} className="ghost-btn w-10 h-10 rounded-lg grid place-items-center shrink-0">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>
        </div>
        {open && (
          <div className="px-3 pb-3 space-y-3">
            <textarea rows={5} className="field font-mono leading-relaxed resize-y min-h-[110px]" placeholder={index === 0 ? 'First prompt of the chain. Use {{variables}} for inputs.' : 'Use {{prev_output}} to inject the previous step result.'} value={step.prompt} disabled={locked} onChange={(e) => onChange({ prompt: e.target.value })} aria-label={`Step ${index + 1} prompt`} />
            <div className="flex flex-wrap items-center gap-2">
              {index > 0 && <button onClick={onInsertPrev} disabled={locked} className="ghost-btn min-h-[40px] px-3 rounded-lg text-xs flex items-center gap-1.5"><Braces size={13} />Insert {'{{prev_output}}'}</button>}
              <span className="text-[11px] font-mono text-zinc-500">{step.prompt.length}/{MAX_PROMPT}</span>
              <div className="ml-auto flex items-center gap-1.5">
                <button onClick={() => onMove(-1)} disabled={locked || index === 0} aria-label="Move step up" className="ghost-btn w-10 h-10 rounded-lg grid place-items-center disabled:opacity-30"><ArrowUp size={15} /></button>
                <button onClick={() => onMove(1)} disabled={locked || index === total - 1} aria-label="Move step down" className="ghost-btn w-10 h-10 rounded-lg grid place-items-center disabled:opacity-30"><ArrowDown size={15} /></button>
                <button onClick={onRemove} disabled={locked || total <= 1} aria-label="Remove step" className="ghost-btn w-10 h-10 rounded-lg grid place-items-center text-[#ff5aa8] disabled:opacity-30"><Trash2 size={15} /></button>
              </div>
            </div>

            {status === 'running' && <div className="space-y-2" aria-live="polite"><div className="h-3.5 w-2/5 rounded shimmer" /><div className="h-3.5 rounded shimmer" /><div className="h-3.5 w-3/5 rounded shimmer" /></div>}
            {status === 'error' && <p className="flex gap-2 text-sm text-[#ff7ab5] break-words min-w-0"><AlertTriangle size={15} className="shrink-0 mt-0.5" /><span className="min-w-0">{res.error}</span></p>}
            {status === 'done' && (
              <div className="rounded-xl border border-white/10 bg-black/40 p-3 min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className={`chip ${res.engine === 'groq' ? 'chip-magenta' : 'chip-cyan'}`}>{LABEL[res.model] || res.model}</span>
                  {res.byok && <span className="chip chip-dim">BYOK</span>}
                  <span className="font-mono text-xs text-zinc-400">{res.ms} ms</span>
                  <button onClick={copy} aria-label="Copy step output" className="ml-auto ghost-btn w-9 h-9 rounded-lg grid place-items-center"><Copy size={14} /></button>
                </div>
                <pre className="out-pre font-sans text-sm leading-relaxed text-zinc-200 whitespace-pre-wrap break-words max-h-72 overflow-y-auto scroll-thin">{res.output}</pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default function NodeWorkflow({
  uid, isPro = false, onNeedAuth = () => {}, onPro, onKeys, toast = () => {}, setCredits = () => {}, keys, prompts = [], defaultModel = 'auto'
}) {
  const [title, setTitle] = useState('')
  const [steps, setSteps] = useState(starterSteps)
  const [vals, setVals] = useState({})
  const [model, setModel] = useState(MODEL_OPTIONS.some((m) => m.id === defaultModel) ? defaultModel : 'auto')
  const [results, setResults] = useState({})
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState(null)
  const [library, setLibrary] = useState([])
  const [libOpen, setLibOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const stopRef = useRef(false)
  const busy = useRef(false)

  // Fresh read from Supabase; falls back to the prompts App.jsx already loaded.
  useEffect(() => {
    let alive = true
    supabase.from('prompts').select('*').order('upvotes', { ascending: false }).limit(200).then(({ data, error }) => {
      if (!alive) return
      setLibrary(!error && Array.isArray(data) ? data : [])
    })
    return () => { alive = false }
  }, [uid])

  const pool = useMemo(() => {
    const byId = new Map()
    ;[...library, ...prompts].forEach((p) => { if (p && p.id && !byId.has(p.id)) byId.set(p.id, p) })
    return [...byId.values()].filter((p) => p.is_public || p.user_id === uid)
  }, [library, prompts, uid])
  const multi = useMemo(() => pool.filter((p) => asArray(p.workflow_steps).length > 0).slice(0, 80), [pool])
  const single = useMemo(() => pool.filter((p) => asArray(p.workflow_steps).length === 0).slice(0, 40), [pool])

  const names = useMemo(() => [...new Set(steps.flatMap((s) => extractVars(s.prompt)))].filter((n) => n !== 'prev_output'), [steps])
  const lastDone = [...steps].reverse().find((s) => results[s.id]?.status === 'done')
  const finalOutput = lastDone ? results[lastDone.id].output : ''
  const doneCount = steps.filter((s) => results[s.id]?.status === 'done').length
  const failedAt = steps.findIndex((s) => results[s.id]?.status === 'error')

  const updateStep = (id, patch) => setSteps((list) => list.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  const structural = (next) => { setSteps(next); setResults({}); setRunError(null) }
  const addStep = () => {
    if (steps.length >= MAX_STEPS) { toast(`A workflow can have up to ${MAX_STEPS} steps`); return }
    structural([...steps, newStep(`Step ${steps.length + 1}`, 'Continue from this:\n\n{{prev_output}}')])
  }
  const removeStep = (id) => { if (steps.length > 1) structural(steps.filter((s) => s.id !== id)) }
  const moveStep = (id, dir) => {
    const i = steps.findIndex((s) => s.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= steps.length) return
    const next = [...steps]
    ;[next[i], next[j]] = [next[j], next[i]]
    structural(next)
  }
  const insertPrev = (id) => setSteps((list) => list.map((s) => (s.id === id ? { ...s, prompt: `${s.prompt}${s.prompt && !/\s$/.test(s.prompt) ? '\n' : ''}{{prev_output}}` } : s)))

  const loadFrom = (p) => {
    if (p.is_premium && !isPro) { if (onPro) onPro(); return }
    const extra = asArray(p.workflow_steps).map((s, i) => newStep((s && s.title) || `Step ${i + 2}`, (s && s.prompt) || ''))
    const loaded = [newStep('Step 1', p.prompt_text || ''), ...extra].slice(0, MAX_STEPS)
    setTitle(p.title || '')
    setVals({})
    structural(loaded)
    setLibOpen(false)
    toast(`Loaded "${p.title}" with ${loaded.length} ${loaded.length === 1 ? 'step' : 'steps'}`)
  }

  const reset = () => { setTitle(''); setVals({}); structural(starterSteps()) }

  const run = useCallback(async (from = 0) => {
    if (busy.current) return
    if (!uid) { onNeedAuth(); return }
    const empty = steps.findIndex((s) => !s.prompt.trim())
    if (empty !== -1) { toast(`Step ${empty + 1} is empty`); return }
    const missing = names.filter((n) => !(vals[n] || '').trim())
    if (missing.length) { toast(`Fill in: ${missing.join(', ')}`); return }
    const tooLong = steps.findIndex((s) => s.prompt.length > MAX_PROMPT)
    if (tooLong !== -1) { toast(`Step ${tooLong + 1} is too long (max ${MAX_PROMPT} characters)`); return }

    busy.current = true
    stopRef.current = false
    setRunning(true)
    setRunError(null)

    let prev = ''
    const seed = {}
    if (from > 0) {
      prev = results[steps[from - 1]?.id]?.output || ''
      for (let i = 0; i < from; i += 1) { if (results[steps[i].id]) seed[steps[i].id] = results[steps[i].id] }
    }
    setResults(seed)
    const store = { ...seed }

    for (let i = from; i < steps.length; i += 1) {
      if (stopRef.current) break
      const step = steps[i]
      store[step.id] = { status: 'running' }
      setResults({ ...store })
      try {
        const prompt = fillVars(step.prompt, { ...vals, prev_output: prev })
        if (prompt.trim().length > MAX_PROMPT) throw new Error(`Step ${i + 1} grew past ${MAX_PROMPT} characters after injecting the previous output. Shorten the earlier step.`)
        const r = await callStep({ prompt, model, keys })
        prev = r.output
        store[step.id] = { status: 'done', output: r.output, ms: r.ms, engine: r.engine, model: r.model, byok: Boolean(r.byok) }
        setResults({ ...store })
        if (typeof r.credits === 'number') setCredits(r.credits)
      } catch (e) {
        store[step.id] = { status: 'error', error: e.message }
        setResults({ ...store })
        setRunError({ message: e.message, status: e.status, code: e.code, index: i })
        if (typeof e.credits === 'number') setCredits(e.credits)
        break
      }
    }
    busy.current = false
    setRunning(false)
  }, [uid, steps, names, vals, results, model, keys, toast, setCredits, onNeedAuth])

  const stop = () => { stopRef.current = true; toast('Stopping after the current step') }

  const save = async () => {
    if (!uid) { onNeedAuth(); return }
    if (saving) return
    if (!title.trim()) { toast('Give the workflow a title first'); return }
    if (steps.some((s) => !s.prompt.trim())) { toast('Every step needs a prompt before saving'); return }
    setSaving(true)
    const [first, ...rest] = steps
    const variables = [...new Set(steps.flatMap((s) => extractVars(s.prompt)))].filter((v) => v !== 'prev_output')
    const row = {
      user_id: uid, title: title.trim(), description: first.prompt.replace(/\s+/g, ' ').trim().slice(0, 140), prompt_text: first.prompt.trim(),
      category: 'Agents', variables, workflow_steps: rest.map((s, i) => ({ title: s.title.trim() || `Step ${i + 2}`, prompt: s.prompt.trim() })),
      is_public: false, is_premium: false, upvotes: 0, forks_count: 0
    }
    const { data, error } = await supabase.from('prompts').insert(row).select().single()
    setSaving(false)
    if (error) { toast(`Could not save: ${error.message}`); return }
    setLibrary((l) => [data, ...l])
    toast('Workflow saved to your private studio')
  }

  const failure = runError
  const progress = steps.length ? Math.round((doneCount / steps.length) * 100) : 0

  const modelSelect = (
    <label className="relative flex items-center min-w-0">
      <span className="sr-only">AI model</span>
      <Cpu size={14} className="absolute left-3 text-[#00f0ff] pointer-events-none" />
      <select className="field appearance-none pl-9 pr-9 min-h-[44px]" value={model} disabled={running} onChange={(e) => setModel(e.target.value)}>
        {MODEL_OPTIONS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
      <ChevronDown size={14} className="absolute right-3 text-zinc-500 pointer-events-none" />
    </label>
  )

  const finalPanel = finalOutput && (
    <div className="glass rounded-2xl p-3 space-y-3 min-w-0">
      <div className="flex items-center gap-2"><Check size={15} className="text-emerald" /><h3 className="font-display text-sm font-semibold uppercase tracking-wider text-white">Final output</h3></div>
      <pre className="out-pre font-sans text-sm leading-relaxed text-zinc-100 whitespace-pre-wrap break-words max-h-[50vh] overflow-y-auto scroll-thin">{finalOutput}</pre>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={async () => { try { await navigator.clipboard.writeText(finalOutput); toast('Final output copied') } catch { toast('Copy failed. Select the text manually.') } }} className="ghost-btn min-h-[44px] rounded-lg text-sm flex items-center justify-center gap-1.5"><Copy size={14} />Copy</button>
        <button onClick={() => shareText(finalOutput, title || 'NEXUS workflow output', toast)} className="ghost-btn min-h-[44px] rounded-lg text-sm flex items-center justify-center gap-1.5"><Share2 size={14} />Share</button>
      </div>
    </div>
  )

  return (
    <div className="relative z-10 w-full max-w-[1800px] mx-auto px-3 sm:px-4 py-4 sm:py-6 min-w-0 fade-up" style={{ paddingBottom: 'calc(6.5rem + env(safe-area-inset-bottom, 0px))' }}>
      <div className="mb-4 min-w-0">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white flex items-center gap-2"><Workflow className="text-[#00f0ff] shrink-0" size={26} />Node <span className="grad-text">Workflow</span></h1>
        <p className="text-sm text-zinc-400 mt-1">Chain prompts together. Each step&apos;s answer flows into the next one through {'{{prev_output}}'}.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_440px] gap-4 min-w-0">
        <div className="min-w-0 order-2 lg:order-1">
          {steps.map((s, i) => (
            <StepCard key={s.id} step={s} index={i} total={steps.length} res={results[s.id]} locked={running} toast={toast}
              onChange={(patch) => updateStep(s.id, patch)} onMove={(d) => moveStep(s.id, d)} onRemove={() => removeStep(s.id)} onInsertPrev={() => insertPrev(s.id)} />
          ))}
          <button onClick={addStep} disabled={running || steps.length >= MAX_STEPS} className="mt-3 w-full min-h-[48px] rounded-2xl border border-dashed border-white/20 text-sm text-zinc-300 hover:border-[#00f0ff]/60 hover:text-white transition flex items-center justify-center gap-2 disabled:opacity-40">
            <Plus size={16} />Add step <span className="font-mono text-xs text-zinc-500">{steps.length}/{MAX_STEPS}</span>
          </button>
        </div>

        <aside className="min-w-0 order-1 lg:order-2 space-y-3 lg:sticky lg:top-20 lg:self-start">
          <div className="glass rounded-2xl p-3 space-y-3 min-w-0">
            <input className="field font-semibold" placeholder="Workflow title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-label="Workflow title" />
            <button onClick={() => setLibOpen((v) => !v)} aria-expanded={libOpen} className={`ghost-btn w-full min-h-[44px] px-3 rounded-xl text-sm flex items-center gap-2 ${libOpen ? 'is-active' : ''}`}>
              <Library size={15} />Load a prompt or workflow<ChevronDown size={14} className={`ml-auto transition ${libOpen ? 'rotate-180' : ''}`} />
            </button>
            {libOpen && (
              <div className="max-h-64 overflow-y-auto scroll-thin rounded-xl border border-white/10 bg-black/40 p-1.5 space-y-1">
                {multi.length === 0 && single.length === 0 && <p className="text-sm text-zinc-500 p-2">No prompts available yet.</p>}
                {multi.length > 0 && <div className="px-2 pt-1 text-[11px] uppercase tracking-wider text-zinc-500">Multi-step workflows</div>}
                {multi.map((p) => (
                  <button key={p.id} onClick={() => loadFrom(p)} className="w-full min-w-0 text-left p-2.5 rounded-lg hover:bg-white/5 border border-transparent hover:border-[#00f0ff]/30">
                    <div className="text-sm text-white truncate">{p.title}</div>
                    <div className="text-xs text-zinc-500">{asArray(p.workflow_steps).length + 1} steps{p.is_premium ? ' · Pro' : ''}</div>
                  </button>
                ))}
                {single.length > 0 && <div className="px-2 pt-2 text-[11px] uppercase tracking-wider text-zinc-500">Start a chain from a single prompt</div>}
                {single.map((p) => (
                  <button key={p.id} onClick={() => loadFrom(p)} className="w-full min-w-0 text-left p-2.5 rounded-lg hover:bg-white/5 border border-transparent hover:border-[#00f0ff]/30">
                    <div className="text-sm text-white truncate">{p.title}</div>
                    <div className="text-xs text-zinc-500 truncate">{p.category || 'General'}{p.is_premium ? ' · Pro' : ''}</div>
                  </button>
                ))}
              </div>
            )}
            {modelSelect}
            {names.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500">Variables</div>
                {names.map((n) => (
                  <label key={n} className="block text-xs text-zinc-400">
                    <span className="text-[#00f0ff] font-mono">{`{{${n}}}`}</span>
                    <textarea rows={2} className="field mt-1" value={vals[n] || ''} disabled={running} onChange={(e) => setVals({ ...vals, [n]: e.target.value })} />
                  </label>
                ))}
              </div>
            )}
            <p className="text-xs text-zinc-500">{steps.length} {steps.length === 1 ? 'step' : 'steps'} = {steps.length} {steps.length === 1 ? 'run' : 'runs'}. Each run costs 1 credit, or nothing with your own key.</p>
            <div className="flex gap-2">
              <button onClick={save} disabled={saving || running} className="ghost-btn flex-1 min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-1.5">{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}Save</button>
              <button onClick={reset} disabled={running} className="ghost-btn flex-1 min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-1.5"><RotateCcw size={14} />New</button>
            </div>
          </div>

          {running && (
            <div className="glass rounded-2xl p-3" aria-live="polite">
              <div className="flex justify-between text-xs text-zinc-400 mb-2"><span>Running step {Math.min(doneCount + 1, steps.length)} of {steps.length}</span><span className="font-mono">{progress}%</span></div>
              <div className="h-1.5 rounded bg-white/10 overflow-hidden"><div className="h-full bg-gradient-to-r from-[#00f0ff] to-[#ff007f] transition-all" style={{ width: `${progress}%` }} /></div>
            </div>
          )}

          {failure && !running && (
            <div className="rounded-2xl border border-[#ff007f]/40 bg-[#ff007f]/[0.07] p-3 space-y-3">
              <p className="flex gap-2 text-sm text-[#ff7ab5] break-words min-w-0"><AlertTriangle size={16} className="shrink-0 mt-0.5" /><span className="min-w-0">Step {failure.index + 1} failed: {failure.message}</span></p>
              <div className="flex flex-wrap gap-2">
                {failure.status === 402 && onPro && <button onClick={onPro} className="neon-btn rounded-lg px-3 min-h-[40px] text-sm flex items-center gap-1.5"><Crown size={14} />Go Pro</button>}
                {(failure.status === 402 || failure.code === 'invalid_byok_key' || failure.code === 'no_engine') && onKeys && <button onClick={onKeys} className="ghost-btn rounded-lg px-3 min-h-[40px] text-sm flex items-center gap-1.5"><KeyRound size={14} />{failure.status === 402 ? 'Use my own key' : 'Edit keys'}</button>}
                {failedAt >= 0 && <button onClick={() => run(failedAt)} className="ghost-btn rounded-lg px-3 min-h-[40px] text-sm flex items-center gap-1.5"><RotateCcw size={14} />Retry from step {failedAt + 1}</button>}
              </div>
            </div>
          )}

          <div className="hidden lg:block">{finalPanel}</div>
        </aside>
      </div>

      <div className="lg:hidden mt-4">{finalPanel}</div>

      <div className="fixed inset-x-0 bottom-0 z-30 px-3 pt-2 bg-gradient-to-t from-[#05050a] via-[#05050a]/95 to-transparent pointer-events-none" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="max-w-[1800px] mx-auto pointer-events-auto flex gap-2 justify-center">
          {running ? (
            <button onClick={stop} className="ghost-btn flex-1 sm:flex-none sm:min-w-[260px] min-h-[52px] rounded-xl flex items-center justify-center gap-2 text-base !text-[#ff5aa8]"><Square size={16} />Stop after this step</button>
          ) : (
            <button onClick={() => run(0)} className="neon-btn flex-1 sm:flex-none sm:min-w-[260px] min-h-[52px] rounded-xl flex items-center justify-center gap-2 text-base"><Play size={18} />Run workflow</button>
          )}
        </div>
      </div>
    </div>
  )
}
