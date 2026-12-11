// Minijogos por comando no chat das salas. O sorteio acontece no servidor para ninguém trapacear.
const crypto = require('crypto');

const pick = list => list[crypto.randomInt(list.length)];
const BALL = ['Com certeza!', 'Sem dúvida.', 'Pode contar com isso.', 'Sim.', 'Os sinais dizem que sim.',
  'Pergunte de novo mais tarde.', 'Melhor não contar agora.', 'Não dá para prever agora.',
  'Não conte com isso.', 'Minha resposta é não.', 'Muito duvidoso.', 'As estrelas dizem que não.'];
const RPS = { pedra: '🪨', papel: '📄', tesoura: '✂️' };
const BEATS = { pedra: 'tesoura', papel: 'pedra', tesoura: 'papel' };

const HELP = 'Comandos: /dado [lados], /moeda, /sortear a, b, c, /bola8 pergunta, /ppt pedra|papel|tesoura, /numero [mín] [máx]';

// Devolve null se o texto não for um comando, { help } para /ajuda ou { content } com o resultado.
function run(text, username) {
  const match = /^\/([\p{L}0-9]+)(?:\s+([\s\S]*))?$/iu.exec(String(text).trim());
  if (!match) return null;
  const command = match[1].toLowerCase();
  const args = (match[2] || '').trim();
  switch (command) {
    case 'ajuda': case 'comandos': return { help: HELP };
    case 'dado': case 'd': {
      const sides = args ? Number.parseInt(args, 10) : 6;
      if (!Number.isInteger(sides) || sides < 2 || sides > 1000) return { error: 'Use /dado com 2 a 1000 lados.' };
      return { content: `🎲 ${username} rolou um dado de ${sides} lados e tirou ${crypto.randomInt(1, sides + 1)}.` };
    }
    case 'moeda': return { content: `🪙 ${username} jogou uma moeda: ${pick(['cara', 'coroa'])}!` };
    case 'sortear': {
      const options = args.split(/[,;\n]+/).map(item => item.trim()).filter(Boolean).slice(0, 30);
      if (options.length < 2) return { error: 'Use /sortear com pelo menos duas opções separadas por vírgula.' };
      return { content: `🎯 ${username} sorteou entre ${options.length} opções: ${pick(options).slice(0, 120)}` };
    }
    case 'bola8': case '8ball': {
      if (!args) return { error: 'Faça uma pergunta: /bola8 vai chover amanhã?' };
      return { content: `🎱 ${username} perguntou: "${args.slice(0, 200)}" — ${pick(BALL)}` };
    }
    case 'ppt': {
      const choice = args.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      if (!RPS[choice]) return { error: 'Use /ppt pedra, /ppt papel ou /ppt tesoura.' };
      const bot = pick(Object.keys(RPS));
      const result = choice === bot ? 'Empate!' : BEATS[choice] === bot ? `${username} venceu!` : 'O Purp venceu!';
      return { content: `✊ ${username} jogou ${RPS[choice]} ${choice} contra ${RPS[bot]} ${bot} do Purp. ${result}` };
    }
    case 'numero': case 'número': {
      const [low = 1, high = 100] = args.split(/\s+/).filter(Boolean).map(value => Number.parseInt(value, 10));
      if (![low, high].every(Number.isSafeInteger) || low >= high || high - low > 1e9) return { error: 'Use /numero 1 100.' };
      return { content: `🔢 ${username} sorteou um número entre ${low} e ${high}: ${crypto.randomInt(low, high + 1)}` };
    }
    default: return null;
  }
}

module.exports = { run, HELP };
