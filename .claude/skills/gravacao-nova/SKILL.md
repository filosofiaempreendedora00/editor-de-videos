---
name: gravacao-nova
description: Passo a passo da GRAVAÇÃO CRUA → vídeo pronto no editor, no padrão da leva de 5 vídeos de 10/11 (V017, V020–V023, "beiraram a perfeição"). Use SEMPRE que ele mandar/jogar uma gravação (MP4/MOV) para editar, disser "gravei o V0NN", "o bruto está no Drive", "edita esse vídeo", ou pedir para editar a gravação real de um roteiro — e também em leva (vários vídeos gravados de uma vez). Carregue junto a skill editar-video (as regras); aqui estão a ORDEM das operações e os VALORES ATUAIS.
---

# Gravação crua → vídeo pronto (o processo que deu certo)

Meta dele (03/11 e 03/12): "eu te envio o vídeo e ele já vem pronto" — e sem nenhuma queda em relação à última leva.
**Padrão-ouro** = os 5 vídeos gravados com a mesma roupa e editados em 09–14/11, todos publicados ou entregues:

| vídeo | projeto | plano (modelo de ESTRUTURA, nunca de ativos) |
|---|---|---|
| V023 tapa-olho (Hathaway/Ogilvy) — "de longe o que você mais acertou" | b8509a8cae | `roteiros/edicao/V023.json` |
| V022 joias que só venderam com o preço dobrado | 1a3ffd033e | `roteiros/edicao/V022.json` |
| V021 Diógenes / antifrágil | 0fbbab48c7 | `roteiros/edicao/V021.json` |
| V020 De Beers / diamante | 0c67ac3deb | `roteiros/edicao/V020.json` |
| V017 neuroplasticidade (taxistas de Londres) | bec28c09e4 | `roteiros/edicao/V017.json` |

Na dúvida sobre "como fica", abra o plano de um deles e o `project.json` do projeto: é a resposta mais confiável.

## Precedência (regras antigas × novas)
A skill editar-video cresceu por datas (§1 → §21). **Quando duas regras brigam, vale a MAIS NOVA**. Os valores
atuais, que já superaram versões antigas:
- **Fundo**: trocado SEMPRE pelo `backgrounds/fundo_escritorio.jpg` (escritório claro com janela, o mesmo cômodo em todos
  os vídeos), `bg_blur` 7, `smooth_zoom` false — supera "biblioteca" (Long Room/Chatsworth: "forçada") e o "sem
  desfoque" do Jung (valia para o estalo).
- **Música**: faixa do 🏆 Hall da fama, VARIANDO entre vídeos seguidos, volume **0,0166** (−31,5 dB; ele mesmo baixou no
  V023) — supera "~12%" e "6%". Vai SEMPRE no MP4. Já usadas na leva: Gimme That Groove (V023), Sweet September (V022),
  Cotton Candy R&B (V021, V017), Hip Hop 02 (V020 — a do ★ V005).
- **Layout**: TELA DIVIDIDA (`meio`, ele embaixo) predomina; tvzinha (`viral`) só para o pontual (página de anúncio
  inteira, charge, tabela, objeto redondo, sequência < 1 s por item); tela cheia só com vertical forte. Supera as fases
  "tvzinha" e "topo".
- **Gancho**: rosto dele 100% (tela dividida com o fundo normal ou ele em tela cheia com o número gigante atrás) — a tela
  verde com ele no canto foi reprovada em ganchos.
- **Fim**: no rosto dele, COM inserção (supera "terminar em B-roll").
- **Frase de destaque**: ≤ 7 palavras (`EMPH_MAX`), bloco compacto embaixo, plano aberto, pé ≤ 81% — o zigue-zague na
  altura da cabeça foi abolido. Legenda comum ≤ 72% e sem caixa.
- **Transições** só no plano (`scene_transition: "none"` no config): de ele para a dividida = luz + obturador; voltar
  para ele = `desfoque` + `click_classico`.
- `settings.inserts=false` continua: nada de B-roll AUTOMÁTICO; quem decide as inserções é o plano.

## Antes de começar (leitura com custo controlado)
1. Skill **editar-video**: §-0 (11 famílias) e §18–§21 inteiros; o resto, quando o caso pedir.
2. Crivo das observações: só o topo — `sed -n 1,101p roteiros/crivo_edicao.md` (destaques, "o que ele mais cobra",
   referências). O arquivo inteiro tem ~160 KB: para um tema, `grep -n -A3 "<tema>" roteiros/crivo_edicao.md`.
3. O card inteiro (`roteiros.load()` → hook/body/cta/notes/ativos) e `comentarios V0NN` — os 🎬 abertos ENTRAM nesta
   edição e são resolvidos (`resolver V0NN <id> "o que fiz"`).
4. Um plano da leva como modelo (`roteiros/edicao/V022.json` é o mais limpo).

