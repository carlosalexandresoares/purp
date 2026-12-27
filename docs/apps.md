# Aplicativos Purp

## Beta 52: Netflix, Crunchyroll, HBO Max e Prime Video no assistir junto (27/12/2026)

- **Como funciona:** quem iniciou a live toca no logo do serviço (Projeção > Gerenciar), entra na própria conta e dá play. Quem está na sala vê "Entrar e assistir", entra na conta dele e o vídeo abre no mesmo ponto. Cada pessoa precisa da própria assinatura: o vídeo vem direto do serviço e não passa pelo Purp.
- **Controle:** só quem iniciou a live pausa, toca, pula e troca de episódio. O servidor recusa comandos de outras pessoas, e uma pausa ou salto feito por quem assiste é desfeito em seguida.
- **Sincronia:** diferença acima de 1,5 s é corrigida com um salto; abaixo disso, acelerando ou freando de leve. Se o vídeo do apresentador trava ou entra em anúncio, a sala espera. Anúncio só na conta de quem assiste: ele sincroniza quando acabar.
- **Senha:** é digitada no site do serviço. O Purp coloca nele só `public/script/streaming-driver.js`, que lê e comanda o player.
- **Android:** o site abre por cima do palco da sala (`PurpStreamingPlugin`), na versão para computador, porque a de celular só manda instalar o app do serviço. Precisa do Android System WebView atualizado.
- **Windows:** o Electron não toca vídeo protegido (não traz o Widevine), então o serviço abre numa janela do Chrome (ou do Edge, se não houver Chrome) com perfil separado, comandada pelo app (`desktop/streaming.js`). Enquanto ela está aberta, usa uma porta de depuração local, acessível só no próprio computador.
- **Site e iPhone:** não têm como comandar esses serviços; aparece o aviso para usar o app.
- **Limites:** no Prime Video o endereço é o da temporada inteira, então cada pessoa precisa abrir o mesmo episódio (o app avisa qual). Catálogo e idioma mudam por país e plano. Os serviços podem mudar o site ou recusar o aparelho a qualquer momento.

**Troca de assinatura:** a chave das betas até a 51 se perdeu quando o PC foi formatado. A beta 52 usa uma chave nova, então quem tem o app antigo precisa desinstalar e instalar de novo uma vez (o Android recusa a atualização por cima). O aviso está na página de downloads e no `versionName` de `androidRelease.json`, que a janela de atualização do app antigo mostra. Na próxima versão, volte o `versionName` ao formato normal e confira a assinatura contra a nova.

Android beta 52: 59350098 bytes, SHA-256 ec73e4d06c2b6526247a71206b4030ef4d17b3aaa5a27e0657b8f5f95aa97e02, assinatura debug nova (795918fb625224fdc6b542426e6c7d7ed75c21790ad6104de72d27dddbd71e22). Windows 0.1.45: 175059922 bytes, SHA-256 58b379d344a3b3a2755ad97aac87558aa91cbf869ca8833b98c0c16c1e285ac1, sem assinatura de código.

Conferido: sincronia no Chrome e no Edge com um vídeo simulado (diferença de cerca de 0,05 s), os quatro sites reais abrindo com suporte a vídeo protegido, e a sala com duas contas de teste. Não testado: reprodução com contas reais dos serviços, nem o app Android num aparelho (só compilado).

## Beta 51: Purp mais fluido (17/12/2026)

Todas as telas foram medidas como num celular intermediário (tela de 412 px, processador 4 vezes mais lento), com um servidor local e um banco de testes descartável cheio de dados de exemplo (6 contas, 9 comunidades, 880 mensagens nas salas, 60 posts e 600 mensagens privadas). Nada foi feito no banco de produção. O que foi corrigido:

- **Chat da sala abrindo travado:** ao abrir, cada uma das mensagens do histórico rolava a tela até o fim no momento em que entrava, e o navegador recalculava o chat inteiro a cada uma. Agora o histórico é montado de uma vez e rola uma vez só. A maior travada ao abrir caiu de 1,1 s para 0,3 s (no celular simulado).
- **Mensagem nova puxando a tela:** quem estava lendo mensagens antigas era jogado para o fim a cada mensagem que chegava. Agora o chat só desce se você já estava no fim ou se a mensagem é sua (como no WhatsApp).
- **Primeiro toque ou primeira letra travando:** no primeiro toque da tela o app preparava o som de mensagem nova, o que travava esse toque (~160 ms no celular simulado). Agora isso é feito logo depois, quando o aparelho está livre; o som continua funcionando.
- **Contador de notificações no ícone da aba:** desenhar o número usava a imagem do mascote em 512 px (~150 ms por tela). Agora usa uma cópia de 64 px, fica para quando o aparelho estiver livre, e nem roda nos apps (lá não há aba com ícone).
- **Menos trabalho na carga das telas:** medidas da tela (teclado aberto, altura) que obrigavam o navegador a montar a página antes da hora passaram para o primeiro quadro, e a formatação de números da projeção só é preparada quando é usada.
- **Rolagem mais leve:** a barra de baixo lia medidas da página a cada evento de rolagem; agora lê uma vez por quadro. O desfoque atrás da barra ficou menor, o desfoque invisível atrás dos separadores de dia saiu, e o nome arco-íris passou a girar as cores pela placa de vídeo (antes o nome era redesenhado a cada quadro).
- **Sensação de app:** a troca entre telas tem uma transição curta (em vez do clarão branco de página recarregando), com a barra de baixo parada; os botões principais afundam de leve ao toque, e sumiu o retângulo azul do Android ao tocar.

**Medido, mas não mudado:** conectar ao servidor direto por WebSocket foi testado no servidor de verdade e ficou mais lento (≈1 s contra ≈0,5 s do jeito atual), então ficou como está. A rolagem já estava a 60 quadros por segundo em todas as telas.

**Medidas (celular simulado, soma das travadas ao abrir / maior travada):** chat da sala 1,7 s / 1,1 s → 1,0 s / 0,33 s; lista de chats (visita repetida) 0,35 s / 0,15 s → 0,28 s / 0,11 s; perfil 0,6 s → 0,36 s; demais telas abaixo de 0,4 s. Nenhum erro de JavaScript em nenhuma tela. Digitação sem travadas no chat, no privado e no feed.

**Conferido no chat com mensagens de verdade pelo servidor:** abre no fim; mensagem de outra pessoa acompanha quando você está no fim; não puxa a tela quando você está lendo antigas; mensagem sua leva ao fim; sem duplicadas; sem erros. Não testado num aparelho.

Android beta 51: 59325390 bytes, SHA-256 082ffdd8b37eaa5f3ed9e87b6993d9d2132f434964b1e2f64bb03484979c02c3, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.44: 107438940 bytes, SHA-256 0dcaa3a2a188f73244d61a31d96fffcd65f100cfd8444b85cbba6094cced1e61, sem assinatura de código. Os dois arquivos publicados foram baixados de novo do GitHub e conferidos. 67 testes automatizados aprovados.

## Beta 50: tela de comunidades redesenhada e sem "refresh" sozinho (17/12/2026)

- **Visual da lista de chats (parte de comunidades):**
  - Os três botões grandes (Mensagens privadas, Feed social, Próximos eventos) viraram uma linha de pílulas compactas.
  - A caixa de busca com quatro campos virou uma barra de busca arredondada (a busca acontece enquanto você digita, ou pelo botão da lupa) e, embaixo, filtros em pílulas: categoria, ordem e "Favoritas" (que acende quando ligada).
  - "Escolher meus interesses" virou "Meus interesses", com os temas como pílulas de tocar em vez de caixinhas.
  - Chats privados aparecem como linhas com nome, descrição e o botão "Abrir chat", nas cores do tema.
  - Os cartões das comunidades ficaram mais baixos no celular (capa menor).
  - Tudo nas cores do tema escuro e do claro.
- **"Refresh" sozinho:** a cada 15 segundos a página buscava a lista de novo do zero. Enquanto isso, a lista virava "Buscando comunidades...", encolhia e a tela pulava; quem tinha tocado em "Carregar mais" voltava para o começo. Agora a atualização roda a cada 30 segundos em segundo plano e só troca os cartões se algo mudou (nome, membros, online...), sem esvaziar a lista nem mexer na rolagem. Ela não roda enquanto você está digitando na busca ou nos interesses, nem depois de "Carregar mais".

Conferido numa tela de celular (412 px), nos temas claro e escuro, com a página de verdade e dados de exemplo: nada passa da largura da tela. Não testado num aparelho.

Android beta 50: 59315854 bytes, SHA-256 fd7cedcff09160fcadce5552a10449c8e4924ef9387563c451dafea5b7f1cde8, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.43: 107429960 bytes, SHA-256 dd65390dc43b694d037c3648f9cb9b937e7b7b248c0c5ff98f3eecae3fe0aa9a, sem assinatura de código. Os dois arquivos publicados foram baixados de novo do GitHub e conferidos. 67 testes automatizados aprovados.

## Beta 49: banners de perfil voltam a aparecer no celular (17/12/2026)

- **Banner do perfil:** no app Android, o banner de quem enviou um arquivo de imagem não aparecia (quem usou um link externo aparecia normal). O arquivo fica no servidor num endereço `/api/auth/media/...`, e o app troca esses endereços pelo do servidor só em imagens, vídeos e links. O banner é aplicado como fundo pelo estilo da página, então continuava apontando para o próprio app. Agora o app também troca esses endereços dentro dos estilos. Isso vale igualmente para capas de salas e eventos e para o papel de parede do chat, quando usam arquivos do servidor.

Conferido no motor do navegador (Electron): banner enviado, papel de parede (com gradiente por cima) e elemento adicionado depois passam a apontar para o servidor; links externos não são alterados. Não testado num aparelho.

Android beta 49: 59312063 bytes, SHA-256 49ddb88ca487ef108864261101a0ca1dec6086d2b1f741d81739f5a31c8c5380, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.42 (sem mudança funcional; o app do Windows já carregava os banners): 107426751 bytes, SHA-256 b6d93cda029ab5f5a757a069902d1d474960c6112d138be094bdc6e18e9da4c6, sem assinatura de código. Os dois arquivos publicados foram baixados de novo do GitHub e conferidos. 67 testes automatizados aprovados.

## Beta 48: vídeo da live numa janelinha fora do app e navegação mais leve (17/12/2026)

- **Janela flutuante no Android (como a do YouTube):** com o vídeo da live na tela (na sala ou no mini player), sair do app pelo botão Início ou pelo gesto deixa o vídeo numa janelinha por cima dos outros apps. Nela aparece só o vídeo. Tocar na janelinha e em "expandir" volta ao Purp onde você estava; arrastar para fora fecha. Ao fechar, o som é cortado até você voltar ao app (o vídeo não fica tocando escondido). No Android 12 ou mais novo ela entra sozinha com animação; do 8 ao 11, entra ao apertar Início. Funciona só no app Android (a janela é do próprio sistema). Ela pode ser desligada em Configurações > Apps > Purp > Picture-in-picture.
- **Travadas ao navegar com o mini player:** as outras telas abrem por cima da sala, mas o chat da sala continuava sendo desenhado por trás, inclusive as animações (como os nomes com arco-íris). Agora, enquanto outra tela está aberta, o chat fica escondido e com as animações paradas; só o vídeo continua. A sombra do mini player também ficou mais leve.

Conferido com o estilo real do app: na janelinha (320×180) o vídeo ocupa tudo e o resto (barra, botões, chat) some. O APK tem `supportsPictureInPicture` ligado. A janela flutuante é nativa do Android e não foi testada num aparelho (não havia celular nem emulador disponível).

Android beta 48: 59311751 bytes, SHA-256 15a2a4369d28a75626736bb3a841bd89632f9b32f033a0d37ac2935d68a2a41a, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.41: 107426770 bytes, SHA-256 685ebeaf484acf08aed97d46b7f1b53c3562ce345a46f8c7b86ca25ddb41af63, sem assinatura de código. Os dois arquivos publicados foram baixados de novo do GitHub e conferidos. 67 testes automatizados aprovados.

## Beta 47: mini player só com o vídeo, sem PiP e sem reações (17/12/2026)

- **Mini player:** ao sair da sala com a live tocando, o vídeo agora fica sozinho num cantinho, sem o quadro com nome da sala, host e botões. Tocar no vídeo volta ao chat da sala; arrastar muda o vídeo de lugar. Ele fica acima da barra de baixo e do botão de escrever.
- **Menu sumindo:** com a live no mini player, as outras telas (lista de chats, perfil, privado...) abriam sem a barra de baixo, e não dava para ir a lugar nenhum. Essas telas abrem num quadro por cima da sala, e o menu não era montado dentro de quadros. Agora ele aparece normalmente.
- **PiP retirado:** no celular, o botão PiP colocava o vídeo em tela cheia sem jeito de sair, a não ser fechando o app. O botão, a janela de ajuda do PiP e a página `pip-host.html` foram removidos (o "Janela flutuante" da transmissão de tela da chamada de voz continua).
- **Reações retiradas:** a fileira de emojis embaixo do vídeo e os emojis subindo no vídeo saíram. O servidor ainda aceita o evento antigo, para não dar erro em quem estiver com uma versão anterior.

