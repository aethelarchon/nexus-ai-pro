import { motion } from 'framer-motion'
import { Sparkles, Plus, Coins, Crown, LogIn, LogOut, Compass, User } from 'lucide-react'

export default function Navbar({ tab, setTab, session, profile, onAuth, onSignOut, onCreate, onPro }) {
  const tabs = [{ id: 'explore', label: 'Explore', icon: Compass }, { id: 'profile', label: 'My Studio', icon: User }]
  const name = profile?.username || session?.user?.email?.split('@')[0]
  return (
    <header className="sticky top-0 z-50 glass border-x-0 border-t-0">
      <div className="max-w-7xl mx-auto px-3 sm:px-4 h-16 flex items-center gap-2 sm:gap-3">
        <button onClick={() => setTab('explore')} className="font-display font-bold text-lg text-white flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg neon-btn grid place-items-center"><Sparkles size={15} /></span>
          <span className="hidden xs:inline sm:inline">NEXUS<span className="grad-text">AI</span></span>
        </button>
        <nav className="flex ml-2 sm:ml-5 gap-1">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={`relative px-2.5 sm:px-3 py-2 text-sm rounded-lg flex items-center gap-1.5 ${tab === t.id ? 'text-white' : 'text-zinc-400 hover:text-white'}`}>
              <t.icon size={14} /><span className="hidden sm:inline">{t.label}</span>
              {tab === t.id && <motion.span layoutId="navline" className="absolute inset-x-2 -bottom-[13px] h-0.5 bg-cyan rounded" />}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {session && (
            <span title="Credits" className="flex items-center gap-1.5 text-xs font-mono px-2.5 py-1.5 rounded-lg bg-emerald/15 text-emerald">
              <Coins size={13} />{profile?.is_pro ? 'PRO' : profile?.credits ?? '–'}
            </span>
          )}
          {!profile?.is_pro && <button onClick={onPro} className="hidden sm:flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg glass text-violet hover:border-violet/50"><Crown size={14} />Go Pro</button>}
          <button onClick={onCreate} className="neon-btn flex items-center gap-1.5 rounded-lg text-sm px-3 py-2"><Plus size={15} /><span className="hidden sm:inline">New prompt</span></button>
          {session ? (
            <button onClick={onSignOut} title={`Sign out ${name || ''}`} className="glass rounded-lg px-2.5 py-2 text-zinc-300 hover:text-white flex items-center gap-2">
              {profile?.avatar_url ? <img src={profile.avatar_url} alt="" className="w-5 h-5 rounded-full" referrerPolicy="no-referrer" /> : <LogOut size={14} />}
              <span className="hidden md:inline text-sm">Sign out</span>
            </button>
          ) : (
            <button onClick={onAuth} className="glass rounded-lg px-3 py-2 text-sm text-white flex items-center gap-1.5 hover:border-cyan/50"><LogIn size={14} />Sign in</button>
          )}
        </div>
      </div>
    </header>
  )
}
