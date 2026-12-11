-- Molduras de avatar desenhadas para o Purp (public/image/frames). Do simples (estático) ao lendário (animado).
INSERT INTO "CosmeticItem" ("id","type","title","description","rarity","cssToken","price") VALUES
('frame-lilac-ring','FRAME','Anel lilás','Estática. Um anel lilás delicado com contas brilhantes.','COMUM','lilac-ring',10),
('frame-sakura','FRAME','Flores de cerejeira','Estática. Galhos e flores de cerejeira em volta do avatar.','COMUM','sakura',10),
('frame-starlight','FRAME','Poeira estelar','Estática. Um anel de estrelinhas cintilantes.','COMUM','starlight',12),
('frame-cute-skulls','FRAME','Caveirinhas fofas','Estática. Caveirinhas rosadas, brilhos e um doce em um anel lavanda.','RARA','cute-skulls',15),
('frame-cat-hood','FRAME','Capuz de gatinho','Estática. Um capuz vermelho de orelhas de gato com um gatinho remendado.','RARA','cat-hood',18),
('frame-crimson-clouds','FRAME','Nuvens carmesim','Estática. Pinceladas vermelhas, nuvens douradas, corvos e um amuleto.','RARA','crimson-clouds',20),
('frame-gothic-bats','FRAME','Morcegos góticos','Estática. Espinhos, lua crescente e morcegos ao redor do avatar.','RARA','gothic-bats',20),
('frame-neon-pulse','FRAME','Neon pulsante','Animada. Anéis de neon rosa e ciano que pulsam e giram.','ÉPICA','neon-pulse',25),
('frame-galaxy-orbit','FRAME','Órbita galáctica','Animada. Poeira de estrelas girando e um planeta em órbita.','ÉPICA','galaxy-orbit',30),
('frame-dancing-skulls','FRAME','Festa das caveirinhas','Animada. As caveirinhas dançam e os brilhos piscam.','ÉPICA','dancing-skulls',30),
('frame-moon-crows','FRAME','Corvos da lua vermelha','Animada. Corvos voando em volta, lua pulsando e brasas subindo.','ÉPICA','moon-crows',35),
('frame-ghost-cat','FRAME','Gatinho fantasma','Animada. O gatinho pisca, as orelhas mexem e chamas fantasmas flutuam.','ÉPICA','ghost-cat',35),
('frame-violet-flames','FRAME','Chamas violetas','Animada. Labaredas violetas dançando em volta do avatar.','LENDÁRIA','violet-flames',40),
('frame-sakura-storm','FRAME','Tempestade de pétalas','Animada. Pétalas de cerejeira girando em volta do avatar.','LENDÁRIA','sakura-storm',45),
('frame-energy-portal','FRAME','Portal de energia','Animada. Um anel elétrico com raios, faíscas e partículas cósmicas.','LENDÁRIA','energy-portal',50)
ON CONFLICT ("id") DO NOTHING;