Conferido numa tela de celular (412×915) com o estilo real do app: o mini player mostra só o vídeo (240×135), acima do botão de escrever e da barra, e o toque no meio do vídeo cai na camada que volta ao chat. Não testado num aparelho.

Android beta 47: 59304718 bytes, SHA-256 3ca939f3ef89bee84ed79470c1e19a72663976e038629322ca1b6d2c3c4c4aa3, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.40: 107426010 bytes, SHA-256 86e780449b43e485560ed545d7875d6d25bebcfafaa3d2b015cc22896fa2de28, sem assinatura de código. Os dois arquivos publicados foram baixados de novo do GitHub e conferidos. 67 testes automatizados aprovados.

## Beta 46: imagens do privado abrem em tela cheia (16/12/2026)

- **Privado:** tocar numa imagem enviada no privado agora abre em tela cheia, como no chat da sala. Para fechar, toque em qualquer lugar, no botão ✕ ou aperte Esc. Figurinhas continuam pequenas. Fotos de visualização única seguem o fluxo próprio delas e ainda só podem ser vistas uma vez.

Conferido num tamanho de celular: a imagem ocupa a largura da tela, fica centralizada e fecha pelos três jeitos. Android beta 46: 59310715 bytes, SHA-256 f48c181932ae5ac43a141963e896c12bd6ce0c502c50ea616361746f3ee9c557, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.39: 107430609 bytes, SHA-256 17eef3af46155eb30a2feafa177d2f9fbea70f7a239b5b79d5deb2c92b693c74, sem assinatura de código. 67 testes automatizados aprovados; teste rápido do app Windows aprovado.

## Beta 45: janelas no meio da tela (16/12/2026)

- **Aviso de atualização do app:** a janela "Atualização do Purp" abria grudada no topo da tela, por baixo da barra de status, em vez de no meio. O motivo era um ajuste geral do estilo ("* { margin: 0 }") que tirava a centralização automática das janelas.
- **Outras janelas da tela de chats:** a ajuda da janela flutuante (PiP) tinha o mesmo problema. Agora todas as janelas que não definem a própria posição voltam a abrir centralizadas.

Conferido medindo cada janela nas telas de chats, privado, perfil e feed, num tamanho de celular. Antes da correção, a de atualização e a da janela flutuante abriam no topo. Depois, todas ficam com o mesmo espaço em cima e embaixo.

Android beta 45: 59310107 bytes, SHA-256 f98ff7abcf32b9634d9803d47e8696ca4cb37eae0e09afd5bffcd7a990e08250, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.38: 107430233 bytes, SHA-256 ad9cee59503b2f68766ad3d1adfcceb137a129208e7c3ef9810d5bb35a493974, sem assinatura de código. 67 testes automatizados aprovados; teste rápido do app Windows aprovado.

## Beta 44: app do Android não fica mais por baixo das barras do sistema (16/12/2026)

- **Barra de status e barra de gestos:** no Android 15 ou mais novo, o app era desenhado atrás da barra de status (hora, bateria) e da barra de gestos. O cabeçalho das conversas ficava por baixo da hora, e a caixa de mensagem ficava por baixo da barra de gestos. O Capacitor 8 só desvia dessas barras quando cada página trata isso sozinha, e várias telas não tratavam. Agora o próprio Android afasta o app inteiro das barras (e do teclado), então nenhuma tela, janela ou menu fica por baixo delas. As barras ficam na cor escura do app, com ícones claros.
- **Privado:** o botão "Carregar anteriores" aparecia embaixo, entre as mensagens e a caixa de texto, cobrindo a conversa. Agora fica no topo, onde estão as mensagens antigas (rolar para cima continua carregando sozinho).

Android beta 44: 59309795 bytes, SHA-256 963e703be64f2b0a36912e7c547afeeb95d50efa18abd78271c9288d0bb0a3c4, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.37: 107430003 bytes, SHA-256 1dba6e2c0d9250574eb4e88c576327fb943c2ec1769227a044cbb8a8ce4ae3bb, sem assinatura de código.

**Testes:** 67 testes automatizados aprovados, compilação do Android aprovada e teste rápido do app Windows aprovado. A mudança das barras é nativa do Android e não foi vista num aparelho (não havia celular nem emulador disponível). Ela usa o mesmo método que o Capacitor já aplica em WebViews mais antigas.

## Beta 43: telas certas em todos os tamanhos de celular (16/12/2026)

Todas as telas do app foram conferidas em 10 tamanhos: de 280 px de largura (capa de celulares dobráveis) a 430 px (celulares grandes), e também com o celular deitado. O que foi corrigido:

- **Feed:** a caixa "Compartilhe uma ideia" e o botão Publicar passavam da borda do cartão. Em celulares de até 320 px, a página inteira ficava maior que a tela e arrastava para o lado (o painel "Mais" aberto no feed também ficava cortado). Agora tudo cabe, e "Publicar em" desce para a linha de baixo quando falta espaço.
- **Notificações:** os botões "Lida" e "Excluir" espremiam o texto, que quebrava sílaba por sílaba em celulares pequenos. Agora eles ficam embaixo do texto.
- **Caixa de mensagem (salas e privado):** em celulares compactos os botões ficaram menores para sobrar espaço para o texto. Antes, "Mensagem privada" quebrava em quatro linhas. Nas telas mais estreitas, o campo de texto fica numa linha e os botões embaixo.
- **Nomes nas mensagens das salas:** mensagens curtas cortavam o nome de quem enviou ("carla_mo…"). Agora o nome aparece inteiro.
- **Cabeçalho do privado:** com nomes longos, o botão "Assistir juntos" era cortado. Agora o nome encolhe primeiro, e nas telas mais estreitas o botão vira um ícone ▶.
- **Celular deitado:** o cabeçalho da sala ficou mais baixo (de ~115 px para ~68 px), sobrando mais espaço para as mensagens.

Android beta 43: 59293219 bytes, SHA-256 d295b03caef70055f286809c2537a2b94e6e7251c3eeda350bacf202b5fbc7ab, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.36: 107429966 bytes, SHA-256 885e5d6f5c221b36708626d1e31507613113e7e00b9b5200257f8192f0974e14, sem assinatura de código.

**Testes**
- 67 testes automatizados aprovados.
- O servidor rodou localmente com um banco de testes descartável, com contas, salas, mensagens, posts, conversas privadas e eventos de exemplo. Nada foi feito no banco de produção.
- Cada tela, com e sem login (14 telas e estados), foi aberta como celular nos tamanhos 280×653, 320×568, 360×640, 360×800, 375×667, 390×844, 412×915, 430×932, 640×360 e 844×390. Uma verificação automática procurou elementos passando da tela ou da caixa onde estão, e as capturas foram revisadas. Depois das correções, nenhuma página passa da largura da tela.
- Teste rápido do app Windows empacotado aprovado. Não testado em aparelhos físicos.

## Beta 42: barra de baixo flutuante no celular (16/12/2026)

- **Barra nova:** a barra de baixo virou uma cápsula flutuante de vidro, só com ícones (Chats, Mensagens, Feed, Notificações e Mais). O item da tela atual fica num círculo destacado, e as notificações aparecem numa bolinha com o número. Os nomes continuam disponíveis para leitores de tela.
- **Ao rolar:** rolando para baixo, a barra encolhe para uma bolinha com o ícone da tela atual, no canto esquerdo. Rolando para cima (ou voltando ao topo), ela abre de novo. Tocar na bolinha também abre a barra, sem trocar de tela.
- **Botão de escrever:** um botão redondo no canto direito, acima da barra, que desce para o lado da bolinha quando a barra encolhe. Ele muda conforme a tela: na lista de chats cria um chat, em Mensagens abre a busca de pessoas, em Eventos abre "Criar evento" e no Feed vai para a caixa de publicação. Nas outras telas leva a uma publicação nova no feed.
- Funciona nos temas escuro e claro. Dentro de uma conversa, a barra e o botão continuam escondidos.

Android beta 42: 59291983 bytes, SHA-256 8c0f437f538d4217c89cb6b2b88878a8178b78f33a758b74d0fc85d3a10809d8, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.35: 107429101 bytes, SHA-256 ee4cd8d634756243eb9df30a9851191504e77d1b67086a22f541a8c344d4ece6, sem assinatura de código. No Windows a barra só aparece com a janela estreita.

**Testes:** 67 testes automatizados aprovados. Em uma janela do tamanho de um celular (feed, chats, mensagens e eventos, temas escuro e claro): a barra encolhe ao rolar para baixo, abre ao rolar para cima e ao tocar na bolinha (sem trocar de página), e o botão de escrever acompanha. Teste rápido do app Windows empacotado aprovado. Não testado em aparelho.

## Beta 41: Twitch e lives do YouTube no assistir junto (16/12/2026)

**O que dá para assistir junto agora** (na projeção da comunidade e no "Assistir juntos" do privado)
- **Lives do YouTube:** links `youtube.com/live/...`, `watch?v=...` de uma live, `youtu.be`, Shorts e YouTube Music.
- **Canais ao vivo da Twitch:** `twitch.tv/canal`.
- **Vídeos gravados da Twitch:** `twitch.tv/videos/123...`. Esses têm posição, salto e pausa sincronizados como os vídeos do YouTube.

**Como funciona nas lives**
- Em live, cada pessoa fica no "ao vivo" do próprio player. Só play e pausa são sincronizados: tentar alinhar a posição fazia o player pular sem parar. Ao voltar de uma pausa numa live do YouTube, o player volta para o ponto ao vivo.
- No privado, aparece "● AO VIVO" no lugar da barra de progresso.
- Na projeção, os botões ficam numa faixa acima do player da Twitch, e quem assiste usa os controles da própria Twitch (som, qualidade, tela cheia).

**Limites da Twitch**
- Canais +18 só abrem para quem estiver logado na Twitch. O app avisa isso ao adicionar um link da Twitch.
- O anúncio do começo da Twitch não pode ser pulado nem pausado.
- Clipes da Twitch ainda não são aceitos.
- A Twitch só toca se nada cobrir o player. As sombras do cabeçalho e da caixa de mensagem chegavam até ele e impediam o início, então elas somem enquanto um player da Twitch está aberto.

O servidor passa a aceitar os novos tipos de link (`twitch:canal` e `twitchvod:número`) e recusa qualquer outro formato com uma mensagem clara. Não houve mudança no banco de dados.

Android beta 41: 59290667 bytes, SHA-256 0d9ad45d09266b950f3059ec1e2c224bff46d7c8f63f0c3cfa7b1f0b3065ac26, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.34: 107428011 bytes, SHA-256 cea644cd848d135945311443713fc1abef30ba38e46ae9968adf4b671cbc94ab, sem assinatura de código.

**Testes**
- Automatizados: 67 aprovados, incluindo um teste novo que confere quais links são aceitos e se o app e o servidor concordam.
- Projeção em duas janelas com os players reais: vídeo do YouTube sincronizado, troca para a Twitch (`lofigirl`) com os dois tocando e pausa propagada, troca para uma live do YouTube sem pulos (avanço de 3,0 s a cada 3 s). Também testado em tela de celular.
- Privado em duas janelas: canal da Twitch tocando nas duas, "● AO VIVO" e pausa propagada, depois live do YouTube.
- A Twitch também toca com as regras de permissão do app Windows. Teste de voz e teste rápido do app Windows empacotado aprovados.
- Não testado em aparelho: Twitch dentro do app Android.

## Beta 40: transmissão de tela e assistir junto mais estáveis (16/12/2026)

**Compartilhar tela nas chamadas da comunidade**
- **Som da tela no lugar certo:** quem compartilhava primeiro sem som e depois com som tinha o áudio da tela tocado no lugar da própria voz. Agora o som da tela vai sempre para o player da tela.
- **Menos travamento:** a qualidade antes ficava fixa em 5 Mbps para cada pessoa da chamada (até 25 Mbps de envio), e o ajuste nem chegava a valer. Agora a banda é dividida entre quem assiste (de 1,2 a 4,5 Mbps por pessoa). O mesmo vale para a tela compartilhada pelo app Android.
- **Qualidade "Fluido (vídeos)" ou "Nítido (textos)":** ao lado de "Compartilhar tela". Fluido mantém 30 quadros por segundo para vídeos e jogos. Nítido prioriza letras legíveis. Dá para trocar durante a transmissão.
- **Som de vídeos sem filtro de voz:** o áudio da tela não passa mais pelo cancelamento de eco e de ruído, que deixava músicas e filmes abafados. Se a tela for compartilhada sem som, aparece um aviso explicando como ativar.
- **Para quem assiste:** botão **Ampliar** (vídeo grande na janela, Esc fecha), **Janela flutuante** (PiP, no computador), controle **Som da tela** (fica salvo) e toque duplo para tela cheia. A imagem não pisca mais preta quando a tela fica parada.
- **Conexão:** quando a conexão com alguém cai, ela é refeita sozinha. Se a internet cair por alguns segundos, o app volta sozinho para a mesma chamada (no mesmo estado do microfone).
- O indicador "Falando" só avisa o servidor quando muda, em vez de 3 vezes por segundo, e não recria mais a lista de participantes (o controle de volume parava de responder durante o arraste).

