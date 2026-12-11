"""Linha de comando do editor — pensada para o Claude Code operar a ferramenta
com pedidos em português ("corta as pausas e coloca legenda no projeto X").

  .venv/bin/python -m app.cli projetos
  .venv/bin/python -m app.cli ver <id>                 # resumo + transcrição com índices + inserções
  .venv/bin/python -m app.cli plano <id> [regras|ollama|claude_api]
  .venv/bin/python -m app.cli pedido-claude-code <id>  # gera projects/<id>/para_claude_code.md
  .venv/bin/python -m app.cli aplicar-plano <id> [arquivo.json]
  .venv/bin/python -m app.cli cortar <id> <i0> <i1>    # corta palavras i0..i1
  .venv/bin/python -m app.cli restaurar <id> <i0> <i1>
  .venv/bin/python -m app.cli inserir <id> '<json da inserção>'
  .venv/bin/python -m app.cli remover <id> <overlay_id>
  .venv/bin/python -m app.cli config <id> chave=valor [...]
  .venv/bin/python -m app.cli buscar <fonte> "<busca>"
  .venv/bin/python -m app.cli preencher <id>           # busca materiais para os B-rolls pendentes
  .venv/bin/python -m app.cli formatos
  .venv/bin/python -m app.cli usar-formato <id> <slug>
  .venv/bin/python -m app.cli exportar <id>
  .venv/bin/python -m app.cli amostra <id> [segundos]   # prévia rápida (meia resolução) do começo
  .venv/bin/python -m app.cli quadros <id> [arquivo.mp4] # folha de quadros da última exportação (para revisar)
  .venv/bin/python -m app.cli formato-notas <slug> "<observações de estilo>"
  .venv/bin/python -m app.cli texto <id> <i0> <i1> "<texto correto>"   # corrige a transcrição/legenda
  .venv/bin/python -m app.cli trecho <id> <ini_s> <fim_s> cortar|restaurar  # corte/restauração por TEMPO
  .venv/bin/python -m app.cli retranscrever <id>                      # motor novo + silêncios + plano
  .venv/bin/python -m app.cli vocabulario [termo ...]                 # mostra/adiciona termos (nomes, marcas)
  .venv/bin/python -m app.cli gravacao V0NN [arquivo]                  # GRAVAÇÃO REAL chegou: cria o projeto ligado + fundo padrão
"""
import json
import sys
import time
from pathlib import Path

from . import brain, plan, reference, render, sources, timeline
from .ai_text import transcript_for_ai
from .server import _load_env  # noqa: F401  (carrega o .env)
from .store import PROJECTS, ROOT, load, pdir, update


def out(x):
    print(json.dumps(x, ensure_ascii=False, indent=1) if not isinstance(x, str) else x)


def cmd_projetos():
    for d in sorted(PROJECTS.iterdir(), key=lambda d: -d.stat().st_mtime):
        f = d / "project.json"
        if f.exists():
            p = json.loads(f.read_text(encoding="utf-8"))
            print(f"{p['id']}  {p['status']:<10}  {p['source']['duration']:>6.1f}s  {p['name']}")


def cmd_ver(pid):
    p = load(pid)
    c = timeline.compute(p)
    print(f"# {p['name']} ({pid}) — bruto {p['source']['duration']:.1f}s -> final {c['duration']:.1f}s, "
          f"{len(c['cuts'])} trechos, formato {c['settings']['format']}, formato-ref {p.get('formato')}")
    print("\n## Configurações\n" + json.dumps(c["settings"], ensure_ascii=False))
    print("\n## Transcrição mantida ([índice]palavra)\n" + transcript_for_ai(p["words"], p["deleted"]))
    print("\n## Inserções")
    for o in sorted(c["overlays"], key=lambda o: o["a"]):
        desc = o.get("text") or o.get("sfx") or o.get("template") or o.get("file") or o.get("query") or ""
        print(f"- {o['id']} {o['type']:<11} {o['a']:6.2f}-{o['b']:6.2f}s  w{o['w0']}-{o.get('w1')}  {desc}")


def cmd_plano(pid, engine="regras"):
    p = load(pid)
    fmt = reference.load(p["formato"]) if p.get("formato") else None
    result = brain.plan(engine, p["words"], p["deleted"], p["source"]["duration"], formato=fmt,
                        project_dir=pdir(pid))
    update(pid, lambda pp: plan.apply(pp, result, engine))
    print(f"Plano aplicado: {len(result['cuts'])} cortes, {len(result['items'])} inserções.")


def cmd_pedido_claude_code(pid):
    p = load(pid)
    fmt = reference.load(p["formato"]) if p.get("formato") else None
    print(brain.write_claude_code_brief(p, pdir(pid), fmt))


def cmd_aplicar_plano(pid, arquivo=None):
    if arquivo:
        Path(pdir(pid) / "plano.json").write_text(Path(arquivo).read_text(encoding="utf-8"), encoding="utf-8")
    result = brain.read_claude_code_plan(pdir(pid), len(load(pid)["words"]))
    update(pid, lambda pp: plan.apply(pp, result, "claude_code"))
    print(f"Plano do Claude Code aplicado: {len(result['cuts'])} cortes, {len(result['items'])} inserções.")
    from . import roteiros
    hl = roteiros.apply_highlights(pid)
    if hl["roteiro"]:
        print(f"Destaques do roteiro {hl['roteiro']}: {len(hl['achados'])} aplicados" +
              (f"; não achei na fala: {hl['faltando']}" if hl["faltando"] else ""))


def cmd_cortar(pid, a, b, restore=False):
    a, b = int(a), int(b)

    def f(p):
        d = set(p["deleted"])
        for i in range(a, b + 1):
            d.discard(i) if restore else d.add(i)
        p["deleted"] = sorted(d)
    update(pid, f)
    print(("Restaurado" if restore else "Cortado") + f": palavras {a}-{b}")


def cmd_inserir(pid, js):
    o = json.loads(js)
    o.setdefault("id", plan.new_id())
    o.setdefault("w1", o.get("w0"))
    update(pid, lambda p: p.setdefault("overlays", []).append(o))
    print(f"Inserção {o['id']} adicionada.")


