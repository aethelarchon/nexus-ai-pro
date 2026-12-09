import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import Modal from './Modal.jsx'
import { supabase } from '../lib/supabase.js'
import { extractVars, CATEGORIES } from '../lib/vars.js'

const empty = { title: '', description: '', category: CATEGORIES[0], text: '', isPublic: true }

export default function CreatePromptModal({ open, onClose, session, onCreated, onNeedAuth, toast }) {
  const [f, setF] = useState(empty)
  const [steps, setSteps] = useState([])
  const [busy, setBusy] = useState(false)
  const vars = useMemo(() => [...new Set([f.text, ...steps].flatMap(extractVars))].filter((v) => v !== 'prev_output'), [f.text, steps])

  const submit = async () => {
    if (!session) { onNeedAuth(); return }
    if (!f.title.trim() || !f.text.trim()) { toast('Add a title and the prompt text'); return }
    setBusy(true)
    const row = {
      user_id: session.user.id, title: f.title.trim(), description: f.description.trim(), prompt_text: f.text.trim(), category: f.category,
      variables: vars, workflow_steps: steps.filter((s) => s.trim()).map((s, i) => ({ title: `Step ${i + 2}`, prompt: s.trim() })),
      is_public: f.isPublic, is_premium: false, upvotes: 0, forks_count: 0
    }
    const { data, error } = await supabase.from('prompts').insert(row).select().single()
    setBusy(false)
    if (error) { toast(`Could not publish: ${error.message}`); return }
    onCreated(data); setF(empty); setSteps([]); onClose(); toast(f.isPublic ? 'Published to the community' : 'Saved to your private studio')
  }

  return (
    <Modal open={open} onClose={onClose} title="Create a prompt" wide>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-3">
          <input className="field" placeholder="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <input className="field" placeholder="Short description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <select className="field" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
          <label className="flex items-center gap-2 text-sm text-zinc-300"><input type="checkbox" checked={f.isPublic} onChange={(e) => setF({ ...f, isPublic: e.target.checked })} />Publish to the community (uncheck to keep private)</label>
          <div className="text-xs text-zinc-500">Variables found: {vars.length ? vars.map((v) => <code key={v} className="mx-1 text-cyan">{`{{${v}}}`}</code>) : 'none yet. Type {{topic}} in your prompt.'}</div>
        </div>
        <div className="space-y-3">
          <textarea rows={6} className="field font-mono" placeholder="Step 1 prompt. Use {{variables}} for inputs." value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
          {steps.map((s, i) => (
            <div key={i} className="flex gap-2">
              <textarea rows={3} className="field font-mono" placeholder={`Step ${i + 2} prompt. Use {{prev_output}} for the last result.`} value={s} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? e.target.value : x)))} />
              <button onClick={() => setSteps(steps.filter((_, j) => j !== i))} aria-label="Remove step" className="text-zinc-500 hover:text-red-400"><Trash2 size={16} /></button>
            </div>
          ))}
          <button onClick={() => setSteps([...steps, ''])} className="text-sm text-cyan flex items-center gap-1.5"><Plus size={14} />Add workflow step</button>
        </div>
      </div>
      <button onClick={submit} disabled={busy} className="neon-btn w-full mt-5 py-3 rounded-xl">{busy ? 'Saving…' : f.isPublic ? 'Publish prompt' : 'Save private prompt'}</button>
    </Modal>
  )
}