## Passo a passo
1. **Criar o projeto**: `gravacao V0NN [arquivo]` — acha o bruto em `<pasta V0NN>/bruto/` no Drive, põe os nomes
   próprios do roteiro no vocabulário, sobe pelo servidor (cópia conferida byte a byte; o Drive já zerou um bloco),
   espera a transcrição, liga ao roteiro e deixa o fundo padrão pronto. Várias tomadas = ele junta pela tela inicial
   (ordem natural do nome) — e depois o corte tem que juntar "com bom senso dos textos" (a melhor tomada de cada frase).
   **Arquivos soltos na pasta do Drive** (10/11): descubra qual é qual ouvindo SÓ o começo de cada um ("não escaneie o
   vídeo inteiro" — Whisper nos primeiros ~20 s), mova cada um para `<pasta V0NN>/bruto/` (crie as pastas com
   `roteiros.ensure_folder`) e já comece a editar o primeiro "independente do meu ok"; os outros, um por vez. Sem roteiro (anúncio, vídeo avulso): crie pela tela/`montar_roteiro.criar_projeto` e siga
   as mesmas regras com `plano.json` + `aplicar-plano`.
2. **Transcrição × roteiro, ANTES do plano** ("corte primeiro, sincronize depois"): `ver <pid>` e leia a fala inteira
   contra o texto do card. Procure: regravações (fica a ÚLTIMA tomada boa), palavras inventadas em pausas (duração ~0),
   nomes perdidos, hífen partido ("tapa -olho"), artigo trocado (o/um — o erro mais comum), frase real que o corte
   automático tirou por começar igual ("E é aqui…", "nada, nada"). Corrija com `texto` (fica protegido) e
   `trecho … restaurar`. Palavras `(?)` e as que o roteiro mudou: reouça com Whisper large-v3 em trechos de ±5
   palavras, UM processo por vez; o que 2 de 3 escutas não ouviram vira "". A legenda é o que ele FALOU, nunca o
   roteiro (plural/gênero/tempo ficam como ele disse).
