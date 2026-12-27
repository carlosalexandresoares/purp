// Serviços por assinatura do "assistir junto". Cada pessoa abre o serviço oficial com a própria
// conta (o vídeo é protegido e nunca passa pelo Purp); a sala só combina título, posição e pausa.
//
// A chave é guardada como "<serviço>:<id>". Mesma regra de src/services/mediaKey.js.

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export const STREAMING = Object.freeze({
  netflix: { name: 'Netflix', logo: '/image/streaming/netflix.svg', home: 'https://www.netflix.com/browse',
    hosts: ['netflix.com'], id: /^\d{5,12}$/, url: id => `https://www.netflix.com/watch/${id}` },
  crunchyroll: { name: 'Crunchyroll', logo: '/image/streaming/crunchyroll.svg', home: 'https://www.crunchyroll.com/',
    hosts: ['crunchyroll.com'], id: /^[A-Z0-9]{8,12}$/, url: id => `https://www.crunchyroll.com/watch/${id}` },
  hbo: { name: 'HBO Max', logo: '/image/streaming/hbo.svg', home: 'https://play.hbomax.com/',
    hosts: ['hbomax.com', 'max.com'], id: new RegExp(`^${UUID}(?:/${UUID})?$`),
    url: id => `https://play.hbomax.com/video/watch/${id}` },
  prime: { name: 'Prime Video', logo: '/image/streaming/prime.svg', home: 'https://www.primevideo.com/',
    hosts: ['primevideo.com'], id: /^[A-Z0-9]{10,30}$/, url: id => `https://www.primevideo.com/detail/${id}/` },
});

export function describeStreaming(key) {
  if (typeof key !== 'string') return null;
  const split = key.indexOf(':');
  const service = key.slice(0, split);
  const id = key.slice(split + 1);
  if (split < 1 || !Object.hasOwn(STREAMING, service) || !STREAMING[service].id.test(id)) return null;
  return { service, id, name: STREAMING[service].name, logo: STREAMING[service].logo, url: STREAMING[service].url(id) };
}

export const isStreaming = key => Boolean(describeStreaming(key));

// Só links do player (ou da página do título, no Prime Video, que toca nela mesma).
export function parseStreamingLink(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  let url;
  try { url = new URL(/^[a-z]+:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`); } catch { return null; }
  if (!['https:', 'http:'].includes(url.protocol)) return null;
  const host = url.hostname.toLowerCase();
  const service = Object.keys(STREAMING).find(name =>
    STREAMING[name].hosts.some(domain => host === domain || host.endsWith(`.${domain}`)));
  if (!service) return null;
  const path = url.pathname;
  let id;
  if (service === 'netflix') id = path.match(/\/watch\/(\d+)/)?.[1];
  else if (service === 'crunchyroll') id = path.match(/\/watch\/([A-Za-z0-9]+)/)?.[1]?.toUpperCase();
  else if (service === 'hbo') id = path.toLowerCase().match(new RegExp(`/video/watch/(${UUID}(?:/${UUID})?)`))?.[1];
  else id = path.match(/\/detail\/(?:[^/]+\/)?([A-Z0-9]{10,30})(?:\/|$)/)?.[1];
  const key = `${service}:${id || ''}`;
  return isStreaming(key) ? key : null;
}
