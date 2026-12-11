// Gera os ícones do Purp instalável pelo navegador (PWA) em public/image/app.
// Uso: node scripts/generate-pwa-icons.js
const path = require('node:path');
const fs = require('node:fs/promises');
const sharp = require('sharp');

const mascot = path.resolve(__dirname, '../public/image/purp-mascot.png');
const out = path.resolve(__dirname, '../public/image/app');
const background = '#160927';

// iPhone e Android preenchem o fundo transparente; por isso o ícone já vem com fundo escuro.
async function icon(size, logoRatio) {
  const logoSize = Math.round(size * logoRatio);
  const glow = `<svg width="${size}" height="${size}"><defs><radialGradient id="g" cx="50%" cy="42%" r="60%">` +
    `<stop offset="0" stop-color="#3b1a63"/><stop offset="1" stop-color="${background}"/></radialGradient></defs>` +
    `<rect width="100%" height="100%" fill="url(#g)"/></svg>`;
  const logo = await sharp(mascot).resize(logoSize, logoSize).png().toBuffer();
  return sharp(Buffer.from(glow)).composite([{ input: logo, gravity: 'centre' }]).png().toBuffer();
}

async function main() {
  await fs.mkdir(out, { recursive: true });
  const files = {
    'icon-192.png': await icon(192, .8),
    'icon-512.png': await icon(512, .8),
    // "maskable": o Android pode cortar em círculo; o mascote fica dentro da área segura (80% central).
    'maskable-512.png': await icon(512, .6),
    'apple-touch-icon.png': await icon(180, .78),
  };
  for (const [name, buffer] of Object.entries(files)) await fs.writeFile(path.join(out, name), buffer);
  console.log(`Ícones gerados em ${out}: ${Object.keys(files).join(', ')}`);
}

main().catch(error => { console.error(error); process.exit(1); });
