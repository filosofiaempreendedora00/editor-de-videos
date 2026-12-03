# Agenda, dashboard e capas (movido do CLAUDE.md em 03/12, texto integral)

## Agenda de publicações — Instagram, YouTube Shorts e TikTok (03/11, "um mLabs da vida")

Os 3 canais dele: Instagram (principal), YouTube Shorts e TikTok. Tela "📅 Agenda" (`#agenda`, na home e nos Roteiros):
CALENDÁRIO (arrastar um vídeo pronto para um dia cria; arrastar um horário muda o dia, mantém a hora), "O QUE FOI
POSTADO" (vídeo × 3 redes: no ar com link / agendado / erro / faltando — junta a coluna do kanban, o checkzinho dos
canais e a agenda) e CONTAS (passo a passo do app de desenvolvedor de cada rede). Gaveta de cada agendamento: vídeo +
capa (quadro escolhido), e por rede: liga/desliga, data/hora, legenda (contador), título do Short, opções.
`app/agenda.py` (dados em `roteiros/agenda.json`, validação, RELÓGIO) + `app/redes.py` (APIs oficiais; segredos em
`.segredos/contas.json`, fora do git e do backup). Legenda = `caption` do card; título do Short = título do card.
- SEGURANÇA (regra dele, 03/11): tudo que vai ao ar NA HORA pede CONFIRMAÇÃO DUPLA — "Publicar agora" e "Agendar" com
  horário passado/< 2 min (a 2ª pergunta diz vídeo, rede e conta); o servidor recusa sem `confirmado: "sim"`
  (`agenda.PrecisaConfirmar`). Mover para o passado o horário de algo armado é recusado (arrastar ou editar). Pela CLI,
  `agendar` com horário passado também é recusado: publicar na hora só pela tela.
- RELÓGIO = thread do servidor (que roda como LaunchAgent `com.kronos.editor-videos`, sempre ligado), a cada 30 s, com
  trava de arquivo (um publicador por Mac; `agenda rodar` faz uma passada pela CLI). YouTube: sobe assim que agenda,
  PRIVADO + `publishAt` (o próprio YouTube publica, mesmo com o Mac desligado). Instagram: contêiner + upload 15 min
  antes, `media_publish` na hora exata. TikTok: na hora. Conta não conectada = espera; chegou a hora = erro. Falha de
  rede: tenta de novo em 1/3/10 min. Mac dormindo: até 3 h de atraso publica ao acordar; mais = "atrasado". Com IG/TT
  nas próximas 12 h, `caffeinate -i` (tampa fechada na bateria dorme mesmo assim). Publicou → o card acompanha (IG =
  coluna Publicado; Shorts/TikTok = checkzinho) + notificação do macOS. Mexer em `app/*.py` reinicia o servidor: a
  publicação em curso retoma sozinha (`retomar`), mas evite editar perto de um horário marcado.
- O serviço do macOS NÃO lê a pasta do Google Drive (permissão do sistema): a agenda publica a cópia LOCAL do final,
  `card.entregue.origem` (gravado pelo `entregar`; backfill feito para V001–V019, mesmo tamanho byte a byte).
- LIMITES (pesquisa nas docs oficiais, 03/11): INSTAGRAM — ligado a uma Página do Facebook, o arquivo sobe direto do
  Mac (upload retomável, graph.facebook.com) = modo recomendado; só com login do Instagram a doc exige link público do
  vídeo (tento o retomável; se a Meta recusar, a mensagem orienta); ≤ 300 MB; token de 60 dias renovado sozinho;
  `is_ai_generated` = selo de IA. YOUTUBE — cliente "Aplicativo da Web" com volta em localhost; app "Em produção"
  (em Teste o token cai em 7 dias); a trava "app não auditado = vídeo privado" foi revista pelo Google em 02/11/2026 —
  se ainda acontecer, o `conferir` acusa. TIKTOK — app de uso pessoal NÃO passa na auditoria e, sem ela, publicação
  direta só sai "Só eu" em conta privada → padrão = RASCUNHO: na hora o vídeo chega na caixa de entrada do app dele, a
  legenda vai copiada no Mac e na notificação; vira "publicado" quando ele posta (confere por 48 h). Plataforma Desktop
  + PKCE (hex do SHA256), sandbox com a conta dele; o refresh token GIRA a cada renovação.

## Dashboard de desempenho (06/11 — views de cada vídeo por rede)

Aba **Dashboard** da Agenda (`app/desempenho.py`, dados em `roteiros/desempenho.json`; não vira item do menu de 3 etapas).
Só LÊ as redes: `redes.yt_metricas` (uploads do canal), `ig_metricas` (Reels desde 01/10 + `/insights`: views, alcance,
salvos, compartilhamentos), `tt_metricas` (`/video/list/`: só vídeos públicos). Atualiza a cada 3 h (thread do servidor) e
no botão; guarda um registro por dia para o "+N desde ontem". POST ↔ VÍDEO, nesta ordem: ligação feita na tela; link/id
que a agenda guardou; texto da legenda parecido com o do card (nota ≥ 0,6, só cards publicado/destaque: com 0,45 o
Epicteto ligou ao V014). O resto cai em "Posts sem vídeo" (ligar ou ignorar). Sem dado da rede, dá para digitar as views à
mão no vídeo aberto; o número da API tem prioridade.
PERMISSÕES: Instagram exige `instagram_manage_insights` no token (Graph API Explorer → colar em Contas); sem ela, vêm só
curtidas e comentários. TikTok exige `video.list` (produto Display API no app); só é pedido com `/oauth/tt/inicio?leitura=1`
e depois fica em `escopos`, para reconectar sem perder. Cores das barras: `#ag-dash` (validadas para daltonismo).

## Capas dos vídeos (03/11 — headline + o melhor rosto, 3 opções por card)

Aba **Capas** da Agenda (e botão "🖼 Capa" na gaveta do card): 3 opções de capa 1080×1920 por vídeo; ele escolhe e baixa
(`capa.jpg`), e a escolhida vira a miniatura do Short sozinha (`redes.yt_capa`; precisa do canal verificado em
youtube.com/verify). `app/capas.py`; CLI `capas [V0NN …]` (sem código = todos sem capa).
- PRINCÍPIO (ref. @fernandomiranda777, que ele quer SUPERAR — "letra pequena, nada estético"): capa DIVIDIDA = em cima a
  imagem do ASSUNTO (o 1º ativo do gancho), embaixo ele, e o gancho na emenda. Aqui: Anton grande em creme num painel
  ônix, palavra-chave em dourado (`*palavra*` na headline; sem marcação = chave do destaque ou palavra mais longa),
  assinatura "Roberto Fachetti" discreta. Modelo "retrato" = só ele, headline grande abaixo do queixo.
- Tudo que importa dentro do recorte 3:4 do grid (y 240–1680); rosto nunca embaixo do texto.
- Headline sem palavra viúva (uma palavra sozinha na última linha), como nas legendas e títulos.
- QUADROS: gravação CRUA (sem legenda), só trechos mantidos; Apple Vision (qualidade de captura + marcos do rosto):
  nota = qualidade + rosto grande + boca LARGA (sorriso) − boca escancarada − olho semicerrado (calibrado no V018);
  3 melhores a ≥ 4 s; o quadro EXATO é repontuado (±0,2 s) porque 1 quadro de diferença pega piscada.
- Instagram/TikTok não aceitam capa por API sem link público: ele sobe a imagem no app (Editar capa / Capa → Carregar).