def cmd_remover(pid, oid):
    update(pid, lambda p: p.__setitem__("overlays", [o for o in p["overlays"] if o.get("id") != oid]))
    print(f"Removida {oid}.")


def cmd_config(pid, *pairs):
    def parse(v):
        try:
            return json.loads(v)
        except ValueError:
            return v
    kv = {k: parse(v) for k, v in (x.split("=", 1) for x in pairs)}
    update(pid, lambda p: p.__setitem__("settings", {**p.get("settings", {}), **kv}))
    print("Configurações:", kv)


def cmd_buscar(fonte, q):
    for r in sources.search(fonte, q):
        print(f"- [{r['kind']}] {r['title'][:90]}  ({r.get('license', '')})  {r.get('page_url', '')}")


def cmd_preencher(pid):
    p = load(pid)
    res = plan.autofill(p, pdir(pid) / "assets", on_progress=lambda x, m=None: print(m or ""))
    update(pid, lambda q: q.update(overlays=p["overlays"], credits=p.get("credits", [])))
    out(res)


def cmd_formatos():
    for f in reference.list_all():
        print(f"{f['slug']}: {f['name']} — {len(f.get('refs', []))} referência(s)\n  {f.get('brief', '')[:300]}")


def cmd_usar_formato(pid, slug):
    fmt = reference.load(slug)
    update(pid, lambda p: (p.__setitem__("formato", slug),
                           p.__setitem__("settings", {**p["settings"], **(fmt or {}).get("settings", {})})))
    print(f"Formato {slug} aplicado.")


def cmd_exportar(pid):
    p = load(pid)
    d = pdir(pid)
    from . import timeline as _tl
    for prob in _tl.audit_cuts(p):        # a exportação corta no ponto exato: fala truncada aparece aqui, não na prévia
        print(f"⚠ cortes: {prob}")
    out_path = d / "exports" / f"{p['name'][:40]}-{time.strftime('%Y%m%d-%H%M%S')}.mp4"
    render.render(p, d, out_path, on_progress=lambda x, m=None: print(f"\r{m or ''} {x * 100:5.1f}%", end=""))
    print(f"\nPronto: {out_path}")
    from . import roteiros
    dst = roteiros.deliver_export(pid, out_path, out_path.with_suffix(".creditos.txt"))
    if dst:
        print(f"No Drive: {dst}")


def cmd_entregar(pid, arquivo=None):
    """Entrega (quando ELE pede) a exportação de uma gravação no Drive: <pasta V0NN>/final/V0NN — título — EDITADO.mp4
    + créditos, e o card vai para "editado". Sem `arquivo`, a exportação mais recente (nunca uma amostra)."""
    p = load(pid)
    code = p.get("roteiro")
    if not code or any(w in (p.get("name") or "").lower() for w in ("ensaio", "montador")):
        print("Este projeto não é a gravação de um roteiro (sem código ou é ensaio): não entrego.")
        return
    d = pdir(pid)
    mp4 = Path(arquivo) if arquivo else max((f for f in (d / "exports").glob("*.mp4")
                                             if not f.name.startswith("amostra") and ".tmp." not in f.name),
                                            key=lambda f: f.stat().st_mtime, default=None)
    if not mp4 or not mp4.exists():
        print("Nenhuma exportação para entregar — rode `exportar` antes.")
        return
    from . import roteiros
    dst = roteiros.deliver_export(pid, mp4, mp4.with_suffix(".creditos.txt"), code=code)
    print(f"No Drive: {dst}" if dst else "Não consegui entregar (Drive não configurado?).")


def cmd_amostra(pid, segundos="15"):
    p = load(pid)
    d = pdir(pid)
    out_path = d / "exports" / f"amostra-{time.strftime('%H%M%S')}.mp4"
    render.render(p, d, out_path, limit=float(segundos), scale=0.5,
                  on_progress=lambda x, m=None: print(f"\r{m or ''} {x * 100:5.1f}%", end=""))
    print(f"\nAmostra: {out_path}")
    cmd_quadros(pid, str(out_path))


def cmd_quadros(pid, arquivo=None):
    import subprocess
    from .media import FFMPEG, probe
    d = pdir(pid)
    v = Path(arquivo) if arquivo else max((d / "exports").glob("*.mp4"), key=lambda f: f.stat().st_mtime)
    dur = probe(v)["duration"] or 1
    out_img = v.with_suffix(".quadros.jpg")
    n = 12
    subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-i", str(v), "-vf",
                    f"fps={n / dur:.4f},scale=320:-2,drawtext=fontfile=/System/Library/Fonts/Supplemental/Arial.ttf:"
                    f"text='%{{pts\\:hms}}':x=6:y=6:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.6,tile=4x3:padding=4",
                    "-frames:v", "1", str(out_img)])
    print(f"Folha de quadros: {out_img}")


def cmd_formato_notas(slug, notas):
    fmt = reference.load(slug)
    fmt["notes"] = notas
    reference.save(fmt)
    reference.rebuild(slug)
    print("Observações salvas no formato", slug)


def cmd_texto(pid, a, b, text):
    from .transcribe import replace_text
    def f(p):
        replace_text(p["words"], int(a), int(b), text)
        for i in range(int(a), int(b) + 1):          # correção à mão: a correção automática pelo roteiro não desfaz
            p["words"][i]["manual_txt"] = True
    update(pid, f)
    print(f"Texto das palavras {a}-{b} agora: {text}")


def cmd_vocabulario(*terms):
    from . import transcribe
    if terms:
        print("Adicionados:", transcribe.add_vocabulary(list(terms)))
    print(", ".join(transcribe.vocabulary()) or "(vazio)")


def cmd_trecho(pid, a, b, modo="cortar"):
    mode = "keep" if modo.startswith("rest") else "cut"
    a, b = sorted((float(a), float(b)))

    def f(p):
        p.setdefault("manual", []).append({"a": a, "b": b, "mode": mode})
        d = set(p["deleted"])
        for w in p["words"]:
            if a <= (w["start"] + w["end"]) / 2 <= b:
                (d.discard if mode == "keep" else d.add)(w["i"])
        p["deleted"] = sorted(d)
    update(pid, f)
    print(("Restaurado" if mode == "keep" else "Cortado") + f": {a:.2f}s–{b:.2f}s")


