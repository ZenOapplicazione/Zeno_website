import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);

// ── Limiti di sicurezza ──────────────────────────────────────────────
const ALLOWED_TYPES = ['utenti', 'produttori'];
const MAX_FIELDS = 80;          // i questionari hanno ~20-40 domande
const MAX_LABEL_LENGTH = 300;
const MAX_VALUE_LENGTH = 3000;
const MAX_TOTAL_LENGTH = 40000;

// Domini da cui è permesso inviare il modulo
const ALLOWED_ORIGINS = [
  'https://zenocircle.it',
  'https://www.zenocircle.it',
];
function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  // anteprime di Vercel e sviluppo locale
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return false;
}

// Limite di invii per indirizzo IP (best effort: vale per singola istanza serverless)
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const hits = new Map();
function isRateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear(); // evita che la memoria cresca all'infinito
  return recent.length > RATE_LIMIT;
}

// Rende innocuo qualsiasi HTML scritto nei campi
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!isAllowedOrigin(req.headers.origin)) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const ip =
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: 'Troppi invii, riprova più tardi' });
  }

  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { type, fields, hp } = body;

    // Campo trappola compilato → è un bot: fingiamo successo senza inviare nulla
    if (hp) {
      return res.status(200).json({ success: true });
    }

    if (!ALLOWED_TYPES.includes(type)) {
      return res.status(400).json({ error: 'Invalid type' });
    }

    if (!Array.isArray(fields) || fields.length === 0 || fields.length > MAX_FIELDS) {
      return res.status(400).json({ error: 'Invalid fields' });
    }

    let total = 0;
    const clean = [];
    for (const f of fields) {
      if (!f || typeof f.label !== 'string' || typeof f.value !== 'string') {
        return res.status(400).json({ error: 'Invalid field' });
      }
      if (f.label.length > MAX_LABEL_LENGTH || f.value.length > MAX_VALUE_LENGTH) {
        return res.status(400).json({ error: 'Field too long' });
      }
      total += f.label.length + f.value.length;
      clean.push({ label: escapeHtml(f.label), value: escapeHtml(f.value) });
    }
    if (total > MAX_TOTAL_LENGTH) {
      return res.status(400).json({ error: 'Payload too large' });
    }

    const isProducer = type === 'produttori';
    const title = isProducer ? 'Questionario Produttori' : 'Questionario Utenti';
    const color = '#1b4332';

    // Build HTML table rows (valori già "escapati")
    const rows = clean
      .map(({ label, value }, i) => {
        const bg = i % 2 === 0 ? '#f9fafb' : '#ffffff';
        return `<tr style="background:${bg}">
          <td style="padding:14px 18px;font-weight:600;color:${color};border-bottom:1px solid #e5e7eb;width:40%;font-size:14px">${label}</td>
          <td style="padding:14px 18px;color:#374151;border-bottom:1px solid #e5e7eb;font-size:14px;white-space:pre-wrap">${value}</td>
        </tr>`;
      })
      .join('');

    const html = `
      <div style="max-width:600px;margin:0 auto;font-family:Arial,Helvetica,sans-serif">
        <div style="background:${color};padding:28px 24px;border-radius:12px 12px 0 0;text-align:center">
          <h1 style="color:#ff5e14;margin:0;font-size:32px;font-weight:900;letter-spacing:-0.02em">ZenO</h1>
          <p style="color:rgba(255,255,255,0.8);margin:10px 0 0;font-size:14px">${title}</p>
        </div>
        <table style="width:100%;border-collapse:collapse;border-left:1px solid #e5e7eb;border-right:1px solid #e5e7eb">
          ${rows}
        </table>
        <div style="background:#f3f4f6;padding:18px;border-radius:0 0 12px 12px;text-align:center;border:1px solid #e5e7eb;border-top:none">
          <p style="margin:0;font-size:12px;color:#9ca3af">Inviato tramite zenocircle.it</p>
        </div>
      </div>
    `;

    const { error } = await resend.emails.send({
      from: process.env.SENDER_EMAIL || 'onboarding@resend.dev',
      to: process.env.PUBLIC_FORM_EMAIL,
      subject: `ZenO — Nuovo ${title}`,
      html,
    });

    if (error) {
      console.error('Resend error:', error);
      return res.status(500).json({ error: 'Failed to send email' });
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    console.error('Server error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
}
