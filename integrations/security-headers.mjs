// Aggiunge gli header di sicurezza HTTP a tutte le pagine del sito su Vercel.
// L'adapter di Astro genera .vercel/output/config.json e ignora gli "headers"
// di vercel.json, quindi li inseriamo direttamente nel file generato.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
};

export default function securityHeaders() {
  let root;
  return {
    name: 'zeno-security-headers',
    hooks: {
      'astro:config:done': ({ config }) => {
        root = config.root;
      },
      'astro:build:done': ({ logger }) => {
        const file = fileURLToPath(new URL('./.vercel/output/config.json', root));
        if (!existsSync(file)) {
          logger.warn('config.json di Vercel non trovato: header di sicurezza non aggiunti');
          return;
        }
        const cfg = JSON.parse(readFileSync(file, 'utf-8'));
        cfg.routes = cfg.routes || [];
        cfg.routes.unshift({ src: '^/(.*)$', headers: SECURITY_HEADERS, continue: true });
        writeFileSync(file, JSON.stringify(cfg, null, '\t'));
        logger.info('Header di sicurezza aggiunti');
      },
    },
  };
}
