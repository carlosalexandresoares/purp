-- Itens novos da loja: temas do app, cores de nome e efeitos de entrada na sala.
-- Fica numa migração separada porque o Postgres não permite usar um valor de enum na mesma transação que o criou.
INSERT INTO "CosmeticItem" ("id","type","title","description","rarity","cssToken","price") VALUES
('app-theme-sakura','APP_THEME','Tema Sakura','Muda as cores do app inteiro para tons de cerejeira.','RARA','sakura',30),
('app-theme-ocean','APP_THEME','Tema Oceano','Azuis profundos e brilho de água no app inteiro.','RARA','ocean',30),
('app-theme-forest','APP_THEME','Tema Floresta','Verdes calmos e musgo no app inteiro.','RARA','forest',30),
('app-theme-sunset','APP_THEME','Tema Pôr do sol','Laranja e rosa do fim de tarde no app inteiro.','ÉPICA','sunset',40),
('app-theme-midnight-gold','APP_THEME','Tema Meia-noite dourada','Preto profundo com detalhes dourados no app inteiro.','LENDÁRIA','midnight-gold',60),
('name-color-gold','NAME_COLOR','Nome dourado','Seu nome aparece dourado nas mensagens do chat.','RARA','gold',20),
('name-color-ice','NAME_COLOR','Nome glacial','Seu nome aparece azul-gelo nas mensagens do chat.','RARA','ice',20),
('name-color-fire','NAME_COLOR','Nome em chamas','Seu nome aparece em degradê de fogo nas mensagens.','ÉPICA','fire',30),
('name-color-neon','NAME_COLOR','Nome neon','Seu nome brilha em rosa neon nas mensagens.','ÉPICA','neon',30),
('name-color-rainbow','NAME_COLOR','Nome arco-íris','Seu nome passa por todas as cores, animado.','LENDÁRIA','rainbow',50),
('entry-stars','ENTRY_EFFECT','Entrada estelar','Uma chuva de estrelas anuncia quando você entra numa sala.','RARA','stars',25),
('entry-sakura','ENTRY_EFFECT','Entrada de pétalas','Pétalas de cerejeira caem quando você entra numa sala.','RARA','sakura',25),
('entry-fire','ENTRY_EFFECT','Entrada flamejante','Uma faixa de fogo anuncia sua chegada.','ÉPICA','fire',35),
('entry-thunder','ENTRY_EFFECT','Entrada relâmpago','Um relâmpago ilumina a sala quando você chega.','LENDÁRIA','thunder',50)
ON CONFLICT ("id") DO NOTHING;

-- Conquistas novas. As secretas só aparecem depois de desbloqueadas.
INSERT INTO "Achievement" ("id","title","description","metric","target","medal","coinReward","secret") VALUES
('first_story','Primeiro story','Publique seu primeiro story.','STORIES',1,'📸',5,false),
('first_gift','Coração generoso','Presenteie alguém com um item da loja.','GIFTS_SENT',1,'🎁',10,false),
('stories_30','Diário vivo','Publique trinta stories.','STORIES',30,'🎞️',25,true),
('gifts_10','Mecenas do Purp','Presenteie dez itens.','GIFTS_SENT',10,'💝',40,true),
('checkin_100','Inabalável','Alcance cem dias seguidos de check-in.','CHECKIN_STREAK',100,'💎',80,true),
('messages_5000','Lenda do chat','Envie cinco mil mensagens válidas.','MESSAGES',5000,'👑',80,true),
('season_max','Temporada completa','Complete todos os níveis de uma temporada.','SEASON_COMPLETE',1,'🏅',30,true)
ON CONFLICT ("id") DO NOTHING;

-- Título exclusivo do último nível da temporada mensal. Não fica à venda (active = false).
INSERT INTO "CosmeticItem" ("id","type","title","description","rarity","cssToken","price","active") VALUES
('title-season-champion','TITLE','Campeão da Temporada','Conquistado ao completar todos os níveis de uma temporada mensal.','LENDÁRIA','season-champion',0,false)
ON CONFLICT ("id") DO NOTHING;
