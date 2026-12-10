import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Zap, Mic, MicOff, History, Loader2, RotateCcw, Trash2, AlertTriangle } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { extractVars } from '../lib/vars.js'

/*
  Props (names match the useStudio() hook in App.jsx, so they can be passed straight through):
    text, setText        prompt string + its setter
    vals, setVals        variable values object + its setter
    model                'auto' | 'gemini-2.5-flash' | 'gemini-3.5-flash-lite' | 'openai/gpt-oss-20b'
    keys                 optional { gemini, groq } BYOK keys (falls back to the nexus:byok:* localStorage entries)
    uid, onNeedAuth, toast, setCredits   same as in App.jsx
    onRun                called on Ctrl/Cmd+Enter
    disabled             true while a run is in flight
    historyKey           scopes the version history in localStorage
    maxLength            prompt length cap (server limit is 12000)
*/

const MAX_BOOST = 6000
const MAX_VERSIONS = 20
const HISTORY_PREFIX = 'nexus:prompt-history:'
const KEY_STORE = { gemini: 'nexus:byok:gemini', groq: 'nexus:byok:groq' }

const readHistory = (key) => {
  try {
    const list = JSON.parse(window.localStorage.getItem(HISTORY_PREFIX + key) || '[]')
    return Array.isArray(list) ? list.filter((v) => v && typeof v.text === 'string' && typeof v.t === 'number') : []
  } catch { return [] }
}
const writeHistory = (key, list) => {
  try { window.localStorage.setItem(HISTORY_PREFIX + key, JSON.stringify(list)) } catch {
    /* storage full or blocked: history just will not persist */
  }
}
const readLocalKey = (name) => {
  try { return window.localStorage.getItem(KEY_STORE[name]) || '' } catch { return '' }
}

function resolveKeys(keys, model) {
  const all = keys || { gemini: readLocalKey('gemini'), groq: readLocalKey('groq') }
  if (!model || model === 'auto') return all
  return model.startsWith('gemini') ? { gemini: all.gemini } : { groq: all.groq }
}

async function postBoost(rawPrompt, model, keys) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) { const e = new Error('Sign in to boost prompts.'); e.status = 401; throw e }
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
  if (keys?.gemini) headers['x-gemini-key'] = keys.gemini
  if (keys?.groq) headers['x-groq-key'] = keys.groq
  const body = { rawPrompt, ...(model && model !== 'auto' ? { model } : { engine: 'auto' }) }
  let res
  try {
    res = await fetch('/api/boost', { method: 'POST', headers, body: JSON.stringify(body) })
  } catch {
    const e = new Error('Network error. Check your connection and try again.')
    e.status = 0
    throw e
  }
  const raw = await res.text()
  let parsed = {}
  try { parsed = JSON.parse(raw) } catch { parsed = {} }
  if (!res.ok) {
    const e = new Error(parsed.error || (res.status === 504 || res.status === 502 ? 'The server took too long to answer. Try again.' : `Boost failed (${res.status})`))
    e.status = res.status
    e.credits = parsed.credits
    throw e
  }
  return parsed
}

const VOICE_ERRORS = {
  'not-allowed': 'Microphone access was blocked. Allow it in your browser settings and try again.',
  'service-not-allowed': 'Microphone access was blocked. Allow it in your browser settings and try again.',
  'no-speech': 'No speech detected. Tap the mic and try again.',
  'audio-capture': 'No microphone was found on this device.',
  network: 'Voice recognition needs an internet connection.',
  'language-not-supported': 'Your language is not supported by voice input in this browser.'
}

