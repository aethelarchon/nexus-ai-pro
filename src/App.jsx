import { useState, useEffect, useMemo, useCallback } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Search, Check, LogIn } from 'lucide-react'
import { supabase, getProfile, signOut, isSupabaseConfigured } from './lib/supabase.js'
import { CATEGORIES } from './lib/vars.js'
import Navbar from './components/Navbar.jsx'
import AuthModal from './components/AuthModal.jsx'
import PlaygroundModal from './components/PlaygroundModal.jsx'
import CreatePromptModal from './components/CreatePromptModal.jsx'
import LegalModal from './components/LegalModal.jsx'
import ProModal from './components/ProModal.jsx'
import PromptCard from './components/PromptCard.jsx'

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
  const [toasts, setToasts] = useState([])

  const toast = useCallback((msg) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, msg }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3000)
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
  const setCredits = (n) => setProfile((p) => (p ? { ...p, credits: n } : p))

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

  return (
    <div className="min-h-screen relative">
      <div className="fixed inset-0 grid-bg pointer-events-none" />
      <div className="orb w-[440px] h-[440px] -top-24 -left-20 bg-cyan/20" />
      <div className="orb w-[500px] h-[500px] top-1/3 -right-32 bg-violet/20" style={{ animationDelay: '-7s' }} />
      <Navbar tab={tab} setTab={setTab} session={session} profile={profile} onAuth={() => setAuth(true)} onSignOut={doSignOut} onCreate={() => (uid ? setCreate(true) : setAuth(true))} onPro={() => setPro(true)} />
      <main className="relative z-10 max-w-7xl mx-auto px-4 py-10">
        {!isSupabaseConfigured && <div className="glass rounded-xl p-3 mb-6 text-sm text-amber-300">Supabase environment variables are missing. Add them in Vercel to enable sign-in and data.</div>}
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            {tab === 'explore' && (
              <div className="space-y-6">
                <div className="max-w-3xl">
                  <h1 className="font-display text-4xl sm:text-5xl font-bold text-white leading-tight">Run, remix and publish <span className="grad-text">AI prompt workflows</span></h1>
                  <p className="mt-3 text-zinc-400">Fill in the variables, chain steps together and see which engine answered.</p>
                </div>
                <div className="glass rounded-2xl p-4 space-y-3">
                  <div className="relative"><Search size={15} className="absolute left-3 top-3.5 text-zinc-500" /><input className="field pl-9" placeholder="Search prompts" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                  <div className="flex gap-2 overflow-x-auto pb-1">{['All', ...CATEGORIES].map((c) => <button key={c} onClick={() => setCat(c)} className={pill(cat === c)}>{c}</button>)}</div>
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
                  <div className="flex-1"><h2 className="font-display text-2xl font-bold text-white">{profile?.username || session.user.email}</h2><p className="text-sm text-zinc-400">{profile?.is_pro ? 'Pro plan' : `${profile?.credits ?? 0} credits left today`}</p></div>
                  {!profile?.is_pro && <button onClick={() => setPro(true)} className="neon-btn px-4 py-2 rounded-lg text-sm">Go Pro</button>}
                </div>
                <div className="flex gap-2 overflow-x-auto">{Object.keys(subLists).map((k) => <button key={k} onClick={() => setSub(k)} className={pill(sub === k)}>{k[0].toUpperCase() + k.slice(1)} ({subLists[k].length})</button>)}</div>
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
      <AuthModal open={auth} onClose={() => setAuth(false)} onLegal={(k) => { setAuth(false); setLegal(k) }} />
      <CreatePromptModal open={create} onClose={() => setCreate(false)} session={session} onNeedAuth={() => setAuth(true)} toast={toast} onCreated={(row) => { setPrompts((l) => [row, ...l]); if (!row.is_public) { setSub('private'); setTab('profile') } }} />
      <PlaygroundModal key={playing?.id} prompt={playing} session={session} onClose={() => setPlaying(null)} onCredits={setCredits} onNeedAuth={() => setAuth(true)} toast={toast} />
      <ProModal open={pro} onClose={() => setPro(false)} session={session} onNeedAuth={() => setAuth(true)} toast={toast} />
      <LegalModal type={legal} onClose={() => setLegal(null)} />
      <div className="fixed bottom-5 right-5 z-[80] space-y-2">
        <AnimatePresence>{toasts.map((t) => <motion.div key={t.id} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} className="glass bg-[#0a0a12]/90 rounded-xl px-4 py-3 text-sm text-white flex items-center gap-2"><Check size={15} className="text-emerald" />{t.msg}</motion.div>)}</AnimatePresence>
      </div>
    </div>
  )
}
