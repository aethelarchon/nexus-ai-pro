import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search, Check, LogIn, Sparkles, Play, Loader2, Copy, Share2, KeyRound, Library, Pencil, Terminal, Eye,
  Compass, Lock, Globe, Plus, PanelLeft, AlertTriangle, Crown, X, Trash2
} from 'lucide-react'
import { supabase, getProfile, signOut, isSupabaseConfigured } from './lib/supabase.js'
import { CATEGORIES, extractVars, fillVars, asArray } from './lib/vars.js'
import Navbar from './components/Navbar.jsx'
import PromptEditor from './components/PromptEditor.jsx'
import LivePreview from './components/LivePreview.jsx'
import ArenaBattle from './components/ArenaBattle.jsx'
import NodeWorkflow from './components/NodeWorkflow.jsx'
import AuthModal from './components/AuthModal.jsx'
import Modal from './components/Modal.jsx'
import PlaygroundModal from './components/PlaygroundModal.jsx'
import CreatePromptModal from './components/CreatePromptModal.jsx'
import LegalModal from './components/LegalModal.jsx'
import ProModal from './components/ProModal.jsx'
import PromptCard from './components/PromptCard.jsx'

/* ------------------------------------------------------------------ */
/* Constants + small helpers                                           */
/* ------------------------------------------------------------------ */

const MAX_PROMPT = 12000

const MODEL_OPTIONS = [
  { id: 'auto', label: 'Auto: Gemini, then Groq' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
  { id: 'openai/gpt-oss-20b', label: 'Groq GPT-OSS 20B' }
]
const MODEL_LABEL = Object.fromEntries(MODEL_OPTIONS.map((m) => [m.id, m.label]))

const KEY_STORE = { gemini: 'nexus:byok:gemini', groq: 'nexus:byok:groq' }
const loadKey = (name) => {
  try { return window.localStorage.getItem(KEY_STORE[name]) || '' } catch { return '' }
}
const validKey = (k) => !k || (k.length >= 16 && k.length <= 512 && /^[\x21-\x7e]+$/.test(k))

const AVAILABLE_TABS = ['explore', 'studio', 'arena', 'workflow']

const COCKPIT = [
  { id: 'library', label: 'Library', icon: Library },
  { id: 'editor', label: 'Editor', icon: Pencil },
  { id: 'output', label: 'Output', icon: Terminal },
  { id: 'preview', label: 'Preview', icon: Eye }
]

const TOKEN_RE = /(\{\{\s*[a-zA-Z_]\w*\s*\}\})/g
const summarize = (t) => t.replace(/\s+/g, ' ').trim().slice(0, 140)

async function copyText(text, toast, message = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(message) } catch { toast('Copy failed. Select the text manually.') }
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

/* Authenticated POST to our serverless endpoints, with optional BYOK headers. */
async function postApi(path, body, keys) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) { const e = new Error('Sign in to run prompts.'); e.status = 401; throw e }
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  if (keys?.gemini) headers['x-gemini-key'] = keys.gemini
  if (keys?.groq) headers['x-groq-key'] = keys.groq
  let res
  try {
    res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) })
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
  return parsed
}

/* ------------------------------------------------------------------ */
/* Hooks                                                               */
/* ------------------------------------------------------------------ */

function useLayoutMode() {
  const read = () => {
    if (typeof window === 'undefined' || !window.matchMedia) return 'desktop'
    if (window.matchMedia('(min-width: 1024px)').matches) return 'desktop'
    if (window.matchMedia('(min-width: 768px)').matches) return 'tablet'
    return 'mobile'
  }
  const [mode, setMode] = useState(read)
  useEffect(() => {
    if (!window.matchMedia) return undefined
    const queries = [window.matchMedia('(min-width: 1024px)'), window.matchMedia('(min-width: 768px)')]
    const update = () => setMode(read())
    queries.forEach((q) => (q.addEventListener ? q.addEventListener('change', update) : q.addListener(update)))
    update()
    return () => queries.forEach((q) => (q.removeEventListener ? q.removeEventListener('change', update) : q.removeListener(update)))
  }, [])
  return mode
}

function useByok() {
  const [keys, setKeys] = useState(() => ({ gemini: loadKey('gemini'), groq: loadKey('groq') }))
  const saveKeys = useCallback((next) => {
    const clean = { gemini: (next.gemini || '').trim(), groq: (next.groq || '').trim() }
    try {
      Object.keys(KEY_STORE).forEach((n) => {
        if (clean[n]) window.localStorage.setItem(KEY_STORE[n], clean[n])
        else window.localStorage.removeItem(KEY_STORE[n])
      })
    } catch {
      /* storage blocked (private mode): keys stay in memory for this session */
    }
    setKeys(clean)
  }, [])
  return { keys, saveKeys }
}