**Assistir junto (projeção da comunidade)**
- Quem assiste não entra mais no ciclo de "pular, carregar, pular" com internet lenta. A posição recebida é corrigida pelo atraso da rede, e a sincronização acontece de novo ao voltar para a aba.
- Quem já ativou o som não precisa tocar em "Ativar som" a cada vídeo novo.
- O servidor manda a sincronização para a sala a cada ~4 segundos (antes eram cerca de 1,2 vez por segundo para cada pessoa). Play, pausa e saltos continuam indo na hora.

**Assistir juntos no privado**
- **Relógio do aparelho:** a posição do vídeo era calculada com a hora do celular. Um aparelho com a hora errada assistia adiantado ou atrasado. Agora vale a hora do servidor.
- **Sincronia contínua:** antes as duas pessoas só se alinhavam ao dar play, pausar ou pular. Agora a posição é conferida a cada 3 segundos.
- **Controles novos:** botão Reproduzir/Pausar, barra de progresso com tempo ("1:04 / 22:24") no lugar do campo de segundos, e "Ativar som" quando o navegador bloqueia o som automático. O vídeo ficou um pouco menor, para os controles aparecerem sem rolar.
- **Tela no privado:** vídeo e som da tela tocam no mesmo player (volume, tela cheia e janela flutuante funcionam). A prévia da própria tela ficou sem som (antes causava eco), e a conexão se refaz sozinha se cair.

**App Windows:** a escolha da tela era uma caixa com um botão para cada janela aberta, sem prévia. Agora abre uma janela com miniaturas, separada em "Tela inteira" e "Janela", e com a opção "Compartilhar o som do computador".

Android beta 40: 59285245 bytes, SHA-256 63f7c77b5c813ad601b78a359582c256c3b7a1376c6f222d3ef5603f4c1324d6, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.33: 107423397 bytes, SHA-256 3f4f4fca12a2637b8e45fa22592817bb46b1b505a4a8ecd78319f7cc8d8e4405, sem assinatura de código.

**Testes**
- Automatizados: 66 aprovados.
- `npm --prefix desktop run test:voice` (4 clientes WebRTC reais): aprovado, com as verificações novas de som da tela adicionado depois, banda dividida entre 3 espectadores e modo ampliado. A verificação do som falha com o código anterior, o que confirma o defeito. O roteiro estava sem o elemento `#voice-section` desde a beta que esconde a barra de voz, e foi corrigido.
- Assistir juntos no privado, em duas janelas com o player real do YouTube e o relógio de uma delas 45 s adiantado: play, salto para 60 s e pausa ficaram a até 1 s de diferença.
- Seletor de tela do Windows aberto com as fontes reais do computador, devolvendo a tela escolhida com som. Teste rápido do app empacotado aprovado.
- Não testado em aparelhos: compartilhamento real pelo Android e som do Windows com outras pessoas na chamada.

## Beta 39: lista de pessoas ao presentear (14/12/2026)

- **Escolher quem recebe o presente:** o botão "Presentear" da loja agora abre uma lista com as pessoas que você segue. É só tocar em alguém e confirmar. O campo de cima busca qualquer pessoa do Purp pelo nome (quem você segue aparece primeiro, marcado com "Você segue"), e ainda dá para digitar o nome de usuário completo à mão.
- Quem já tem o item aparece apagado, com "Já tem este item", e não pode ser escolhido. Pessoas bloqueadas (nos dois sentidos) não aparecem.
- O botão mostra o nome de quem foi escolhido ("Presentear fulano") antes de gastar as moedas.
- O aviso "Presente enviado para…" agora continua na tela. Antes, ele sumia logo, porque a página se atualizava em seguida.
- Novo endereço no servidor: `GET /api/gamification/gift-recipients` (com `q` para buscar e `item` para marcar quem já tem o item).

Android beta 39: 59278341 bytes, SHA-256 584925bdf35b3c9fde152e427a81b8acdf175902ebad5f61e12fe4b353753abf, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.32: 107415658 bytes, SHA-256 a1812e125187882a539e3fb5caef31d0572370eced7b2b4bf0a3476955f40a57, sem assinatura de código.

**Testes**
- Automatizados: 66 aprovados.
- No navegador (computador e celular), com contas temporárias apagadas no fim: a lista mostrou só quem a conta segue, com quem já tinha o item bloqueado; a busca trouxe também quem ela não segue; um nome inexistente mostrou o aviso de "ninguém encontrado"; o presente escolhido na lista chegou ao inventário de quem recebeu e o aviso de envio ficou na tela. Sem erros de JavaScript.

## Beta 38: tema Meia-noite preta (14/12/2026)

- **Novo tema na loja: Meia-noite preta** (épico, 45 moedas). Fundo preto absoluto, bom para telas AMOLED, com botões e destaques em cinza-prateado e o mascote em versão prateada. Ele vale para o site e para os apps inteiros, como os outros temas, e também funciona no modo claro (com detalhes em grafite).
- O motor de temas ganhou a opção `darkL`, que escurece os fundos escuros do tema. Assim o preto fica preto de verdade, e não um azul-marinho escuro.
- O item da loja vem da migração `20261214000000_midnight_black_theme`. Ele só aparece na loja depois que a migração for aplicada no banco de produção.

Android beta 38: 59276473 bytes, SHA-256 3de453341848234a4406858eb5e4d8c91e5debf3fdaa9c66e32db688c3b39c46, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.31: 107414132 bytes, SHA-256 becf2cef0e2c22cab5b3b829c5e415ff434a8b720316fb47855db08b3b200199, sem assinatura de código.

**Testes**
- Automatizados: 66 aprovados.
- O tema foi aplicado em 7 telas (início, feed, privado, perfil, loja, notificações e sala) no computador (1280 px), no celular (412 px) e no modo claro, sem erros de JavaScript. As capturas foram conferidas.

## Beta 37: envio de fotos no app do celular (14/12/2026)

- **Fotos não saíam no app Android:** a sala e o privado enviam fotos com `XMLHttpRequest`, para mostrar a barra de progresso. O adaptador do app (`mobile/platform-runtime.js`) só redirecionava `fetch` para o servidor. Por isso o envio ia para o próprio celular e falhava com "Não foi possível enviar a imagem/o arquivo". Agora `XMLHttpRequest` para `/api/...` também vai ao servidor. O problema existia no app desde que o envio com progresso entrou; o site no navegador não era afetado.
- **Fotos grandes recusadas:** fotos de celular com mais de 5 MB, ou em HEIC, eram recusadas na sala ("Envie imagens… de até 5 MB") e no privado ("A imagem é grande demais"). O novo `photo-prep.js` reduz a foto para no máximo 1920 px e a converte para JPEG antes do envio, como já acontecia nos stories. Fotos pequenas em PNG, JPEG ou WebP continuam indo como estão.
- O seletor de arquivos dos chats agora aceita qualquer imagem do celular.

Android beta 37: 59196329 bytes, SHA-256 1dcf4974620168a688de6da8223050f8d44b3e01c4d9c59ad112f26f6d1b0c9b, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.30: 107336038 bytes, SHA-256 e1ea93a074a5de909a20aa0cfdd4fbd54b451b30c3e1b67cf4603635721b0ebd, sem assinatura de código.

**Testes**
- Automatizados: 66 aprovados (novo teste do redirecionamento de `XMLHttpRequest` no adaptador), 13 integrações opcionais ignoradas.
- O pacote `www` do app foi servido no Chrome em modo celular, apontando para o servidor publicado, com contas temporárias. Texto e uma foto de 13 MB foram enviados e confirmados na sala e no privado. Antes da correção, a foto ia para o próprio app e voltava 404.

## Beta 36: navegação nova no celular (14/12/2026)

Só a versão de celular (telas de até 620 px) mudou. O computador continua igual.

- **Uma barra de baixo para todas as telas:** Chats, Mensagens, Feed, Notificações (com o número de não lidas) e Mais. Ela substitui as barras diferentes que cada página tinha (que não tinham Feed nem Notificações). A tela atual fica marcada com um destaque atrás do ícone.
- **Barra que se esconde:** ao rolar para baixo ela some e libera a tela, e ao rolar para cima ou voltar ao topo ela reaparece. Dentro de uma conversa (sala ou privado) e com o teclado aberto, ela não aparece, para dar espaço às mensagens.
- **Painel "Mais":** abre de baixo, com o seu perfil no topo, atalhos para Projeções, Eventos, Recompensas, Editar perfil, Baixar app (só no navegador) e Administração (só para administradores), o botão de modo claro/escuro, Regras e Privacidade. Fecha tocando fora, arrastando para baixo ou com Esc.
- **Topo das páginas mais limpo:** o sino e o botão de tema saíram do topo das páginas no celular, porque agora estão na barra e no "Mais".
- **Sala:** botão de voltar (‹) no topo. "Projeção: assistir junto" entrou no menu ⋮, que no celular perdeu os links que já estão na barra.

Android beta 36: 59193430 bytes, SHA-256 ed4d3bf2385ee5546136aac026635f58c0517a3fcc4ae0a2b3d111ea9fecec0c, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.29: 107334907 bytes, SHA-256 71c6235445ba2d8a7a3e2c310f137432931ea86d65952989ac5279011b2a2413, sem assinatura de código.

**Testes:** automatizados com 65 aprovados e 13 integrações opcionais ignoradas. No navegador em 412 px, com conta temporária, a barra some ao rolar para baixo e volta ao rolar para cima, e o painel "Mais" abre, mostra o perfil e fecha com Esc, nos modos escuro e claro. Reações e respostas continuam funcionando na sala e no privado. Sem erros de JavaScript em 7 páginas. O computador (1280 px) foi conferido sem mudanças.

## Beta 35: Recompensas na barra lateral (14/12/2026)

- O link "Conquistas, missões e loja" saiu de baixo das medalhas no perfil. A página de recompensas agora tem o próprio item "Recompensas" (ícone de troféu) na barra lateral, que fica marcado quando ela está aberta. O botão "Conquistas e loja" no fim do perfil continua, para quem usa o celular, que não tem barra lateral.
- Barra lateral estreita (telas entre 901 e 1199 px): rótulos um pouco menores, para "Recompensas" e "Notificações" caberem, e espaçamento menor em telas baixas, para o botão de tema não ficar escondido.

Android beta 35: 59189162 bytes, SHA-256 9f9a8d0a029bd21ac6cc75cf6b6fdedbbf7d611ae7435dce1d6573c7e76f6694, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.28: 107331914 bytes, SHA-256 92d9948d6f7bb29be941441e4c9c027f0bb7d21af5010f924ac001e7a8017d88, sem assinatura de código.

**Testes:** automatizados com 65 aprovados e 13 integrações opcionais ignoradas; capturas do perfil e das recompensas em 1280×860 e 1000×700, sem erros de JavaScript.

## Beta 34: "+" do story centralizado (14/12/2026)

- O "+" do "Seu story" (e o do botão de adicionar outro story) era um caractere de texto, e cada fonte o desenhava numa altura diferente, então ficava fora do centro do círculo. Agora é desenhado com duas barras em CSS e fica centralizado em qualquer aparelho.

Android beta 34: 59188930 bytes, SHA-256 7e68f3a0a656dd37ec878f12b814df38c2008915e0e4b4ff30036694a909cc46, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.27: 107331518 bytes, SHA-256 48201b4a2607d39558f20a2a2eb34afa9e38dfbabfdb43590f516947847057f0, sem assinatura de código.

**Testes:** automatizados com 65 aprovados e 13 integrações opcionais ignoradas; captura da fileira de stories conferida.

## Beta 33: chat mais limpo, menu de mensagem novo e barra lateral (14/12/2026)