def cmd_retranscrever(pid):
    from . import transcribe
    d = pdir(pid)
    words = transcribe.transcribe(d / "audio.wav", load(pid).get("language") or "pt")
    sil = transcribe.silences(d / "audio.wav")
    update(pid, lambda p: p.update(words=words, silences=sil, deleted=[], overlays=[], ai_cuts=[], manual=[]))
    cmd_plano(pid, "regras")


def cmd_refs(busca=""):
    from . import refs
    q = busca.lower().lstrip("@#")
    for r in sorted(refs.load(), key=lambda r: r["added"], reverse=True):
        txt = " ".join([r["url"], r.get("handle") or "", r.get("note", ""), *r.get("tags", [])]).lower()
        if q and q not in txt:
            continue
        who = f" @{r['handle']}" if r.get("handle") else ""
        tags = " ".join("#" + t for t in r.get("tags", []))
        print(f"[{r['id']}] {r['kind']}{who} — {r['url']}  {r.get('note', '')} {tags}".rstrip())


def cmd_ref_add(texto, nota="", etiquetas=""):
    from . import refs
    res = refs.add(texto, nota, etiquetas)
    print(f"{len(res['added'])} salva(s), {len(res['updated'])} atualizada(s) em referencias/links.json")
    refs.wait_sync()
    st = refs.sync_status()
    print("GitHub: " + ("enviado" if st["state"] == "ok" else f"não enviado ({st['msg']})"))


def cmd_fundo(pid, cena="file:fundo_escritorio.jpg"):
    """Troca o fundo: file:<arquivo em assets ou backgrounds/> (padrão dele desde 10/11: o escritório claro) | biblioteca |
    gabinete | biblioteca_escura | none."""
    from . import background
    update(pid, lambda p: p["settings"].__setitem__("bg_scene", cena))
    if cena == "none":
        print("Fundo original.")
        return
    name = background.apply(load(pid), pdir(pid), on_progress=lambda x, m=None: print(f"\r{m or ''} {x * 100:5.1f}%", end=""))
    print(f"\nCenário '{cena}' aplicado (prévia: {name}).")


def cmd_tela_verde(pid, arquivo, w0=None, w1=None):
    """Tela verde com um print de assets/: sem w0/w1 acha sozinho o trecho em que você o lê."""
    from . import greenscreen
    from .plan import new_id
    p = load(pid)
    ov = None if w0 is not None else greenscreen.detect(p, pdir(pid), arquivo)
    if ov is None:
        if w0 is None:
            print("Não achei você lendo esse print. Passe o trecho: tela-verde <id> <arquivo> <w0> <w1>")
            return
        ov = {"type": "greenscreen", "file": arquivo, "w0": int(w0), "w1": int(w1 or w0), "corner": "bl", "size": 0.52}
    ov["id"] = new_id()

    def add(pp):   # + padrão aprovado: print com dados borrados, luz na entrada, clique em cada tópico lido
        extra = greenscreen.enrich(pp, pdir(pid), ov)
        pp.setdefault("overlays", []).append(ov)
        pp["overlays"].extend(extra)
        print(f"  + {len(extra)} extras (luz na entrada, cliques nos tópicos); print: {ov['file']}")
    update(pid, add)
    print(f"Tela verde: palavras {ov['w0']}–{ov['w1']} ({ov.get('reason', 'trecho escolhido')})")


def cmd_prints_soma(pid, arq1, arq2, w1p, w2p, wz, wsum, wend):
    """Hook com 2 prints que somam: borra o R$, acha as reações, zoom nelas e mostra a soma (com cliques)."""
    from . import prints_soma
    from .plan import new_id
    ov, clicks, info = prints_soma.prepare(pdir(pid), [arq1, arq2], [int(w1p), int(w2p), int(wz), int(wsum), int(wend)])

    def f(p):
        p["overlays"] = [o for o in p.get("overlays", []) if o.get("template") != "prints_soma"
                         and o.get("reason") != "print entrando"]
        for o in [ov] + clicks:
            p["overlays"].append({**o, "id": new_id()})
    update(pid, f)
    print("Prints que somam:", info)


def cmd_destacar(pid, i0, i1=None, modo="sim"):
    """Palavras i0..i1 na legenda em CAIXA ALTA e na cor de destaque (ex.: "DURA"). modo=nao desfaz."""
    a, b = int(i0), int(i1 if i1 is not None else i0)

    def f(p):
        for i in range(a, b + 1):
            if modo == "nao":
                p["words"][i].pop("hl", None)
            else:
                p["words"][i]["hl"] = True
    update(pid, f)
    print(f"Destaque {'removido' if modo == 'nao' else 'aplicado'}: palavras {a}-{b}")


def cmd_destaques_roteiro(pid, codigo=None):
    """Os trechos que o Roberto destacou no roteiro (Ctrl+B) viram destaque na legenda do vídeo (CAIXA ALTA dourada)."""
    from . import roteiros
    r = roteiros.apply_highlights(pid, codigo)
    if not r["roteiro"]:
        print("Nenhum roteiro ligado a este projeto (ligue na gaveta do roteiro → Produção → Projeto, ou passe o código).")
        return
    words = load(pid)["words"]
    for ph, a, b in r["achados"]:
        print(f"  ✓ [{a}-{b}] {' '.join(w['w'] for w in words[a:b + 1])}   ← roteiro: {ph}")
    for ph in r["faltando"]:
        print(f"  ✗ não achei na fala: {ph}")
    print(f"{r['roteiro']}: {len(r['achados'])} destaque(s) aplicados, {len(r['faltando'])} não encontrados.")


def cmd_montar_roteiro(codigo, voz="rapida", apresentador=None):
    """Roteiro aprovado → ensaio com a voz clonada dele + apresentador provisório → projeto no editor com o plano."""
    from . import montar_roteiro
    pid, rep = montar_roteiro.montar(codigo, apresentador, voz)
    print("Projeto:", pid)
    print("\n".join(rep))


