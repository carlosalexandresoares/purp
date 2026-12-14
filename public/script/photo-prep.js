// Prepara fotos do celular para envio nos chats: fotos grandes ou em formatos que o servidor não aceita
// (HEIC, por exemplo) são reduzidas para no máximo 1920 px e convertidas para JPEG antes de subir.
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
const LIMIT = 5 * 1024 * 1024;
const MAX_SIDE = 1920;

async function decode(file) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close?.() };
  } catch {
    const url = URL.createObjectURL(file);
    const image = await new Promise(resolve => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => resolve(null);
      element.src = url;
    });
    if (!image) { URL.revokeObjectURL(url); return null; }
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
}

export async function preparePhoto(file) {
  if (ACCEPTED.includes(file.type) && file.size <= LIMIT) return file;
  const picture = await decode(file);
  if (!picture) throw new Error('Não foi possível abrir esta foto. Tente outra imagem (JPG, PNG ou WebP).');
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture.source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.86));
    if (!blob || blob.size > LIMIT) throw new Error('Não foi possível preparar esta foto.');
    const name = (file.name || 'foto').replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg' });
  } finally { picture.done(); }
}
