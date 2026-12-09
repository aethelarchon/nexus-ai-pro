export const extractVars = (text) => {
  const found = []
  const re = /\{\{\s*([a-zA-Z_][\w]*)\s*\}\}/g
  let m
  while ((m = re.exec(text || '')) !== null) if (!found.includes(m[1])) found.push(m[1])
  return found
}
export const fillVars = (text, values) => (text || '').replace(/\{\{\s*([a-zA-Z_][\w]*)\s*\}\}/g, (_, n) => values[n] ?? '')
export const asArray = (v) => {
  if (Array.isArray(v)) return v
  if (typeof v === 'string') { try { const p = JSON.parse(v); return Array.isArray(p) ? p : [] } catch { return [] } }
  return []
}
export const CATEGORIES = ['Coding', 'Marketing', 'Writing', 'Design', 'Business', 'Agents', 'Education']