def cmd_aplicar_edicao(pid, codigo):
    """Aplica o plano de edição do roteiro (roteiros/edicao/<código>.json) a um projeto — ensaio ou gravação real."""
    from . import montar_roteiro, auditoria
    print("\n".join(montar_roteiro.aplicar(pid, codigo)))
    print("\n" + auditoria.relatorio(pid))          # o que ele já cobrou e voltaria a aparecer (03/11)


def cmd_gravacao(codigo, arquivo=None):
    """GRAVAÇÃO REAL de um roteiro chegou (03/12 — o 1º passo da skill gravacao-nova): acha o bruto em
    <pasta V0NN>/bruto/ no Drive (ou usa o arquivo dado), põe os nomes próprios do roteiro no vocabulário, cria o projeto
    pelo servidor (cópia conferida byte a byte), liga ao roteiro e deixa o fundo padrão dele pronto
    (fundo_escritorio.jpg em assets/ + bg_blur 7, smooth_zoom off, scene_transition none — o preset da leva de 10/11)."""
    import re
    import shutil
    import httpx
    from . import roteiros, montar_roteiro, transcribe
    codigo = codigo.upper()
    r = next((x for x in roteiros.load() if x["code"] == codigo), None)
    if not r:
        raise SystemExit(f"Não achei o card {codigo}.")
    try:
        httpx.get("http://127.0.0.1:8765/api/projects", timeout=5)
    except Exception:  # noqa: BLE001
        raise SystemExit("O servidor do editor não está rodando (LaunchAgent com.kronos.editor-videos ou ./iniciar.sh).")
    if arquivo is None:
        ja = [p for p in (json.loads(f.read_text()) for f in PROJECTS.glob("*/project.json"))
              if p.get("roteiro") == codigo and "gravação" in (p.get("name") or "")]
        if ja:
            raise SystemExit("Já existe projeto da gravação: " + ", ".join(f"{p['id']} ({p.get('name')})" for p in ja)
                             + "\nPara criar outro mesmo assim, passe o arquivo: gravacao " + codigo + " <arquivo>")
        pasta = roteiros.find_folder(codigo)
        bruto = (pasta / "bruto") if pasta else None
        brutos = sorted(f for f in bruto.iterdir() if f.suffix.lower() in (".mov", ".mp4", ".m4v")) if bruto and bruto.is_dir() else []
        if not brutos:
            raise SystemExit(f"Nenhuma gravação em {bruto or 'pasta ' + codigo + ' do Drive'}/ — passe o arquivo.")
        if len(brutos) > 1:
            print("Mais de uma gravação em bruto/:")
            for f in brutos:
                print(f"  {f.stat().st_size / 1e6:8.0f} MB  {f}")
            raise SystemExit("Passe a certa (gravacao " + codigo + " <arquivo>) — várias tomadas: junte pela tela inicial.")
        arquivo = brutos[0]
    texto = re.sub(r"\*\*|\[[^\]]*\]", "", "\n".join(str(r.get(k) or "") for k in ("hook", "body", "cta")))
    nomes = []
    for m in re.finditer(r"[A-ZÀ-Ý][\wÀ-ÿ'’-]+(?:\s+(?:de |da |do |dos |das |van |von |e )?[A-ZÀ-Ý][\wÀ-ÿ'’-]+)*", texto):
        antes = texto[:m.start()].rstrip(" \"“'(—–-")
        if antes and antes[-1] not in ".!?:…\n" and m.group(0) not in nomes and len(m.group(0)) > 2:
            nomes.append(m.group(0))      # maiúscula no MEIO da frase = nome próprio (Cialdini, Arizona, Penn State)
    if nomes:
        print("Vocabulário:", transcribe.add_vocabulary(nomes) or "(já estavam)")
    curto = re.sub(r"\s+", " ", (r.get("title") or codigo)).split("(")[0].strip()[:40]
    print(f"Criando o projeto a partir de {arquivo} (transcrição: alguns minutos)…", flush=True)
    pid = montar_roteiro.criar_projeto(str(arquivo), f"{codigo} · {curto} · gravação")
    shutil.copyfile(ROOT / "backgrounds" / "fundo_escritorio.jpg", pdir(pid) / "assets" / "fundo_escritorio.jpg")

    def liga(p):
        p["roteiro"] = codigo
        p["settings"].update({"bg_scene": "file:fundo_escritorio.jpg", "bg_blur": 7.0, "smooth_zoom": False,
                              "scene_transition": "none"})
    update(pid, liga)
    plano = ROOT / "roteiros" / "edicao" / f"{codigo}.json"
    print(f"\nPROJETO {pid} pronto ({load(pid)['source'].get('duration', 0):.0f} s) e ligado ao {codigo}.\n"
          f"Próximos passos (skill gravacao-nova):\n"
          f"  1. ver {pid}  → transcrição INTEIRA × roteiro (texto/trecho; reouvir as (?) com o large-v3)\n"
          f"  2. comentarios {codigo}  → os 🎬 entram nesta edição\n"
          f"  3. plano {'(já existe: ' + str(plano.relative_to(ROOT)) + ' — revise)' if plano.exists() else '→ escrever ' + str(plano.relative_to(ROOT))}\n"
          f"  4. aplicar-edicao {pid} {codigo} → recorte-hq {pid} → fundo {pid} file:fundo_escritorio.jpg\n"
          f"  5. auditar {pid} (0 ✗) → amostra + folhas de quadros → avisar que está no editor (sem exportar)")


def cmd_auditar(pid):
    """Auditoria de primeira entrega: confere no vídeo calculado tudo de mensurável que ele já cobrou (gancho, ritmo,
    transições, sons, legendas faltando, ativos curtos/com faixas pretas, fim, recorte, zoom, música)."""
    from . import auditoria
    print(auditoria.relatorio(pid))


