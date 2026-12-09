import { useState } from 'react'
import Modal from './Modal.jsx'
import { signInWithGoogle, isSupabaseConfigured } from '../lib/supabase.js'

export default function AuthModal({ open, onClose, onLegal }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const go = async () => {
    setError(''); setBusy(true)
    const { error: e } = await signInWithGoogle()
    if (e) { setError(e.message); setBusy(false) }
  }
  return (
    <Modal open={open} onClose={onClose} title="Sign in to NEXUS AI">
      <p className="text-sm text-zinc-400 mb-5">Run prompts, save favorites, remix community work and publish your own. New accounts start with 5 free credits every day.</p>
      <button onClick={go} disabled={busy || !isSupabaseConfigured} className="w-full flex items-center justify-center gap-3 py-3 rounded-xl bg-white text-black font-semibold disabled:opacity-60">
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>
        {busy ? 'Redirecting…' : 'Continue with Google'}
      </button>
      {!isSupabaseConfigured && <p className="text-xs text-amber-300 mt-3">Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.</p>}
      {error && <p className="text-xs text-red-400 mt-3">{error}</p>}
      <p className="text-xs text-zinc-500 mt-4">By continuing you accept the <button className="underline" onClick={() => onLegal('terms')}>Terms of Service</button> and <button className="underline" onClick={() => onLegal('privacy')}>Privacy Policy</button>.</p>
    </Modal>
  )
}
