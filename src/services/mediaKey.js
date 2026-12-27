// Fontes aceitas no "assistir junto": ID de vídeo/live do YouTube, canal da Twitch
// ("twitch:<canal>") ou vídeo salvo da Twitch ("twitchvod:<número>").
// Mesma regra de public/script/media-source.js.
const MEDIA_KEY = /^(?:[A-Za-z0-9_-]{11}|twitch:[a-z0-9_]{2,25}|twitchvod:\d{1,12})$/;

const validMediaKey = value => typeof value === 'string' && MEDIA_KEY.test(value);

// Serviços por assinatura, só nas salas: cada pessoa assiste com a própria conta.
// Mesma regra de public/script/streaming-source.js.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const STREAMING_KEY = new RegExp('^(?:netflix:\\d{5,12}|crunchyroll:[A-Z0-9]{8,12}|' +
  `hbo:${UUID}(?:/${UUID})?|prime:[A-Z0-9]{10,30})$`);

const validStreamingKey = value => typeof value === 'string' && STREAMING_KEY.test(value);

module.exports = { validMediaKey, validStreamingKey };
