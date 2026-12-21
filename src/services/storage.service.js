const fs   = require('fs')
const path = require('path')

const SUPABASE_URL = process.env.SUPABASE_URL
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY
const BUCKET       = 'partida-sprites'

// Sube un buffer a Supabase Storage (prod) o al disco local (dev)
// Devuelve la URL/path pública que se guarda en la BD
const uploadSprite = async (buffer, remotePath, mimetype = 'image/jpeg') => {
  if (SUPABASE_URL && SUPABASE_KEY) {
    const { createClient } = require('@supabase/supabase-js')
    const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)

    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(remotePath, buffer, { contentType: mimetype, upsert: true })

    if (error) throw new Error(`Supabase Storage: ${error.message}`)

    const { data } = supabase.storage.from(BUCKET).getPublicUrl(remotePath)
    return data.publicUrl
  }

  // Fallback local
  const localPath = path.join(__dirname, '../../public', remotePath)
  fs.mkdirSync(path.dirname(localPath), { recursive: true })
  fs.writeFileSync(localPath, buffer)
  return `/${remotePath}`
}

/**
 * Permiso de un solo uso para que el navegador suba UN archivo directo a
 * Storage, sin pasar por el back. Hace falta para los mapas: Vercel corta las
 * peticiones en 4,5 MB y un mapa pesa más que eso.
 *
 * Devuelve null si no hay Storage configurado (desarrollo local): ahí el
 * archivo sí pasa por el back, que no tiene ese límite.
 */
const firmarSubida = async (remotePath) => {
  if (!(SUPABASE_URL && SUPABASE_KEY)) return null
  const { createClient } = require('@supabase/supabase-js')
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(remotePath)
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
  const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(remotePath)
  return { bucket: BUCKET, path: data.path, token: data.token, url: pub.publicUrl }
}

/** Dónde quedan públicas las cosas de una carpeta: para comprobar que una URL es nuestra */
const prefijoPublico = (carpeta) => {
  if (!(SUPABASE_URL && SUPABASE_KEY)) return `/${carpeta}`
  return `${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${carpeta}`
}

module.exports = { uploadSprite, firmarSubida, prefijoPublico }
