import Modal from './Modal.jsx'

const DOCS = {
  privacy: { title: 'Privacy Policy', body: [
    ['What we collect', 'When you sign in with Google we receive your email address, display name and profile picture. We also store the prompts you create, your upvotes and your credit balance.'],
    ['How we use it', 'We use this data to run the service: authenticating you, saving your prompts, enforcing credit and rate limits, and keeping the service secure. We do not sell your personal data.'],
    ['AI processing', 'Text you submit to the playground is sent to Google (Gemini) or Groq to generate a response. Do not submit secrets or sensitive personal data. We do not use your prompts to train models.'],
    ['Processors', 'We rely on Supabase (database and authentication), Vercel (hosting), Upstash (rate limiting), Google, Groq and Paddle (payments). Each processes data only to provide its service.'],
    ['Your rights', 'You can request access to, correction of or deletion of your data at any time by emailing the support address shown on this site. Deleting your account removes your profile and private prompts.']
  ] },
  terms: { title: 'Terms of Service', body: [
    ['Using NEXUS AI', 'You must be at least 16 years old and provide accurate account details. You are responsible for activity on your account.'],
    ['Acceptable use', 'Do not use the service to break the law, generate harmful or deceptive content, infringe intellectual property, attack the service or bypass credit and rate limits.'],
    ['Your content', 'You keep ownership of the prompts you publish. By publishing publicly you grant other users a license to view, run and fork them on NEXUS AI.'],
    ['AI output', 'Outputs are generated automatically and may be inaccurate. Review them before relying on them. We provide the service as is, without warranties, and our liability is limited to the amount you paid in the previous 12 months.'],
    ['Credits and Pro', 'Free accounts receive 5 credits that reset every 24 hours. Pro removes credit limits and unlocks premium prompts. We may suspend accounts that abuse the service.']
  ] },
  refund: { title: 'Refund Policy', body: [
    ['Pro subscriptions', 'Pro is billed by our payment provider, Paddle, who acts as the merchant of record. You can cancel at any time and keep access until the end of the paid period.'],
    ['14-day refund', 'If you are not satisfied, request a full refund within 14 days of your first payment or renewal and we will approve it, no questions asked.'],
    ['After 14 days', 'Payments older than 14 days are refundable only where required by law or where the service was unavailable for a significant period.'],
    ['How to request', 'Email the support address shown on this site from your account email, or request a refund through Paddle using your receipt. Approved refunds are returned to the original payment method.']
  ] }
}

export default function LegalModal({ type, onClose }) {
  const doc = DOCS[type]
  return (
    <Modal open={!!doc} onClose={onClose} title={doc?.title || ''} wide>
      <div className="space-y-4 max-h-[65vh] overflow-auto pr-1">
        <p className="text-xs text-zinc-500">Last updated: December 2026</p>
        {doc?.body.map(([h, t]) => (<section key={h}><h4 className="font-display font-semibold text-white mb-1">{h}</h4><p className="text-sm text-zinc-400 leading-relaxed">{t}</p></section>))}
      </div>
    </Modal>
  )
}
