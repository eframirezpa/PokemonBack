const test = require('node:test')
const assert = require('node:assert')
const c = require('../src/lib/cuenta')
const correo = require('../src/lib/correo')

test('valida usuario, correo y contraseña del registro', () => {
  assert.doesNotThrow(() => c.validarRegistro({ user_name: 'Ash Ketchum', user_email: 'ash@kanto.com', user_password: 'pikachu1' }))
  assert.throws(() => c.validarRegistro({ user_name: 'ab', user_email: 'ash@kanto.com', user_password: 'pikachu1' }), /usuario/)
  assert.throws(() => c.validarRegistro({ user_name: 'Ash', user_email: 'ash@kanto', user_password: 'pikachu1' }), /correo/)
  assert.throws(() => c.validarRegistro({ user_name: 'Ash', user_email: 'ash@kanto.com', user_password: 'corta' }), /8 caracteres/)
  assert.strictEqual(c.esUsuario('<script>'), false)
  assert.strictEqual(c.esUsuario('Ñoño_99'), true)
})

test('normaliza el correo', () => {
  assert.strictEqual(c.normalizarEmail('  Ash@Kanto.COM '), 'ash@kanto.com')
})

test('el token va al correo y a la base de datos solo su hash', () => {
  const t = c.nuevoToken()
  assert.ok(t.length >= 40)
  assert.notStrictEqual(c.nuevoToken(), t)
  assert.match(c.hashToken(t), /^[0-9a-f]{64}$/)
  assert.strictEqual(c.hashToken(t), c.hashToken(t))
})

test('vigencias: registro y correo 24 h, reset 1 h', () => {
  const ahora = Date.UTC(2026, 0, 1)
  assert.strictEqual(c.expiraEn('reset', ahora).getTime() - ahora, 3600e3)
  assert.strictEqual(c.expiraEn('registro', ahora).getTime() - ahora, 24 * 3600e3)
  assert.strictEqual(c.expiraEn('correo', ahora).getTime() - ahora, 24 * 3600e3)
})

test('ErrorCuenta lleva el código HTTP', () => {
  const e = new c.ErrorCuenta(409, 'x')
  assert.strictEqual(e.status, 409)
})

test('el correo lleva el enlace al front y escapa el nombre', async () => {
  process.env.APP_URL = 'https://ejemplo.app/'
  const enviados = []
  correo.usarTransporte({ sendMail: async (m) => { enviados.push(m); return {} } })
  await correo.enviar('reset', { para: 'a@b.co', user_name: '<b>Ash</b>', token: 'abc' })
  await correo.enviar('registro', { para: 'a@b.co', user_name: 'Ash', token: 'xyz' })
  assert.match(enviados[0].text, /https:\/\/ejemplo\.app\/restablecer\?token=abc/)
  assert.match(enviados[1].html, /https:\/\/ejemplo\.app\/confirmar\?token=xyz/)
  assert.ok(!enviados[0].html.includes('<b>Ash</b>'))
  assert.match(enviados[0].subject, /contraseña/)
})

test('el correo sale en el idioma de la cuenta (otro idioma → español)', async () => {
  const enviados = []
  correo.usarTransporte({ sendMail: async (m) => { enviados.push(m); return m } })
  await correo.enviar('reset', { para: 'a@b.c', user_name: 'Ash', token: 't', idioma: 'en' })
  await correo.enviar('reset', { para: 'a@b.c', user_name: 'Ash', token: 't', idioma: 'fr' })
  assert.match(enviados[0].subject, /Reset your/)
  assert.match(enviados[0].html, /lang="en"/)
  assert.match(enviados[0].html, /copy this link/)
  assert.match(enviados[1].subject, /Restablece/)
  correo.usarTransporte(null)
})
