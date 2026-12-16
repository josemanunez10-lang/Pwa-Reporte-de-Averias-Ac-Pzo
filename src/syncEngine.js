import { db } from './db'
import { getSession, supabase } from './auth'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY
const evidenceBucket = import.meta.env.VITE_SUPABASE_EVIDENCE_BUCKET || 'averia-evidencias'

export async function hasRealConnection(timeoutMs = 4000) {
  if (!navigator.onLine) return false
  if (!supabaseUrl) return false

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    await fetch(`${supabaseUrl}/auth/v1/health`, {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller.signal,
      headers: supabaseKey ? { apikey: supabaseKey } : {},
    })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

async function uploadEvidence(item, evidence) {
  const session = await getSession()
  if (!session) throw new Error('Debes iniciar sesión')
  const accessToken = session.access_token
  const path = `averias/${item.client_uuid}/${evidence.id}.webp`
  const response = await fetch(`${supabaseUrl}/storage/v1/object/${evidenceBucket}/${path}`, {
    method: 'POST',
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${accessToken}`,
      'x-upsert': 'true',
      'Content-Type': evidence.mime_type,
    },
    body: evidence.blob,
  })
  if (!response.ok) throw new Error(`Evidencia: ${await response.text()}`)
  return { id: evidence.id, storage_path: path, mime_type: evidence.mime_type, size_bytes: evidence.size_bytes, hash_sha256: evidence.hash_sha256 }
}

export async function syncOutbox(onProgress) {
  if (!supabaseUrl || !supabaseKey) throw new Error('Faltan las variables de Supabase')
  if (!(await hasRealConnection())) throw new Error('Sin conexión real')
  const session = await getSession()
  if (!session) throw new Error('Debes iniciar sesión')
  const accessToken = session.access_token

  const pending = await db.outbox.where('status').notEqual('SINCRONIZADO').toArray()
  let synced = 0

  for (const item of pending) {
    try {
      await db.outbox.update(item.id, { status: 'EN_PROCESO', last_attempt_at: new Date().toISOString() })
      const report = { ...item.payload }
      const evidences = []

      for (const evidence of report.evidencias || []) {
        if (evidence.storage_path) {
          evidences.push(evidence)
        } else {
          evidences.push(await uploadEvidence(item, evidence))
        }
      }

      const response = await fetch(`${supabaseUrl}/rest/v1/averias?on_conflict=id`, {
        method: 'POST',
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=representation',
        },
        body: JSON.stringify({
          id: report.id,
          codigo_correlativo: report.codigo_correlativo,
          sede_sector: report.sector,
          tipo_falla: report.type,
          severidad: report.priority,
          descripcion: report.description,
          estado: report.estado,
          created_at_device: report.created_at_device,
          synced_at: new Date().toISOString(),
        }),
      })
      if (!response.ok) throw new Error(`Avería: ${await response.text()}`)

      if (evidences.length) {
        const evidenceResponse = await fetch(`${supabaseUrl}/rest/v1/averia_evidencias?on_conflict=id`, {
          method: 'POST',
          headers: {
            apikey: supabaseKey,
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates',
          },
          body: JSON.stringify(evidences.map((evidence, index) => ({
            id: evidence.id,
            averia_id: report.id,
            storage_path: evidence.storage_path,
            mime_type: evidence.mime_type,
            size_bytes: evidence.size_bytes,
            hash_sha256: evidence.hash_sha256,
            orden: index + 1,
          }))),
        })
        if (!evidenceResponse.ok) throw new Error(`Metadatos de evidencia: ${await evidenceResponse.text()}`)
      }

      await db.reports.put({ ...report, evidencias, synced_at: new Date().toISOString(), status: 'Pendiente' })
      await db.outbox.delete(item.id)
      synced++
      onProgress?.(synced, pending.length)
    } catch (error) {
      await db.outbox.update(item.id, {
        retry_count: (item.retry_count || 0) + 1,
        status: 'FALLIDO',
        last_error: error.message,
        last_attempt_at: new Date().toISOString(),
      })
    }
  }
  return synced
}