3. **Plano** `roteiros/edicao/V0NN.json` (esquema no topo de `app/montar_roteiro.py`; âncoras `em`/`ate` = frases do
   roteiro, de preferência uma palavra que só aparece ali). Se já existe plano de ensaio, revise-o para a fala real.
   - `config`: `{"scene_transition": "none", "smooth_zoom": false, "bg_blur": 7.0, "bg_scene": "file:fundo_escritorio.jpg"}`
     (+ `end_hold`: padrão 0,6 s depois da última palavra; ENCURTE se ele desvia o olhar no fim — V021, 16/11: "poderia
     ter acabado um pouquinho antes, eu meio que olho pro nada" → 0,3).
   - `musica`: `{"file": "lib:<slug>", "title", "vol": 0.0166, "por_que"}` — variar em relação aos últimos vídeos.
   - `gancho_t`: o instante logo DEPOIS do fim da voz da última palavra da frase do gancho, medido no envelope de áudio
     (nunca no meio da palavra: expectativa e obturador antes da troca foram cobrados). `gancho_nota` explica a troca.
   - **Gancho** (~5–6 s): rosto 100%; algo novo a cada ~1,5–2 s; 2–3 ativos do mesmo tema OU número/símbolo gigante
     atrás dele (`behind` `big`, `enter: "up"`, Anton, halo automático); som semântico (dinheiro = caixa registradora).
     Termina no fim da frase com corte + fim da expectativa + obturador + luz; o pós-gancho MUDA de formato.
   - **Corpo**: média da leva por vídeo ≈ 20 `media/meio`, 11 `solo`, 7 `transition desfoque`, 14 `sfx`, 5 `behind`,
     3 `emphasis`, 2 `motion` na faixa, 2 tvzinhas, 1 tela cheia. Cada ativo LITERAL à ação da frase ("quem vê sem som
     entende?"), de FONTE PRIMÁRIA (museu da marca/cidade, Library of Congress, Nationaal Archief, HABS, Prelinger,
     Commons, museus com CC0 — nada de banco genérico), ≤ 4–5 s na tela, entra na palavra e sai quando a frase acaba;
     `chain` para sequências; `kb` em foto (zoom lento); `fx`/recorte `*_meio.jpg` para o corte da faixa;
     `clip_start`/`shot_end` em vídeo; `credito` em tudo. Retrato de quem ele nomeia = dividida, só até o nome.
     `solo` explícito na virada e na tese (a fala é DELE). Nenhum trecho > 5–7 s sem evento visual.
   - **Não achou o arquivo da AÇÃO?** Animação própria sobre o artefato real (PIL → mp4 1080x806, a faixa da dividida;
     nada nos 10% de cima nem nos 12% de baixo; > ~6,5 s vira 2 arquivos). Motion pedido em 🎬 = isso.
   - **Destaques**: 2–4 (`emphasis`, key = a última palavra forte), pergunta com duas metades pode virar 2 seguidos.
     Negrito do roteiro vira destaque na legenda sozinho; palavra repetida na fala → `destacar <pid> <i>`.
   - **CTA e fecho** com inserção; o último quadro é o rosto dele (dividida com `fim: true` vale).
   - Sons só com evento na tela, sempre como `sfx` (bolinha roxa); nunca vento/whoosh/riser; aviãozinho do CTA SEM som
     (14/11: "não gostei do efeito"); dinheiro/preço brotando = `caixa_registradora` curta.
   - **Imagens grandes**: reduza para ~2400 px no lado maior ANTES de pôr em `roteiros/edicao/V0NN/` (`sips -Z 2400`) —
     foto de 27 MP atrasava a prévia e deixava a luz da transição "esbranquiçada" tempo demais (V020, 16/11).
4. **Aplicar**: copie os ativos para `roteiros/edicao/V0NN/` e rode `aplicar-edicao <pid> V0NN`. Leia o relatório:
   ⚠ âncora duvidosa = confira; ✗ = ele falou diferente → ajuste a âncora. Trocou um arquivo que o projeto já copiou?
   Apague a cópia em `projects/<pid>/assets/` antes de reaplicar.
5. **Fundo**: `recorte-hq <pid>` (vídeo inteiro, Vision + orelhas; UM por vez no Mac de 8 GB) e depois
   `fundo <pid> file:fundo_escritorio.jpg` (monta `fg_clean` + `preview_bg.mp4`). Confira 16 quadros espalhados:
   cabelo, orelhas, ombros, vão entre braço e corpo, cantos de baixo.
6. **Quebrar cenas longas**: liste as janelas no tempo de SAÍDA (`timeline.compute` ÷ `speed`): cena > ~4 s (tvzinha
   > ~2,5 s) ganha outro ativo real da frase; motion esticado sobre fala dele → `solo`.
7. **Auditoria**: `auditar <pid>` → **0 ✗** e cada ⚠ conferido (roda sozinha no fim do `aplicar-edicao`).
8. **Revisão visual** (pega o que a auditoria não vê): `amostra <pid> <duração inteira>` e folhas de quadros da
   entrada/meio/saída de cada cena (abra com Read). Confira: texto no rosto (NUNCA), legenda ≤ 72% e destaque ≤ 81%,
   borda branca/preta de foto de arquivo, faixa preta de recorte, ativo < 0,5 s espremido, palavra dourada cortada na
   borda, gente que não pode aparecer, corte da foto vertical na faixa, número atrás bem recortado. Corrija e faça mais
   uma rodada; só pare com DUAS rodadas limpas seguidas. Toda palavra mantida tem legenda.
9. **Avisar** (sem exportar): "está no editor" + link `http://localhost:8765/#<pid>`, a música e o nível, e de onde veio
   cada ativo importante (fonte primária). Ele revisa pela PRÉVIA.
10. **Observações dele** (✎ no vídeo): `observacoes <pid>` → corrija no PLANO → `aplicar-edicao` → `resolver-obs <pid>
    <id> "o que fiz"` → reconfira TODAS as já resolvidas daquele vídeo (nunca retrabalho) → a regra geral vira uma
    seção datada na editar-video (e no CLAUDE.md se valer para tudo).
11. **Aprovou**: veja quais `final/` já existem no Drive e comece pelo vídeo que ele vai postar hoje → `exportar <pid>`
    (UM por vez; nunca apague `*.tmp.*` com exportação rodando) → confira o MP4 (música presente, `⚠ cortes:` vazio,
    as 1ªs palavras do pós-gancho audíveis) → `entregar <pid>` (Drive: `final/V0NN — título — EDITADO.mp4`, card →
    editado).
    Capa (`capas V0NN`) e agenda só quando ele pedir; legenda do post sem hashtags.

## Leva (vários vídeos gravados de uma vez)
Um vídeo por vez do começo ao fim do passo 8 — pela QUALIDADE (cada um revisado inteiro) e porque recorte, exportação e
Whisper pesado em paralelo travam o Mac de 8 GB. Avise "você já pode conferir o V0NN" assim que cada um fica pronto (ele
revisa um enquanto eu faço o próximo). Correção que ele der num vídeo da leva vale para os outros da mesma leva. Varie a música, a
abertura visual e o tipo de fecho entre eles (ele posta um depois do outro). No fim, um resumo único com os links.

## Depois de cada vídeo aprovado
- Aprendizado novo → seção datada no fim da editar-video ("valem para TODO vídeo") + linha no CLAUDE.md se mudar padrão.
- Se ele elogiar o conjunto ("o que mais acertou"), registre na memória o que foi diferente — é o novo padrão-ouro.