**Menu da mensagem (sala e privado)**
- Mesmo formato nos dois chats: as seis reações numa fileira em cima, depois as ações com ícone (Responder, Copiar texto, Editar, Encaminhar, Fixar, Salvar figurinha) e, separadas em vermelho no fim, Denunciar e Apagar. A sua reação fica marcada, e tocar nela de novo a remove.
- Saíram do menu as seis linhas "Reagir …" e a opção "Informações". O horário completo aparece ao parar o mouse sobre a hora.
- No celular, o menu abre como uma gaveta embaixo da tela (toque longo ou ⋯). No computador, abre ao lado do ⋯ ou com o botão direito. Esc fecha, e as setas navegam entre as opções.

**Chat privado com o estilo da sala:** cada mensagem tem avatar (com moldura), nome, horário e ⋯, com o mesmo balão, tamanho de texto e citação de resposta da sala. A fileira fixa de botões embaixo de cada mensagem (Responder, Encaminhar, reações, Excluir) foi trocada pelo menu. As reações aparecem em fichas com contagem. `/api/auth/me` agora informa a moldura equipada, para as suas mensagens também mostrarem a moldura.

**Tela da sala no computador**
- Fixadas, Enquetes, Buscar, Voz e Projeção viraram ícones no cabeçalho, ao lado do ⋮.
- A barra "Voz e compartilhar tela" só aparece com chamada aberta.
- O painel de live só aparece com live ativa ou ao tocar no ícone de projeção. Com live ativa, o ícone mostra uma bolinha vermelha.
- O espaço liberado vai para as mensagens.

**Menu ⋮ da sala:** no computador ficou com Participantes e informações, Convidar, Gerenciar, Fundo, Som, Denunciar e Sair. Notificações, Feed, Eventos e Administração continuam no menu só no celular, onde não há barra lateral. "Mensagens privadas" saiu do menu, porque agora está na barra de baixo.

**Barra lateral:** "Chats" e "Comunidades" abriam a mesma tela. "Comunidades" saiu, e entraram Mensagens, Feed, Eventos e Notificações (com o número de não lidas no sino). Os ícones agora são de traço, na cor do tema. No celular, a barra de baixo troca "Comunidades" por "Mensagens".

**Modo claro:** corrigidos o nome e o horário das suas mensagens no privado (estavam roxo sobre roxo), a faixa "Respondendo a…" e o botão "Assistir juntos".

Android beta 33: 59188746 bytes, SHA-256 7519665a052678312d4490947732b4229771c652e2d0cc47443173b14c3c5b26, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.26: 107331594 bytes, SHA-256 fbff3bb2bb391d154a94dac4021517f8fb1172ebb7e1a43c657759c9c784a8f3, sem assinatura de código.

**Testes**
- Automatizados: 65 aprovados, 13 integrações opcionais ignoradas.
- Integração com servidor local: conversas privadas, comunidade e atualização grande aprovadas.
- No navegador, com contas temporárias: reagir, remover a reação e responder pelo menu novo na sala e no privado; os ícones do cabeçalho abrem e fecham os painéis; sem erros de JavaScript em 7 páginas no computador, no celular (412 px) e no modo claro.

## Beta 32: stories, modo claro e recompensas em abas (14/12/2026)

**Stories**
- **Fotos não abriam:** a foto era enviada, mas a checagem do endereço no armazenamento (`cloudinaryAsset` em `chatMedia.js`) não aceitava o tipo `story_image`. Por isso ela nunca abria ("Imagem indisponível"), não era apagada ao excluir o story ou quando ele vencia, e a limpeza de arquivos abandonados travava nela.
- **Fotos de celular recusadas:** fotos com mais de 5 MB, em HEIC ou em outros formatos eram recusadas. Agora o app reduz a foto para no máximo 1920 px e a converte para JPEG antes de enviar. Numa foto de 13 MB, o envio caiu para cerca de 1 MB no pior caso, e o servidor guarda stories em até 1440×1920.
- **Demora para aparecer:** o story publicado entra na fileira na hora, sem esperar outra busca no servidor.
- **Foto de perfil saindo do círculo:** uma foto de perfil vertical esticava o círculo da fileira de stories para baixo. Agora fica dentro dele.
- **Foto passando da moldura:** a foto do story agora cabe dentro do visualizador.
- **Campo de resposta:** fica embaixo, não mais no meio da tela por cima do texto.

**Modo claro:** muitas regras só existiam para o fundo escuro: texto lilás-claro, cartões quase pretos, bordas escuras e campos de formulário escuros. O motor de cores do `purpverse-shell.js` agora ajusta essas regras no modo claro: escurece o texto claro, clareia o fundo escuro e suaviza a borda escura. Ele trata texto e fundo da mesma regra em conjunto, para não deixar texto branco sobre fundo claro. Ficam de fora as regras já feitas para o modo claro e as áreas escuras de propósito (stories, vídeo, visualizadores). Os temas da loja escurecem um pouco mais os tons médios no modo claro. Medição de contraste em 9 telas, no computador e no celular: sem texto ilegível além de casos sobre capas e degradês, que foram conferidos nas capturas.

**Recompensas:** Temporada, Missões, Conquistas, Loja e Inventário viraram abas separadas, e só a escolhida aparece (o endereço guarda a aba, por exemplo `gamification.html#shop`). O histórico de moedas saiu da tela.

Android beta 32: 59181842 bytes, SHA-256 af9237d2b29f43aa6454270ecee552c2ef8a91a9e55611b1162e0b47089d3c23, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.25: 107326039 bytes, SHA-256 090b787b1f980dc0e3593abd01caf5a4eb0fa26acebb001d57a112c9e0f9a3b6, sem assinatura de código.

**Testes**
- Automatizados: 65 aprovados, 13 integrações opcionais ignoradas.
- Integrações ao vivo contra um servidor local: na rodada conjunta, gamificação, moderação e notificações falharam e a do feed social travou por 3 minutos, com o banco lento naquele momento. Rodadas uma a uma, as quatro passaram.
- O fluxo completo de story com foto foi conferido no Chrome.

Publicação: [beta 32](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.32).

## Beta 31: temas no app inteiro e efeitos de entrada (11/12/2026)

**Temas do app** (Sakura, Oceano, Floresta, Pôr do sol, Meia-noite dourada) agora mudam todas as telas, no modo escuro e no claro. O `purpverse-shell.js` percorre as folhas de estilo da página (inclusive as carregadas depois) e troca os tons roxos, violeta, índigo e magenta e os fundos azul-marinho da marca pela cor do tema, em cores, degradês, bordas e sombras. As outras cores ficam: verde de online, vermelho de erro, dourado das moedas, cores de nível, de cargos e dos itens da loja. Ao trocar ou tirar o tema, as cores originais voltam sem recarregar a página. As regras antigas, que só redefiniam algumas variáveis e deixavam cartões escuros no modo claro, saíram. O mascote do Purp muda de cor com o tema (`/image/mascot/<tema>.png`) no menu, nos cabeçalhos, nas telas vazias, no ícone da aba e na prévia da loja.

**Efeito de entrada**: quem entra numa sala agora vê o próprio efeito ("Você chegou pegando fogo!"). Antes o servidor mandava o efeito só para os outros, e com intervalo de 10 minutos. Os outros participantes passam a vê-lo no máximo uma vez a cada 3 minutos por pessoa e sala. O banner fica acima de tudo, com contorno e sombra no texto, e continua visível quando o aparelho tem as animações desligadas. Antes, nesse caso, ele sumia na hora.

**Loja**: as prévias dos efeitos de entrada ficaram legíveis, e as de "Nome em chamas" e "Nome arco-íris", que apareciam vazias, voltaram a mostrar o nome.

Android beta 31: 59179186 bytes, SHA-256 70f2d593801a59c4c85a7198b518cf5369340b6b431efbaf0605ef2596d7d439, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.24: 107323907 bytes, SHA-256 ae5733c2f705cdc4f0bf5b5c0924072a5a3751b79630cf27dd11630afbd9e807, sem assinatura de código. Testes automatizados: 65 aprovados, 13 integrações opcionais ignoradas; as integrações ao vivo passaram contra um servidor local; o efeito de entrada foi conferido com dois usuários de teste; os cinco temas foram conferidos em 11 telas sem erros de JavaScript.

Publicação: [beta 31](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.31).

## Beta 30: molduras nas conversas (11/12/2026)

A moldura de avatar equipada aparece também em volta do avatar nas mensagens das salas (públicas e privadas) e na lista de conversas privadas, inclusive as animadas. O servidor envia a moldura junto com o autor de cada mensagem (`user.frame`, ao lado de `user.nameColor`) e com a outra pessoa da conversa privada (`other.frame`); com `relationJoins` isso não acrescenta consultas. No app, `PurpFrames.frameAvatar` (em `avatar-frames.js`, agora carregado também no chat e nas mensagens privadas) envolve o avatar pequeno e aplica a moldura; os estilos ficam em `purp-extras.css`.

Android beta 30: 58771921 bytes, SHA-256 5daa96f7efbd05fc0d4273d2aec1868c08a3f75295787411a19bd93e7c70fe50, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.23: 106930922 bytes, SHA-256 b7ede49dc7cf11341162f6a7e0ef43493af3d0bb198649dd8a10d9c9949c5f2d, sem assinatura de código. Testes automatizados: 65 aprovados, 13 integrações opcionais ignoradas; as integrações ao vivo de chat, mensagens privadas, comunidades e gamificação passaram contra um servidor local.

Publicação: [beta 30](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.30).

## Beta 29: Purp mais rápido (11/12/2026)

Medição antes da mudança (Chrome, servidor de produção): nenhum arquivo da interface vinha do cache do navegador (`Cache-Control: max-age=0` em tudo), toda chamada da API levava 400 ms ou mais e algumas telas faziam muitas consultas ao banco em sequência (feed "Para você": 12; Recompensas: 28).

**Banco**: o Prisma passa a usar `relationJoins` (relações carregadas na mesma consulta; o feed caiu de 12 para 3 consultas). As 19 contagens de conquistas e missões viraram uma consulta SQL só (Recompensas: 28 para 9 consultas; conferido contra a versão anterior em todas as contas, 92 comparações sem diferença). O login de cada requisição fica 30 s em cache (limpo ao sair de todos os dispositivos e ao excluir a conta). Perfil, vitrine, stories e eventos buscam em paralelo o que não depende um do outro; a sala Geral é garantida uma vez por processo; as sugestões de pessoas ficam 5 min em cache; o pool do Prisma vai a 10 conexões (`DATABASE_POOL_SIZE` muda).

**Interface (web)**: `src/services/staticAssets.js` calcula uma versão do deploy a partir de `public/` e reescreve em memória os endereços locais de .js e .css para `?v=<versão>`, que ficam guardados por um ano (`immutable`); as páginas sempre revalidam. Cada página ganha `modulepreload` para os módulos que importa (a sala principal pré-carrega 22 em paralelo) e regras de pré-busca das páginas do Purp ao passar o mouse ou tocar num link. Imagens: 1 dia, fotos de perfil versionadas: 1 ano. Ligado no Render (`RENDER`) ou com `NODE_ENV=production`/`PURP_STATIC_CACHE=1`.

**Apps e web**: pedidos simultâneos de `/api/auth/me` viram um só; o feed pede as publicações junto com os dados da conta; o perfil carrega conta, perfil, publicações, vitrine e ranking ao mesmo tempo. O `mini-player.js` era importado com três versões diferentes (três cópias do módulo, e a janela flutuante não recebia a ressincronização); agora é uma só.

Diagnóstico: `GET /api/health` mostra o tempo até o banco (`dbMs`) e há quanto tempo o servidor está ligado; as respostas da API trazem `Server-Timing`.

Android beta 29: 58771249 bytes, SHA-256 f4390850c5b9142b5855af8588b155bcef3afcfb8930ce4eb4c151577b03d74d, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.22: 106930406 bytes, SHA-256 9075097c850d382011f97a11261f3a922eb037b312cbf1293692fc6bd7228188, sem assinatura de código. Testes automatizados: 65 aprovados, 13 integrações opcionais ignoradas; as 9 integrações ao vivo passaram contra um servidor local com o cache ligado.

Publicação: [beta 29](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.29).

## Beta 28: sem verificação em duas etapas (11/12/2026)

A verificação em duas etapas (código de aplicativo autenticador) foi retirada: sai da área Segurança do perfil, da tela de login e do servidor (rotas `/api/auth/2fa/*` e `/api/auth/login/2fa`, serviço `totp.js`). Nenhuma conta chegou a ligar a verificação. As colunas `totpSecret` e `totpEnabled` continuam no banco, vazias e sem uso, para não exigir uma migração que apague colunas. Dispositivos conectados, "Ouvindo agora" e "Baixar meus dados" continuam.

Android beta 28: 58769833 bytes, SHA-256 cf30484539529d8eb790827e12fd69454b1ec5ea7b919e5e6f41c51563f3991f, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.21: 106929141 bytes, SHA-256 11c221b416f3345701a1ae750a213794b14576b5554baf0b35b23187b43f7f15, sem assinatura de código. Testes automatizados: 62 aprovados, 13 integrações opcionais ignoradas; a integração ao vivo `bigUpdate.integration.test.js` passou contra um servidor local.