def cmd_clone(texto, nome=None):
    """CLONE dele (só quando ELE pedir: é pesado). Texto, @arquivo.txt ou V0NN (gancho + corpo + CTA) → voz clonada com
    o som da sala + trechos reais das gravações com a boca refeita → clone/<nome>/clone.mp4. ~10 min por 30 s de fala."""
    from . import clone
    clone.gerar(texto, nome)


def cmd_observacoes(pid, quais="abertas"):
    """Observações que ele marcou na edição (retângulo + texto num instante do vídeo), com id para resolver."""
    p = load(pid)
    sp = float(p["settings"].get("speed", 1) or 1)
    for o in p.get("observacoes", []):
        if quais == "abertas" and o["status"] != "aberto":
            continue
        x, y, w, h = o["rect"]
        print(f"[{o['id']}] {o['status']:9} {o['t_out'] / sp:6.1f}s no vídeo final (original {o['t_src']:.2f}s) · "
              f"área x{x:.2f} y{y:.2f} {w:.2f}×{h:.2f}\n    → {o['text']}" + (f"\n    ✓ {o['resolution']}" if o.get("resolution") else "")
              + (f"\n    foto: {pdir(pid) / o['snap']}" if o.get("snap") else ""))


def cmd_resolver_obs(pid, oid, resolucao=""):
    """Marca uma observação da edição como resolvida dizendo o que foi feito (fica no histórico)."""
    import httpx
    httpx.patch(f"http://127.0.0.1:8765/api/projects/{pid}/observacoes/{oid}", json={"status": "resolvido", "resolution": resolucao}, timeout=30)
    print("Resolvida:", oid)
    try:                                   # o crivo (inteligência das observações) se atualiza sozinho
        from . import crivo
        crivo.gerar()
    except Exception as e:  # noqa: BLE001
        print("(crivo não atualizado:", e, ")")


def cmd_crivo():
    """Regera roteiros/crivo_edicao.md: as observações dele nos vídeos, por tema, com peso pelo kanban."""
    from . import crivo
    out, n = crivo.gerar()
    print(f"Crivo: {out} ({n} observações)")


def cmd_recorte_hq(pid):
    """Refaz o recorte de você em ALTA qualidade (Vision + filtro guiado) — telas divididas e tela verde ficam limpas."""
    from . import background
    d = pdir(pid)
    src = d / load(pid)["source"]["file"]
    import subprocess, sys
    from .media import FFMPEG, probe
    # em pedaços de 20 s, cada um num processo novo: o Vision/Metal vaza memória e um vídeo longo derrubava o processo
    total = probe(src)["duration"]
    parts, k = [], 0
    while k * 20 < total:
        part = d / f"mask_hq_{k:03d}.mp4"
        if not part.exists():
            code = (f"from app import background; background.build_fg_mask_hq({str(src)!r}, {str(part) + '.tmp.mp4'!r}, ss={k * 20}, dur={min(20, total - k * 20):.3f})")
            r = subprocess.run([sys.executable, "-c", code], cwd=str(Path(__file__).resolve().parent.parent))
            if r.returncode:
                raise SystemExit(f"falhou no trecho {k * 20}s")
            Path(str(part) + ".tmp.mp4").replace(part)
        parts.append(part)
        print(f"  recorte HQ: {min(total, (k + 1) * 20):.0f}/{total:.0f}s", flush=True)
        k += 1
    lst = d / "mask_hq_lista.txt"
    lst.write_text("".join(f"file '{p.name}'\n" for p in parts))
    tmp = d / "mask_fg_hq.part.mp4"
    subprocess.run([FFMPEG, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(tmp)], check=True, cwd=str(d))
    for p in parts:
        p.unlink(missing_ok=True)
    lst.unlink(missing_ok=True)
    if (d / "mask_fg.mp4").exists():
        (d / "mask_fg.mp4").replace(d / "mask_fg_u2net.mp4")
    tmp.replace(d / "mask_fg.mp4")
    for f in ("fg_clean.mp4", "fg_alpha.webm"):          # a prévia refaz o recorte transparente a partir do novo
        (d / f).unlink(missing_ok=True)
    print("Recorte HQ pronto:", d / "mask_fg.mp4")


def cmd_duplicar(pid, nome=None):
    """Cópia do projeto (19/11: anúncio com 3 ganchos = uma versão por gancho). Os arquivos grandes (gravação, prévia,
    áudio, recortes) entram como LINK no disco — não ocupam espaço de novo; project.json e assets/ são cópias próprias."""
    import os
    import shutil
    import uuid
    src = pdir(pid)
    novo = uuid.uuid4().hex[:10]
    dst = src.parent / novo
    dst.mkdir()
    for f in src.iterdir():
        if f.name in ("exports", "obs") or f.name.endswith((".tmp.mp4", ".part.mp4", ".part.webm")):
            continue
        if f.is_dir():
            shutil.copytree(f, dst / f.name, copy_function=os.link)
        elif f.name == "project.json":
            continue
        else:
            os.link(f, dst / f.name)
    (dst / "exports").mkdir(exist_ok=True)
    p = load(pid)
    p["id"] = novo
    p["name"] = nome or (p.get("name", "") + " (cópia)")
    p["observacoes"] = []
    p.pop("job", None)
    (dst / "project.json").write_text(json.dumps(p, ensure_ascii=False, indent=1))
    print(f"Duplicado: {novo} — {p['name']}")
    return novo


def cmd_recorte_orelhas(pid):
    """Devolve as ORELHAS ao recorte (o Vision cortava a borda de fora delas) e refaz a borda limpa, a prévia com o
    fundo e o recorte transparente. Sempre parte do recorte sem a correção (mask_fg_sem_orelhas.mp4): pode rodar de novo."""
    from . import background
    d = pdir(pid)
    p = load(pid)
    src = d / p["source"]["file"]
    base = d / "mask_fg_sem_orelhas.mp4"
    if not base.exists():
        (d / "mask_fg.mp4").replace(base)
    tmp = d / "mask_fg_orelhas.part.mp4"
    background.fix_ears(src, base, tmp, on_progress=lambda x, msg: print(f"  {msg}", flush=True) if int(x * 100) % 10 == 0 else None)
    tmp.replace(d / "mask_fg.mp4")
    for f in ("fg_clean.mp4", "fg_alpha.webm"):
        (d / f).unlink(missing_ok=True)
    if background.plate_path(p, d) is not None:
        background.apply(p, d)
    background.ensure_cutout(p, d)
    print("Orelhas de volta no recorte:", d / "mask_fg.mp4")


