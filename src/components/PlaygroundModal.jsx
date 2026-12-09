import { useMemo, useState } from 'react'
import { Copy, Check, Play, Loader2 } from 'lucide-react'
import Modal from './Modal.jsx'
import { generate } from '../lib/supabase.js'
import { extractVars, fillVars, asArray } from '../lib/vars.js'

export default function PlaygroundModal({ prompt, session, onClose, onCredits, onNeedAuth, toast }) {
  const steps = useMemo(() => {
    if (!prompt) return []
    const extra = asArray(prompt.workflow_steps).map((s, i) => ({ title: s.title || `Step ${i + 2}`, prompt: s.prompt || '' }))
    return [{ title: 'Step 1', prompt: prompt.prompt_text }, ...extra]
  }, [prompt])
  const names = useMemo(() => [...new Set(steps.flatMap((s) => extractVars(s.prompt)))].filter((n) => n !== 'prev_output'), [steps])
  const [values, setValues] = useState({})
  const [results, setResults] = useState([])
  const [running, setRunning] = useState(false)
  const [current, setCurrent] = useState(0)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(-1)

  const run = async () => {
    if (!session) { onNeedAuth(); return }
    const missing = names.filter((n) => !(values[n] || '').trim())
    if (missing.length) { setError(`Fill in: ${missing.join(', ')}`); return }
    setError(''); setResults([]); setRunning(true)
    let prev = ''
    const out = []
    for (let i = 0; i < steps.length; i += 1) {
      setCurrent(i)
      try {
        const r = await generate({ prompt: fillVars(steps[i].prompt, { ...values, prev_output: prev }) })
        prev = r.output
        out.push({ ...r, title: steps[i].title })
        setResults([...out])
        if (typeof r.credits === 'number') onCredits(r.credits)
      } catch (e) {
        setError(e.message)
        if (typeof e.credits === 'number') onCredits(e.credits)
        break
      }
    }
    setRunning(false)
  }
  const copy = async (text, i) => {
    try { await navigator.clipboard.writeText(text); setCopied(i); toast('Output copied'); setTimeout(() => setCopied(-1), 1500) } catch { toast('Copy failed. Select the text manually.') }
  }

  return (
    <Modal open={!!prompt} onClose={onClose} title={prompt?.title || 'Playground'} wide>
      <div className="grid md:grid-cols-2 gap-5">
        <div className="space-y-3">
          <pre className="whitespace-pre-wrap font-mono text-xs bg-black/50 border border-white/10 rounded-xl p-3 max-h-40 overflow-auto text-zinc-300">{steps.map((s, i) => (steps.length > 1 ? `[${s.title}]\n` : '') + s.prompt + (i < steps.length - 1 ? '\n\n' : '')).join('')}</pre>
          {names.length === 0 && <p className="text-sm text-zinc-500">This prompt has no variables. Press run.</p>}
          {names.map((n) => (
            <label key={n} className="block text-xs text-zinc-400">{n.replace(/_/g, ' ')}
              <textarea rows={2} className="field mt-1" value={values[n] || ''} onChange={(e) => setValues({ ...values, [n]: e.target.value })} />
            </label>
          ))}
          {steps.length > 1 && <p className="text-xs text-zinc-500">Each step receives the previous step&apos;s result as {'{{prev_output}}'}. Running uses {steps.length} credits.</p>}
          <button onClick={run} disabled={running} className="neon-btn w-full flex items-center justify-center gap-2 rounded-xl py-3">
            {running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}{running ? `Running step ${current + 1} of ${steps.length}…` : 'Run prompt'}
          </button>
          {error && <p className="text-sm text-red-400">{error}</p>}
        </div>
        <div className="space-y-3 min-h-[200px]">
          {results.length === 0 && !running && <p className="text-sm text-zinc-500">Results appear here with the engine that answered.</p>}
          {results.map((r, i) => (
            <div key={i} className="bg-black/50 border border-white/10 rounded-xl p-3">
              <div className="flex items-center justify-between mb-2 text-xs">
                <span className="text-zinc-400">{r.title}</span>
                <span className={`px-2 py-0.5 rounded font-mono ${r.engine === 'gemini' ? 'bg-cyan/15 text-cyan' : 'bg-violet/15 text-violet'}`}>{r.engine === 'gemini' ? 'Gemini 2.5 Flash' : 'Groq Llama 3.3'}</span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-sm text-zinc-200 max-h-72 overflow-auto">{r.output}</pre>
              <button onClick={() => copy(r.output, i)} className="mt-2 text-xs flex items-center gap-1.5 text-emerald">{copied === i ? <Check size={13} /> : <Copy size={13} />}{copied === i ? 'Copied' : 'Copy output'}</button>
            </div>
          ))}
          {running && <div className="h-24 rounded-xl shimmer" />}
        </div>
      </div>
    </Modal>
  )
}