Publicação: [beta 28](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.28).

## Beta 27: a grande atualização (11/12/2026)

**Conversas**: editar mensagens de texto por até 24 horas (aparece "editada") e encaminhar para até 5 salas ou conversas. Indicador "gravando áudio…" nas salas e nas mensagens privadas. Mensagens que falharam por falta de conexão são reenviadas sozinhas quando a conexão volta, e a mensagem de falha diz o motivo.

**Mensagens privadas**: foto de visualização única (abre uma vez para quem recebeu), mensagens temporárias de 1 hora, 1 dia ou 7 dias, e exportação da conversa em texto.

**Stories**: de texto (6 fundos) ou imagem, duram 24 horas. Fileira no feed, anel no avatar do perfil, lista de quem viu e resposta que chega por mensagem privada (ou como notificação quando ainda não há conversa).

**Salas**: modo lento (5 s a 5 min) e palavras bloqueadas (sem diferenciar acentos nem maiúsculas); donos e coadmins não ficam sujeitos a elas. Cargos com nome e cor criados pela administração (até 20 por sala). Minijogos por comando: /dado, /moeda, /sortear, /bola8, /ppt, /numero e /ajuda, sorteados no servidor. Nas projeções, reações flutuantes e votos na playlist: a mais votada toca primeiro.

**Loja e gamificação**: 5 temas do app, 5 cores de nome e 4 efeitos de entrada nas salas. Presentear itens a outra pessoa. Passe da temporada mensal com 6 níveis (100 a 2000 XP) e o título "Campeão da temporada" no último. 10 moedas a cada 7 dias seguidos de check-in. Conquistas secretas e até 3 conquistas em destaque no perfil.

**Conta**: (a verificação em duas etapas desta versão foi retirada na beta 28) lista de dispositivos conectados com opção de encerrar cada sessão ou todas as outras, sair encerra a sessão no servidor, "Ouvindo agora" no perfil e "Baixar meus dados" (JSON). Sugestões de pessoas para seguir no feed.

**Windows**: status (online, ausente, ocupado, invisível) e "Não perturbe" pelo ícone da bandeja; com "Não perturbe" o app não mostra notificações. O atualizador passa a aceitar URLs do repositório `purp` e do `chat-amino-2`: desde a beta 18 o manifesto do Windows apontava para `purp` e as versões instaladas ignoravam o aviso. O manifesto volta a usar `chat-amino-2`, que o GitHub redireciona, então as versões antigas também recebem esta atualização.

Correções: um erro de envio sem confirmação podia entrar em repetição sem fim no servidor; acentos quebrados na tela de mensagens privadas.

As migrações `20261212000000_big_update` e `20261212000100_big_update_items` precisam ser aplicadas (`npx prisma migrate deploy`); já foram aplicadas no banco de produção.

Android beta 27: 58771601 bytes, SHA-256 9993e41ce910a925e2d3306001745620b9f01f27e5fd8331324617d4e8ed0155, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.20: 106930574 bytes, SHA-256 d45bb06ca5d812b8cd1c90fc89ea1f98f73ca85409ba684782bd1ac8f9d26814, sem assinatura de código. Testes automatizados: 64 aprovados, 13 integrações opcionais ignoradas; todas as integrações ao vivo (incluindo a nova `bigUpdate.integration.test.js`) passaram contra um servidor local com o banco migrado.

Publicação: [beta 27](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.27).

## Beta 26: Purp instalável no iPhone (11/12/2026)

**iPhone sem App Store**: o Purp agora é um aplicativo web instalável (PWA). No Safari, Compartilhar → **Adicionar à Tela de Início** cria o ícone do Purp, que abre em tela cheia, sem a barra do navegador. Foram adicionados `public/manifest.webmanifest`, os ícones em `public/image/app` (gerados por `scripts/generate-pwa-icons.js` a partir do mascote) e as marcações para iOS e Android em todas as páginas. O cartão do iPhone em `/downloads.html` mostra os passos e detecta se o Purp já está instalado ou se a pessoa está em outro navegador do iPhone. Em Notificações, quem abre pelo Safari sem instalar vê como instalar, porque o iOS só entrega notificações push ao Purp aberto pela Tela de Início (iOS 16.4 ou mais recente). O login do Purp instalado é separado do login no Safari. No iPhone, o Purp ainda não transmite a tela.

Android beta 26: 58735890 bytes, SHA-256 f5bca737c45b08ec6fdb20779dbfb8c18e2336a242b950c4dadfd3c4ba224559, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.19: 106901430 bytes, SHA-256 a048e199062747cfdd14b829fc33bcac3f1a841333fbd6cb9406e66f20b00164, sem assinatura de código. Testes automatizados: 59 aprovados, 12 integrações opcionais ignoradas.

Publicação: [beta 26](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.26).

## Beta 25: separador de dia nos chats, quem curtiu e selos de nível (11/12/2026)

**Separador de dia**, como no Chat-Ruvolo: nas salas (públicas e privadas) e nas mensagens privadas, antes da primeira mensagem de cada dia aparece "Hoje", "Ontem", o dia da semana (até 6 dias atrás) ou a data completa. O módulo `public/script/day-separators.js` observa a lista de mensagens e ajusta os separadores sozinho ao carregar mensagens antigas, receber ou apagar mensagens; "Hoje" vira "Ontem" depois da meia-noite sem recarregar.

**Quem curtiu**: a rota `GET /api/posts/:id/likes` lista quem curtiu (mais recentes primeiro, de 30 em 30, com `cursor`), respeitando a visibilidade da publicação e os bloqueios. No feed e nas publicações do perfil, o botão "Ver curtidas (N)" abre a lista com avatar, nome e nível; aparece também nas suas próprias publicações.

**Selos de nível**: o "LV n" virou um emblema desenhado (`public/script/level-badge.js`) que muda de formato e cor por faixa: círculo verde (1–3) e azul (4–6), escudo dourado com coroa (7–9), hexágono roxo (10–12) e rosa (13–15), estrela de fogo (16–18) e estrela lendária (19–20). Aparece nas mensagens das salas, no feed, no ranking, na lista de curtidas e no perfil, onde vira uma pílula com o título e um emblema grande sobre a barra de XP.

Android beta 25: 58327498 bytes, SHA-256 9734e81a19951acda6a42af93ef1109cd0a6d69a7e0fd2e73c9fdd068586725e, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.18: 106494668 bytes, SHA-256 b531c7a640ed4c178914a927784a644fae522bac8712d1424115ce0320d99fdc, sem assinatura de código. Testes automatizados: 59 aprovados, 12 integrações opcionais ignoradas (o caso novo de curtidas está no teste social ao vivo).

Publicação: [beta 25](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.25).

## Beta 24: ver no perfil antes de comprar (11/12/2026)

Todo item da loja (molduras, títulos e temas) e do inventário tem o botão **Ver no perfil**. Ele abre o próprio perfil (`/perfil.html?preview=<id do item>`) com o item aplicado no lugar do equipado do mesmo tipo e uma barra com preço, saldo e os botões Comprar ou Equipar e Voltar à loja. A prévia só existe no navegador de quem está olhando; nada muda para os outros até a compra e o equipamento. Também corrige o tamanho e a posição das molduras de imagem no perfil e nos cartões da loja: uma regra do `purpverse.css` limitava a largura das imagens.

Android beta 24: 58320333 bytes, SHA-256 1903962b22b2b4ee35f623e20ed1328e84ab87369175935e580037b5fd8b9b79, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.17: 106488753 bytes, SHA-256 eaf8d9fd9b3ba9a1760ca20fbc4614968ac0ae1d185424e0946025d8757bdd3b, sem assinatura de código. Testes automatizados: 59 aprovados, 12 integrações opcionais ignoradas.

Publicação: [beta 24](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.24).

## Beta 23: 15 molduras de avatar na loja (11/12/2026)

A loja ganha 15 molduras de avatar compradas com moedas, do simples ao lendário: 7 estáticas (Anel lilás e Flores de cerejeira por 10, Poeira estelar por 12, Caveirinhas fofas por 15, Capuz de gatinho por 18, Nuvens carmesim e Morcegos góticos por 20) e 8 animadas (Neon pulsante por 25, Órbita galáctica e Festa das caveirinhas por 30, Corvos da lua vermelha e Gatinho fantasma por 35, Chamas violetas por 40, Tempestade de pétalas por 45 e Portal de energia por 50). A loja e o inventário mostram uma prévia de cada moldura num avatar de exemplo e indicam se ela é estática ou animada; equipada, a moldura aparece em volta do avatar no perfil.

Os desenhos são originais do Purp, em SVG (nítidos em qualquer tamanho; as animadas usam animação SVG em vez de GIF). Ficam em `public/image/frames` e são gerados por `node scripts/generate-avatar-frames.js`; a lista de molduras com imagem está em `public/script/avatar-frames.js`. A migração `20261211120000_avatar_frames` cadastra os itens e precisa ser aplicada (`npx prisma migrate deploy`) para eles aparecerem na loja.

Android beta 23: 58318557 bytes, SHA-256 8f68ddd85134ea28fda5318b7062e0e37ed4e02255c8c2df6d798080bffefb81, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.16: 106487473 bytes, SHA-256 9fba2cef49226e9819788649a7ba1f3b22c7233bb67b01816a2a0e835a939365, sem assinatura de código. Testes automatizados: 59 aprovados, 12 integrações opcionais ignoradas.

Publicação: [beta 23](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.23).

## Beta 22: banner do perfil e notificações no esquema do Chat-Ruvolo (11/12/2026)

O banner do perfil volta a cobrir a faixa inteira quando o perfil usa um tema (aurora ou noite): a regra do tema usava o atalho `background` e apagava o `background-size: cover`, o que fazia o GIF repetir no computador e aparecer ampliado no celular.

Notificações como no Chat-Ruvolo: o título da aba mostra "(N)" e o ícone da aba ganha a bolinha vermelha com o número de notificações não lidas; o ícone do app instalado (PWA) também mostra o número onde o sistema permite. Uma nova notificação toca o mesmo som "plim" das conversas, exceto quando a própria página já trata a mensagem (mensagens privadas abertas ou a sala aberta). Com a janela fora de foco, o navegador mostra um aviso na tela que leva ao link da notificação; ele usa a mesma etiqueta do Web Push, então os dois não aparecem em dobro. Em Notificações → Preferências e dispositivos há "Som das notificações", "Testar o som" e "Ativar avisos na tela".

Android beta 22: 58290553 bytes, SHA-256 64f08e9b5480b69b3d09d897a611e1e610f22f8649a09c85d0fe037eeb5569d8, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.15: 106466206 bytes, SHA-256 f7a811ec81827cc991abcae35966371567e50b27114bc1a7c00d577541e7becf, sem assinatura de código. Testes automatizados: 59 aprovados, 12 integrações opcionais ignoradas.

Publicação: [beta 22](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.22).

## Beta 21: fundo de galáxia na tela inicial (11/12/2026)

No tema escuro, a tela inicial ganha um céu estrelado discreto com uma nebulosa roxa suave atrás do conteúdo. Algumas estrelas piscam devagar; o efeito fica parado quando o sistema pede movimento reduzido. O tema claro não mudou. O efeito é só CSS (`public/style/purpverse.css`), sem imagens novas.

Android beta 21: 58287909 bytes, SHA-256 4625375133d4a6a0841f6539b2fc329d34cdac986082c6957bac85390e6e7ce5, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.14: 106463899 bytes, SHA-256 f4a6535c5f6dace5712b3218d155708a2714197f66a9b242080f65f92a6562ed, sem assinatura de código. Testes automatizados: 59 aprovados, 12 integrações opcionais ignoradas. A compilação Android usa o JDK e o SDK de `.toolchains` (`JAVA_HOME` e `ANDROID_HOME`).

Publicação: [beta 21](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.21).

## Beta 20: foto do avatar dentro da moldura (10/12/2026)

Na lista de conversas privadas, fotos de perfil em retrato não escapam mais do círculo do avatar: a imagem ocupa exatamente a moldura de 42 px e a bolinha de online continua visível.

Android beta 20: 58287449 bytes, SHA-256 6c46a62044d016c1021b2933118ceb2e4fd468fd925443487d44d5556324fc60, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.13: 106463632 bytes, SHA-256 057a3c8f9a79086104c47548878682d07586e69153a2422618ce894e017084b8, sem assinatura de código.

Publicação: [beta 20](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.20).