def cmd_backup():
    """Backup PRIVADO no GitHub (roteiros, padrão, comentários, decisões de edição)."""
    from . import backup
    print(backup.run())


def cmd_teste_sincronia(pid):
    """Mede a sincronia labial do render com um vídeo sintético (flash + bipe) — rode depois de mexer no render."""
    from . import synctest
    r = synctest.run(pid)
    print(("OK" if r.get("ok") else "FALHOU") + ":", r)


def cmd_estalo(alvo, cenario="alexandria", segundo=None, modo=""):
    """Estalou os dedos → o fundo vira o cenário (padrão: Biblioteca de Alexandria), com transição e som.
    alvo = id de projeto (usa a gravação dele) ou caminho de um vídeo. `segundo` força o instante do estalo."""
    from . import estalo
    import time as _t
    if Path(alvo).exists():
        src = Path(alvo)
        out = src.with_name(src.stem + "-estalo.mp4")
    else:
        # no projeto: o vídeo com o estalo VIRA a gravação do projeto (prévia do editor e exportação mostram o
        # cenário; a original fica em source_orig). `estalo <id> desfazer` volta para a gravação original.
        from .media import probe
        p = load(alvo)
        d = pdir(alvo)
        orig = p.get("source_orig") or p["source"]
        if cenario == "desfazer":
            update(alvo, lambda pp: (pp.__setitem__("source", orig), pp.pop("source_orig", None)))
            print("Voltou para a gravação original.")
            return
        src, out = d / orig["file"], d / "estalo.mp4"
        tmp = d / "estalo.part.mp4"
        r = estalo.render(src, tmp, cenario, float(segundo) if segundo else None, on_progress=lambda m: print("  " + m),
                          inverso=(modo == "inverso"))
        tmp.replace(out)
        tmp.with_suffix(".creditos.txt").replace(d / "estalo.creditos.txt")
        for f in ("preview.mp4", "mask.mp4", "mask_fg.mp4", "fg_clean.mp4", "fg_alpha.webm"):
            (d / f).unlink(missing_ok=True)          # derivados da gravação antiga
        info = probe(out)
        from .media import needs_proxy, make_proxy
        if needs_proxy(out, info):                   # o vídeo do estalo é pesado: a prévia usa a cópia leve
            print("  preparando a prévia (cópia leve)…")
            make_proxy(out, d / "preview.mp4", None)
        ts = r["estalo_s"]
        # o estalo não tem fala: o corte automático de pausas o tiraria → trecho protegido (antes e depois)
        keep = {"a": round(max(0, ts - 0.7), 3), "b": round(min(info["duration"], ts + 1.0), 3), "mode": "keep"}
        update(alvo, lambda pp: (pp.__setitem__("source_orig", orig),
                                 pp.__setitem__("source", {**orig, **info, "file": out.name, "hdr": None}),
                                 pp.__setitem__("manual", (pp.get("manual") or []) + [keep])))
        print("Pronto: o projeto agora usa", out.name, "—", r)
        return
    r = estalo.render(src, out, cenario, float(segundo) if segundo else None, on_progress=lambda m: print("  " + m))
    print("Pronto:", r)


def cmd_roteiros(codigo=""):
    from . import roteiros
    for r in roteiros.load():
        if codigo and r["code"] != codigo:
            continue
        print(f"{r['code']}  [{r['status']:9}]  {r['title']}" + (f"  · projeto {r['project']}" if r.get("project") else ""))
        if codigo:
            for k in ("hook", "body", "cta", "notes"):
                if r.get(k):
                    print(f"\n--- {k} ---\n{r[k]}")


def cmd_comentarios(codigo="todos", quais="abertos"):
    """Comentários do Roberto no roteiro (💬 copy e 🎬 edição), com id para resolver. Sem código (ou "todos") = todos os
    cards com 💬 aberto, para ajustar em massa. Comentário do campo "geral" = feedback sobre o roteiro INTEIRO (falado)."""
    from . import roteiros
    todos = codigo.lower() == "todos"
    n = 0
    for r in roteiros.load():
        if not todos and r["code"] != codigo.upper():
            continue
        cs = [c for c in r.get("comments", []) if (quais != "abertos" or c["status"] == "aberto") and not (todos and c["kind"] == "edicao")]
        if todos and cs:
            print(f"\n=== {r['code']} [{r['status']}] {r['title']}")
        for c in sorted(cs, key=lambda c: c["field"] != "geral"):
            n += 1
            tag = "🎬 EDIÇÃO" if c["kind"] == "edicao" else "💬 COPY"
            alvo = "ROTEIRO INTEIRO" if c["field"] == "geral" else f"\"{c['quote']}\""
            print(f"[{c['id']}] {tag} ({c['field']}, {c['status']})  {alvo}\n    → {c['text']}" +
                  (f"\n    ✓ {c['resolution']}" if c.get("resolution") else ""))
    if not n:
        print("Nenhum comentário aberto.")


def cmd_resolver(codigo, cid, resolucao=""):
    """Marca um comentário como resolvido dizendo o que foi feito (fica no histórico do card)."""
    from . import roteiros
    roteiros.edit_comment(codigo, cid, {"status": "resolvido", "resolution": resolucao})
    print("Resolvido:", cid)


def cmd_roteiro_add(titulo, status="ideia"):
    from . import roteiros
    r = roteiros.add({"title": titulo, "status": status})
    print(f"Criado {r['code']}: {r['title']}")


def cmd_fila_roteiros(idea_id=None):
    """Ideias na fila (ou uma ideia CATALOGADA específica: `fila-roteiros I004`) → briefing para escrever os roteiros."""
    from . import roteiros, roteirista
    if idea_id:
        roteiros.idea_edit(idea_id, status="na_fila")
    pend = [i for i in roteiros.ideas() if i["status"] in ("na_fila", "gerando")]
    if not pend:
        print("Fila vazia.")
    for i in pend:
        path = roteirista.queue(i)          # regera o briefing com a inteligência mais recente
        print(f"{i['id']}  ({i['n']} roteiros)  {i['text'][:90]}\n   briefing: {path}")