export default function PromptEditor({
  text, setText, vals, setVals, model = 'auto', keys, uid,
  onNeedAuth = () => {}, toast = () => {}, setCredits = () => {}, onRun = () => {},
  disabled = false, historyKey = 'studio', maxLength = 12000
}) {
  const [boosting, setBoosting] = useState(false)
  const [error, setError] = useState('')
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [voiceError, setVoiceError] = useState('')
  const [history, setHistory] = useState([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const recRef = useRef(null)
  const textRef = useRef(text)
  textRef.current = text

  const voiceSupported = useMemo(() => typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition), [])
  const names = useMemo(() => extractVars(text).filter((n) => n !== 'prev_output'), [text])

  /* ---------------- Version history ---------------- */
  useEffect(() => { setHistory(readHistory(historyKey)) }, [historyKey])

  const pushVersion = useCallback((value, label) => {
    if (!value || !value.trim()) return
    const list = readHistory(historyKey)
    if (list.some((v) => v.text === value)) return
    const next = [{ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, t: Date.now(), text: value, label }, ...list].slice(0, MAX_VERSIONS)
    writeHistory(historyKey, next)
    setHistory(next)
  }, [historyKey])

  // Autosave a version 1.5s after the last keystroke.
  useEffect(() => {
    const timer = setTimeout(() => pushVersion(text, 'Edit'), 1500)
    return () => clearTimeout(timer)
  }, [text, pushVersion])

  const restore = (v) => {
    pushVersion(text, 'Before restore')
    setText(v.text)
    setHistoryOpen(false)
    toast('Version restored')
  }
  const clearHistory = () => { writeHistory(historyKey, []); setHistory([]); setHistoryOpen(false); toast('History cleared') }

  /* ---------------- Magic Boost ---------------- */
  const boost = async () => {
    if (boosting || disabled) return
    if (!uid) { onNeedAuth(); return }
    const raw = text.trim()
    if (raw.length < 3) { toast('Type a rough idea first'); return }
    if (raw.length > MAX_BOOST) { toast(`Too long to boost (max ${MAX_BOOST} characters)`); return }
    setBoosting(true)
    setError('')
    try {
      pushVersion(text, 'Before boost')
      const r = await postBoost(raw, model, resolveKeys(keys, model))
      if (!r.boostedPrompt) throw new Error('Boost returned nothing. Try again.')
      setText(r.boostedPrompt)
      if (typeof r.credits === 'number') setCredits(r.credits)
      toast(`Prompt boosted. ${r.variables?.length || 0} variables detected`)
    } catch (e) {
      setError(e.message)
      if (typeof e.credits === 'number') setCredits(e.credits)
    } finally {
      setBoosting(false)
    }
  }

  /* ---------------- Voice-to-Prompt ---------------- */
  const stopVoice = useCallback(() => { if (recRef.current) recRef.current.stop() }, [])
  useEffect(() => () => { if (recRef.current) recRef.current.abort() }, [])

  const toggleVoice = () => {
    if (listening) { stopVoice(); return }
    const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null
    if (!SR) { setVoiceError('Voice input is not supported in this browser. Try Chrome, Edge or Safari.'); return }
    setVoiceError('')
    const rec = new SR()
    rec.continuous = true
    rec.interimResults = true
    rec.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US'
    rec.onstart = () => setListening(true)
    rec.onresult = (e) => {
      let finalText = ''
      let interimText = ''
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const r = e.results[i]
        if (r.isFinal) finalText += r[0].transcript
        else interimText += r[0].transcript
      }
      setInterim(interimText)
      if (finalText.trim()) {
        const cur = textRef.current || ''
        const sep = cur && !/\s$/.test(cur) ? ' ' : ''
        const next = (cur + sep + finalText.trim()).slice(0, maxLength)
        textRef.current = next
        setText(next)
      }
    }
    rec.onerror = (e) => {
      if (e.error === 'aborted') return
      setVoiceError(VOICE_ERRORS[e.error] || 'Voice input stopped unexpectedly. Try again.')
    }
    rec.onend = () => { setListening(false); setInterim(''); recRef.current = null }
    recRef.current = rec
    try { rec.start() } catch {
      recRef.current = null
      setVoiceError('Could not start the microphone. Try again.')
    }
  }

  const onKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); onRun() } }
  const over = text.length > maxLength
  const fmt = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={boost} disabled={boosting || disabled} className="neon-btn min-h-[40px] px-3.5 rounded-xl text-sm flex items-center gap-1.5">
          {boosting ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}
          {boosting ? 'Boosting…' : 'Magic Boost'}
        </button>
        <button
          onClick={toggleVoice}
          disabled={!voiceSupported}
          aria-pressed={listening}
          title={voiceSupported ? (listening ? 'Stop listening' : 'Dictate your prompt') : 'Voice input is not supported in this browser'}
          className={`ghost-btn min-h-[40px] px-3.5 rounded-xl text-sm flex items-center gap-1.5 ${listening ? 'is-active animate-pulse' : ''}`}
          style={listening ? { boxShadow: '0 0 22px rgba(255,0,127,0.55)' } : undefined}
        >
          {listening ? <MicOff size={15} /> : <Mic size={15} />}
          <span className="sm:hidden">{listening ? 'Stop' : 'Voice'}</span>
          <span className="hidden sm:inline">{listening ? 'Stop listening' : 'Voice-to-Prompt'}</span>
        </button>
        <button onClick={() => setHistoryOpen((v) => !v)} aria-expanded={historyOpen} className={`ghost-btn min-h-[40px] px-3.5 rounded-xl text-sm flex items-center gap-1.5 ml-auto ${historyOpen ? 'is-active' : ''}`}>
          <History size={15} />History <span className="font-mono text-xs text-zinc-500">{history.length}</span>
        </button>
      </div>

      {listening && (
        <div className="flex items-start gap-2 rounded-xl border border-[#ff007f]/40 bg-[#ff007f]/[0.07] px-3 py-2 text-sm" role="status" aria-live="polite">
          <span className="relative mt-1.5 flex w-2.5 h-2.5 shrink-0">
            <span className="absolute inset-0 rounded-full bg-[#ff007f] animate-ping opacity-75" />
            <span className="relative w-2.5 h-2.5 rounded-full bg-[#ff007f]" style={{ boxShadow: '0 0 10px #ff007f' }} />
          </span>
          <span className="min-w-0 break-words text-zinc-300">Listening… <span className="italic text-zinc-500">{interim}</span></span>
        </div>
      )}
      {!voiceSupported && <p className="text-xs text-zinc-500">Voice-to-Prompt needs Chrome, Edge or Safari. You can still type your prompt.</p>}
      {voiceError && <p className="flex gap-2 text-xs text-[#ff7ab5] break-words"><AlertTriangle size={14} className="shrink-0 mt-0.5" />{voiceError}</p>}
      {error && <p className="flex gap-2 text-xs text-[#ff7ab5] break-words"><AlertTriangle size={14} className="shrink-0 mt-0.5" />{error}</p>}

      {historyOpen && (
        <div className="rounded-xl border border-white/10 bg-black/40">
          <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
            <span className="text-[11px] uppercase tracking-wider text-zinc-500">Tap a version to restore it</span>
            {history.length > 0 && <button onClick={clearHistory} className="text-xs text-zinc-500 hover:text-[#ff5aa8] flex items-center gap-1"><Trash2 size={12} />Clear</button>}
          </div>
          <div className="max-h-52 overflow-y-auto scroll-thin p-1.5 space-y-1">
            {history.length === 0 && <p className="text-sm text-zinc-500 p-2">No versions yet. Your edits are saved automatically as you type.</p>}
            {history.map((v) => (
              <button key={v.id} onClick={() => restore(v)} className="w-full min-w-0 text-left p-2.5 rounded-lg hover:bg-white/5 border border-transparent hover:border-[#00f0ff]/30 transition">
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <RotateCcw size={11} className="text-[#00f0ff] shrink-0" />
                  <span className="text-zinc-400">{fmt(v.t)}</span>
                  <span className="chip chip-dim">{v.label}</span>
                  <span className="ml-auto text-zinc-600 shrink-0">{v.text.length} ch</span>
                </div>
                <div className="mt-1 text-xs text-zinc-300 truncate">{v.text.replace(/\s+/g, ' ').slice(0, 90)}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <textarea
          rows={10}
          className="field font-mono leading-relaxed resize-y min-h-[200px]"
          placeholder="Write a rough idea, then tap Magic Boost. Use {{variables}} for inputs that change."
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          aria-label="Prompt"
        />
        <div className="flex justify-between mt-1 text-[11px] font-mono">
          <span className="text-zinc-500">{names.length} {names.length === 1 ? 'variable' : 'variables'} detected</span>
          <span className={over ? 'text-[#ff007f]' : 'text-zinc-500'}>{text.length}/{maxLength}</span>
        </div>
      </div>

      {names.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-zinc-500">Variables</div>
          {names.map((n) => (
            <label key={n} className="block text-xs text-zinc-400">
              <span className="text-[#00f0ff] font-mono">{`{{${n}}}`}</span>
              <textarea rows={2} className="field mt-1" value={vals[n] || ''} onChange={(e) => setVals({ ...vals, [n]: e.target.value })} />
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
