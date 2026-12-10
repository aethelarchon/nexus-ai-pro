import { Check, Crown } from 'lucide-react'
import Modal from './Modal.jsx'

const PERKS = ['Unlimited runs, no daily credit cap', 'Premium prompts and workflows', 'Longer multi-step chains', 'Priority on both AI engines']

export default function ProModal({ open, onClose, session, onNeedAuth, toast }) {
  const checkout = () => {
    if (!session) {
      onClose()
      onNeedAuth()
      return
    }
    const baseUrl = import.meta.env.VITE_LEMON_SQUEEZY_CHECKOUT_URL
    if (baseUrl) {
      const separator = baseUrl.includes('?') ? '&' : '?'
      const url = `${baseUrl}${separator}checkout[email]=${encodeURIComponent(session.user.email)}`
      window.open(url, '_blank', 'noopener,noreferrer')
    } else {
      toast('Checkout is not enabled yet. Please check back soon.')
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Upgrade to NEXUS Pro">
      <div className="flex items-center gap-2 text-violet mb-4">
        <Crown size={18} />
        <span className="font-display text-3xl font-bold text-white">
          $12<span className="text-base text-zinc-400"> / month</span>
        </span>
      </div>
      <ul className="space-y-2 mb-5">
        {PERKS.map((p) => (
          <li key={p} className="flex gap-2 text-sm text-zinc-300">
            <Check size={16} className="text-emerald shrink-0" />
            {p}
          </li>
        ))}
      </ul>
      <button onClick={checkout} className="neon-btn w-full py-3 rounded-xl">
        Upgrade with Lemon Squeezy
      </button>
      <p className="text-xs text-zinc-500 mt-3">
        Cancel anytime. 14-day refund. Payments are handled by Lemon Squeezy.
      </p>
    </Modal>
  )
    }
            