**Atualizador Android:** os APKs instalados só aceitam URLs `https://github.com/carlosalexandresoares/chat-amino-2/releases/download/<tag>/Purp-Android-teste.apk` (verificação em `PurpUpdatePlugin.java`). Desde a beta 18 o manifesto apontava para o nome novo do repositório (`purp`) e o app recusava com "Pacote de atualização inválido". O `downloadUrl` de `src/config/androidRelease.json` deve continuar usando `chat-amino-2`; o GitHub redireciona para `purp` e o app segue o redirecionamento HTTPS antes de conferir o SHA-256.

## Beta 19: envio e recebimento nos chats de grupo (10/12/2026)

A Sala Geral e as salas criadas pelos usuários passam a usar o mesmo esquema das mensagens privadas: a mensagem aparece na hora com 🕓, é confirmada pelo servidor sem duplicar (`clientKey`) e pode ser reenviada ou descartada se falhar. Nos grupos, ✓ indica enviada, ✓✓ lida por alguém e ✓✓ azul lida por todos; ao passar o mouse aparece "Lida por N de M". Não existe "entregue" por participante nos grupos. Também há "fulano está digitando…" (oculto para contas invisíveis), envio de imagens por botão, colar ou arrastar com barra de progresso, visualizador de imagem, rascunho por sala, som de nova mensagem com botão para desligar e aviso de conexão perdida com ressincronização. A marca de leitura nunca fica antes da última mensagem, o que corrige leituras perdidas por diferença de relógio também nas mensagens privadas. A migração `20261210120000_room_chat_receipts` precisa ser aplicada antes de iniciar o servidor novo.

Android beta 19: 58287449 bytes, SHA-256 c559e0943c222d33d5a34cd6bcef4cb6da4af09eb68f9bc772f38a07309fa6c1, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.12: 106463597 bytes, SHA-256 8907f3cf604fac3c1b11c6d8c24fb049a90b3a90539aed5d54337b154184526c, sem assinatura de código. Testes automatizados: 59 aprovados, 12 integrações opcionais ignoradas. O uso em aparelhos reais ainda precisa de validação manual.

Publicação: [beta 19](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.19).

## Beta 18: envio e recebimento de mensagens privadas (10/12/2026)

As mensagens privadas seguem o esquema do Chat-Ruvolo: a mensagem aparece na hora com 🕓 e pode ser reenviada se falhar, sem duplicar (identificador `clientKey`). As confirmações ✓ enviada, ✓✓ entregue e ✓✓ azul lida são atualizadas sem recarregar a conversa. A leitura só é registrada com a conversa visível. A lista e o cabeçalho mostram online e "visto por último", ocultos para contas invisíveis. Também há rascunho por conversa, Enter para enviar, imagens por colar, arrastar ou seleção múltipla com barra de progresso, som de nova mensagem e ressincronização ao reconectar. A migração `20261210000000_direct_last_seen` precisa ser aplicada antes de iniciar o servidor novo.

Android beta 18: 58279834 bytes, SHA-256 de8d79a4915cc90bd5881e80eb6b11eb3f7c841dafb5eb322fc76b248c30af95, mesma assinatura debug das betas anteriores (8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65). Windows 0.1.11: 106457085 bytes, SHA-256 515e5ae6fdc56a86b015b750bcab81177fbeb2279bd9928e5ea7c3c532af31f1, sem assinatura de código. A compilação Android exige JDK 17 ou mais recente. Testes automatizados: 53 aprovados, 12 integrações opcionais ignoradas. A troca de mensagens entre duas contas em aparelhos reais ainda precisa de validação manual.

Publicação: [beta 18](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.18).

## Beta 16: chats privados por convite (01/11/2026)

Crie um chat privado no formul?rio de salas. Ele mant?m mensagens, voz, eventos, enquetes e transmiss?o da sala normal. Apenas participantes veem o chat; um link de convite permite entrar. Participantes podem copiar o link ou convidar pelo nome de usu?rio. Criador e coadministradores podem renovar o link; remover algu?m tamb?m invalida o link anterior.

Android beta 16: 58272954 bytes, SHA-256 8a5675c81ca9871e48f62c7a4eddfb5eb1b377c512c86eedce6ab1c8c2b53dcd. Windows 0.1.9: 106452050 bytes, SHA-256 9933b7ca97720f37e24663e765f76051f83ba12e26bd18fbe57ec3558ccf975d. O APK usa a mesma assinatura debug das betas anteriores; o instalador Windows n?o tem assinatura de c?digo. Testes automatizados: 47 aprovados, 12 ignorados. A abertura por convite em dois dispositivos reais ainda precisa de valida??o manual.

Publica??o: [beta 16](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.16). Os manifestos e links de download apontam para os dois arquivos desta vers?o.

## Beta 15: assistir juntos na conversa privada (01/11/2026)

Android beta 15 e Windows 0.1.8 adicionam o painel **Assistir juntos** em conversas privadas aceitas. As duas pessoas podem abrir um link do YouTube, reproduzir, pausar, mudar a posi??o e encerrar o v?deo. O estado atual ? enviado a quem abrir a conversa depois. No mesmo painel, **Compartilhar tela** transmite a tela e, quando a plataforma fornecer, seu ?udio. A captura pede consentimento do sistema; apenas uma pessoa compartilha por vez. O painel fecha ao sair da conversa, perder a conex?o ou bloquear a pessoa.

Arquivos: `mobile/android/app/build/outputs/apk/debug/app-debug.apk` (58.270.338 bytes; SHA-256 `7ab0a5669f0743eae76199e66a5f23951de3bd99faa1f5bf9160aa6937eb95c6`) e `desktop/dist/Purp Setup 0.1.8.exe` (106.450.023 bytes; SHA-256 `8196b461f9a725eb7d953b85322afa1aec01603d59eab267be481c4b2272d7c7`). O APK mant?m a assinatura `8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65`. O instalador Windows n?o tem assinatura de c?digo. `npm test`: 46 aprovados, 0 falhas, 12 integra??es opcionais ignoradas. A captura Android e a reprodu??o conjunta ainda precisam de valida??o em dois dispositivos reais.

Publica??o: [beta 15](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.15). Os manifestos de atualiza??o e os links da p?gina de downloads apontam para os dois arquivos desta vers?o.

## Beta 14: atualizações do perfil e chat privado (27/10/2026)

Android beta 14 e Windows 0.1.7 incluem a edição do nome do perfil e o novo visual do chat privado. A lista de mensagens agora rola dentro da conversa, sem deslocar o campo de digitação. O Android consulta o manifesto da beta 14 e oferece a instalação dentro do app. A partir do Windows 0.1.7, o aplicativo consulta a versão publicada ao abrir e a cada seis horas; quando há uma versão nova, oferece o download do instalador. Quem usa uma versão Windows anterior precisa instalar a 0.1.7 manualmente uma vez para receber esses avisos.

Arquivos: `mobile/android/app/build/outputs/apk/debug/app-debug.apk` (58.264.080 bytes; SHA-256 `bfd188b6b85c6748bdab1fd4583c4318eab1405abeb1d6cf0f118524d8e44d2a`) e `desktop/dist/Purp Setup 0.1.7.exe` (106.445.026 bytes; SHA-256 `9966db5671065638e5d99698c8433026610c2db5012b31d8773d3daa633eed71`). A assinatura Android continua `8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65`. O instalador Windows não é assinado. `npm test`: 44 aprovados, 0 falhas, 12 integrações opcionais ignoradas. A compilação Android, a criação do instalador e o smoke do Windows passaram. A instalação Android em aparelho real permanece sem teste neste ambiente.

Publicação: [beta 14](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.14). Os dois arquivos da versão são usados pelos links da página de downloads. O servidor deve carregar os manifestos novos antes de oferecer a atualização dentro dos aplicativos.

## Beta 13: áudio do compartilhamento de tela (27/10/2026)

Web e Windows agora enviam o áudio da fonte quando ele é fornecido pela captura. No navegador, o usuário precisa habilitar **Compartilhar áudio** no seletor quando a opção aparecer. No Windows, selecionar um monitor inclui o áudio do sistema; selecionar uma janela não inclui todo o som do computador. A voz do microfone continua em uma trilha independente.

No Android 10 ou superior, a captura nativa usa a mesma autorização de projeção da tela para obter áudio de apps que permitem captura. O app pede também a permissão de microfone exigida pelo Android para capturar a reprodução. O áudio segue em pacotes PCM pela conexão WebRTC da tela, separado do microfone da chamada. O Android permite capturar mídia e jogos, mas não a voz de chamadas. Android 9 ou anterior, apps com captura bloqueada, áudio fora dessas categorias e permissões recusadas podem resultar em vídeo sem som. O painel informa quando a captura de áudio não pôde iniciar. A captura usa 48 kHz mono, cerca de 768 kbit/s adicionais por espectador. O teste automatizado verifica o transporte e a reprodução simulada, mas ainda é necessário testar a captura real em um aparelho Android.

`npm test`: 42 aprovados, 0 falhas, 12 integrações opcionais ignoradas. `npm --prefix desktop run test:voice`: aprovado com quatro clientes, áudio web e Android simulado. A compilação Android `:app:assembleDebug` e a criação do instalador Windows passaram. Nenhum aparelho apareceu em `adb devices`, portanto a captação Android real e o áudio loopback do Windows ainda precisam ser conferidos manualmente. A atualização automática Android continua oferecendo a beta 8; esta beta é de instalação manual.

Arquivos gerados: `mobile/android/app/build/outputs/apk/debug/app-debug.apk` (58.282.095 bytes; SHA-256 `481da245bd469209f2d25edcc862c9480e372052ec87ce5d9014b3b75e14ffcf`) e `desktop/dist/Purp Setup 0.1.6.exe` (106.443.888 bytes; SHA-256 `1b8c62a438d666f5c1cc9091fa9f46255543049d8cec171c3494dc7c2e3e1b5d`). O APK mantém a assinatura debug das betas anteriores; o instalador Windows não tem assinatura de código.

## Beta 12: transmissão de tela até 1080p

Web/Windows agora solicitam captura de até 1920×1080 a 30 FPS. A captura Android com `MediaProjection` preserva a proporção do aparelho e limita o quadro ao lado longo de 1920 e ao curto de 1080, sem ampliar telas menores. O teto de envio WebRTC subiu de 2,2 para 5 Mbit/s **por espectador**. No navegador, a preferência de degradação prioriza preservar a resolução e pode reduzir quadros quando a rede está limitada. A voz continua em trilhas separadas. A resolução recebida não é garantida: depende da fonte, do dispositivo, do codificador e da conexão. Com cinco espectadores, o transmissor pode precisar de até cerca de 25 Mbit/s de upload só para o vídeo.

O teste automatizado com quatro clientes Electron verifica a solicitação de 1920×1080, áudio simultâneo, vários espectadores e reconexão. A compilação Android verifica que o código nativo compila; ainda é preciso medir a resolução e o bitrate recebidos em Android real e em redes diferentes. A beta 12 é experimental e de instalação manual. A atualização automática continua oferecendo a beta 8 enquanto o carregamento da beta 11/12 e a captura em aparelho não forem validados com mais abrangência.

Arquivos gerados: `mobile/android/app/build/outputs/apk/debug/app-debug.apk` (58.262.056 bytes; SHA-256 `247780012BE1527459A0FD5A646B043F78A55C02F5EC09BB66B3ABDAA35A68AB`) e `desktop/dist/Purp Setup 0.1.5.exe` (106.443.136 bytes; SHA-256 `37E3BA337068302C433720C9F82E1913CD073A04F7B35A699BE395DBA361E696`). A assinatura Android é a mesma das betas anteriores. `npm test`: 42 aprovados, 0 falhas, 12 ignorados. `npm --prefix desktop run test:voice`: aprovado. APK e instalador foram compilados, mas não havia Android conectado para teste de transmissão real.

## Beta 11: diagnóstico de carregamento Android (27/10/2026)

Após um teste bem sucedido de captura de tela no celular, foi relatado que o aplicativo permanecia em “Carregando...” e “Carregando chats...”. As sondas públicas de `/healthz`, `/readyz` e Socket.IO no servidor hospedado responderam normalmente, mas essas sondas não verificam consultas autenticadas nem o aparelho do usuário. Nenhum dispositivo estava conectado por ADB; a causa exata no celular continua sem confirmação.

A beta 11 remove a dependência de `AbortSignal.timeout` nas consultas iniciais e usa `AbortController` com temporizador, compatível com WebViews que não implementam aquela função. A consulta da conta começa sem esperar a consulta da sala. Em caso de falha ou demora, a tela mostra uma mensagem em vez de deixar o indicador de carregamento indefinidamente. O código compartilhado da web e do Windows contém a mesma correção. Não houve alteração no banco nem no fluxo de captura de tela.

