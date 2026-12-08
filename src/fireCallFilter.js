// Fire newsroom admission only. Never use this policy to hide published pins.
// Match structured CAD classification, not descriptions or responding units.
const fireKinds = /\b(?:residential|commercial|industrial|high rise|highrise|vehicle|car|truck|subway|ttc|structure|building|apartment|house|dwelling|institutional)\b/
const minor = /\b(?:alarm|check|investigation|medical|assistance|water|hazmat|hazardous|elevator|rescue|rubbish|garbage|outdoor|carbon monoxide|smoke|false|unknown)\b/
const normalize = value => String(value || '').toLowerCase().replace(/[–—−_\-/:]+/g, ' ').replace(/\s+/g, ' ').trim()
const alarm = value => Number(String(value ?? '').match(/\d+/)?.[0] || 0)

export function isExcludedTorontoFireCall(record) {
  if (!record || typeof record !== 'object') return false
  const provenance = normalize([record.sourceKey, record.source, record.scraperSource, record.newsroomSource, record.origin].filter(Boolean).join(' '))
  const category = normalize(record.category)
  if (record.sourceKey && record.sourceKey !== 'fire') return false
  if (category && category !== 'fire') return false
  const official = category === 'fire' || /\bfire\b/.test(provenance)
  const incoming = record.incomingRecord || {}
  const type = normalize(incoming.fireIncidentType || incoming.incidentType || record.fireIncidentType || record.incidentType)
  if (!official && !type) return false
  if (!official && (category || provenance)) return false
  if (Math.max(alarm(record.alarmLevel), alarm(record.fireAlarmLevel), alarm(incoming.alarmLevel), alarm(incoming.fireAlarmLevel)) >= 2) return false
  // Legacy review cards may lack the structured type. Only use the headline prefix.
  const classification = type || normalize(String(record.title || '').split(/\s+[–—-]\s+|\s+at\s+/i)[0])
  if (minor.test(classification)) return true
  if (/\bexplosion\b/.test(classification)) return false
  return !( /\bfire\b/.test(classification) && fireKinds.test(classification) )
}