function useStudio({ uid, profile, keys, toast, setCredits, onNeedAuth, onNeedPro, onSaved }) {
  const [title, setTitle] = useState('')
  const [system, setSystem] = useState('')
  const [text, setText] = useState('')
  const [category, setCategory] = useState(CATEGORIES[0])
  const [source, setSource] = useState(null)
  const [vals, setVals] = useState({})
  const [model, setModel] = useState('auto')
  const [out, setOut] = useState(null)
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)

  const names = useMemo(() => extractVars(text).filter((n) => n !== 'prev_output'), [text])
  const filled = useMemo(() => fillVars(text, vals), [text, vals])

  const keysFor = useCallback((m) => {
    if (m === 'auto') return keys
    return m.startsWith('gemini') ? { gemini: keys.gemini } : { groq: keys.groq }
  }, [keys])
  const modelBody = (m) => (m === 'auto' ? { engine: 'auto' } : { model: m })

  const loadPrompt = useCallback((p) => {
    if (p.is_premium && !profile?.is_pro) { onNeedPro(); return false }
    setSource(p)
    setTitle(p.title || '')
    setText(p.prompt_text || '')
    setSystem('')
    setCategory(CATEGORIES.includes(p.category) ? p.category : CATEGORIES[0])
    setVals({})
    setOut(null)
    return true
  }, [profile, onNeedPro])

  const reset = useCallback(() => {
    setSource(null); setTitle(''); setSystem(''); setText(''); setVals({}); setOut(null)
    setCategory(CATEGORIES[0])
  }, [])

  const run = useCallback(async (afterStart) => {
    if (busy.current) return
    if (!uid) { onNeedAuth(); return }
    if (!text.trim()) { toast('Write a prompt first'); return }
    const missing = names.filter((n) => !(vals[n] || '').trim())
    if (missing.length) { toast(`Fill in: ${missing.join(', ')}`); return }
    if (filled.trim().length > MAX_PROMPT) { toast(`Prompt is too long (max ${MAX_PROMPT} characters)`); return }
    busy.current = true
    setRunning(true)
    setOut(null)
    if (afterStart) afterStart()
    const t0 = Date.now()
    try {
      const r = await postApi('/api/generate', { prompt: filled, system: system.trim() || undefined, ...modelBody(model) }, keysFor(model))
      setOut({ ok: true, ...r, ms: r.ms ?? Date.now() - t0 })
      if (typeof r.credits === 'number') setCredits(r.credits)
    } catch (e) {
      setOut({ ok: false, error: e.message, status: e.status, code: e.code })
      if (typeof e.credits === 'number') setCredits(e.credits)
    } finally {
      busy.current = false
      setRunning(false)
    }
  }, [uid, text, names, vals, filled, system, model, keysFor, toast, setCredits, onNeedAuth])

  const save = useCallback(async (isPublic) => {
    if (!uid) { onNeedAuth(); return }
    if (saving) return
    if (!title.trim() || !text.trim()) { toast('Add a title and the prompt text first'); return }
    setSaving(true)
    const steps = source ? asArray(source.workflow_steps) : []
    const variables = [...new Set([text, ...steps.map((st) => st?.prompt || '')].flatMap(extractVars))].filter((v) => v !== 'prev_output')
    const row = {
      user_id: uid, title: title.trim(), description: summarize(text), prompt_text: text.trim(), category,
      variables, workflow_steps: steps, is_public: isPublic, is_premium: false, upvotes: 0, forks_count: 0
    }
    const { data, error } = await supabase.from('prompts').insert(row).select().single()
    setSaving(false)
    if (error) { toast(`Could not save: ${error.message}`); return }
    setSource(data)
    onSaved(data)
    toast(isPublic ? 'Published to the community' : 'Saved to your private studio')
  }, [uid, saving, title, text, source, category, toast, onNeedAuth, onSaved])

  return {
    title, setTitle, system, setSystem, text, setText, category, setCategory, source, vals, setVals, model, setModel,
    out, setOut, running, saving, names, filled, loadPrompt, reset, run, save
  }
}

/* ------------------------------------------------------------------ */
/* Studio building blocks (module level so state never remounts)       */
/* ------------------------------------------------------------------ */

function PaneHeader({ icon: Icon, title, right }) {
  return (
    <div className="pane-head">
      <Icon size={15} className="text-[#00f0ff] shrink-0" />
      <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-white">{title}</h2>
      <div className="ml-auto flex items-center gap-1.5 min-w-0">{right}</div>
    </div>
  )
}

function LibraryPane({ prompts, loading, uid, activeId, q, setQ, mine, setMine, onPick, onClose }) {
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return prompts
      .filter((p) => (p.is_public || p.user_id === uid) && (!mine || p.user_id === uid) && (!s || `${p.title} ${p.description} ${p.category}`.toLowerCase().includes(s)))
      .slice(0, 150)
  }, [prompts, q, mine, uid])
  const tab = (on) => `flex-1 min-h-[36px] rounded-lg text-xs font-semibold border transition ${on ? 'border-[#00f0ff]/60 text-[#00f0ff] bg-[#00f0ff]/10' : 'border-white/10 text-zinc-400 hover:text-white'}`
  return (
    <div className="pane glass flex-1">
      <PaneHeader icon={Library} title="Library" right={onClose && <button onClick={onClose} aria-label="Close library" className="ghost-btn rounded-lg p-1.5"><X size={14} /></button>} />
      <div className="flex-none p-3 space-y-2">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-3.5 text-zinc-500" />
          <input className="field pl-9" placeholder="Search prompts" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <button onClick={() => setMine(false)} className={tab(!mine)}>Community</button>
          <button onClick={() => setMine(true)} className={tab(mine)} disabled={!uid} title={uid ? '' : 'Sign in to see your prompts'}>Mine</button>
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin px-3 pb-3 space-y-2">
        {loading && [0, 1, 2, 3].map((i) => <div key={i} className="h-16 rounded-xl shimmer" />)}
        {!loading && list.length === 0 && <p className="text-sm text-zinc-500 p-2">{mine ? 'You have no prompts yet. Save one from the editor.' : 'No prompts match your search.'}</p>}
        {!loading && list.map((p) => (
          <button key={p.id} onClick={() => onPick(p)} className={`w-full min-w-0 text-left p-3 rounded-xl border transition ${activeId === p.id ? 'border-[#00f0ff]/60 bg-[#00f0ff]/10' : 'border-white/10 bg-white/[0.02] hover:border-[#ff007f]/40'}`}>
            <div className="flex items-center gap-2 mb-1">
              <span className="chip chip-magenta">{p.category || 'General'}</span>
              {!p.is_public && <Lock size={11} className="text-zinc-500 shrink-0" />}
              {p.is_premium && <Crown size={11} className="text-amber-300 shrink-0" />}
            </div>
            <div className="text-sm font-semibold text-white truncate">{p.title}</div>
            <div className="text-xs text-zinc-500 line-clamp-2 break-words">{p.description || 'No description'}</div>
          </button>
        ))}
      </div>
    </div>
  )
}