O APK beta 11 precisa ser instalado manualmente pela página de downloads para este teste. O manifesto da atualização automática permanece na beta 8 até que o carregamento, login, mensagens e captura da beta 11 sejam confirmados em um Android real. Se a tela continuar carregando, registre a versão do Android, a tela afetada, a mensagem exibida e um log do WebView/ADB para identificar a falha concreta. Ao terminar os testes locais, encerre os processos iniciados para eles.

Arquivos gerados: `mobile/android/app/build/outputs/apk/debug/app-debug.apk` (58.267.647 bytes; SHA-256 `8ABF36E155D0618EF6457A445021EDF345EA54762D5A283972F6F87D6B67A602`) e `desktop/dist/Purp Setup 0.1.4.exe` (106.443.184 bytes; SHA-256 `8D8D8572DAB6998D7D1029D2B87D8D5595823DD80238DFC74F10C384A0D3D553`). `apksigner` confirmou a assinatura de atualização Android `8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65`. O instalador Windows continua sem assinatura de código.

| Tipo | Verificação | Resultado |
| --- | --- | --- |
| Automatizado | `npm test` | 42 aprovados, 0 falhas, 12 integrações opcionais ignoradas. Inclui o caso de requisição presa sem `AbortSignal.timeout`. |
| Automatizado | `npm --prefix desktop run test:voice` | Quatro clientes WebRTC e sinalização simulada: aprovado; não verifica API autenticada de produção. |
| Compilação | `npm --prefix mobile run build:web`, `npx cap sync android`, `gradlew assembleDebug` | APK `versionCode` 11 produzido; módulo JavaScript dentro do pacote e assinatura conferidos. |
| Compilação | `npm --prefix desktop run dist:win` | Instalador Windows 0.1.4 produzido; módulo JavaScript dentro do pacote. |
| Manual em dispositivo | Android beta 11 | Pendente: não havia aparelho conectado ao ADB. |

## Compartilhamento de tela Android (Etapa 3, beta 10)

Para encontrar o controle no celular: abra uma comunidade, toque em **⋮ → Voz e compartilhar tela**, crie ou entre em uma sala de voz e toque em **Compartilhar tela** no painel da chamada, mesmo quando ele estiver recolhido. Confirme a captura no diálogo do Android. Toque no mesmo botão para interromper. A beta 10 exige instalação manual do APK da página de downloads; o atualizador interno ainda oferece a beta 8.

O botão da chamada no APK beta 10 abre o consentimento de captura do Android. Após a autorização, um serviço em primeiro plano mostra uma notificação persistente com **Parar transmissão**. `MediaProjection` alimenta uma trilha de vídeo WebRTC nativa; a voz continua nas conexões existentes do WebView. Quando há microfone na chamada e a permissão foi concedida, o serviço declara também o tipo de microfone para ajudar a manter o áudio em segundo plano. A sinalização usa a mesma sala de voz e o servidor só encaminha ofertas de tela do participante que está compartilhando para membros daquela chamada. Até cinco espectadores recebem conexões P2P, com meta de 720p, 30 FPS e 2,2 Mbit/s por espectador. O usuário pode alternar para outros aplicativos enquanto o serviço e a chamada permanecerem ativos. Conteúdo protegido pelo Android pode aparecer preto.

O WebView não pode inserir diretamente uma trilha `MediaProjection` em seu `RTCPeerConnection`; por isso o vídeo nativo usa uma conexão adicional, sem substituir a chamada de áudio. O espectador usa o mesmo painel de vídeo no navegador, no Windows 0.1.3 e no Android. O aviso do sistema e o controle da chamada encerram a captura; a revogação pelo Android também a interrompe. Não há gravação nem armazenamento. O Android 14 ou superior pode oferecer a escolha entre um aplicativo e a tela inteira no diálogo do sistema.

**Beta experimental:** o APK foi compilado e a assinatura de atualização conferida, mas não havia celular em `adb devices`. Portanto, ainda faltam os testes reais Android→PC, Android→Android, troca de aplicativo, continuidade em segundo plano, rotação, permissão negada pelo sistema e redes móveis. O teste com quatro clientes Electron simula um emissor Android e verifica a sinalização e recepção WebRTC, mas não executa `MediaProjection`. O socket do WebView participa da sinalização; a continuidade ao sair da interface pode variar com as restrições de execução em segundo plano e precisa ser medida em aparelhos reais. Para redes restritas, configure TURN em `VOICE_ICE_SERVERS`.

O arquivo de teste está em `mobile/android/app/build/outputs/apk/debug/app-debug.apk` (58.261.163 bytes; SHA-256 `93EE1311A98506E0D059624C6F013F6D17C0798676C72B64CC7E233442342532`). O instalador Windows complementar é `desktop/dist/Purp Setup 0.1.3.exe` (106.442.434 bytes; SHA-256 `4027DFBA8CAA7E5C04927E96042191223E7CE69FEE35362E505F66CC493EB12D`). Ambos são builds de teste; o Windows permanece sem assinatura de código. A beta 10 deve ser instalada manualmente pelo site para esta validação. O atualizador automático Android continua oferecendo a beta 8 até a transmissão ser confirmada em aparelho real, evitando atualizar toda a base para uma captura ainda não validada.

| Tipo | Verificação em 26/10/2026 | Resultado |
| --- | --- | --- |
| Automatizado | `npm test` | 41 aprovados, 0 falhas, 12 integrações opcionais ignoradas. |
| Automatizado | `npm --prefix desktop run test:voice` | Quatro clientes WebRTC; vídeo web e emissor Android simulado para três espectadores, áudio, entrada tardia, parada e reconexão: aprovado. |
| Compilação | `npm --prefix mobile run build:web`, `npx cap sync android`, `gradlew assembleDebug` | APK beta 10 produzido; versão e tamanho conferidos. |
| Compilação | `npm --prefix desktop run dist:win` | Instalador Windows 0.1.3 produzido e conferido. |
| Abertura do pacote | Windows 0.1.3 em modo smoke | `ready: true`; processos de teste encerrados. |
| Manual em dispositivo | `adb devices` | Nenhum aparelho conectado; instalação e captura nativa não testadas. |

## Compartilhamento de tela — web e Windows (Etapa 2)

O compartilhamento web solicita também o áudio da fonte. No seletor do navegador, habilite **Compartilhar áudio** quando essa opção aparecer; a disponibilidade depende da fonte, do navegador e do sistema. No aplicativo Windows, selecionar um monitor inclui o áudio reproduzido pelo sistema. Selecionar apenas uma janela transmite a imagem sem capturar todo o áudio do computador. Os espectadores recebem o som da tela em uma trilha separada do microfone. A captura de áudio Android está descrita acima.

O botão **Compartilhar tela** da chamada de voz usa `getDisplayMedia` no navegador e o seletor de monitor/janela do Electron no Windows. A captura exige escolha explícita do usuário. A trilha de vídeo segue pelas conexões WebRTC da chamada; o áudio do microfone permanece separado. Uma pessoa compartilha por sala de voz, com até seis participantes na sala. É possível entrar em **Só assistir** sem permitir o microfone. O espectador pode minimizar, ampliar em tela cheia, sair da visualização e reabri-la. Parar pelo botão, pelo controle de captura do sistema, ao sair da chamada ou ao perder a conexão interrompe a transmissão. Não há gravação nem armazenamento da tela.

A captura solicita no máximo 1920×1080 e 30 FPS, com bitrate de envio limitado a 5 Mbit/s por destinatário quando aceito pelo navegador. O WebRTC ajusta a qualidade conforme a rede. Cada espectador recebe uma conexão P2P; seis participantes podem exigir até cinco envios simultâneos do transmissor. Configure um TURN em `VOICE_ICE_SERVERS` para redes que não conseguem comunicação direta. O estado das salas de voz permanece em memória de uma instância Node; escalar para várias instâncias exige sincronizar esse estado e a sinalização.

Para testar o transporte sem contas ou banco de produção:

```powershell
npm test
npm --prefix desktop run test:voice
```

O segundo comando inicia quatro janelas Electron isoladas e um servidor local temporário. Usa identidades e sinalização simuladas, mas conexões WebRTC e trilhas reais de áudio e vídeo geradas em memória. Verifica múltiplos espectadores, entrada durante a transmissão, troca de transmissor, paradas, reconexão, visualização e permissão negada. O teste unitário verifica no serviço de voz que quem está fora da sala não pode receber sinalização nem compartilhar. Todos os processos do teste são encerrados ao terminar.

**Validação manual ainda necessária:** entrar com duas contas reais no navegador e no instalador Windows, escolher monitor, janela e aba quando oferecidos, falar enquanto transmite e repetir em redes diferentes. O teste automatizado substitui a janela de consentimento do sistema por uma captura de teste e não comprova a experiência do seletor nativo. O teste opcional `RUN_VOICE_LIVE_TESTS=1` usa banco de testes migrado e servidor local; não o execute contra o banco de produção. Receber a transmissão em Android/iPhone deve ser validado em aparelhos reais. A captura Android foi implementada como beta experimental na Etapa 3 e ainda precisa de teste em aparelho; a captura iOS segue pendente.

### Resultado da Etapa 2 em 26/10/2026

| Tipo | Verificação | Resultado |
| --- | --- | --- |
| Automatizado | `npm test` | 41 aprovados, 0 falhas, 12 ignorados por dependerem de serviços ou banco de testes. |
| Automatizado | `npm --prefix desktop run test:voice` | Quatro clientes Electron com WebRTC real: vídeo para vários espectadores, entrada tardia, áudio simultâneo, transmissão nos dois sentidos, parada manual e automática simulada, reconexão e permissão negada; aprovado. |
| Automatizado | Serviço de voz | Usuário fora da sala não entra, não compartilha e não encaminha sinal WebRTC; apenas um transmissor por sala; aprovado. |
| Compilação | `npm --prefix desktop run dist:win` | Instalador Windows 0.1.1 produzido e arquivo verificado. |
| Abertura do pacote | `Purp.exe` empacotado em modo smoke | Login abriu, API respondeu 400 ao envio vazio, cliente Socket.IO local respondeu 200, APIs WebRTC/captura presentes; `ready: true`. O processo foi encerrado após o teste. |
| Manual com contas reais | Web e Windows em duas máquinas/redes | Pendente: requer contas de teste, permissão real de microfone/captura e seleção de fonte pelo sistema. |

## Beta 4: notificações Android

- O app Android `com.purp.app` foi registrado no projeto Firebase `purp-chat`. O build inclui `google-services.json` somente no diretório local ignorado pelo Git.
- O Render recebeu a credencial FCM como variável secreta `FIREBASE_SERVICE_ACCOUNT_JSON`; a implantação terminou com sucesso. A conta de serviço tem a função **Administrador da API Firebase Cloud Messaging**.
- Um teste com token fictício chegou à API do FCM e recebeu `messaging/invalid-argument` por token inválido, conforme esperado. Isso verifica a autenticação do servidor, sem comprovar entrega a um celular.
- `npm test`: 40 aprovados, 0 falhas, 12 ignorados. `npm --prefix mobile run sync` e `gradlew assembleDebug`: aprovados.
- APK beta 4: `versionCode` 4, 9.895.515 bytes, SHA-256 `248de55869af498be693b7edeb6c87a68aaf11fcb92b77852a70bf7de4af8196`. O build gerou os recursos do Firebase e contém o ícone de notificação Purp. `apksigner` confirmou a mesma assinatura da beta 3. O arquivo publicado no GitHub foi baixado e teve o mesmo tamanho e SHA-256 do build local.
- `adb devices` não encontrou celular. Instalação, permissão do Android e entrega real de mensagens gerais e privadas ainda precisam de teste em aparelho.

## Beta 3: atualização e ícone Android

- `npm test`: 37 aprovados, 0 falhas, 12 ignorados.
- `npm run sync` e `gradlew assembleDebug`: concluídos. APK versão 3, 9.888.598 bytes, SHA-256 `f2cf52261f871aa90ff6bd23d5f1c789b9937c59b46fb4bbe4f24332ff8a458b`.
- `aapt dump badging`: confirmou versão 3 e `REQUEST_INSTALL_PACKAGES` no manifesto.
- `apksigner verify --print-certs`: beta 2 e beta 3 têm a mesma assinatura SHA-256 `8a42be1cbb59e3e4fbd1b3e5d87fd502790414d505ad6ffca99413737521fc65`.
- Inspeção visual: o ícone mostra o mascote Purp nas versões padrão e adaptativa.
- Instalação e atualização em aparelho: pendentes; `adb devices` não listou aparelhos conectados.

Os aplicativos usam a interface de `public/` e o backend HTTP/Socket.IO existente. O servidor, PostgreSQL e os arquivos de mídia permanecem hospedados; não são incluídos nos instaladores. A URL padrão é `https://project-dacj.onrender.com` e pode ser substituída no build mobile ou na execução desktop com `PURP_SERVER_URL` (HTTPS em distribuição).