def cmd_salvar_roteiros(idea_id, arquivo):
    from . import roteirista
    items = roteirista.parse(Path(arquivo).read_text(encoding="utf-8"))
    for d in items:
        for w in roteirista.lint(d):
            print(f"⚠ {d.get('title', '?')}: {w}")
    print("Criados:", ", ".join(roteirista.save(idea_id, items)))


def cmd_dna_destaques():
    """Destaques × publicados: as medidas de cada grupo e o alvo ponderado (roteiros/dna_destaques.md tem a leitura)."""
    from . import roteirista
    print(roteirista.dna_metricas() or "Ainda não há destaque e publicado para comparar.")


def cmd_checar_roteiro(code):
    """Checa um card (V0NN): vícios de IA (recusados ao salvar), trechos copiados e avisos de fluidez (escorregador)."""
    from . import roteiros, roteirista
    d = next(x for x in roteiros.load() if x["code"] == code)
    probs = roteirista.ai_tells(d)
    for t in probs:
        print(f"✗ cara de IA: {t}")
    for t in roteirista.copied_passages(d):
        print(f"✗ igual a roteiro dele: {t}")
    for w in roteirista.lint(d):
        print(f"⚠ {w}")
    if not probs and not roteirista.lint(d):
        print("ok")


IDEIA_IA_CAMPOS = (("big_idea", "BIG IDEA"), ("historia", "HISTÓRIA"), ("visual", "HOOK VISUAL"),
                   ("porque", "POR QUE EU ACHO QUE VOCÊ VAI GOSTAR"), ("risco", "RISCO / CONFIRMAR"), ("fontes", "FONTES"))


def cmd_ideias_ia(arquivo):
    """Cria cards de IDEIA sugeridos pela IA (skill ideias-roberto): origem "ia", coluna ideia, ainda sem roteiro."""
    from . import roteiros
    for d in json.loads(Path(arquivo).read_text(encoding="utf-8")):
        notes = "✦ IDEIA DA IA (sugerida a partir do seu perfil de gosto — mova, descarte ou apague: eu aprendo com isso)\n\n" \
            + "\n\n".join(f"{rot}: {d[k]}" for k, rot in IDEIA_IA_CAMPOS if d.get(k))
        r = roteiros.add({"title": d["title"], "hook": d.get("gancho", ""), "moral": d.get("big_idea", ""),
                          "notes": notes, "status": "ideia", "origem": "ia"})
        print(r["code"], r["title"])


def cmd_gosto(n="30"):
    """Sinais de gosto (skill ideias-roberto): ideias da IA por coluna e os últimos eventos (criou/moveu/descartou/apagou)."""
    from . import roteiros
    items = roteiros.load()
    for orig, nome in (("ia", "✦ ideias da IA"), ("roberto", "✍ ideias dele")):
        rs = [r for r in items if r.get("origem", "roberto") == orig]
        fila = [r for r in rs if r["status"] == "ideia" and not r.get("archived")]
        adiante = [r for r in rs if r["status"] != "ideia" and not r.get("archived")]
        fora = [r for r in rs if r.get("archived")]
        print(f"{nome}: {len(rs)} · na coluna ideia {len(fila)} · levadas adiante {len(adiante)} · descartadas {len(fora)}")
        if orig == "ia":
            for r in rs:
                st = "descartada" if r.get("archived") else r["status"]
                print(f"   {r['code']} [{st}] {r['title']}")
    if roteiros.GOSTO_LOG.exists():
        linhas = roteiros.GOSTO_LOG.read_text(encoding="utf-8").splitlines()[-int(n):]
        print(f"\nÚltimos {len(linhas)} eventos:")
        for ln in linhas:
            e = json.loads(ln)
            mov = f" {e.get('de')} → {e.get('para')}" if e["evento"] == "moveu" else ""
            print(f"   {e['when'][:16]} {e['code']} ({e['origem']}) {e['evento']}{mov} · {e['title'][:60]}")
    # apagados não ficam no kanban: só o log guarda (o "não" mais forte)


def cmd_remover_legenda(arquivo, saida=None):
    from . import delegenda
    src = Path(arquivo)
    out = Path(saida) if saida else src.with_name(src.stem + "_sem_legenda.mp4")
    r = delegenda.remove(src, out, work=src.with_name(src.stem + "_delegenda_tmp"), on_progress=print)
    print(f"Pronto: {out}  ·  planos {r['shots']}  ·  quadros com texto restante: {len(r['text_left'])}")


def cmd_agenda(acao=None):
    """Agenda de publicações (Instagram, Shorts, TikTok): contas, próximos, publicados e erros.
    `agenda rodar` = uma passada do relógio (para o launchd; não faz nada se o servidor já é o relógio)."""
    from . import agenda, redes
    if acao == "rodar":
        print(agenda.rodar_uma_vez())
        return
    contas = redes.status()
    print("Contas: " + " · ".join(f"{agenda.REDES[k]['nome']}: {c['conta'] if c['conectado'] else 'NÃO conectada'}"
                                  for k, c in contas.items()))
    linhas = [(e.get("quando") or "", p, k, e) for p in agenda.load() for k, e in p["redes"].items()
              if e.get("on") or e["status"] != "rascunho"]
    for q, p, k, e in sorted(linhas, key=lambda x: x[0]):
        extra = e.get("url") or e.get("erro") or e.get("etapa") or ""
        print(f"  {p['id']} {p.get('code') or p.get('nome', '')[:24]:<8} {agenda.REDES[k]['curto']:<7} {q.replace('T', ' '):<17} "
              f"{e['status']:<10} {extra[:90]}")
    r = agenda.central()["resumo"]
    print("No ar / agendado / faltando: " + " · ".join(f"{agenda.REDES[k]['curto']} {v['publicado']}/{v['agendado']}/{v['nao']}"
                                                      for k, v in r.items()))