function EditorPane({ s, uid, keys, onRun, onWorkflow, onNeedAuth, setCredits, toast }) {
  const stepCount = s.source ? asArray(s.source.workflow_steps).length : 0
  const lock = s.running
  return (
    <div className="pane glass flex-1">
      <PaneHeader icon={Pencil} title="Editor" right={(
        <button onClick={s.reset} aria-label="New blank prompt" className="ghost-btn rounded-lg px-2 min-h-[34px] text-xs flex items-center gap-1"><Plus size={13} />New</button>
      )} />
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin p-3 space-y-3">
        {s.source && (
          <div className="flex items-center gap-2 text-xs rounded-lg bg-[#00f0ff]/[0.07] border border-[#00f0ff]/20 px-3 py-2 min-w-0">
            <span className="truncate text-zinc-300">Loaded: <span className="text-[#00f0ff]">{s.source.title}</span></span>
            {stepCount > 0 && <button onClick={() => onWorkflow(s.source)} className="ml-auto shrink-0 text-[#ff007f] font-semibold">Run {stepCount + 1}-step workflow</button>}
          </div>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <input className="field" placeholder="Title" value={s.title} onChange={(e) => s.setTitle(e.target.value)} />
          <select className="field w-32" aria-label="Category" value={s.category} onChange={(e) => s.setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        </div>
        <details className="group">
          <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-zinc-500 hover:text-zinc-300 select-none">System instructions (optional)</summary>
          <textarea rows={3} className="field mt-2 font-mono" placeholder="e.g. You are a senior editor. Be concise." value={s.system} maxLength={4000} onChange={(e) => s.setSystem(e.target.value)} />
        </details>
        <PromptEditor
          text={s.text} setText={s.setText} vals={s.vals} setVals={s.setVals}
          model={s.model} keys={keys} uid={uid} onNeedAuth={onNeedAuth} toast={toast} setCredits={setCredits}
          onRun={onRun} disabled={lock} historyKey={`studio:${s.source?.id || 'new'}`} maxLength={MAX_PROMPT}
        />
      </div>
      <div className="flex-none border-t border-white/10 p-3 space-y-2">
        <select className="field" aria-label="Model" value={s.model} onChange={(e) => s.setModel(e.target.value)}>
          {MODEL_OPTIONS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <div className="flex gap-2">
          <button onClick={onRun} disabled={lock} className="neon-btn flex-1 min-h-[46px] rounded-xl flex items-center justify-center gap-2">
            {s.running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}{s.running ? 'Running…' : 'Run'}
            <span className="hidden lg:inline text-[10px] opacity-70 font-mono">Ctrl+Enter</span>
          </button>
          <button onClick={() => s.save(false)} disabled={s.saving} aria-label="Save as private prompt" title="Save as private" className="ghost-btn min-h-[46px] px-3 rounded-xl flex items-center gap-1.5 text-sm"><Lock size={14} /><span className="hidden sm:inline">Save</span></button>
          <button onClick={() => s.save(true)} disabled={s.saving} aria-label="Publish to community" title="Publish to the community" className="ghost-btn min-h-[46px] px-3 rounded-xl flex items-center gap-1.5 text-sm"><Globe size={14} /><span className="hidden sm:inline">Publish</span></button>
        </div>
      </div>
    </div>
  )
}

function OutputPane({ s, onKeys, onPro, toast }) {
  const { out, running } = s
  const badge = out?.ok ? (
    <>
      {out.byok && <span className="chip chip-dim">BYOK</span>}
      <span className={`chip ${out.engine === 'groq' ? 'chip-magenta' : 'chip-cyan'}`}>{MODEL_LABEL[out.model] || out.model} · {(out.ms / 1000).toFixed(1)}s</span>
    </>
  ) : null
  return (
    <div className="pane glass flex-1">
      <PaneHeader icon={Terminal} title="Output" right={badge} />
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin p-3">
        {running && (
          <div className="space-y-2" aria-live="polite">
            <p className="text-xs text-zinc-400">Running on {MODEL_LABEL[s.model]}…</p>
            <div className="h-4 w-2/5 rounded shimmer" /><div className="h-4 rounded shimmer" /><div className="h-4 w-4/5 rounded shimmer" /><div className="h-4 w-3/5 rounded shimmer" />
          </div>
        )}
        {!running && !out && <p className="text-sm text-zinc-500">Run your prompt and the answer appears here, tagged with the model that produced it.</p>}
        {!running && out && !out.ok && (
          <div className="rounded-xl border border-[#ff007f]/40 bg-[#ff007f]/[0.07] p-3 space-y-3">
            <p className="flex gap-2 text-sm text-[#ff7ab5] break-words"><AlertTriangle size={16} className="shrink-0 mt-0.5" />{out.error}</p>
            <div className="flex flex-wrap gap-2">
              {out.status === 402 && <button onClick={onPro} className="neon-btn rounded-lg px-3 min-h-[38px] text-sm flex items-center gap-1.5"><Crown size={14} />Go Pro</button>}
              {(out.status === 402 || out.code === 'invalid_byok_key' || out.code === 'no_engine') && <button onClick={onKeys} className="ghost-btn rounded-lg px-3 min-h-[38px] text-sm flex items-center gap-1.5"><KeyRound size={14} />{out.status === 402 ? 'Use my own key' : 'Edit keys'}</button>}
            </div>
          </div>
        )}
        {!running && out?.ok && <pre className="out-pre font-sans text-sm leading-relaxed text-zinc-100">{out.output}</pre>}
      </div>
      {out?.ok && !running && (
        <div className="flex-none flex gap-2 border-t border-white/10 p-3">
          <button onClick={() => copyText(out.output, toast, 'Output copied')} className="ghost-btn flex-1 min-h-[42px] rounded-lg text-sm flex items-center justify-center gap-1.5"><Copy size={14} />Copy</button>
          <button onClick={() => shareText(out.output, s.title || 'NEXUS AI output', toast)} className="ghost-btn flex-1 min-h-[42px] rounded-lg text-sm flex items-center justify-center gap-1.5"><Share2 size={14} />Share</button>
          <button onClick={() => s.setOut(null)} aria-label="Clear output" className="ghost-btn min-h-[42px] px-3 rounded-lg"><Trash2 size={14} /></button>
        </div>
      )}
    </div>
  )
}

function PreviewPane({ s, toast }) {
  const [view, setView] = useState('live')
  const parts = useMemo(() => (s.text || '').split(TOKEN_RE), [s.text])
  const filledCount = s.names.filter((n) => (s.vals[n] || '').trim()).length
  const tokens = Math.ceil(s.filled.length / 4)
  const seg = (on, tone) => `min-h-[30px] px-2.5 rounded-md text-[11px] font-semibold transition ${on ? `${tone} bg-white/10` : 'text-zinc-500 hover:text-white'}`
  const right = (
    <div className="flex rounded-lg border border-white/10 p-0.5 bg-black/30" role="tablist" aria-label="Preview mode">
      <button role="tab" aria-selected={view === 'live'} onClick={() => setView('live')} className={seg(view === 'live', 'text-[#00f0ff]')}>Live</button>
      <button role="tab" aria-selected={view === 'prompt'} onClick={() => setView('prompt')} className={seg(view === 'prompt', 'text-[#ff5aa8]')}>Prompt</button>
    </div>
  )
  return (
    <div className="pane glass flex-1">
      <PaneHeader icon={Eye} title="Preview" right={right} />
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin p-3 space-y-3">
        {view === 'live' && (
          <LivePreview output={s.out?.ok ? s.out.output : ''} title={s.title || 'NEXUS output'} running={s.running} toast={toast} />
        )}
        {view === 'prompt' && (
          <>
            <span className="chip chip-dim">{filledCount}/{s.names.length} filled · ~{tokens} tok</span>
            {!s.text.trim() && <p className="text-sm text-zinc-500">Your prompt with variables filled in appears here as you type.</p>}
            {s.system.trim() && (
              <div>
                <div className="text-[11px] uppercase tracking-wider text-zinc-500 mb-1">System</div>
                <pre className="out-pre font-mono text-xs text-zinc-400">{s.system}</pre>
              </div>
            )}
            {s.text.trim() && (
              <pre className="out-pre font-mono text-xs leading-relaxed text-zinc-200">
                {parts.map((part, i) => {
                  if (i % 2 === 0) return <span key={i}>{part}</span>
                  const name = part.replace(/[{}\s]/g, '')
                  const v = (s.vals[name] || '').trim()
                  return v && name !== 'prev_output' ? <mark key={i} className="var-fill">{s.vals[name]}</mark> : <mark key={i} className="var-ph">{part}</mark>
                })}
              </pre>
            )}
          </>
        )}
      </div>
      {view === 'prompt' && s.text.trim() && (
        <div className="flex-none border-t border-white/10 p-3">
          <button onClick={() => copyText(s.filled, toast, 'Filled prompt copied')} className="ghost-btn w-full min-h-[42px] rounded-lg text-sm flex items-center justify-center gap-1.5"><Copy size={14} />Copy filled prompt</button>
        </div>
      )}
    </div>
  )
}

function StudioToolbar({ mode, onExplore, keysActive, onKeys, libOpen, onToggleLib }) {
  return (
    <div className="flex-none flex items-center gap-2 px-3 py-2">
      <div className="flex rounded-xl border border-white/10 p-0.5 bg-black/30">
        <button onClick={onExplore} className="min-h-[36px] px-3 rounded-lg text-sm text-zinc-400 hover:text-white flex items-center gap-1.5"><Compass size={14} />Explore</button>
        <span className="min-h-[36px] px-3 rounded-lg text-sm font-semibold text-[#05050a] flex items-center gap-1.5 bg-gradient-to-r from-[#00f0ff] to-[#ff007f]"><Sparkles size={14} />Studio</span>
      </div>
      <div className="ml-auto flex items-center gap-2">
        {mode === 'tablet' && <button onClick={onToggleLib} aria-pressed={libOpen} className={`ghost-btn min-h-[38px] px-3 rounded-xl text-sm flex items-center gap-1.5 ${libOpen ? 'is-active' : ''}`}><PanelLeft size={14} />Library</button>}
        <button onClick={onKeys} aria-label="API keys (BYOK)" className={`ghost-btn min-h-[38px] px-3 rounded-xl text-sm flex items-center gap-1.5 ${keysActive ? 'is-active' : ''}`}><KeyRound size={14} /><span className="hidden sm:inline">{keysActive ? 'Own key on' : 'Keys'}</span></button>
      </div>
    </div>
  )
}

function MobileTabBar({ tab, setTab, hasOutput, running }) {
  return (
    <nav role="tablist" aria-label="Studio sections" className="cockpit-tabbar grid grid-cols-4">
      {COCKPIT.map((t) => (
        <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className="cockpit-tab">
          <span className="relative">
            <t.icon size={20} />
            {t.id === 'output' && tab !== 'output' && (running || hasOutput) && (
              <span className={`absolute -top-1 -right-1.5 w-2 h-2 rounded-full ${running ? 'bg-[#00f0ff] animate-pulse' : 'bg-[#ff007f]'}`} />
            )}
          </span>
          {t.label}
        </button>
      ))}
    </nav>
  )
}

function KeysModal({ open, onClose, keys, onSave, toast }) {
  const [g, setG] = useState('')
  const [r, setR] = useState('')
  useEffect(() => { if (open) { setG(keys.gemini); setR(keys.groq) } }, [open, keys])
  const save = () => {
    if (!validKey(g.trim()) || !validKey(r.trim())) { toast('A key looks malformed. Paste it again without spaces.'); return }
    onSave({ gemini: g, groq: r })
    toast(g.trim() || r.trim() ? 'Keys saved on this device' : 'Keys removed')
    onClose()
  }
  const clear = () => { setG(''); setR(''); onSave({ gemini: '', groq: '' }); toast('Keys removed'); onClose() }
  return (
    <Modal open={open} onClose={onClose} title="Bring your own keys">
      <p className="text-sm text-zinc-400 mb-4">Add your own Gemini or Groq key and runs on that engine use it instead of the server key, with no credits spent. Keys live only in this browser and travel as request headers.</p>
      <div className="space-y-3">
        <label className="block text-xs text-zinc-400">Gemini API key
          <input type="password" autoComplete="off" spellCheck={false} className="field mt-1 font-mono" placeholder="AIza…" value={g} onChange={(e) => setG(e.target.value)} />
        </label>
        <label className="block text-xs text-zinc-400">Groq API key
          <input type="password" autoComplete="off" spellCheck={false} className="field mt-1 font-mono" placeholder="gsk_…" value={r} onChange={(e) => setR(e.target.value)} />
        </label>
      </div>
      <div className="flex gap-2 mt-5">
        <button onClick={save} className="neon-btn flex-1 min-h-[44px] rounded-xl">Save keys</button>
        <button onClick={clear} className="ghost-btn min-h-[44px] px-4 rounded-xl text-sm">Remove</button>
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Studio view: 3 panes (desktop/tablet) or tabbed cockpit (mobile)    */
/* ------------------------------------------------------------------ */

function StudioView({ mode, s, prompts, loading, uid, keys, keysActive, onKeys, onExplore, onWorkflow, onPro, onNeedAuth, setCredits, toast }) {
  const [mTab, setMTab] = useState('editor')
  const [libOpen, setLibOpen] = useState(false)
  const [libQ, setLibQ] = useState('')
  const [libMine, setLibMine] = useState(false)

  const pick = (p) => {
    if (!s.loadPrompt(p)) return
    setLibOpen(false)
    if (mode === 'mobile') setMTab('editor')
    toast(`Loaded "${p.title}"`)
  }
  const run = () => s.run(() => { if (mode === 'mobile') setMTab('output') })

  const library = <LibraryPane prompts={prompts} loading={loading} uid={uid} activeId={s.source?.id} q={libQ} setQ={setLibQ} mine={libMine} setMine={setLibMine} onPick={pick} onClose={mode === 'tablet' ? () => setLibOpen(false) : undefined} />
  const editor = <EditorPane s={s} uid={uid} keys={keys} onRun={run} onWorkflow={onWorkflow} onNeedAuth={onNeedAuth} setCredits={setCredits} toast={toast} />
  const output = <OutputPane s={s} onKeys={onKeys} onPro={onPro} toast={toast} />
  const preview = <PreviewPane s={s} toast={toast} />

  let body
  if (mode === 'mobile') {
    const views = { library, editor, output, preview }
    body = (
      <>
        <div className="flex-1 min-h-0 min-w-0 flex flex-col px-2 pb-2">{views[mTab]}</div>
        <MobileTabBar tab={mTab} setTab={setMTab} hasOutput={Boolean(s.out)} running={s.running} />
      </>
    )
  } else if (mode === 'tablet') {
    body = (
      <div className="relative flex-1 min-h-0 min-w-0 grid grid-cols-[minmax(0,1fr)_minmax(250px,320px)] grid-rows-[minmax(0,1fr)] gap-3 px-3 pb-3">
        <div className="min-h-0 min-w-0 flex flex-col">{editor}</div>
        <div className="min-h-0 min-w-0 flex flex-col gap-3">
          <div className="flex-[3] min-h-0 flex flex-col">{output}</div>
          <div className="flex-[2] min-h-0 flex flex-col">{preview}</div>
        </div>
        {libOpen && (
          <>
            <button aria-label="Close library" onClick={() => setLibOpen(false)} className="absolute inset-0 z-10 bg-black/60 rounded-2xl" />
            <div className="absolute z-20 left-3 top-0 bottom-3 w-[320px] max-w-[85%] flex flex-col">{library}</div>
          </>
        )}
      </div>
    )
  } else {
    body = (
      <div className="flex-1 min-h-0 min-w-0 grid grid-cols-[300px_minmax(0,1fr)_400px] xl:grid-cols-[320px_minmax(0,1fr)_440px] grid-rows-[minmax(0,1fr)] gap-3 px-3 pb-3 max-w-[1800px] w-full mx-auto">
        <div className="min-h-0 min-w-0 flex flex-col">{library}</div>
        <div className="min-h-0 min-w-0 flex flex-col">{editor}</div>
        <div className="min-h-0 min-w-0 flex flex-col gap-3">
          <div className="flex-[3] min-h-0 flex flex-col">{output}</div>
          <div className="flex-[2] min-h-0 flex flex-col">{preview}</div>
        </div>
      </div>
    )
  }

  return (
    <section className="studio-shell relative z-10 fade-up">
      <StudioToolbar mode={mode} onExplore={onExplore} keysActive={keysActive} onKeys={onKeys} libOpen={libOpen} onToggleLib={() => setLibOpen((v) => !v)} />
      {body}
    </section>
  )
}

/* ------------------------------------------------------------------ */
/* App: master controller                                              */
/* ------------------------------------------------------------------ */

export default function App() {
  const [tab, setTab] = useState('explore')
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [prompts, setPrompts] = useState([])
  const [likes, setLikes] = useState([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('All')
  const [sub, setSub] = useState('saved')
  const [auth, setAuth] = useState(false)
  const [create, setCreate] = useState(false)
  const [pro, setPro] = useState(false)
  const [legal, setLegal] = useState(null)
  const [playing, setPlaying] = useState(null)
  const [keysOpen, setKeysOpen] = useState(false)
  const [toasts, setToasts] = useState([])

  const mode = useLayoutMode()
  const { keys, saveKeys } = useByok()
  const keysActive = Boolean(keys.gemini || keys.groq)

  const toast = useCallback((msg) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, msg }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3000)
  }, [])

  // Lets env(safe-area-inset-*) work on notched phones without touching index.html.
  useEffect(() => {
    const vp = document.querySelector('meta[name="viewport"]')
    if (vp && !/viewport-fit/.test(vp.content)) vp.setAttribute('content', `${vp.content}, viewport-fit=cover`)
    const theme = document.querySelector('meta[name="theme-color"]')
    if (theme) theme.setAttribute('content', '#05050a')
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const uid = session?.user?.id
  useEffect(() => {
    let alive = true
    if (!uid) { setProfile(null); setLikes([]); return undefined }
    getProfile(uid).then((p) => { if (alive) setProfile(p) }).catch(() => {})
    supabase.from('prompt_likes').select('prompt_id').eq('user_id', uid).then(({ data }) => { if (alive) setLikes((data || []).map((l) => l.prompt_id)) })
    return () => { alive = false }
  }, [uid])

  useEffect(() => {
    let alive = true
    setLoading(true)
    supabase.from('prompts').select('*').order('upvotes', { ascending: false }).limit(200).then(({ data, error }) => {
      if (!alive) return
      if (error) toast('Could not load prompts. Check your Supabase settings.')
      setPrompts(data || []); setLoading(false)
    })
    return () => { alive = false }
  }, [uid, toast])

  const requireAuth = () => { setAuth(true); return false }
  const patch = (id, change) => setPrompts((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)))

  const like = async (p) => {
    if (!uid) return requireAuth()
    const has = likes.includes(p.id)
    const next = Math.max(0, (p.upvotes || 0) + (has ? -1 : 1))
    setLikes(has ? likes.filter((i) => i !== p.id) : [...likes, p.id]); patch(p.id, { upvotes: next })
    const { error } = has ? await supabase.from('prompt_likes').delete().eq('user_id', uid).eq('prompt_id', p.id) : await supabase.from('prompt_likes').insert({ user_id: uid, prompt_id: p.id })
    if (error) { setLikes(likes); patch(p.id, { upvotes: p.upvotes || 0 }); toast('Could not update your vote'); return true }
    await supabase.from('prompts').update({ upvotes: next }).eq('id', p.id)
    return true
  }

  const fork = async (p) => {
    if (!uid) return requireAuth()
    const copy = { user_id: uid, title: `${p.title} (Remix)`, description: p.description, prompt_text: p.prompt_text, category: p.category, variables: p.variables, workflow_steps: p.workflow_steps, is_public: false, is_premium: false, upvotes: 0, forks_count: 0 }
    const { data, error } = await supabase.from('prompts').insert(copy).select().single()
    if (error) { toast(`Could not fork: ${error.message}`); return true }
    setPrompts((l) => [data, ...l]); patch(p.id, { forks_count: (p.forks_count || 0) + 1 })
    await supabase.from('prompts').update({ forks_count: (p.forks_count || 0) + 1 }).eq('id', p.id)
    toast('Forked to your private studio'); setSub('forked'); setTab('profile')
    return true
  }

  const run = (p) => {
    if (p.is_premium && !profile?.is_pro) { setPro(true); return }
    setPlaying(p)
  }
  const doSignOut = async () => { await signOut(); setProfile(null); setSession(null); setTab('explore'); toast('Signed out') }
  const setCredits = useCallback((n) => setProfile((p) => (p ? { ...p, credits: n } : p)), [])

  const onNeedAuth = useCallback(() => setAuth(true), [])
  const studio = useStudio({
    uid, profile, keys, toast, setCredits, onNeedAuth,
    onNeedPro: useCallback(() => setPro(true), []),
    onSaved: useCallback((row) => setPrompts((l) => [row, ...l]), [])
  })

  const shown = useMemo(() => {
    const s = q.toLowerCase()
    return prompts.filter((p) => (p.is_public || p.user_id === uid) && (cat === 'All' || p.category === cat) && (!s || `${p.title} ${p.description} ${p.category}`.toLowerCase().includes(s)))
  }, [prompts, q, cat, uid])

  const mine = prompts.filter((p) => p.user_id === uid)
  const subLists = {
    saved: prompts.filter((p) => likes.includes(p.id)),
    forked: mine.filter((p) => p.title.endsWith('(Remix)')),
    private: mine.filter((p) => !p.is_public),
    published: mine.filter((p) => p.is_public)
  }
  const grid = (list, empty) => list.length === 0 ? <div className="glass rounded-2xl p-10 text-center text-zinc-400">{empty}</div> : (
    <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">{list.map((p) => <PromptCard key={p.id} p={p} liked={likes.includes(p.id)} onLike={like} onFork={fork} onRun={run} />)}</div>
  )
  const pill = (on) => `px-3.5 py-1.5 rounded-full text-sm whitespace-nowrap border transition ${on ? 'bg-cyan/20 border-cyan text-cyan' : 'border-white/10 text-zinc-400 hover:text-white'}`

  const inStudio = tab === 'studio'
  const toolView = tab === 'arena' || tab === 'workflow'
  const toastBottom = `calc(${(inStudio && mode === 'mobile') || toolView ? 90 : 20}px + env(safe-area-inset-bottom, 0px))`

  return (
    <div className="min-h-dvh relative overflow-x-hidden">
      <div className="fixed inset-0 grid-bg pointer-events-none" />
      <div className="orb w-[440px] h-[440px] -top-24 -left-20 bg-[#00f0ff]/15" />
      <div className="orb w-[500px] h-[500px] top-1/3 -right-32 bg-[#ff007f]/15" style={{ animationDelay: '-7s' }} />
      <Navbar
        tab={tab} setTab={setTab} session={session} profile={profile}
        onAuth={() => setAuth(true)} onSignOut={doSignOut} onCreate={() => (uid ? setCreate(true) : setAuth(true))} onPro={() => setPro(true)}
        availableTabs={AVAILABLE_TABS} model={studio.model} onModelChange={studio.setModel}
        onKeys={() => setKeysOpen(true)} keysActive={keysActive}
      />

      {inStudio ? (
        <StudioView mode={mode} s={studio} prompts={prompts} loading={loading} uid={uid} keys={keys} keysActive={keysActive} onKeys={() => setKeysOpen(true)} onExplore={() => setTab('explore')} onWorkflow={run} onPro={() => setPro(true)} onNeedAuth={onNeedAuth} setCredits={setCredits} toast={toast} />
      ) : tab === 'arena' ? (
        <ArenaBattle uid={uid} keys={keys} prompts={prompts} defaultModel={studio.model} toast={toast} setCredits={setCredits} onNeedAuth={onNeedAuth} onPro={() => setPro(true)} onKeys={() => setKeysOpen(true)} />
      ) : tab === 'workflow' ? (
        <NodeWorkflow uid={uid} isPro={Boolean(profile?.is_pro)} keys={keys} prompts={prompts} defaultModel={studio.model} toast={toast} setCredits={setCredits} onNeedAuth={onNeedAuth} onPro={() => setPro(true)} onKeys={() => setKeysOpen(true)} />
      ) : (
        <>
          <main className="relative z-10 max-w-7xl mx-auto px-4 py-10">
            {!isSupabaseConfigured && <div className="glass rounded-xl p-3 mb-6 text-sm text-amber-300">Supabase environment variables are missing. Add them in Vercel to enable sign-in and data.</div>}
            <AnimatePresence mode="wait">
              <motion.div key={tab} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                {tab === 'explore' && (
                  <div className="space-y-6">
                    <div className="max-w-3xl">
                      <h1 className="font-display text-4xl sm:text-5xl font-bold text-white leading-tight">Run, remix and publish <span className="grad-text">AI prompt workflows</span></h1>
                      <p className="mt-3 text-zinc-400">Fill in the variables, chain steps together and see which engine answered.</p>
                      <div className="mt-5 flex flex-wrap gap-3">
                        <button onClick={() => setTab('studio')} className="neon-btn min-h-[44px] px-5 rounded-xl inline-flex items-center gap-2"><Sparkles size={15} />Open Overdrive Studio</button>
                        <button onClick={() => (uid ? setCreate(true) : setAuth(true))} className="ghost-btn min-h-[44px] px-5 rounded-xl inline-flex items-center gap-2"><Plus size={15} />Publish a prompt</button>
                      </div>
                    </div>
                    <div className="glass rounded-2xl p-4 space-y-3">
                      <div className="relative"><Search size={15} className="absolute left-3 top-3.5 text-zinc-500" /><input className="field pl-9" placeholder="Search prompts" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">{['All', ...CATEGORIES].map((c) => <button key={c} onClick={() => setCat(c)} className={pill(cat === c)}>{c}</button>)}</div>
                    </div>
                    {loading ? <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">{[0, 1, 2].map((i) => <div key={i} className="h-52 rounded-2xl shimmer" />)}</div> : grid(shown, 'No prompts found. Clear the search or publish the first one.')}
                  </div>
                )}
                {tab === 'profile' && (!uid ? (
                  <div className="glass rounded-2xl p-10 text-center space-y-4"><p className="text-zinc-300">Sign in to see your saved, forked and private prompts.</p><button onClick={() => setAuth(true)} className="neon-btn px-5 py-2.5 rounded-xl inline-flex items-center gap-2"><LogIn size={15} />Sign in</button></div>
                ) : (
                  <div className="space-y-6">
                    <div className="glass rounded-2xl p-5 flex items-center gap-4">
                      {profile?.avatar_url && <img src={profile.avatar_url} alt="" className="w-14 h-14 rounded-full" referrerPolicy="no-referrer" />}
                      <div className="flex-1 min-w-0"><h2 className="font-display text-2xl font-bold text-white truncate">{profile?.username || session.user.email}</h2><p className="text-sm text-zinc-400">{profile?.is_pro ? 'Pro plan' : `${profile?.credits ?? 0} credits left today`}</p></div>
                      {!profile?.is_pro && <button onClick={() => setPro(true)} className="neon-btn px-4 py-2 rounded-lg text-sm">Go Pro</button>}
                    </div>
                    <div className="flex gap-2 overflow-x-auto no-scrollbar">{Object.keys(subLists).map((k) => <button key={k} onClick={() => setSub(k)} className={pill(sub === k)}>{k[0].toUpperCase() + k.slice(1)} ({subLists[k].length})</button>)}</div>
                    {grid(subLists[sub], 'Nothing here yet. Upvote, fork or create a prompt to fill this space.')}
                  </div>
                ))}
              </motion.div>
            </AnimatePresence>
          </main>
          <footer className="relative z-10 border-t border-white/10 mt-10">
            <div className="max-w-7xl mx-auto px-4 py-8 flex flex-col md:flex-row gap-4 md:items-center justify-between text-sm text-zinc-500">
              <div className="flex gap-5 flex-wrap">{[['privacy', 'Privacy Policy'], ['terms', 'Terms of Service'], ['refund', 'Refund Policy']].map(([k, l]) => <button key={k} onClick={() => setLegal(k)} className="hover:text-white">{l}</button>)}</div>
              <span className="flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-emerald animate-pulse" />All AI engines operational</span>
              <span>© 2026 NEXUS AI</span>
            </div>
          </footer>
        </>
      )}

      <AuthModal open={auth} onClose={() => setAuth(false)} onLegal={(k) => { setAuth(false); setLegal(k) }} />
      <CreatePromptModal open={create} onClose={() => setCreate(false)} session={session} onNeedAuth={() => setAuth(true)} toast={toast} onCreated={(row) => { setPrompts((l) => [row, ...l]); if (!row.is_public) { setSub('private'); setTab('profile') } }} />
      <PlaygroundModal key={playing?.id} prompt={playing} session={session} onClose={() => setPlaying(null)} onCredits={setCredits} onNeedAuth={() => setAuth(true)} toast={toast} keys={keys} model={studio.model} onPro={() => setPro(true)} onKeys={() => setKeysOpen(true)} />
      <ProModal open={pro} onClose={() => setPro(false)} session={session} onNeedAuth={() => setAuth(true)} toast={toast} />
      <LegalModal type={legal} onClose={() => setLegal(null)} />
      <KeysModal open={keysOpen} onClose={() => setKeysOpen(false)} keys={keys} onSave={saveKeys} toast={toast} />
      <div className="fixed right-3 sm:right-5 z-[80] space-y-2 max-w-[calc(100vw-1.5rem)]" style={{ bottom: toastBottom }}>
        <AnimatePresence>{toasts.map((t) => <motion.div key={t.id} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} className="glass bg-[#0a0a12]/90 rounded-xl px-4 py-3 text-sm text-white flex items-center gap-2"><Check size={15} className="text-emerald shrink-0" /><span className="break-words min-w-0">{t.msg}</span></motion.div>)}</AnimatePresence>
      </div>
    </div>
  )
}