## Windows

Requisitos: Windows x64, Node.js 22+ para compilar e acesso ao backend.

```powershell
cd desktop
npm ci
npm run dist:win
```

O instalador NSIS da versão atual sai em `desktop/dist/Purp Setup 0.1.3.exe`. Confirme o arquivo antes de distribuí-lo. Durante desenvolvimento, execute o backend na raiz com `npm start` e, em outro terminal:

```powershell
cd desktop
$env:PURP_SERVER_URL = 'http://localhost:3000'
npm start
```

O aplicativo serve os arquivos web empacotados por um servidor ligado somente a `127.0.0.1`, inclui o cliente JavaScript do Socket.IO no pacote e encaminha as conexões `/api` e Socket.IO ao backend. A janela mantém a conexão ao minimizar, possui bandeja do sistema e exibe notificações nativas quando não está em foco. Captura de tela usa a seleção explícita de janela ou monitor do Electron. O instalador de teste não é assinado; assinatura de código será necessária para uma distribuição confiável em larga escala.

## Android

Requisitos: JDK 21, Android SDK com API 36 e Build Tools, Node.js 22+, um dispositivo Android para validação real.

```powershell
cd mobile
npm ci
$env:PURP_SERVER_URL = 'https://seu-servidor.exemplo'
npm run sync
cd android
.\gradlew.bat assembleDebug
```

O APK de depuração é produzido em `mobile/android/app/build/outputs/apk/debug/app-debug.apk` quando o Gradle termina com sucesso. Verifique a existência e o tamanho do arquivo. Instale com `adb install -r` somente depois de conectar um aparelho e autorizar a depuração USB.

O pacote mobile contém cópia dos arquivos web e redireciona chamadas `/api` e Socket.IO para o backend HTTPS. Áudio precisa de permissão de microfone. A beta 4 inclui o plugin Capacitor Push Notifications e a configuração do Firebase; a entrega real ainda precisa de validação em aparelho.

**Em validação:** a beta 10 implementa captura nativa com MediaProjection e WebRTC. Um APK gerado não comprova a transmissão em aparelho; execute os cenários manuais da Etapa 3 acima antes de anunciar suporte estável.

### Atualização do Android

O ícone do APK vem de `public/image/purp-mascot.png`. Depois de alterar essa imagem, execute `node mobile/generate-icons.js` na raiz antes de compilar.

Desde a beta 3, o aplicativo consulta `/api/app-updates/android` ao abrir e oferece **Atualizar agora** se houver uma versão mais nova. No perfil há **Verificar atualizações do app**. O APK é baixado no cache interno, limitado a 100 MB, verificado pelo SHA-256 publicado e enviado ao instalador do Android. Na primeira atualização, o Android pode pedir permissão para instalar pelo Purp; toda instalação exige confirmação do usuário. O APK novo precisa ter a mesma assinatura do app instalado. Quem tem a beta 2 precisa instalar a beta 3 manualmente uma vez pela página de downloads, pois aquela versão ainda não possuía o atualizador.

Para publicar uma versão futura, incremente `versionCode` e `versionName` em `mobile/android/app/build.gradle`, compile e publique o APK com a mesma chave, e atualize a versão, URL e SHA-256 em `src/config/androidRelease.json`. Teste a instalação em um dispositivo antes de anunciar suporte completo.

## iOS

O projeto Xcode está em `mobile/ios/`. Para compilar e testar são necessários macOS, Xcode, uma equipe Apple para assinatura e um iPhone para validar permissões e mídia.

```bash
cd mobile
npm ci
PURP_SERVER_URL=https://seu-servidor.exemplo npm run sync
npx cap open ios
```

Em Xcode, configure a equipe de assinatura, a capacidade **Push Notifications** e o identificador `com.purp.app`. O uso do microfone já tem descrição em `Info.plist`. O build iOS e os testes em iPhone não podem ser executados neste Windows.

**Pendente:** captura de tela iOS requer integração nativa da API de captura compatível com a versão mínima escolhida ao WebRTC. Valide ScreenCaptureKit ou ReplayKit em um Mac e em iPhone antes de anunciar suporte.

### Validação da base iOS

`npm --prefix mobile run build:web` e `npx cap sync ios` concluíram no Windows em 27/10/2026. O workflow manual `.github/workflows/ios-build.yml` [compilou com sucesso](https://github.com/carlosalexandresoares/purp/actions/runs/40500315796) o app para o simulador em um runner macOS, sem assinatura. Esse build verifica a estrutura do projeto e as dependências Capacitor, mas não testa login, chamadas, recepção de vídeo nem transmissão de tela em iPhone.

O projeto mantém iOS 15 como versão mínima. A amostra atual da Apple para captura da tela inteira com ScreenCaptureKit exige iOS 27; adotá-la como única implementação excluiria os iPhones com versões anteriores. Para iOS 15–26, a rota de captura fora do Purp exige uma extensão Broadcast Upload com ReplayKit, uma conexão WebRTC que sobreviva à suspensão do app principal e sinalização autenticada dentro da sala de voz. Isso requer implementação e teste em Xcode e em iPhone antes de disponibilizar o botão de transmissão. A interface iOS não deve oferecer um controle que apenas abra um seletor sem enviar vídeo.

## Push nativo

### Avisos de mensagens no Android

O chat geral envia um aviso para cada usuário com aplicativo móvel registrado, exceto o autor e pessoas que já receberam aviso de menção ou resposta da mesma mensagem. O chat privado já envia um aviso ao destinatário, respeitando conversas silenciadas. Ao ativar o aparelho pela primeira vez, as categorias **Chat** e **Mensagens privadas** recebem Push por padrão; preferências existentes permanecem como estão. O app oferece a ativação após o login e permite controlar tudo em **Notificações → Preferências e dispositivos**. A notificação usa o ícone Purp e abre a conversa correspondente ao tocar nela.

Para habilitar a entrega real com o aplicativo fechado:

1. Crie ou use um projeto Firebase e registre um app Android com identificador **`com.purp.app`**. Baixe o `google-services.json` e coloque-o em `mobile/android/app/`. Esse arquivo é ignorado pelo Git.
2. No Firebase, crie uma credencial de conta de serviço para o FCM. No Render, configure o JSON completo na variável secreta `FIREBASE_SERVICE_ACCOUNT_JSON`. Nunca coloque a chave de serviço no APK ou no repositório.
3. Execute `npm --prefix mobile run sync` e compile um **novo APK** com `gradlew assembleDebug`. Publique-o com a mesma chave de assinatura e um `versionCode` maior; atualize `src/config/androidRelease.json` com URL e SHA-256.
4. No celular, instale a versão nova, entre na conta, toque **Ativar notificações** e permita avisos do Android. Com duas contas em dois aparelhos, envie mensagens no geral e no privado com o destinatário em segundo plano, toque os avisos e confirme que cada um abre a conversa correta. Teste também conversa silenciada e categorias desativadas.

As migrações `20261025000000_native_push_devices` e `20261025010000_chat_message_notifications` foram aplicadas ao PostgreSQL em 25/10/2026. As credenciais Firebase estão configuradas no servidor hospedado. Sem um aparelho real, a entrega push permanece **não validada**; os testes automatizados verificam a lógica de destinatários e preferências.

A migração `prisma/migrations/20261025000000_native_push_devices` adiciona somente a tabela de tokens dos dispositivos. Execute `npx prisma migrate deploy` no servidor antes de habilitar o recurso. Não inclua credenciais nos aplicativos.

- Android: configure `FIREBASE_SERVICE_ACCOUNT_JSON` no servidor e `google-services.json` apenas no projeto Android. O servidor usa FCM.
- iOS: configure `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_BUNDLE_ID` e `APNS_ENV` no servidor. Habilite Push Notifications e assinatura no Xcode.
- Em **Notificações → Preferências e dispositivos**, o usuário habilita o dispositivo e escolhe as categorias com Push. As notificações Web Push existentes permanecem para navegadores.

## Página de downloads do site

A página pública `/downloads.html` mostra Android, Windows e iPhone. No servidor local, Android e Windows servem os builds presentes. No site hospedado, Android beta 12 e Windows 0.1.5 usam os arquivos da [versão experimental](https://github.com/carlosalexandresoares/purp/releases/tag/v0.1.0-beta.12). Os arquivos de build não entram no Git nem são enviados ao Render. O manifesto do atualizador automático Android continua na beta 8 até o teste em aparelho real. As variáveis `PURP_ANDROID_DOWNLOAD_URL` e `PURP_WINDOWS_DOWNLOAD_URL` permitem trocar os links por outras URLs HTTPS no futuro. iPhone permanece marcado como **Em breve** até existir uma versão iOS assinada e distribuível. Ao atualizar o código do servidor, reinicie o processo Node para carregar a rota nova.

Na beta 5, Fixadas, Enquetes, Busca e Voz da comunidade ficam no menu de três pontos do chat em telas de celular. O painel de live permanece visível. O campo de mensagem e a navegação inferior foram ajustados para ocupar melhor a tela.

Na beta 6, as janelas de resumo e histórico das projeções abrem menores e centralizadas no celular. Históricos longos rolam dentro da janela.

Na beta 7, o topo do perfil foi simplificado no celular: o link de download duplicado saiu e os demais controles usam ícones acessíveis. A navegação inferior do perfil carrega o espaçamento atualizado.

Na beta 8, o carregamento inicial do chat não depende mais da consulta de categorias. Consultas lentas de comunidades, perfil e prévias da página inicial encerram após 20 segundos e exibem um estado de erro em vez de permanecerem carregando indefinidamente.

## Validação necessária antes da distribuição

| Cenário | Automatizado | Manual necessário |
| --- | --- | --- |
| Instalação e abertura | Verificar instalador/APK e teste de inicialização Windows | Instalar, abrir e fechar em Windows e Android; compilar/abrir no iPhone |
| Login | Testes HTTP de autenticação existentes | Entrar em cada aplicativo instalado |
| Mensagens e reconexão | Testes Socket.IO opcionais com banco isolado | Trocar mensagens entre web, Windows e celulares; desligar e restaurar a rede |
| Chamada e tela | Testes de sinalização opcionais | Microfone, áudio e captura com dois aparelhos em redes diferentes |
| Notificações | Testes de serviço e rotas | Confirmar entrega com janela minimizada e app móvel em segundo plano |
| Web | `npm test` e regressão das páginas | Navegação e fluxos principais em navegador |

Os testes de integração opcionais criam e removem registros: use um banco isolado. A chamada de voz P2P admite seis participantes; vídeo amplia o consumo de upload. Configure TURN para testar redes móveis e restritas. A distribuição iOS, a validação em aparelho Android e o compartilhamento nativo permanecem pendentes até haver ferramentas, credenciais e aparelhos compatíveis.

## Resultados obtidos em 25/10/2026

| Tipo | Verificação | Resultado |
| --- | --- | --- |
| Automatizado | `npm test` na raiz | 40 aprovados, 0 falhas, 12 ignorados por dependerem de serviços ou banco de teste |
| Automatizado | `npx prisma validate` e `npx prisma generate` | Aprovados; as migrações de push foram aplicadas ao banco hospedado em 25/10/2026 |
| Automatizado | Electron em modo smoke com backend local | Janela, cliente Socket.IO, APIs WebRTC e captura presentes; API respondeu 400 a login vazio, conforme esperado |
| Manual assistido por navegador | Pacote web do mobile servido localmente | Página de login abriu, API remota respondeu 400 a login vazio e o cliente Socket.IO apontou para o backend remoto |
| Compilação | `npm run dist:win` | Instalador `desktop/dist/Purp Setup 0.1.0.exe` produzido, 106.209.535 bytes, sem assinatura de código |
| Compilação | `npm --prefix mobile run sync` e `gradlew assembleDebug` | APK `mobile/android/app/build/outputs/apk/debug/app-debug.apk` produzido, 9.895.515 bytes, código de versão 4; recursos Firebase, permissões e assinatura inspecionados |
| Manual | Instalação e abertura Windows | Uma versão anterior do instalador foi instalada e passou no smoke. A validação do instalador final foi bloqueada pela revisão automática da ferramenta; o código final passou no smoke de desenvolvimento |
| Manual | Android e iPhone | Não executados: nenhum Android apareceu em `adb devices`, e este ambiente Windows não possui macOS, Xcode ou iPhone |
| Manual | Mensagens entre dispositivos, chamadas, tela e notificações | Não executados de ponta a ponta. Exigem dois clientes reais, permissões, rede e credenciais de push configuradas |
| Manual | Queda e restauração de conexão | Não executado em dispositivos instalados |

O APK é de depuração e o instalador Windows não é assinado. Android e iOS ainda exigem a integração nativa de captura de tela descrita acima. Não distribua esses arquivos como versão final com todos os recursos anunciados antes da validação manual.