def cmd_desempenho(acao=None):
    """Views de cada vídeo por rede. `desempenho atualizar` pergunta às redes agora (o servidor faz isso a cada 3 h)."""
    from . import desempenho
    if acao == "atualizar":
        desempenho.coletar()
    p = desempenho.painel()
    print(f"Atualizado: {(p['atualizado'] or 'nunca')[:16].replace('T', ' ')}")
    for k, r in p["redes"].items():
        print(f"  {r['nome']:<15} {r['views'] if r['views'] is not None else '—':>8} views em {r['videos']} vídeos · {r['estado']} {r['msg']}")
    fmt = lambda c: c["views"] if c["views"] is not None else {"sem_views": "s/ views", "agendado": "agendado", "sem_dados": "s/ dados"}.get(c["estado"], "—")
    for ln in p["linhas"]:
        print(f"  {ln['code']} {ln['title'][:40]:<40} " + " ".join(f"{k}:{fmt(ln['redes'][k])!s:<9}" for k in ln["redes"]) + f" total {ln['total'] if ln['total'] is not None else '—'}")
    for s in p["soltos"]:
        print(f"  sem vídeo: {s['rede']} {s['quando'][:10]} {s['texto'][:60]!r}")


def cmd_agendar(alvo, quando, quais="ig,yt,tt"):
    """Agenda um vídeo (V0NN ou caminho do MP4) para "AAAA-MM-DD HH:MM" (horário de Brasília) nas redes ig,yt,tt.
    Legenda = a do card; título do Short = o do card. Ajustes finos (capa, opções): tela 📅 Agenda."""
    from . import agenda
    ks = [k.strip() for k in quais.split(",") if k.strip() in agenda.REDES]
    dado = {"code": alvo} if not Path(alvo).suffix else {"arquivo": str(Path(alvo).resolve())}
    p = agenda.criar({**dado, "quando": quando.replace(" ", "T")[:16], "redes_on": ks})
    for k, pr in agenda.validar(p).items():
        for x in pr:
            print(f"  {'✗' if x['nivel'] == 'erro' else '⚠'} {agenda.REDES[k]['nome']}: {x['msg']}")
    try:
        p = agenda.agendar(p["id"])          # horário que já passou: recusa (publicar agora só pela tela, com confirmação dupla)
    except ValueError as ex:
        print(f"Não agendei ({ex}). Ficou como rascunho {p['id']} — ajuste na tela 📅 Agenda.")
        return
    print(f"Agendado {p['id']} ({p.get('code') or p['nome']}): " +
          " · ".join(f"{agenda.REDES[k]['curto']} {agenda._hora(p['redes'][k]['quando'])}" for k in ks))


def cmd_capas(*codes):
    """3 opções de capa (headline = gancho + o melhor rosto) para os códigos dados, ou para todos os vídeos sem capa."""
    from . import capas
    alvo = [c.upper() for c in codes] or [v["code"] for v in capas.lista() if not (v.get("capa") or {}).get("capas")]
    for code in alvo:
        t0 = time.time()
        try:
            c = capas.gerar(code)
            print(f"{code}: {c['modelo']} · {len(c['capas'])} opções · “{c['headline'][:70]}” · {time.time() - t0:.0f}s", flush=True)
        except Exception as ex:  # noqa: BLE001
            print(f"{code}: falhou — {ex}", flush=True)


def cmd_cerebro():
    from . import roteiros
    print(roteiros.brain_markdown())


COMMANDS = {
    "roteiros": cmd_roteiros, "roteiro-add": cmd_roteiro_add, "cerebro": cmd_cerebro, "remover-legenda": cmd_remover_legenda,
    "fila-roteiros": cmd_fila_roteiros, "salvar-roteiros": cmd_salvar_roteiros, "checar-roteiro": cmd_checar_roteiro, "dna-destaques": cmd_dna_destaques,
    "ideias-ia": cmd_ideias_ia, "gosto": cmd_gosto,
    "tela-verde": cmd_tela_verde, "prints-soma": cmd_prints_soma, "destacar": cmd_destacar, "backup": cmd_backup, "recorte-hq": cmd_recorte_hq, "recorte-orelhas": cmd_recorte_orelhas, "duplicar": cmd_duplicar, "observacoes": cmd_observacoes, "resolver-obs": cmd_resolver_obs, "crivo": cmd_crivo, "montar-roteiro": cmd_montar_roteiro, "aplicar-edicao": cmd_aplicar_edicao, "comentarios": cmd_comentarios, "resolver": cmd_resolver, "destaques-roteiro": cmd_destaques_roteiro, "teste-sincronia": cmd_teste_sincronia, "estalo": cmd_estalo,
    "fundo": cmd_fundo,
    "refs": cmd_refs, "ref-add": cmd_ref_add,
    "trecho": cmd_trecho, "retranscrever": cmd_retranscrever,
    "texto": cmd_texto, "vocabulario": cmd_vocabulario,
    "amostra": cmd_amostra, "quadros": cmd_quadros, "formato-notas": cmd_formato_notas,
    "projetos": cmd_projetos, "ver": cmd_ver, "plano": cmd_plano, "pedido-claude-code": cmd_pedido_claude_code,
    "aplicar-plano": cmd_aplicar_plano, "cortar": cmd_cortar,
    "restaurar": lambda pid, a, b: cmd_cortar(pid, a, b, restore=True),
    "inserir": cmd_inserir, "remover": cmd_remover, "config": cmd_config, "buscar": cmd_buscar,
    "preencher": cmd_preencher, "formatos": cmd_formatos, "usar-formato": cmd_usar_formato,
    "exportar": cmd_exportar,
    "entregar": cmd_entregar,
    "auditar": cmd_auditar, "gravacao": cmd_gravacao,
    "clone": cmd_clone,
    "agenda": cmd_agenda, "agendar": cmd_agendar, "capas": cmd_capas, "desempenho": cmd_desempenho,
}

if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in COMMANDS:
        print(__doc__)
        sys.exit(1)
    COMMANDS[sys.argv[1]](*sys.argv[2:])
