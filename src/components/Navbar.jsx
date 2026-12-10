import { useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Sparkles, Plus, Coins, Crown, LogIn, LogOut, Compass, User, Swords, Workflow, KeyRound, Menu, X, ChevronDown, Cpu
} from 'lucide-react'

/*
  Props already passed by App.jsx (unchanged): tab, setTab, session, profile, onAuth, onSignOut, onCreate, onPro
  New OPTIONAL props (controls that need them stay hidden until they are passed):
    model, onModelChange      -> model selector
    onKeys, keysActive        -> API Key (BYOK) button
    availableTabs             -> tab ids that are wired up in App.jsx; the rest show a "Soon" badge
*/

const NAV = [
  { id: 'explore', label: 'Explore Library', short: 'Explore', icon: Compass },
  { id: 'studio', label: 'Overdrive Studio', short: 'Studio', icon: Sparkles },
  { id: 'arena', label: 'Arena Battle', short: 'Arena', icon: Swords },
  { id: 'workflow', label: 'Node Workflow', short: 'Workflow', icon: Workflow }
]
const DEFAULT_TABS = ['explore', 'studio']
const MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'openai/gpt-oss-20b', label: 'Groq GPT-OSS-20B' }
]
const OTHER_MODELS = { auto: 'Auto (Gemini, then Groq)', 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite' }

function ModelSelect({ model, onModelChange, className = '' }) {
  const known = MODELS.some((m) => m.id === model)
  return (
    <label className={`relative flex items-center ${className}`}>
      <span className="sr-only">AI model</span>
      <Cpu size={14} className="absolute left-3 text-[#00f0ff] pointer-events-none" />
      <select
        value={model}
        onChange={(e) => onModelChange(e.target.value)}
        className="ghost-btn appearance-none w-full min-h-[40px] rounded-xl pl-9 pr-8 text-sm text-white bg-black/40 focus:outline-none focus:border-[#00f0ff] truncate"
      >
        {!known && <option value={model}>{OTHER_MODELS[model] || model}</option>}
        {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
      <ChevronDown size={14} className="absolute right-3 text-zinc-500 pointer-events-none" />
    </label>
  )
}

function Avatar({ profile, size = 22 }) {
  return profile?.avatar_url
    ? <img src={profile.avatar_url} alt="" width={size} height={size} className="rounded-full shrink-0" style={{ width: size, height: size }} referrerPolicy="no-referrer" />
    : <span className="rounded-full shrink-0 grid place-items-center bg-gradient-to-br from-[#00f0ff] to-[#ff007f] text-[#05050a]" style={{ width: size, height: size }}><User size={Math.round(size * 0.6)} /></span>
}

export default function Navbar({
  tab, setTab, session, profile, onAuth, onSignOut, onCreate, onPro,
  model, onModelChange, onKeys, keysActive = false, availableTabs = DEFAULT_TABS
}) {
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef(null)

  const name = profile?.username || session?.user?.email?.split('@')[0] || 'Account'
  const email = session?.user?.email || ''
  const credits = profile?.is_pro ? 'PRO' : profile?.credits ?? '–'
  const showModel = Boolean(onModelChange && model)
  const enabled = (id) => availableTabs.includes(id)

  const go = (id) => { setTab(id); setDrawer(false); setMenu(false) }
  const act = (fn) => () => { setDrawer(false); setMenu(false); fn() }

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { setDrawer(false); setMenu(false) } }
    const onDown = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(false) }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown) }
  }, [])

  // Lock page scroll while the drawer is open, and close it if the screen grows past the mobile layout.
  useEffect(() => {
    if (!drawer) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const mq = window.matchMedia ? window.matchMedia('(min-width: 1024px)') : null
    const onChange = () => { if (mq && mq.matches) setDrawer(false) }
    if (mq) { if (mq.addEventListener) mq.addEventListener('change', onChange); else mq.addListener(onChange) }
    return () => {
      document.body.style.overflow = prev
      if (mq) { if (mq.removeEventListener) mq.removeEventListener('change', onChange); else mq.removeListener(onChange) }
    }
  }, [drawer])

  const toggle = (item, layoutId) => {
    const on = tab === item.id
    const ok = enabled(item.id)
    return (
      <button
        key={item.id}
        onClick={() => ok && go(item.id)}
        disabled={!ok}
        aria-current={on ? 'page' : undefined}
        title={ok ? item.label : `${item.label} is coming in a later release`}
        className={`relative shrink-0 min-h-[40px] px-2.5 xl:px-3 rounded-lg text-sm flex items-center gap-1.5 transition ${on ? 'text-white' : ok ? 'text-zinc-400 hover:text-white' : 'text-zinc-600 cursor-not-allowed'}`}
      >
        <item.icon size={15} className={on ? 'text-[#00f0ff]' : ''} />
        <span className="2xl:hidden">{item.short}</span>
        <span className="hidden 2xl:inline">{item.label}</span>
        {!ok && <span className="chip chip-dim !px-1.5 !py-0 text-[9px]">Soon</span>}
        {on && <motion.span layoutId={layoutId} className="absolute inset-x-2 -bottom-[11px] h-0.5 rounded bg-gradient-to-r from-[#00f0ff] to-[#ff007f] shadow-[0_0_10px_#00f0ff]" />}
      </button>
    )
  }

  return (
    <>
      <header className="sticky top-0 z-50 glass border-x-0 border-t-0">
        <div className="max-w-[1800px] mx-auto px-3 sm:px-4 h-16 flex items-center gap-2 sm:gap-3">
          <button onClick={() => go('explore')} aria-label="NEXUS AI home" className="shrink-0 flex items-center gap-2 font-display font-bold text-lg text-white">
            <span className="w-8 h-8 rounded-lg neon-btn grid place-items-center glow-cyan"><Sparkles size={16} /></span>
            <span className="leading-none whitespace-nowrap" style={{ textShadow: '0 0 18px rgba(0,240,255,0.55)' }}>NEXUS <span className="grad-text">AI</span></span>
            <span className="chip chip-magenta hidden min-[400px]:inline-flex !py-0.5">v2.0</span>
          </button>

          <nav aria-label="Primary" className="hidden lg:flex items-center gap-0.5 ml-2 min-w-0">
            {NAV.map((item) => toggle(item, 'nav-underline'))}
          </nav>

          <div className="ml-auto flex items-center gap-2 min-w-0">
            {session && (
              <span title="Credits" className="flex items-center gap-1.5 text-xs font-mono px-2.5 py-1.5 rounded-lg bg-emerald/15 text-emerald shrink-0">
                <Coins size={13} />{credits}
              </span>
            )}

            <div className="hidden lg:flex items-center gap-2">
              {showModel && <ModelSelect model={model} onModelChange={onModelChange} className="w-[170px] xl:w-[190px]" />}
              {onKeys && (
                <button onClick={onKeys} aria-label="API key (BYOK)" title="API key (BYOK)" className={`ghost-btn min-h-[40px] px-3 rounded-xl text-sm flex items-center gap-1.5 ${keysActive ? 'is-active' : ''}`}>
                  <KeyRound size={15} /><span className="hidden xl:inline">{keysActive ? 'Own key on' : 'API Key'}</span>
                </button>
              )}
              <button onClick={onCreate} aria-label="Publish prompt" className="neon-btn min-h-[40px] px-3 rounded-xl text-sm flex items-center gap-1.5">
                <Plus size={15} /><span className="hidden xl:inline">Publish Prompt</span>
              </button>
              {!profile?.is_pro && (
                <button onClick={onPro} className="hidden xl:flex ghost-btn min-h-[40px] px-3 rounded-xl text-sm items-center gap-1.5 !text-[#ff5aa8]"><Crown size={14} />Go Pro</button>
              )}
              {session ? (
                <div className="relative" ref={menuRef}>
                  <button onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu} className="ghost-btn min-h-[40px] pl-2 pr-2.5 rounded-xl flex items-center gap-1.5 text-sm text-white">
                    <Avatar profile={profile} /><ChevronDown size={13} className={`text-zinc-400 transition ${menu ? 'rotate-180' : ''}`} />
                  </button>
                  <AnimatePresence>
                    {menu && (
                      <motion.div role="menu" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.12 }} className="absolute right-0 top-full mt-2 w-64 glass-strong rounded-2xl p-2 shadow-2xl">
                        <div className="flex items-center gap-3 p-2 border-b border-white/10 mb-1">
                          <Avatar profile={profile} size={36} />
                          <div className="min-w-0"><div className="text-sm font-semibold text-white truncate">{name}</div><div className="text-xs text-zinc-500 truncate">{email}</div></div>
                        </div>
                        <button role="menuitem" onClick={() => go('profile')} className="w-full min-h-[40px] px-3 rounded-lg text-sm text-left text-zinc-300 hover:bg-white/5 hover:text-white flex items-center gap-2"><User size={14} />My Prompts</button>
                        {!profile?.is_pro && <button role="menuitem" onClick={act(onPro)} className="w-full min-h-[40px] px-3 rounded-lg text-sm text-left text-[#ff5aa8] hover:bg-white/5 flex items-center gap-2"><Crown size={14} />Go Pro</button>}
                        <button role="menuitem" onClick={act(onSignOut)} className="w-full min-h-[40px] px-3 rounded-lg text-sm text-left text-zinc-300 hover:bg-white/5 hover:text-white flex items-center gap-2"><LogOut size={14} />Sign out</button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <button onClick={onAuth} className="ghost-btn min-h-[40px] px-3 rounded-xl text-sm text-white flex items-center gap-1.5"><LogIn size={14} />Sign in</button>
              )}
            </div>

            <button onClick={() => setDrawer((v) => !v)} aria-label={drawer ? 'Close menu' : 'Open menu'} aria-expanded={drawer} className="lg:hidden ghost-btn shrink-0 w-11 h-11 rounded-xl grid place-items-center text-white">
              {drawer ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
      </header>

      {/* Drawer lives outside <header>: the header's backdrop-filter would otherwise trap fixed children. */}
      <AnimatePresence>
        {drawer && (
          <>
            <motion.button key="scrim" aria-label="Close menu" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} className="lg:hidden fixed inset-x-0 bottom-0 top-[var(--nav-h)] z-40 bg-black/70" />
            <motion.aside key="panel" role="dialog" aria-label="Menu" initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'tween', duration: 0.22 }} className="lg:hidden fixed right-0 bottom-0 top-[var(--nav-h)] z-40 w-[min(88vw,360px)] glass-strong border-r-0 overflow-y-auto overscroll-contain" style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))', paddingRight: 'env(safe-area-inset-right, 0px)' }}>
              <div className="p-4 space-y-5">
                <nav aria-label="Primary" className="space-y-1.5">
                  {NAV.map((item) => {
                    const on = tab === item.id
                    const ok = enabled(item.id)
                    return (
                      <button key={item.id} onClick={() => ok && go(item.id)} disabled={!ok} aria-current={on ? 'page' : undefined} className={`w-full min-h-[48px] px-3 rounded-xl flex items-center gap-3 text-left text-[15px] border transition ${on ? 'border-[#00f0ff]/50 bg-[#00f0ff]/10 text-white' : ok ? 'border-white/10 text-zinc-300' : 'border-white/5 text-zinc-600 cursor-not-allowed'}`}>
                        <item.icon size={18} className={on ? 'text-[#00f0ff]' : ''} />
                        <span className="flex-1 min-w-0 truncate">{item.label}</span>
                        {!ok && <span className="chip chip-dim">Soon</span>}
                      </button>
                    )
                  })}
                </nav>

                {(showModel || onKeys) && (
                  <div className="space-y-2">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500">AI engine</div>
                    {showModel && <ModelSelect model={model} onModelChange={onModelChange} className="w-full" />}
                    {onKeys && (
                      <button onClick={act(onKeys)} className={`ghost-btn w-full min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2 ${keysActive ? 'is-active' : ''}`}>
                        <KeyRound size={15} />{keysActive ? 'Own API key active' : 'API Key (BYOK)'}
                      </button>
                    )}
                  </div>
                )}

                <div className="space-y-2">
                  <button onClick={act(onCreate)} className="neon-btn w-full min-h-[48px] rounded-xl flex items-center justify-center gap-2"><Plus size={17} />Publish Prompt</button>
                  {!profile?.is_pro && <button onClick={act(onPro)} className="ghost-btn w-full min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2 !text-[#ff5aa8]"><Crown size={15} />Go Pro</button>}
                </div>

                <div className="border-t border-white/10 pt-4 space-y-2">
                  {session ? (
                    <>
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar profile={profile} size={40} />
                        <div className="min-w-0"><div className="text-sm font-semibold text-white truncate">{name}</div><div className="text-xs text-zinc-500 truncate">{email}</div></div>
                      </div>
                      <button onClick={() => go('profile')} className="ghost-btn w-full min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"><User size={15} />My Prompts</button>
                      <button onClick={act(onSignOut)} className="ghost-btn w-full min-h-[44px] rounded-xl text-sm flex items-center justify-center gap-2"><LogOut size={15} />Sign out</button>
                    </>
                  ) : (
                    <button onClick={act(onAuth)} className="ghost-btn w-full min-h-[48px] rounded-xl flex items-center justify-center gap-2 text-white"><LogIn size={16} />Sign in with Google</button>
                  )}
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
