# Montador sem apresentador e remoção de legenda queimada (movido do CLAUDE.md em 03/12, texto integral)

## Montador de vídeo sem apresentador (formato cases)

`app/montagem.py`: narração (voz de IA: `edge-tts`, voz pt-BR-AntonioNeural, rate +42% ≈ ritmo do Matheus; tempos
exatos por palavra via WordBoundary) + lista de cenas ancoradas em palavras (`spec.json`: src, ss, mode full/band,
zoom in/out, punch, click) → 1080x1920 com zoom contínuo (perspective), punch-ins nos números, legenda Kronos em
~62% com palavras-chave douradas, luz + flash + som de expectativa nos cortes do hook/dobradiça, música com ducking.
Cenas renderizadas com cache. Ativos: YouTube via yt-dlp (cliente `android` = 360p sempre funciona;
`android_vr` = HD, às vezes 403 no meio); escolher o trecho EXATO conferindo quadros (folha por cena) — a folha
fps=1/6 erra ±3 s. 1º teste: `prints/liquid_death/` (V008). Próximo passo: layout de tela dividida com o
apresentador recortado embaixo quando houver gravação dele.

## Remover legenda "queimada" de um vídeo

`remover-legenda <arquivo.mp4> [saida.mp4]` (`app/delegenda.py`, 100% local, sem modelo baixado — carregar o LaMa
.pt do GitHub foi bloqueado pela proteção do Claude Code). Acha a faixa da legenda com OCR, alinha os quadros
(homografia pela parede acima da legenda + fluxo óptico DIS com fluxo completado por trás do texto, para objetos com
paralaxe como uma luminária), e reconstrói cada quadro com os vizinhos que MAIS mostram o fundo limpo (pausas sem
legenda achadas até ±10 s), dono único por pixel, costura estreita, luz casada localmente e granulação igual; o que
nunca aparece vem da placa do plano (também alinhada). Confere com OCR no fim. Lento em 4K (~1 min de proc. por s).
Vídeos de terceiros ficam em `prints/` (fora do git).
