// Fontes aceitas no "assistir junto": ID de vídeo/live do YouTube, canal da Twitch
// ("twitch:<canal>") ou vídeo salvo da Twitch ("twitchvod:<número>").
// Mesma regra de public/script/media-source.js.
const MEDIA_KEY = /^(?:[A-Za-z0-9_-]{11}|twitch:[a-z0-9_]{2,25}|twitchvod:\d{1,12})$/;

const validMediaKey = value => typeof value === 'string' && MEDIA_KEY.test(value);

module.exports = { validMediaKey };
