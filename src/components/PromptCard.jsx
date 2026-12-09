import { Play, GitFork, ArrowBigUp, Lock, Crown, Layers, Braces } from 'lucide-react'
import { extractVars, asArray } from '../lib/vars.js'

export default function PromptCard({ p, liked, onLike, onFork, onRun }) {
  const vars = extractVars(p.prompt_text).length
  const steps = asArray(p.workflow_steps).length
  return (
    <article className="glass rounded-2xl p-5 flex flex-col gap-3 hover:border-cyan/40 transition">
      <div className="flex items-center gap-2 text-[11px] font-mono">
        <span className="px-2 py-1 rounded-md bg-violet/15 text-violet">{p.category || 'General'}</span>
        {!p.is_public && <span className="flex items-center gap-1 text-zinc-400"><Lock size={11} />Private</span>}
        {p.is_premium && <span className="flex items-center gap-1 text-amber-300"><Crown size={11} />Pro</span>}
      </div>
      <h3 className="font-display text-lg font-semibold text-white leading-snug">{p.title}</h3>
      <p className="text-sm text-zinc-400 flex-1 line-clamp-3">{p.description || p.prompt_text}</p>
      <div className="flex gap-4 text-xs text-zinc-500">
        <span className="flex items-center gap-1"><Braces size={12} />{vars} variables</span>
        <span className="flex items-center gap-1"><Layers size={12} />{steps + 1} steps</span>
        <span className="flex items-center gap-1"><GitFork size={12} />{p.forks_count || 0}</span>
      </div>
      <div className="flex gap-2">
        <button onClick={() => onRun(p)} className="neon-btn flex-1 flex items-center justify-center gap-2 rounded-lg py-2 text-sm"><Play size={14} />Run</button>
        <button onClick={() => onLike(p)} aria-pressed={liked} aria-label="Upvote" className={`px-3 rounded-lg glass flex items-center gap-1 text-sm ${liked ? 'text-emerald border-emerald/40' : 'text-zinc-300'}`}><ArrowBigUp size={16} fill={liked ? 'currentColor' : 'none'} />{p.upvotes || 0}</button>
        <button onClick={() => onFork(p)} aria-label="Fork and remix" className="px-3 rounded-lg glass text-zinc-300 hover:text-white"><GitFork size={15} /></button>
      </div>
    </article>
  )
}
