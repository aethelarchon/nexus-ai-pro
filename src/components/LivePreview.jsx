import { useState, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Monitor, Smartphone, Maximize2, Copy, Download, Code, Eye, X, Check, ShieldCheck } from 'lucide-react'

/*
  Props:
    output     AI output string (markdown with fenced blocks, or raw HTML)
    title      used for the download filename and iframe title
    running    true while the model is still working (shows a skeleton)
    toast      optional (message) => void
    layout     'auto' (side by side when wide, Code/Preview tabs when narrow) | 'split' | 'tabs'
*/

const CSP = [
  "default-src 'none'",
  'img-src data: blob: https:',
  'media-src data: blob: https:',
  'font-src data: https:',
  "style-src 'unsafe-inline' https:",
  "script-src 'unsafe-inline' https://cdn.tailwindcss.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'"
].join('; ')

const FENCE_RE = /```([\w+#.-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g
const FULL_DOC_RE = /<!doctype html|<html[\s>]/i
const UNTAGGED_HTML_RE = /^\s*<(!doctype|html|div|section|main|svg|body|header|nav|style|script|canvas|button|form|ul|ol|p|h[1-6]|span|a|img|table|article|footer|aside)\b/i
const TW_UTILITY_RE = /^(?:[a-z-]+:)*(?:flex|grid|block|inline-flex|hidden|container|relative|absolute|fixed|rounded(?:-\w+)?|shadow(?:-\w+)?|border(?:-\w+)?|(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|space-[xy]|w|h|min-h|max-w)-(?:\d+|px|auto|full|screen|\[[^\]]+\])|bg-[\w/[\]#-]+|text-(?:xs|sm|base|lg|xl|[2-9]xl|center|left|right|white|black|[a-z]+-\d{2,3})|font-(?:bold|semibold|medium|light|mono|sans)|items-\w+|justify-\w+|grid-cols-\d+|col-span-\d+|flex-(?:col|row|wrap)|transition(?:-\w+)?|hover:[\w:/[\]#-]+|from-[\w-]+|to-[\w-]+|via-[\w-]+)$/

function classify(lang, code) {
  const l = lang.toLowerCase()
  if (['html', 'htm', 'xhtml', 'svg', 'tailwind', 'tailwindcss'].includes(l)) return 'html'
  if (l === 'css') return 'css'
  if (['js', 'javascript', 'mjs'].includes(l)) return 'js'
  if (l === '' && UNTAGGED_HTML_RE.test(code)) return 'html'
  return 'other'
}

function looksLikeTailwind(html) {
  if (!html) return false
  const classes = []
  const re = /class(?:Name)?\s*=\s*["']([^"']+)["']/gi
  let m
  while ((m = re.exec(html)) !== null) classes.push(...m[1].split(/\s+/))
  const hits = new Set(classes.filter((c) => c && TW_UTILITY_RE.test(c)))
  return hits.size >= 4
}

export function extractCode(output) {
  const text = String(output || '')
  const parts = { html: [], css: [], js: [] }
  let tailwind = false
  let found = false
  const re = new RegExp(FENCE_RE.source, 'g')
  let m
  while ((m = re.exec(text)) !== null) {
    const lang = m[1] || ''
    const code = m[2].replace(/\s+$/, '')
    if (!code.trim()) continue
    const kind = classify(lang, code)
    if (kind === 'other') continue
    parts[kind].push(code)
    found = true
    if (/^tailwind/i.test(lang)) tailwind = true
  }
  if (!found) {
    const raw = text.trim()
    const start = raw.search(/<!doctype html|<html[\s>]/i)
    if (start !== -1) {
      const end = raw.toLowerCase().lastIndexOf('</html>')
      parts.html.push(end !== -1 ? raw.slice(start, end + 7) : raw.slice(start))
      found = true
    } else if (/^<[a-zA-Z!]/.test(raw) && /<\/[a-zA-Z]/.test(raw)) {
      parts.html.push(raw)
      found = true
    }
  }
  const fullDoc = parts.html.find((h) => FULL_DOC_RE.test(h))
  const html = fullDoc || parts.html.join('\n\n')
  if (!tailwind) tailwind = looksLikeTailwind(html)
  return { found, html, css: parts.css.join('\n\n'), js: parts.js.join('\n\n'), tailwind, fullDoc: Boolean(fullDoc) }
}

export function buildDoc(code, sandboxed) {
  const css = code.css ? `<style>\n${code.css.replace(/<\/style/gi, '<\\/style')}\n</style>` : ''
  const js = code.js ? `<script>\n${code.js.replace(/<\/script/gi, '<\\/script')}\n</script>` : ''
  const needsTw = code.tailwind && !/cdn\.tailwindcss\.com/i.test(code.html)
  const needsViewport = !/name=["']viewport["']/i.test(code.html)
  const head = [
    sandboxed ? `<meta http-equiv="Content-Security-Policy" content="${CSP}">` : '',
    '<meta charset="utf-8">',
    needsViewport ? '<meta name="viewport" content="width=device-width, initial-scale=1">' : '',
    needsTw ? '<script src="https://cdn.tailwindcss.com"></script>' : '',
    css
  ].filter(Boolean).join('\n')

  if (code.fullDoc) {
    let doc = code.html
    if (/<head[^>]*>/i.test(doc)) doc = doc.replace(/<head[^>]*>/i, (tag) => `${tag}\n${head}`)
    else if (/<html[^>]*>/i.test(doc)) doc = doc.replace(/<html[^>]*>/i, (tag) => `${tag}\n<head>\n${head}\n</head>`)
    else doc = `<head>\n${head}\n</head>\n${doc}`
    if (js) doc = /<\/body>/i.test(doc) ? doc.replace(/<\/body>/i, (tag) => `${js}\n${tag}`) : `${doc}\n${js}`
    return doc
  }
  return `<!doctype html>\n<html lang="en">\n<head>\n${head}\n</head>\n<body>\n${code.html}\n${js}\n</body>\n</html>`
}

function codeFiles(code) {
  const files = []
  if (code.html) files.push({ id: 'html', name: 'index.html', code: code.html })
  if (code.css) files.push({ id: 'css', name: 'styles.css', code: code.css })
  if (code.js) files.push({ id: 'js', name: 'script.js', code: code.js })
  return files
}

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)

/* ---- components ---- */

function PreviewFrame({ doc, viewport, title }) {
  const boxRef = useRef(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = boxRef.current
    if (!el) return undefined
    const update = () => setW(el.clientWidth)
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const mobile = viewport === 'mobile'
  const vw = mobile ? 390 : 1280
  const scale = w > 0 ? Math.min(1, w / vw) : 1
  return (
    <div ref={boxRef} className={`relative flex-1 min-h-[300px] overflow-hidden rounded-xl ${mobile ? 'bg-[#0b0b14] border border-white/10' : 'bg-white'}`}>
      <div className={`absolute top-0 bottom-0 left-1/2 overflow-hidden bg-white ${mobile ? 'rounded-2xl my-2 border border-white/20' : ''}`} style={{ width: vw * scale, transform: 'translateX(-50%)' }}>
        <iframe
          title={title}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={doc}
          style={{ position: 'absolute', top: 0, left: 0, width: vw, height: `${100 / scale}%`, border: 0, background: '#fff', transform: `scale(${scale})`, transformOrigin: '0 0' }}
        />
      </div>
    </div>
  )
}

function ViewportToggle({ viewport, setViewport }) {
  const btn = (id, Icon, label) => (
    <button onClick={() => setViewport(id)} aria-pressed={viewport === id} aria-label={`${label} viewport`} title={label} className={`min-h-[36px] px-2.5 rounded-lg flex items-center gap-1.5 text-xs transition ${viewport === id ? 'bg-[#00f0ff]/15 text-[#00f0ff]' : 'text-zinc-400 hover:text-white'}`}>
      <Icon size={14} /><span className="hidden sm:inline">{label}</span>
    </button>
  )
  return <div className="flex rounded-xl border border-white/10 p-0.5 bg-black/30">{btn('desktop', Monitor, 'Desktop')}{btn('mobile', Smartphone, 'Mobile')}</div>
}

export default function LivePreview({ output = '', title = 'NEXUS output', running = false, toast = () => {}, layout = 'auto' }) {
  const rootRef = useRef(null)
  const [width, setWidth] = useState(0)
  const [viewport, setViewport] = useState('desktop')
  const [view, setView] = useState('preview')
  const [fileId, setFileId] = useState('html')
  const [full, setFull] = useState(false)
  const [copied, setCopied] = useState('')

  const code = useMemo(() => extractCode(output), [output])
  const files = useMemo(() => codeFiles(code), [code])
  const doc = useMemo(() => (code.found ? buildDoc(code, true) : ''), [code])
  const file = files.find((f) => f.id === fileId) || files[0]

  useEffect(() => { setView('preview'); setFileId('html') }, [output])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return undefined
    const update = () => setWidth(el.clientWidth)
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!full) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setFull(false) }
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [full])

  const split = layout === 'split' || (layout === 'auto' && width >= 640)

  const copy = async (value, key, message) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      toast(message)
      setTimeout(() => setCopied(''), 1500)
    } catch { toast('Copy failed. Select the text manually.') }
  }

  const download = () => {
    const blob = new Blob([buildDoc(code, false)], { type: 'text/html;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${slug(title) || 'nexus-output'}.html`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast('Downloaded .html file')
  }

  const iconBtn = 'ghost-btn min-h-[36px] px-2.5 rounded-xl text-xs flex items-center gap-1.5'

  if (running && !output) {
    return (
      <div ref={rootRef} className="space-y-2 min-w-0" aria-live="polite">
        <div className="h-4 w-2/5 rounded shimmer" /><div className="h-40 rounded-xl shimmer" /><div className="h-4 w-3/5 rounded shimmer" />
      </div>
    )
  }
  if (!output.trim()) {
    return <div ref={rootRef} className="text-sm text-zinc-500 min-w-0">Generated code appears here with a live preview. Ask for a complete HTML page, a Tailwind component or a small JS widget.</div>
  }

  const codePane = code.found && file && (
    <div className="flex flex-col min-w-0 min-h-[300px] rounded-xl border border-white/10 bg-black/40 overflow-hidden">
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-white/10 overflow-x-auto no-scrollbar">
        {files.map((f) => (
          <button key={f.id} onClick={() => setFileId(f.id)} aria-pressed={file.id === f.id} className={`shrink-0 min-h-[32px] px-2.5 rounded-lg text-xs font-mono ${file.id === f.id ? 'bg-[#ff007f]/15 text-[#ff5aa8]' : 'text-zinc-500 hover:text-white'}`}>{f.name}</button>
        ))}
        <button onClick={() => copy(file.code, 'code', `${file.name} copied`)} aria-label={`Copy ${file.name}`} className="ml-auto shrink-0 min-h-[32px] px-2 rounded-lg text-xs text-zinc-400 hover:text-white flex items-center gap-1">
          {copied === 'code' ? <Check size={13} className="text-emerald" /> : <Copy size={13} />}Copy
        </button>
      </div>
      <pre className="out-pre flex-1 min-h-0 overflow-auto scroll-thin p-3 font-mono text-xs leading-relaxed text-zinc-200 max-h-[60vh]">{file.code}</pre>
    </div>
  )

  const previewPane = code.found && (
    <div className="flex flex-col min-w-0 min-h-[300px] gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <ViewportToggle viewport={viewport} setViewport={setViewport} />
        <span className="hidden sm:flex items-center gap-1 text-[11px] text-zinc-500 min-w-0 truncate"><ShieldCheck size={12} className="text-emerald shrink-0" />Sandboxed, network blocked</span>
        <button onClick={() => setFull(true)} aria-label="Fullscreen preview" className={`${iconBtn} ml-auto`}><Maximize2 size={14} /><span className="hidden sm:inline">Fullscreen</span></button>
      </div>
      <PreviewFrame doc={doc} viewport={viewport} title={`${title} preview`} />
    </div>
  )

  return (
    <div ref={rootRef} className="flex flex-col gap-3 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        {code.found && !split && (
          <div className="flex rounded-xl border border-white/10 p-0.5 bg-black/30" role="tablist" aria-label="Preview sections">
            <button role="tab" aria-selected={view === 'preview'} onClick={() => setView('preview')} className={`min-h-[36px] px-3 rounded-lg text-xs flex items-center gap-1.5 ${view === 'preview' ? 'bg-[#00f0ff]/15 text-[#00f0ff]' : 'text-zinc-400'}`}><Eye size={14} />Preview</button>
            <button role="tab" aria-selected={view === 'code'} onClick={() => setView('code')} className={`min-h-[36px] px-3 rounded-lg text-xs flex items-center gap-1.5 ${view === 'code' ? 'bg-[#ff007f]/15 text-[#ff5aa8]' : 'text-zinc-400'}`}><Code size={14} />Code</button>
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => copy(output, 'output', 'Output copied')} className={iconBtn} aria-label="Copy output">
            {copied === 'output' ? <Check size={14} className="text-emerald" /> : <Copy size={14} />}<span className="hidden sm:inline">Copy Output</span>
          </button>
          {code.found && <button onClick={download} className={iconBtn} aria-label="Download .html"><Download size={14} /><span className="hidden sm:inline">Download .html</span></button>}
        </div>
      </div>

      {code.found ? (
        split ? (
          <div className="grid grid-cols-2 gap-3 min-w-0">{codePane}{previewPane}</div>
        ) : (
          view === 'preview' ? previewPane : codePane
        )
      ) : (
        <div className="space-y-2 min-w-0">
          <pre className="out-pre font-sans text-sm leading-relaxed text-zinc-100">{output}</pre>
          <p className="text-xs text-zinc-500">No HTML, CSS or JS detected, so there is nothing to preview. Ask for "a complete HTML page" to get a live preview.</p>
        </div>
      )}

      {full && code.found && createPortal(
        <div className="fixed inset-0 z-[90] flex flex-col bg-[#05050a]" role="dialog" aria-modal="true" aria-label="Fullscreen preview" style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)', paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}>
          <div className="flex-none flex items-center gap-2 px-3 py-2 border-b border-white/10">
            <span className="text-sm font-semibold text-white truncate min-w-0">{title}</span>
            <div className="ml-auto flex items-center gap-2 shrink-0">
              <ViewportToggle viewport={viewport} setViewport={setViewport} />
              <button onClick={() => setFull(false)} aria-label="Close fullscreen" className="ghost-btn w-10 h-10 rounded-xl grid place-items-center"><X size={18} /></button>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex flex-col p-2 sm:p-4"><PreviewFrame doc={doc} viewport={viewport} title={`${title} fullscreen preview`} /></div>
        </div>,
        document.body
      )}
    </div>
  )
}
