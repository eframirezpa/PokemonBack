// Envío de correos (Gmail SMTP con contraseña de aplicación).
//
// Variables: SMTP_HOST, SMTP_PORT (465 = SSL, 587 = STARTTLS), SMTP_USER,
// SMTP_PASS, MAIL_FROM y APP_URL (la URL del front para los enlaces).
//
// En los tests se cambia el transporte con usarTransporte() para no mandar
// nada de verdad.
const nodemailer = require('nodemailer')

let transporte = null
const crearTransporte = () => {
  const port = Number(process.env.SMTP_PORT) || 465
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  })
}
const usarTransporte = (t) => { transporte = t }

const appUrl = () => String(process.env.APP_URL || 'http://localhost:5174').replace(/\/+$/, '')

const escapar = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Plantilla común: título, párrafo, botón morado y el enlace en texto por si
// el botón no se ve.
const plantilla = ({ titulo, texto, boton, enlace, pie }) => `<!doctype html>
<html lang="es"><body style="margin:0;background:#f2f2f7;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1c1e">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border-radius:18px;padding:32px 28px">
        <tr><td>
          <div style="width:48px;height:48px;border-radius:13px;background:#7F00B2;color:#fff;font-size:26px;line-height:48px;text-align:center">◓</div>
          <h1 style="font-size:22px;margin:20px 0 8px">${escapar(titulo)}</h1>
          <p style="font-size:15px;line-height:1.5;color:#3a3a3c;margin:0 0 24px">${texto}</p>
          <a href="${enlace}" style="display:inline-block;background:#7F00B2;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:12px">${escapar(boton)}</a>
          <p style="font-size:12px;line-height:1.5;color:#8e8e93;margin:24px 0 0">Si el botón no funciona, copia este enlace en el navegador:<br>
            <a href="${enlace}" style="color:#7F00B2;word-break:break-all">${enlace}</a></p>
          <p style="font-size:12px;line-height:1.5;color:#8e8e93;margin:16px 0 0">${pie}</p>
        </td></tr>
      </table>
      <p style="font-size:11px;color:#8e8e93;margin:16px 0 0">Pokemon DnD</p>
    </td></tr>
  </table>
</body></html>`

const MENSAJES = {
  registro: (user, enlace) => ({
    subject: 'Confirma tu cuenta de Pokemon DnD',
    titulo: `Hola, ${user}`,
    texto: 'Recibimos tu registro. Confirma tu correo para activar la cuenta y poder entrar.',
    boton: 'Confirmar mi cuenta',
    pie: 'El enlace vale 24 horas. Si no te registraste, ignora este correo y la cuenta no se activará.',
    enlace,
  }),
  reset: (user, enlace) => ({
    subject: 'Restablece tu contraseña de Pokemon DnD',
    titulo: `Hola, ${user}`,
    texto: 'Pediste cambiar tu contraseña. Abre el enlace y escribe la nueva.',
    boton: 'Cambiar contraseña',
    pie: 'El enlace vale 1 hora y sirve una sola vez. Si no lo pediste, ignora este correo: tu contraseña sigue igual.',
    enlace,
  }),
  correo: (user, enlace) => ({
    subject: 'Confirma tu correo en Pokemon DnD',
    titulo: `Hola, ${user}`,
    texto: 'Confirma que este correo es tuyo para asociarlo a tu cuenta. Con él podrás recuperar tu contraseña.',
    boton: 'Confirmar correo',
    pie: 'El enlace vale 24 horas. Si no fuiste tú, ignora este correo.',
    enlace,
  }),
}

const RUTA = { registro: 'confirmar', correo: 'confirmar', reset: 'restablecer' }

const enlaceDe = (tipo, token) => `${appUrl()}/${RUTA[tipo]}?token=${encodeURIComponent(token)}`

// tipo: 'registro' | 'reset' | 'correo'
const enviar = async (tipo, { para, user_name, token }) => {
  const enlace = enlaceDe(tipo, token)
  const m = MENSAJES[tipo](user_name, enlace)
  if (!transporte) transporte = crearTransporte()
  return transporte.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: para,
    subject: m.subject,
    text: `${m.titulo}\n\n${m.texto}\n\n${enlace}\n\n${m.pie}`,
    html: plantilla(m),
  })
}

module.exports = { enviar, enlaceDe, usarTransporte, plantilla }
