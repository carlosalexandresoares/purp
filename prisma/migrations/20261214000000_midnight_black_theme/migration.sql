-- Tema do app "Meia-noite preta": preto absoluto com detalhes prateados.
INSERT INTO "CosmeticItem" ("id","type","title","description","rarity","cssToken","price") VALUES
('app-theme-midnight-black','APP_THEME','Tema Meia-noite preta','Preto absoluto com detalhes prateados no app inteiro, ideal para telas AMOLED.','ÉPICA','midnight-black',45)
ON CONFLICT ("id") DO NOTHING;
