"""Roteiro aprovado → vídeo quase pronto, sem a gravação dele (ensaio) — e o MESMO plano aplicado depois na gravação real.

Fluxo:
  1. `montar-roteiro V010`  → voz clonada do Roberto (voz/<code>/*.wav, tools/voz_tts.py) + apresentador provisório
     (stand-in, vídeo de banco) → MP4 de ensaio → projeto no editor (mesmo pipeline de uma gravação: transcrição,
     cortes, legendas, destaques, sons do hook) → `aplicar-edicao`.
  2. `aplicar-edicao <projeto> V010` → lê `roteiros/edicao/V010.json` (o plano de edição do roteiro, ancorado em
     FRASES do texto, não em tempo) e cria as inserções no projeto: B-rolls, tvzinha, prints, motions, destaques,
     música. Funciona igual no ensaio e na gravação real (as frases são achadas na fala com tolerância).

Plano (`roteiros/edicao/<code>.json`, ativos em `roteiros/edicao/<code>/`):
  {"musica": {"file": "lib:<slug>", "vol": 0.0166},   # o nível dele desde o V023 (10/11)
   "config": {...},                       # opcional
   "overlays": [{"type": "media", "layout": "viral", "file": "x.mp4", "em": "trecho do roteiro", "ate": "outro",
                 "click": true, ...demais campos do overlay}, ...]}
  `em` = onde começa (1ª palavra do trecho), `ate` = onde termina (última palavra; padrão = fim do `em`).
  Em motions, `params.items[].em` vira `w`. Todo media/motion ganha um CLIQUE ao brotar (regra dele), salvo click=false.
"""
import json
import shutil
import subprocess
import time
import uuid
from pathlib import Path

from . import roteiros
from .media import FFMPEG, probe
from .store import PROJECTS, load, update

ROOT = Path(__file__).resolve().parent.parent
VOZ = ROOT / "voz"
EDICAO = roteiros.DIR / "edicao"
# AVATAR PROVISÓRIO = o próprio Roberto (gravação do V001, sem som): fica claro o que é ELE e o que é B-roll, e os
# zooms/cortes de ritmo agem nele como no vídeo real (pedido dele). Antes era um rapaz de banco (Mixkit 41272).
STAND_IN = ROOT / "projects" / "5cdb9b27b3" / "source.mov"
STAND_IN_WIN = (0.5, 97.5)


def _run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])
    return r


# ---------------------------------------------------------------- 1. voz
def falas(code):
    """Divide o roteiro (sem marcas de negrito) em falas de até ~230 caracteres, por parágrafo."""
    import re
    r = next(x for x in roteiros.load() if x["code"] == code)
    out = []
    for k in ("hook", "body", "cta"):
        for p in re.split(r"\n\s*\n", roteiros.plain(r.get(k, "")).strip()):
            p = " ".join(p.split())
            if not p:
                continue
            cur = ""
            for s in re.split(r"(?<=[.!?…])\s+", p):
                if cur and len(cur) + len(s) > 230:
                    out.append({"text": cur, "par_end": False})
                    cur = s
                else:
                    cur = (cur + " " + s).strip()
            if cur:
                out.append({"text": cur, "par_end": True})
    return out


def voz_rapida(code):
    """PADRÃO (pedido dele: produtividade): voz de IA pronta (edge-tts, grátis, segundos) só para dar o TEMPO e o
    ritmo da fala — a prévia é descartada quando chega a gravação dele. A voz clonada (gerar_voz) fica opcional."""
    import asyncio
    import edge_tts
    d = VOZ / f"{code}_rapida"
    d.mkdir(parents=True, exist_ok=True)
    texto = "\n\n".join(f["text"] for f in falas(code))
    mp3, out = d / "narracao.mp3", d / "narracao.wav"
    asyncio.run(edge_tts.Communicate(texto, "pt-BR-AntonioNeural", rate="+8%").save(str(mp3)))
    _run([FFMPEG, "-v", "error", "-y", "-i", str(mp3), "-ar", "48000", "-ac", "1", str(out)])
    return out


def gerar_voz(code, ref=None):
    """Voz CLONADA dele (Chatterbox, ~8× o tempo real no processador): só quando ele pedir. Cache por texto."""
    import hashlib
    d = VOZ / code
    d.mkdir(parents=True, exist_ok=True)
    meta, jobs = [], []
    for i, f in enumerate(falas(code)):
        h = hashlib.md5(f["text"].encode()).hexdigest()[:8]
        name = f"{i:03d}_{h}.wav"
        meta.append({"i": i, **f, "file": name})
        if not (d / name).exists():
            jobs.append({"text": f["text"], "out": str(d / name)})
    (d / "falas.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    if jobs:
        jf = d / "jobs.json"
        jf.write_text(json.dumps(jobs, ensure_ascii=False))
        _run([str(ROOT / ".venv-voz/bin/python"), str(ROOT / "tools/voz_tts.py"), str(ref or VOZ / "ref_roberto.wav"),
              "x", "@" + str(jf)])
    # narração: cada fala sem silêncio nas pontas + pausa curta entre frases e maior entre parágrafos
    parts = []
    for m in meta:
        t = d / f"t_{m['file']}"
        _run([FFMPEG, "-v", "error", "-y", "-i", str(d / m["file"]), "-af",
              "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.05,areverse,"
              "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.08,areverse,"
              f"apad=pad_dur={0.42 if m['par_end'] else 0.2}", "-ar", "48000", "-ac", "1", str(t)])
        parts.append(t)
    lst = d / "lista.txt"
    lst.write_text("".join(f"file '{p}'\n" for p in parts))
    out = d / "narracao.wav"
    _run([FFMPEG, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-af",
          "loudnorm=I=-16:TP=-1.5:LRA=9", "-ar", "48000", "-ac", "1", str(out)])
    for p in parts:
        p.unlink(missing_ok=True)
    return out


# ---------------------------------------------------------------- 2. ensaio (voz + apresentador provisório)
def ensaio(code, stand_in=None, voz="rapida"):
    d = VOZ / code
    d.mkdir(parents=True, exist_ok=True)
    narr = gerar_voz(code) if voz == "clonada" or (VOZ / code / "falas.json").exists() else voz_rapida(code)
    dur = probe(narr)["duration"]
    src = Path(stand_in or STAND_IN)
    a, b = STAND_IN_WIN if src == STAND_IN else (0, probe(src)["duration"])
    pp = VOZ / "stand_in" / f"{src.parent.name}_{src.stem}_{a:g}-{b:g}.mp4"
    if not pp.exists():
        crop = "crop=ih*9/16:ih,scale=1080:1920:flags=lanczos,fps=30"
        # trecho curto: vai-e-volta (o loop não "pula"); longo: repete direto (reverse guardaria tudo na memória)
        fc = f"[0:v]{crop},split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1" if b - a <= 20 else f"[0:v]{crop}"
        _run([FFMPEG, "-v", "error", "-y", "-ss", f"{a}", "-t", f"{b - a}", "-i", str(src), "-filter_complex", fc,
              "-an", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", str(pp)])
    out = d / f"{code}_ensaio.mp4"
    _run([FFMPEG, "-v", "error", "-y", "-stream_loop", "-1", "-i", str(pp), "-i", str(narr), "-map", "0:v", "-map", "1:a",
          "-t", f"{dur + 0.3:.2f}", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "192k", "-shortest", str(out)])
    return out


def criar_projeto(mp4, nome):
    """Sobe o ensaio pelo mesmo caminho de uma gravação (servidor local) e espera ficar pronto."""
    import httpx
    with open(mp4, "rb") as fh:
        r = httpx.post("http://127.0.0.1:8765/api/projects", files={"file": (Path(mp4).name, fh, "video/mp4")},
                       data={"language": "pt", "engine": "regras"}, timeout=600)
    r.raise_for_status()
    pid = r.json()["project"]["id"]
    for _ in range(600):
        p = load(pid)
        if p.get("status") == "ready":
            break
        if p.get("status") == "error":
            raise RuntimeError(f"projeto {pid} deu erro no processamento")
        time.sleep(2)
    update(pid, lambda pp: pp.__setitem__("name", nome))
    # a cópia tem que ser IDÊNTICA ao original: lendo direto do Google Drive (arquivo em streaming) um bloco de 4 MB
    # veio zerado no Joshie e a gravação "bugou" num quadro — confere byte a byte e copia de novo se precisar
    import filecmp
    src = PROJECTS / pid / load(pid)["source"]["file"]
    if Path(mp4).suffix.lower() == src.suffix.lower() and not filecmp.cmp(mp4, src, shallow=False):
        for _ in range(3):
            tmp = src.with_suffix(".novo" + src.suffix)
            shutil.copyfile(mp4, tmp)
            if filecmp.cmp(mp4, tmp, shallow=False):
                tmp.replace(src)
                break
        else:
            raise RuntimeError("a cópia da gravação veio corrompida 3 vezes (Drive): baixe o arquivo antes")
    return pid



def _so_terminacao(a, b):
    """As duas palavras (já normalizadas) são a mesma com outra terminação (até 3 letras diferentes no fim)."""
    n = 0
    while n < min(len(a), len(b)) and a[n] == b[n]:
        n += 1
    return n >= 4 and max(len(a), len(b)) - n <= 3


def corrigir_pelo_roteiro(pid, code):
    """O texto do roteiro é a verdade: palavras transcritas parecidas com as do roteiro (mesma posição no alinhamento)
    viram a grafia do roteiro ("Hitz-Carlton" → "Ritz-Carlton"). Só troca 1↔1 e com semelhança mínima — o que ele
    improvisou na gravação fica como foi falado."""
    import re
    from difflib import SequenceMatcher
    r = next(x for x in roteiros.load() if x["code"] == code)
    script = re.findall(r"\S+", " ".join(roteiros.plain(r.get(k, "")) for k in ("hook", "body", "cta")))
    st = [(roteiros._toks(w) or [""])[0] for w in script]
    p = load(pid)
    wt = [(roteiros._toks(w["w"]) or [""])[0] for w in p["words"]]
    fixes = {}
    for op, a0, a1, b0, b1 in SequenceMatcher(None, wt, st, autojunk=False).get_opcodes():
        if op == "replace" and a1 - a0 == b1 - b0:
            for i, j in zip(range(a0, a1), range(b0, b1)):
                # palavra curta só troca se for a mesma ("no" → "o" mudava o que ele falou); correção à mão (`texto`)
                # nunca é desfeita
                if min(len(wt[i]), len(st[j])) <= 2 or p["words"][i].get("manual_txt"):
                    continue
                # só a TERMINAÇÃO muda (gênero, plural, tempo: "turistas"/"turista", "encalhada"/"encalhado",
                # "começou"/"começa") e o reconhecimento estava confiante = ele falou diferente do roteiro: vale a
                # fala (V022 11/11: "a legenda tem que ser congruente com o que eu falei")
                if (_so_terminacao(wt[i], st[j]) and p["words"][i].get("p", 1.0) >= 0.6
                        and not script[j][:1].isupper()):          # nome próprio segue a grafia do roteiro
                    continue
                if SequenceMatcher(None, wt[i], st[j]).ratio() >= 0.6:
                    fixes[i] = script[j]
        elif op == "replace" and a1 - a0 == 1 and 2 <= b1 - b0 <= 3 and not p["words"][a0].get("manual_txt"):
            # uma palavra transcrita = duas/três do roteiro ("liquidate" → "Liquid Death")
            if SequenceMatcher(None, wt[a0], "".join(st[b0:b1])).ratio() >= 0.7:
                fixes[a0] = " ".join(script[b0:b1])
    if fixes:
        def f(pp):
            for i, w in fixes.items():
                pp["words"][i]["w"] = w
        update(pid, f)
    return {i: w for i, w in fixes.items()}


# ---------------------------------------------------------------- 3. plano do roteiro → inserções
def _find(words, phrase, after=0):
    hit = roteiros.match_highlights(words[after:], [phrase])[0] if after else roteiros.match_highlights(words, [phrase])[0]
    if hit[1] is None:
        return None
    return hit[1] + after, hit[2] + after


def kind_of_video(name):
    return Path(name).suffix.lower() in (".mp4", ".mov", ".m4v", ".webm")


def head_top(src, t):
    """Onde começa o alto da sua cabeça (0..1 da altura) no quadro original, no instante t — recorte do Vision."""
    import numpy as np
    from . import estalo
    info = probe(src)
    w = 540
    h = int(round(info["height"] * w / info["width"] / 2) * 2)
    r = subprocess.run([FFMPEG, "-v", "error", "-ss", f"{max(0, t):.3f}", "-i", str(src), "-frames:v", "1",
                        "-vf", f"scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True)
    if len(r.stdout) < w * h * 3:
        return None
    m = estalo.raw_mask(np.frombuffer(r.stdout[:w * h * 3], np.uint8).reshape(h, w, 3).copy())
    rows = np.where((m > 0.5).mean(1) > 0.03)[0]
    return round(float(rows[0]) / h, 4) if len(rows) else None


def face_bottom(src, t):
    """Onde termina o rosto (queixo, 0..1 da altura) no quadro original no instante t — detector de rosto do Vision
    (local). None se não achar rosto."""
    import numpy as np
    import Vision
    from . import estalo
    info = probe(src)
    w = 540
    h = int(round(info["height"] * w / info["width"] / 2) * 2)
    r = subprocess.run([FFMPEG, "-v", "error", "-ss", f"{max(0, t):.3f}", "-i", str(src), "-frames:v", "1",
                        "-vf", f"scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True)
    if len(r.stdout) < w * h * 3:
        return None
    rgb = np.frombuffer(r.stdout[:w * h * 3], np.uint8).reshape(h, w, 3).copy()
    req = Vision.VNDetectFaceRectanglesRequest.alloc().init()
    hd = Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(estalo._cg(rgb), None)
    ok, _ = hd.performRequests_error_([req], None)
    faces = list(req.results() or []) if ok else []
    if not faces:
        return None
    f = max(faces, key=lambda x: x.boundingBox().size.width * x.boundingBox().size.height)
    bb = f.boundingBox()                       # normalizado, origem embaixo à esquerda
    return round(1.0 - float(bb.origin.y), 4)


def face_track(src, step=0.5):
    """Trilha do rosto: [[t, queixo], …] a cada `step` s no vídeo original (Vision, local, ~1 s por minuto de vídeo).
    A legenda e os textos usam o queixo DAQUELE instante (ele se inclina e o rosto desce: a mediana errava).
    queixo = onde o rosto termina (0..1 da altura); None quando não há rosto."""
    import numpy as np
    import objc
    import Vision
    from . import estalo
    info = probe(src)
    w = 360
    h = int(round(info["height"] * w / info["width"] / 2) * 2)
    dec = subprocess.Popen([FFMPEG, "-v", "error", "-i", str(src), "-vf", f"fps={1 / step:.4f},scale={w}:{h}",
                            "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    out, k = [], 0
    while True:
        buf = dec.stdout.read(w * h * 3)
        if len(buf) < w * h * 3:
            break
        rgb = np.frombuffer(buf, np.uint8).reshape(h, w, 3).copy()
        with objc.autorelease_pool():
            req = Vision.VNDetectFaceRectanglesRequest.alloc().init()
            hd = Vision.VNImageRequestHandler.alloc().initWithCGImage_options_(estalo._cg(rgb), None)
            ok, _ = hd.performRequests_error_([req], None)
            faces = list(req.results() or []) if ok else []
            chin = None
            if faces:
                bb = max(faces, key=lambda x: x.boundingBox().size.width * x.boundingBox().size.height).boundingBox()
                chin = round(1.0 - float(bb.origin.y), 4)
        out.append([round(k * step, 2), chin])
        k += 1
    dec.wait()
    return out


def ensure_face_track(pid):
    """Grava `face_track` no projeto (uma vez por gravação; refaz se a fonte mudar, ex.: estalo)."""
    p = load(pid)
    src = PROJECTS / pid / p["source"]["file"]
    key = f"{p['source']['file']}:{p['source'].get('duration')}"
    if p.get("face_track_key") == key and p.get("face_track"):
        return p["face_track"]
    tr = face_track(src)
    def f(pp):
        pp["face_track"], pp["face_track_key"] = tr, key
    update(pid, f)
    return tr


def cortes_do_roteiro(pid, code, minimo=3):
    """O corte automático às vezes toma uma frase do ROTEIRO por regravação (no Jung: "Nos dias de música francesa…
    vendeu CINCO vezes mais" sumiu porque a frase seguinte começa igual). Trechos cortados de ≥ `minimo` palavras que
    estão no texto do roteiro: no ENSAIO (voz de IA, não existe regravação) voltam sozinhos; na gravação real, avisa."""
    from difflib import SequenceMatcher
    r = next((x for x in roteiros.load() if x["code"] == code), None)
    p = load(pid)
    if not r:
        return []
    script = roteiros._toks(" ".join(roteiros.plain(r.get(k) or "") for k in ("hook", "body", "cta")))
    sj = " ".join(script)
    words, dl = p["words"], set(p.get("deleted", []))
    runs, s0 = [], None
    for i in range(len(words) + 1):
        if i < len(words) and i in dl:
            s0 = i if s0 is None else s0
        elif s0 is not None:
            runs.append((s0, i - 1)); s0 = None
    ensaio = "ensaio" in (p.get("name") or "").lower()
    out, back = [], []
    for a, b in runs:
        toks = [t for w in words[a:b + 1] for t in roteiros._toks(w["w"])]
        if len(toks) < minimo:
            continue
        frag = " ".join(toks)
        m = SequenceMatcher(None, sj, frag, autojunk=False).find_longest_match(0, len(sj), 0, len(frag))
        if m.size >= 0.85 * len(frag):
            if ensaio:
                back.append((a, b))
            out.append(("↺ restaurado" if ensaio else "⚠ cortado mas está no roteiro (confira se não é regravação)")
                       + f": [{a}-{b}] {' '.join(w['w'] for w in words[a:b + 1])!r}")
    if back:
        def f(pp):
            keep = set(pp.get("deleted", []))
            for a, b in back:
                keep -= set(range(a, b + 1))
            pp["deleted"] = sorted(keep)
        update(pid, f)
    return out


def _sem_acento(t):
    import re
    import unicodedata
    t = unicodedata.normalize("NFD", str(t).lower())
    return re.sub(r"[^a-z0-9 ]", "", "".join(c for c in t if unicodedata.category(c) != "Mn"))


def plano_longo(path, perto, minimo, limiar=0.30):
    """(início, fim) do plano CONTÍNUO do vídeo com pelo menos `minimo` s, o mais perto de `perto`; None se não houver."""
    import re
    from .media import probe as _probe
    dur = float(_probe(path).get("duration") or 0)
    r = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path), "-vf", f"scale=160:-2,select='gt(scene,{limiar})',showinfo",
                        "-an", "-f", "null", "-"], capture_output=True, text=True)
    cuts = [0.0] + [float(m) for m in re.findall(r"pts_time:([\d.]+)", r.stderr)] + [dur]
    shots = [(a, b) for a, b in zip(cuts, cuts[1:]) if b - a - 0.15 >= minimo]
    return min(shots, key=lambda s: abs(s[0] - perto)) if shots else None


def fim_do_plano(path, start, janela=14.0, limiar=0.30):
    """Instante (s, no arquivo) em que o PLANO que começa em `start` termina (próximo corte de cena do comercial).
    None se o plano continua por toda a janela."""
    import re
    r = subprocess.run([FFMPEG, "-hide_banner", "-ss", f"{start:.2f}", "-t", f"{janela:.1f}", "-i", str(path),
                        "-vf", f"scale=160:-2,select='gt(scene,{limiar})',showinfo", "-an", "-f", "null", "-"],
                       capture_output=True, text=True)
    ts = [float(m) for m in re.findall(r"pts_time:([\d.]+)", r.stderr)]
    ts = [t for t in ts if t > 0.12]
    return round(start + ts[0], 3) if ts else None


CENA = {"full": "b-roll", "viral": "tvzinha", "topo": "dividida 1", "meio": "dividida 2", "duo": "dois ativos", "tv": "tv"}
WHOOSH = ["camera_mirrorless", "click_mouse"]     # sons de câmera/clique (ele não gosta de "vento"/whoosh)
EMPH_MAX = 7          # palavras numa frase de destaque (mais que isso vira texto miúdo e ilegível)
SOLO_MIN_W = 24      # palavras: menos que isso (~7 s no vídeo final) entre dois ativos = emenda, ele não volta sozinho


def cenas_e_transicoes(new, code):
    """REGRA DELE (universal): 5 tipos de cena — só ele · B-roll vertical · tvzinha · tela dividida 1 · tela dividida 2.
    Em TODA troca de tipo de cena entra transição (desfoque rápido) + som curto (whoosh); dentro da mesma cena
    (fotos em sequência na tvzinha) continua o clique. Voltar para ele também é troca de cena."""
    import uuid
    media = sorted([o for o in new if o.get("type") == "media"], key=lambda o: o["w0"])
    # imagens quase encostadas (≤ 2 palavras): emenda — senão, na pausa entre elas você aparecia por 1–3 quadros
    for a_, b_ in zip(media, media[1:]):
        if b_["w0"] <= a_["w1"] + 2:
            a_["chain"] = True
    clicks = {o["w0"]: o for o in new if o.get("type") == "sfx" and o.get("reason") == "imagem entrando"}
    extra, k = [], 0

    def add(w, sfx_name, why, style="desfoque"):
        nonlocal k
        extra.append({"id": uuid.uuid4().hex[:8], "type": "transition", "style": style, "scene": True, "w0": w, "w1": w,
                      "reason": f"troca de cena: {why}", "plano": code})
        if sfx_name:
            extra.append({"id": uuid.uuid4().hex[:8], "type": "sfx", "sfx": sfx_name, "w0": w, "w1": w, "offset": 0,
                          "reason": f"troca de cena: {why}", "plano": code})
        k += 1
    # um trecho SOLO do plano entre dois ativos = ele volta de verdade (V020 14/11: tvzinha → tela dividida deixou 3
    # telas divididas entrando SEM som depois de um "solo", porque o `chain` do ativo anterior as tratava como emenda)
    solos = [o["w0"] for o in new if o.get("type") == "solo" and o.get("w0") is not None]
    entre = lambda a_, b_: any(a_ < s_ <= b_ for s_ in solos)
    for n, o in enumerate(media):
        prev = media[n - 1] if n else None
        nxt = media[n + 1] if n + 1 < len(media) else None
        junto_prev = prev and (prev.get("chain") or prev["w1"] >= o["w0"] - 2) and not entre(prev["w0"], o["w0"])
        cena, cena_prev = CENA.get(o.get("layout", "full"), "b-roll"), (CENA.get(prev.get("layout", "full"), "b-roll") if junto_prev else "você")
        if cena != cena_prev and prev is None and o["w0"] <= 2:
            pass       # o vídeo COMEÇA nessa cena: não há troca (V019 03/11: a luz no 1º quadro deixava a tela creme)
        elif cena != cena_prev:
            clicks.pop(o["w0"], None)
            if cena_prev == "você" and o.get("layout") in ("meio", "tv", "duo"):
                # REGRA DELE (Joshie 20/10): de ele sozinho para a tela dividida, a luz QUENTE (como a do pós-hook) — o
                # desfoque misturava as duas cenas. COM o obturador (02/11: V019 "tinha que ter transição e efeito sonoro
                # antes de ir pra parte de marca de colchões", V014 "precisava de transição e barulho"; flash = obturador)
                add(o["w0"], "camera_mirrorless", f"{cena_prev} → {cena}", style="leak")
            else:
                add(o["w0"], WHOOSH[k % 2], f"{cena_prev} → {cena}")
        elif junto_prev and o.get("layout", "full") in ("full", "viral"):
            # REGRA DELE (Epicteto): animação também ENTRE os B-rolls — desfoque rápido na troca (o som fica por conta
            # do clique de quando a imagem brota); dentro do 50/50 a troca continua limpa
            extra.append({"id": uuid.uuid4().hex[:8], "type": "transition", "style": "desfoque", "scene": True,
                          "w0": o["w0"], "w1": o["w0"], "reason": "animação entre B-rolls", "plano": code})
        junto_next = nxt and (o.get("chain") or nxt["w0"] <= o["w1"] + 2) and not entre(o["w0"], nxt["w0"])
        if not junto_next:     # voltar para ele = transição com som (pedido dele: "não só eu preencher a tela toda")
            add(o["w1"] + 1, "click_classico", f"{cena} → você")
    # clique só quando FOTOS se sucedem na tvzinha; trocas dentro de bloco 50/50 ou de B-roll são silenciosas
    lay_at = {o["w0"]: o.get("layout", "full") for o in media}
    clicks = {w: c for w, c in clicks.items() if lay_at.get(w) == "viral"}
    keep_click = set(id(c) for c in clicks.values())
    out = [o for o in new if not (o.get("type") == "sfx" and o.get("reason") == "imagem entrando" and id(o) not in keep_click)]
    return out + extra


def _faixa_clara(path, t, fx=0.5):
    """A faixa da legenda (55–70% da altura, no recorte 9:16 que a tela cheia mostra) é clara? (luma média > 0,62)"""
    import numpy as np
    W_, H_ = 360, 640
    vf = (f"scale={W_}:{H_}:force_original_aspect_ratio=increase,crop={W_}:{H_}:(iw-ow)*{min(1.0, max(0.0, fx)):.3f}:(ih-oh)/2,format=gray")
    vals = []
    for dt in (0.4, 1.0):
        r = subprocess.run([FFMPEG, "-v", "error", "-ss", f"{t + dt:.2f}", "-i", str(path), "-frames:v", "1", "-vf", vf,
                            "-f", "rawvideo", "-"], capture_output=True)
        if len(r.stdout) == W_ * H_:
            a = np.frombuffer(r.stdout, np.uint8).reshape(H_, W_)
            vals.append(float(a[int(H_ * 0.55):int(H_ * 0.70)].mean()) / 255)
    return bool(vals) and max(vals) > 0.62


def aplicar(pid, code, plano=None):
    """Aplica `roteiros/edicao/<code>.json` ao projeto (ensaio ou gravação real). Devolve o relatório."""
    import uuid
    plano = plano or json.loads((EDICAO / f"{code}.json").read_text(encoding="utf-8"))
    corrigir_pelo_roteiro(pid, code)
    update(pid, lambda pp: pp.__setitem__("roteiro", code))      # navegação roteiro ↔ edição
    rep_cut = cortes_do_roteiro(pid, code)
    p = load(pid)
    words = p["words"]
    # o casamento das frases IGNORA o que foi cortado (regravação): senão a âncora caía na tomada descartada
    _dl = set(p.get("deleted", []))
    words_m = [dict(w, w="") if i in _dl else w for i, w in enumerate(words)]
    adir = PROJECTS / pid / "assets"
    rep, new = list(rep_cut), []
    n_split = 0
    for ov in plano.get("overlays", []):
        ov = dict(ov)
        em, ate = ov.pop("em", None), ov.pop("ate", None)
        click = ov.pop("click", ov.get("type") in ("media", "motion", "greenscreen"))
        a = _find(words_m, em) if em else None
        if not a:
            rep.append(f"✗ não achei na fala: {em!r} ({ov.get('type')})")
            continue
        w0, w1 = a
        from difflib import SequenceMatcher as _SM
        _got = [t for w in words[w0:a[1] + 1] for t in roteiros._toks(w["w"])]
        _sim = _SM(None, " ".join(roteiros._toks(em)), " ".join(_got)).ratio()
        if _sim < 0.7:                    # o casamento tolerante às vezes pega outra frase ("o seu argumento" → "o Joshie
            rep.append(f"⚠ âncora duvidosa ({_sim:.2f}): {em!r} → {' '.join(w['w'] for w in words[w0:a[1] + 1])!r}")
        if ate:
            b = _find(words_m, ate, w0)
            w1 = b[1] if b else w1
        ov.update(w0=w0, w1=max(w0, w1))
        for it in (ov.get("params") or {}).get("items", []) if isinstance(ov.get("params"), dict) else []:
            if isinstance(it, dict) and it.get("em"):
                h = _find(words_m, it.pop("em"), w0)
                if h:
                    it["w"] = h[0]
        for k in ("file", "file2", "image"):              # image: o cenário do `calor` (fecho do V018)
            if ov.get(k) and not (adir / ov[k]).exists() and (EDICAO / code / ov[k]).exists():
                shutil.copy2(EDICAO / code / ov[k], adir / ov[k])
        # NÚMERO GIGANTE ATRÁS DELE (app/bignum.py): o número vira uma imagem do tamanho do vídeo (prévia = render)
        if ov.get("type") == "behind" and ov.get("big") and ov.get("text"):
            from . import bignum
            lay = {k: ov[k] for k in bignum.LAYOUT_KEYS if ov.get(k) not in (None, "")}   # tamanho/posição/"MIL" embaixo
            name = bignum.png_name(ov["text"], ov.get("sup", ""), **lay)
            if not (adir / name).exists():
                bignum.make_png(adir / name, ov["text"], ov.get("sup", ""), **lay)
            ov["file"] = name
        if ov.get("type") == "media" and ov.get("layout") == "viral" and ov.get("file") and (adir / ov["file"]).exists():
            i = probe(adir / ov["file"])
            if i.get("width") and i.get("height"):
                ov["ar"] = round(i["width"] / i["height"], 3)
                if ov["ar"] > 1.4 and kind_of_video(ov["file"]):   # 4:3 com a borda preta aparada (638x472 = 1,352) continua tvzinha
                    ov["layout"] = "meio"
        # REGRA DELE: tela cheia SÓ com ativo VERTICAL. Horizontal → tela dividida (`topo`: ativo em cima, ele
        # embaixo) — ou a tvzinha (`viral`), se o plano pediu. Nunca um horizontal esticado/cortado na tela toda.
        if ov.get("type") == "media" and ov.get("layout", "full") == "full" and not ov.get("crop_ok") and ov.get("file") and (adir / ov["file"]).exists():
            i = probe(adir / ov["file"])
            if (i.get("width") or 0) > (i.get("height") or 1) * 1.05:
                if kind_of_video(ov["file"]):
                    ov["layout"] = "meio"
                else:                    # foto horizontal: tvzinha na proporção dela (nunca foto cortada)
                    ov["layout"] = "viral"
                    ov["ar"] = round(i["width"] / i["height"], 3)
            elif kind_of_video(ov["file"]) is False and (i.get("width") or 0) > (i.get("height") or 1) * 0.7:
                # foto quase quadrada em tela cheia ficava cortada (a Terra no Joshie): tvzinha
                ov["layout"] = "viral"
                ov["ar"] = round(i["width"] / i["height"], 3)
        # REGRA DELE (18/10): a tela dividida "cabeça invadindo" (`topo`) saiu — a cabeça dele nunca invade a parte de
        # cima; toda tela dividida é o 45/55 (`meio`), sempre o mesmo layout num bloco
        if ov.get("type") == "media" and ov.get("layout") == "topo":
            ov["layout"] = "meio"
        if isinstance(ov.get("params"), dict):
            for f in ov["params"].get("files", []):
                if not (adir / f).exists() and (EDICAO / code / f).exists():
                    shutil.copy2(EDICAO / code / f, adir / f)
        # MOTION EM TELA DIVIDIDA (V019, pedido dele: "gosto desses motions… mas melhor sendo tela partida meio a meio"):
        # vira um 45/55 comum (ele embaixo, legenda na divisa, as regras de sequência valem igual) cujo vídeo é o
        # motion renderizado na faixa de cima — no fim do aplicar (_motions_divididas). Prévia = exportação.
        if ov.get("type") == "motion" and ov.get("layout") == "meio":
            mo = {"template": ov.pop("template"), "params": ov.pop("params", None) or {}}
            ov.pop("hide_captions", None)
            ov.update(type="media", file=MOTION_PENDENTE, motion=mo)
            # texto que o próprio motion escreve (ex.: a frase entalhada do Sêneca): a legenda da divisa repetiria
            if ov.pop("hide_captions_meio", None):
                ov["hide_captions"] = True
        ov.setdefault("reason", f"plano do roteiro {code}")
        ov["id"] = uuid.uuid4().hex[:8]
        ov["plano"] = code
        new.append(ov)
        if click:
            new.append({"id": uuid.uuid4().hex[:8], "type": "sfx", "sfx": "click_classico", "w0": w0, "w1": w0,
                        "offset": 0, "reason": "imagem entrando", "plano": code})
        rep.append(f"✓ [{w0}-{ov['w1']}] {ov.get('type')} {ov.get('layout') or ov.get('template') or ov.get('style') or ''}"
                   f" {ov.get('file') or ov.get('key') or ''} ← {em!r}")

    # REGRA DELE (Epicteto, 18/10): frase de destaque é CURTA — uma frase inteira virava 7–10 linhas miúdas
    # ("legenda ficou muito ruim"). Fica no máximo EMPH_MAX palavras, terminando na palavra-chave (ou no fim)
    for o in new:
        n_real = sum(1 for i in range(o["w0"], o["w1"] + 1) if words[i]["w"].strip()) if o.get("type") == "emphasis" else 0
        if o.get("type") == "emphasis" and n_real > EMPH_MAX:
            key = _sem_acento(o.get("key") or "")
            hit = [i for i in range(o["w0"], o["w1"] + 1) if key and key in _sem_acento(words[i]["w"])]
            end = hit[-1] if hit else o["w1"]          # termina NA palavra-chave
            start, n = end, 0                          # conta só palavras de verdade (sem as vazias da transcrição)
            while start > o["w0"] and n < EMPH_MAX:
                n += 1 if words[start]["w"].strip() else 0
                if n < EMPH_MAX:
                    start -= 1
            while start < end and not words[start]["w"].strip():
                start += 1
            for i in range(end - 1, start - 1, -1):    # começa depois de uma pontuação, se houver no caminho
                if words[i]["w"].strip() and words[i]["w"].rstrip()[-1] in ".,:;!?…":
                    start = i + 1
                    break
            o["w0"], o["w1"] = start, end
            rep.append(f"↳ destaque encurtado: {' '.join(w['w'] for w in words[start:end + 1])!r}")

    # REGRA DELE: nada de vaivém. Ativos horizontais em sequência viram UM bloco de tela dividida (50/50): ele fica
    # embaixo e os ativos vão trocando em cima, sem transição nem barulho entre eles
    sp_ = sorted([o for o in new if o.get("type") == "media"], key=lambda o: o["w0"])
    emph = [(o["w0"], o["w1"]) for o in new if o.get("type") == "emphasis"]
    for a_, b_ in zip(sp_, sp_[1:]):
        if any(a_["w1"] < e1 and e0 < b_["w0"] for e0, e1 in emph):
            continue                 # uma frase de destaque no meio é volta para ele COM motivo (não é "do nada")
        if a_.get("layout") in ("topo", "meio") and b_.get("layout") in ("topo", "meio") and b_["w0"] - a_["w1"] <= SOLO_MIN_W:
            a_["chain"] = True
            a_["layout"] = b_["layout"] = "meio"
        # REGRA DELE PARA SEMPRE: a cara dele "solo" nunca fica entre B-rolls nem entre telas divididas ("broll broll
        # broll, ou dividida dividida dividida"). Ele só volta sozinho se for ficar ~7 s ou mais (um bloco de fala
        # dele de verdade); senão o ativo atual fica até o próximo chegar
        elif b_["w0"] - a_["w1"] <= SOLO_MIN_W:
            a_["chain"] = True
    try:                                             # trilha do rosto (legenda/textos nunca no queixo)
        ensure_face_track(pid)
    except Exception as e:  # noqa: BLE001
        rep.append(f"(trilha do rosto não medida: {e})")
    # telas divididas: mede a altura real da sua cabeça em cada trecho (prévia e render posicionam você por ela)
    src = PROJECTS / pid / p["source"]["file"]
    for o in new:
        if o.get("type") == "media" and o.get("layout") in ("topo", "meio") and o.get("file") and (adir / o["file"]).exists():
            i_ = probe(adir / o["file"])
            if i_.get("width") and i_.get("height"):
                o["ar"] = round(i_["width"] / i_["height"], 3)
        # B-roll de tela cheia CLARO atrás da legenda (gelo, céu, parede branca): a legenda creme sumia ("ninguém
        # compra" no gelo) → marca `bright` e a legenda ganha a caixinha sépia nesse trecho
        if o.get("type") == "media" and (o.get("layout") or "full") == "full" and o.get("file") and (adir / o["file"]).exists():
            try:
                o["bright"] = _faixa_clara(adir / o["file"], float(o.get("clip_start") or 0), float(o.get("fx", 0.5)))
            except Exception:  # noqa: BLE001
                pass
        if o.get("type") == "media" and o.get("layout") == "tv":
            sala = Path(__file__).resolve().parent.parent / "backgrounds" / "tv_sala_estavel.mp4"   # render.TV_SALA
            if sala.exists() and not (adir / sala.name).exists():
                shutil.copy2(sala, adir / sala.name)
            alpha = sala.with_name("tv_sala_estavel_alpha.webm")   # a prévia usa a sala com a tela transparente
            if alpha.exists() and not (adir / alpha.name).exists():
                shutil.copy2(alpha, adir / alpha.name)
        if o.get("type") == "media" and o.get("layout") in ("topo", "meio", "tv"):
            try:
                o["head"] = head_top(src, words[o["w0"]]["start"] + 0.2)
            except Exception:  # noqa: BLE001
                pass
    # REGRA DELE: o vídeo de apoio mostra SÓ o plano escolhido (a lata), nunca escorrega para a cena seguinte do
    # comercial (a viatura) — guarda onde o plano acaba; prévia e render seguram nele
    for o in new:
        if o.get("type") == "media" and o.get("file") and "shot_end" not in o and kind_of_video(o["file"]) \
                and (adir / o["file"]).exists() and o.get("layout") != "duo" and not o.get("continua"):
            # `continua: true` = o vídeo segue tocando nos planos seguintes (quando continuam no assunto: o próprio
            # comercial, o festival) — melhor que ir e voltar num plano curto numa janela longa
            cs = float(o.get("clip_start") or 0)
            se = fim_do_plano(adir / o["file"], cs)
            if se and se - cs < 0.45:
                # o início escolhido cai a poucos quadros de um corte do vídeo: aparecia "um milissegundo" da cena
                # anterior (o vocalista no Liquid Death) — começa logo depois do corte
                o["clip_start"] = cs = round(se + 0.04, 3)
                se = fim_do_plano(adir / o["file"], cs)
            if se:
                need = (words[min(o["w1"], len(words) - 1)]["end"] - words[o["w0"]]["start"]) * 0.9
                if (se - cs) / 0.75 < need * 1.3:
                    # PLANO CURTO → outro plano do MESMO vídeo que cubra a fala (Epicteto 22/10: "o Coliseu indo e
                    # voltando de zoom, vai e volta, não faz sentido") — o bumerangue fica só como último recurso
                    alt = plano_longo(adir / o["file"], cs, need * 1.3)
                    if alt:
                        rep.append(f"↪ plano curto em {o['file']} @{cs:.1f}s ({se - cs:.1f}s): usando o plano de {alt[0]:.1f}s ({alt[1] - alt[0]:.1f}s)")
                        cs, se = alt[0] + 0.1, alt[1]
                        o["clip_start"] = round(cs, 3)
                o["shot_end"] = se
                if (se - cs) / 0.6 < need:
                    rep.append(f"⚠ plano curto: {o['file']} @{cs:.1f}s tem {se - cs:.1f}s para ~{need:.1f}s de fala "
                               f"('{' '.join(w['w'] for w in words[o['w0']:o['w1'] + 1])[:40]}') — vai e volta; melhor outro trecho/ativo")
        elif o.get("shot_end") is False:
            o.pop("shot_end")
    # FRASE DE DESTAQUE nunca no rosto (regra máxima): mede onde termina o rosto dele em cada uma (o enquadramento da
    # gravação real muda — no Joshie o queixo chegava a ~66% no gancho); o layout começa o bloco abaixo disso
    for o in new:
        if o.get("type") == "emphasis" or (o.get("type") == "motion" and o.get("template") in ("riscados", "acronimo", "cerebro", "hook_cards", "palavra", "por_tras", "limiar", "subliminar", "dicotomia", "vapor", "esquecem", "maquina", "itens_grandes", "fumaca")):
            try:
                fb = [x for x in (face_bottom(src, words[i]["start"] + 0.1) for i in (o["w0"], (o["w0"] + o["w1"]) // 2, o["w1"])) if x]
                if fb:
                    o["chin"] = max(fb)
                if o.get("template") in ("hook_cards", "fumaca", "vapor", "esquecem"):     # espaço livre ACIMA da cabeça / de onde sai a fumaça
                    hs = [x for x in (head_top(src, words[i]["start"] + 0.1) for i in (o["w0"], o["w1"])) if x]
                    if hs:
                        o["head"] = min(hs)
            except Exception:  # noqa: BLE001
                pass
    new = cenas_e_transicoes(new, code)

    def f(pp):
        # com plano de edição, quem decide o que é LISTA é o plano: os "tópicos" automáticos saem (no Epicteto ele viu
        # "o humor…, a opinião…, uma crise…" virar lista — "não é uma listagem aqui, tem que ser legenda normal")
        keep = [o for o in pp["overlays"] if o.get("plano") != code and not (o.get("auto") and o.get("template") == "bullets")]
        # ...e as luzes automáticas de "troca de cena" que o plano automático pôs ao criar o projeto também: o plano não
        # sabe delas e elas caíam no MEIO de um ativo (gravações de 01/11: no 'nunca' do porco, no 'anúncio' do nível 5)
        keep = [o for o in keep if not (o.get("type") == "transition" and o.get("auto") and o.get("reason") == "troca de cena")]
        # um destaque/mídia do plano substitui o automático que cair no mesmo trecho
        def clash(o):
            return o.get("auto") and o["type"] == "emphasis" and any(
                n["type"] in ("emphasis", "media", "motion") and not (n["w1"] < o["w0"] or n["w0"] > o["w1"]) for n in new)
        own_emph = any(n["type"] == "emphasis" for n in new)
        pp["overlays"] = [o for o in keep if not clash(o) and not (own_emph and o["type"] == "emphasis" and not o.get("plano"))] + new
        pp["settings"].update(plano.get("config", {}))
        if plano.get("musica"):
            m = plano["musica"]
            # o VOLUME que ele escolheu no editor manda: reaplicar o plano não volta para o do plano (reclamação: "toda
            # hora vai pra 33% e eu tô reduzindo e ele volta")
            # (vale também quando a faixa do plano TROCA — V015 02/11, trocando a do Epicteto por outra do Hall da fama)
            old = next((c for c in (pp.get("music") or []) if c.get("file") == m["file"]), None) or next(
                (c for c in (pp.get("music") or []) if c.get("id") == "plano"), None)
            vol = old["vol"] if old and old.get("vol") is not None else m.get("vol", 0.0166)
            pp["music"] = [{"id": "plano", "file": m["file"], "title": m.get("title", m["file"]), "start": 0, "in": m.get("in", 0),
                            "dur": 9999, "vol": vol, "fade": 1.5}]
    update(pid, f)
    # O GANCHO é o do PLANO: se ele começa com um elemento na 1ª palavra, o gancho vai até o fim da frase em que esse
    # elemento termina — o som de expectativa, a luz, o clique e o corte do pós-hook vão para a palavra seguinte (a
    # regra automática olhava só pausa/pontuação e disparava no meio do gancho: "…nem existia ainda." no Liquid Death)
    first = [o for o in new if o.get("type") in ("media", "motion", "emphasis") and o["w0"] <= 2]
    if first:
        end = max(o["w1"] for o in first)
        while end < len(words) - 1 and not (words[end]["w"].strip() and words[end]["w"].rstrip()[-1] in ".?!…"
                                            and end not in _dl):
            end += 1
        nxt = next((i for i in range(end + 1, len(words)) if i not in _dl and words[i]["w"].strip()), None)
        if nxt is not None:
            def mv(pp):
                for o in pp["overlays"]:
                    if o.get("auto") and o.get("reason") in ("expectativa pós-hook", "pós-hook", "som da transição"):
                        o["w0"] = o["w1"] = nxt
            update(pid, mv)
            rep.append(f"gancho até: {' '.join(w['w'] for w in words[:end + 1] if w['w'].strip())[-60:]!r} → pós-hook em [{nxt}] {words[nxt]['w']!r}")
    # GANCHO NUM INSTANTE EXATO (`gancho_t`, s no original — Epicteto 22/10: "o estalar dos meus dedos precisa ser o
    # momento exato da transição"): corte nesse instante e o combo do pós-hook (fim da expectativa, obturador, luz) nele
    if plano.get("gancho_t") is not None:
        tg = float(plano["gancho_t"])
        nxt = next((i for i, w in enumerate(words) if i not in _dl and w["w"].strip() and w["start"] >= tg - 0.02), None)
        if nxt is not None:
            def gt(pp):
                # corte velho do pós-hook, antes OU depois (V020 14/11: o 5,33 antigo ficou e deixou um pedaço de 0,07 s)
                sp = [float(x) for x in (pp.get("splits") or []) if not (0.02 < abs(float(x) - tg) < 0.6)]
                if all(abs(tg - x) > 0.05 for x in sp):
                    sp.append(round(tg, 3))
                pp["splits"] = sorted(sp)
                for o in pp["overlays"]:
                    if o.get("auto") and o.get("reason") in ("expectativa pós-hook", "pós-hook", "som da transição"):
                        o["w0"] = o["w1"] = nxt
                        if o.get("type") == "sfx":
                            o["offset"] = round(tg - words[nxt]["start"], 3)
                            if o.get("reason") == "som da transição":      # fim da expectativa = obturador (regra dele)
                                o["sfx"] = "camera_mirrorless"
                # o pós-hook já tem a luz: a transição de "troca de cena" no MESMO corte (ativo entrando logo no corte do
                # gancho — V011 02/11) virava duas luzes empilhadas
                pp["overlays"] = [o for o in pp["overlays"] if not (
                    o.get("w0") == nxt and ((o.get("type") == "transition" and o.get("scene"))
                                            or (o.get("type") == "sfx" and str(o.get("reason", "")).startswith("troca de cena"))))]
                # (e o clique de "voltar para ele" no mesmo corte: o obturador do pós-hook já é o som dele — V020 14/11)
            update(pid, gt)
            rep.append(f"gancho termina no instante {tg:.2f}s (corte + expectativa + obturador + luz)")
    # "corte" no plano: um CORTE de verdade começando nessa palavra (o som de expectativa só vale com o combo inteiro:
    # corte + luz + clique + mudança de formato — no Jung o som tocava e nada acontecia)
    cuts_at = [words[o["w0"]]["start"] - 0.02 for o in new if o.get("type") == "corte"]
    if cuts_at:
        def add_split(pp):
            sp = [float(x) for x in (pp.get("splits") or [])]
            for t in cuts_at:
                if all(abs(t - x) > 0.05 for x in sp):
                    sp.append(round(t, 3))
            pp["splits"] = sorted(sp)
            pp["overlays"] = [o for o in pp["overlays"] if o.get("type") != "corte"]
        update(pid, add_split)
        rep.append(f"corte forçado em {len(cuts_at)} ponto(s)")
    # "sem_transicao" no plano: nenhuma transição automática naquele ponto (luz de ele → ele, "mesma cena")
    nots = [(o["w0"], o.get("w1", o["w0"])) for o in new if o.get("type") == "sem_transicao"]
    if nots:
        def no_tr(pp):
            pp["overlays"] = [o for o in pp["overlays"] if o.get("type") != "sem_transicao" and not (
                ((o.get("type") == "transition" and (o.get("scene") or o.get("auto")))
                 or (o.get("type") == "sfx" and str(o.get("reason", "")).startswith("troca de cena")))   # e o clique dela
                and any(a - 1 <= o.get("w0", -9) <= b + 1 for a, b in nots))]
        update(pid, no_tr)
        rep.append(f"sem transição em {len(nots)} ponto(s)")
    if plano.get("musica"):                          # música do tamanho do vídeo editado
        from . import timeline
        dur = timeline.compute(load(pid))["duration"]
        update(pid, lambda pp: pp["music"][0].__setitem__("dur", round(dur, 2)))
    # MÚSICA SÓ NO GANCHO (V018 02/11: "algo mais caótico, tipo Dante's Inferno, almas chorando… e essa música parar
    # no exato instante em que eu estalo os dedos"): `musica_gancho` toca de 0 até o corte do gancho (`gancho_t`) e
    # para SECO; a trilha do vídeo começa no corte
    if plano.get("musica") and plano.get("musica_gancho") and plano.get("gancho_t") is not None:
        from . import timeline
        mg = plano["musica_gancho"]
        src = EDICAO / code / mg["file"]
        if src.exists() and not (adir / mg["file"]).exists():
            shutil.copy2(src, adir / mg["file"])
        comp = timeline.compute(load(pid))
        cut = round(timeline.to_output(comp["segments"], float(plano["gancho_t"])), 3)

        def mus_g(pp):
            base = pp["music"][0]
            pp["music"] = [{"id": "gancho", "file": mg["file"], "title": mg.get("title", mg["file"]), "start": 0, "in": float(mg.get("in", 0)),
                            "dur": cut, "vol": float(mg.get("vol", 0.2)), "fade": 0.01},
                           {**base, "start": cut, "dur": round(max(0.5, base["dur"] - cut), 3)}]
        update(pid, mus_g)
        rep.append(f"♪ música do gancho até o corte ({cut:.2f}s) e a trilha a partir dali")
    # SILÊNCIO ANTES DA TRILHA (V018 02/11: "depois que eu estalo, quero ZERO música por um tempinho; quando eu for pra
    # 'Isso foi dito por Sêneca…' aí já pode começar"): `musica.entra_em` = a frase em que a trilha começa
    if plano.get("musica") and plano["musica"].get("entra_em"):
        from . import timeline
        hit = _find(words_m, plano["musica"]["entra_em"])
        if not hit:
            rep.append(f"✗ não achei na fala a entrada da música: {plano['musica']['entra_em']!r}")
        else:
            comp = timeline.compute(load(pid))
            t_in = round(timeline.to_output(comp["segments"], words[hit[0]]["start"]) - 0.1, 3)

            def mus_in(pp):
                for c in pp.get("music") or []:
                    if c.get("id") == "plano" and t_in > c["start"]:
                        c["dur"], c["start"] = round(max(0.5, c["dur"] - (t_in - c["start"])), 3), t_in
            update(pid, mus_in)
            rep.append(f"♪ a trilha entra em {plano['musica']['entra_em']!r} ({t_in:.2f}s) — silêncio antes")
    # TRECHOS DE MÚSICA (Jung: "no trecho da música francesa, tocasse por uns segundos uma música francesa muito
    # conhecida, e idem na alemã"): a trilha pausa, o trecho toca na frase e a trilha volta de onde estava
    if plano.get("musica") and plano.get("musica_trechos"):
        from . import timeline
        pp0 = load(pid)
        comp = timeline.compute(pp0)
        pcs, W_ = comp["segments"], pp0["words"]
        wins = []
        for t in plano["musica_trechos"]:
            fa = _find(words_m, t["em"])
            if not fa:
                rep.append(f"✗ trecho de música não achado: {t['em']!r}")
                continue
            w0, w1 = fa
            if t.get("ate"):
                fb = _find(words_m, t["ate"], w0)
                w1 = fb[1] if fb else w1
            a = timeline.to_output(pcs, W_[w0]["start"]) - 0.15
            b = max(a + float(t.get("min", 2.5)), timeline.to_output(pcs, W_[w1]["end"]) + 0.3)
            src = EDICAO / code / t["file"]
            if src.exists() and not (adir / t["file"]).exists():
                shutil.copy2(src, adir / t["file"])
            wins.append((a, b, t))
        if wins:
            def mus(pp):
                base = pp["music"][0]
                # a trilha toca SEMPRE em 1x (a velocidade é só da fala): ela PAUSA no trecho e volta de onde estava —
                # o ponto de volta (`in`) é o quanto ela já tocou, em segundos reais (tempo editado ÷ velocidade); antes
                # usava o tempo editado inteiro e a música voltava adiantada, pulando segundos
                spd = float((pp.get("settings") or {}).get("speed") or 1.0) or 1.0
                out, cur, played = [], 0.0, 0.0
                ws_ = sorted(wins, key=lambda x: x[0])
                # um trecho termina onde o próximo começa (com o Can-can maior, ele tocava por cima da marcha alemã)
                ws_ = [(a, min(b, ws_[k + 1][0]) if k + 1 < len(ws_) else b, t) for k, (a, b, t) in enumerate(ws_)]
                for a, b, t in ws_:
                    if a > cur + 1.2:                # entre dois trechos colados a trilha não "pisca" de volta
                        out.append({**base, "id": f"plano{len(out)}", "start": round(cur, 3),
                                    "in": round(base.get("in", 0) + played / spd, 3),
                                    "dur": round(a - cur, 3), "fade": 0.4 if cur else base.get("fade", 1.5)})
                        played += a - cur
                    out.append({"id": f"trecho{len(out)}", "file": t["file"], "title": t.get("title", t["file"]), "start": round(a, 3),
                                "in": float(t.get("in", 0)), "dur": round(b - a, 3), "vol": float(t.get("vol", 0.2)), "fade": 0.35})
                    cur = b
                out.append({**base, "id": f"plano{len(out)}", "start": round(cur, 3), "in": round(base.get("in", 0) + played / spd, 3),
                            "dur": round(max(0.5, base["dur"] - cur), 3), "fade": base.get("fade", 1.5)})
                pp["music"] = out
            update(pid, mus)
            rep.append(f"♪ {len(wins)} trecho(s) de música no lugar da trilha")
    hl = roteiros.apply_highlights(pid, code)
    # TECLA DE MÁQUINA nas palavras de destaque da legenda (Jung: "cliques de máquina de escrever nas legendas…
    # estimula muita dopamina… quero isso mais vezes"): `config.tecla_destaques`
    # → o SOM é o clique padrão (Jung 20/10, à noite: "péssimo barulho [a tecla], não usar mais. Quero aquele click
    #   mesmo mais padrão… sumir com todas as vezes que ele aparece"); `tecla_destaques: "<sfx>"` escolhe outro
    if (plano.get("config") or {}).get("tecla_destaques"):
        snd = plano["config"]["tecla_destaques"]
        snd = snd if isinstance(snd, str) else "click_classico"
        def tecla(pp):
            W_ = pp["words"]
            dl = set(pp.get("deleted", []))
            busy = set()
            for o in pp["overlays"]:
                if o.get("type") == "emphasis" or (o.get("type") == "motion" and o.get("hide_captions")):
                    busy.update(range(o["w0"], o.get("w1", o["w0"]) + 1))
            pp["overlays"] = [o for o in pp["overlays"] if o.get("reason") != "tecla no destaque"]
            have = {o["w0"] for o in pp["overlays"] if o.get("type") == "sfx"}
            for i, w in enumerate(W_):
                if (w.get("hl") or w.get("upper")) and i not in dl and i not in busy and i not in have and w["w"].strip():
                    pp["overlays"].append({"id": uuid.uuid4().hex[:8], "type": "sfx", "sfx": snd, "w0": i, "w1": i,
                                           "offset": 0.02, "reason": "tecla no destaque", "plano": code})
        update(pid, tecla)
    # dentro de uma frase de destaque o dourado é SÓ da palavra-chave: o negrito do roteiro ali sai (ficava tudo em
    # caixa alta dourada); e um negrito que é a própria frase de destaque não vai parar em outro lugar da fala
    # (no Jung, "**a música** escolheu" foi marcar o "se a música tinha influenciado")
    def tira_hl(pp):
        W = pp["words"]
        em = [(o["w0"], o["w1"]) for o in pp["overlays"] if o.get("type") == "emphasis"]
        em_txt = [" ".join(t for w in W[a:b + 1] for t in roteiros._toks(w["w"])) for a, b in em]
        for a, b in em:
            for i in range(a, b + 1):
                if W[i].get("hl") == "roteiro":
                    W[i].pop("hl")
        i = 0
        while i < len(W):
            if W[i].get("hl") == "roteiro":
                j = i
                while j + 1 < len(W) and W[j + 1].get("hl") == "roteiro":
                    j += 1
                run = " ".join(t for w in W[i:j + 1] for t in roteiros._toks(w["w"]))
                if any(f" {run} " in f" {t} " for t in em_txt):
                    for k in range(i, j + 1):
                        W[k].pop("hl")
                i = j + 1
            else:
                i += 1
    update(pid, tira_hl)
    rep.append(f"negrito do roteiro → destaque na legenda: {len(hl['achados'])}"
               + (f" (não achei: {hl['faltando']})" if hl["faltando"] else ""))
    n = add_typing(pid)
    if n:
        rep.append(f"som de teclas em {n} texto(s) datilografado(s)")
    n = _motions_divididas(pid)
    if n:
        rep.append(f"{n} motion(s) renderizado(s) na faixa de cima da tela dividida")
    n = ensure_mask_hq(pid)
    if n:
        rep.append(f"recorte em alta qualidade em {n} trecho(s) com número gigante atrás")
    return rep


MOTION_PENDENTE = "motion_pendente.mp4"


def _motions_divididas(pid):
    """Renderiza os motions que o plano pôs em tela dividida (`layout: meio`) como vídeo da faixa de cima (W × ht) e
    liga cada um ao seu 45/55. A janela vem da timeline JÁ com as regras de sequência (encosta no vizinho etc.): os
    itens sincronizados com a fala (`w`) ganham `t` a partir do início real; renderiza 1,5 s a mais (a janela pode
    crescer até o próximo ativo) e a troca é seca, como a de qualquer B-roll."""
    import subprocess
    from . import motion, render, timeline
    p = load(pid)
    alvo = [o for o in p.get("overlays", []) if o.get("type") == "media" and o.get("motion")]
    if not alvo:
        return 0
    pdir = PROJECTS / pid
    adir = pdir / "assets"
    comp = timeline.compute(p)
    byid = {o["id"]: o for o in comp["overlays"] if "a" in o}
    W, H = render.output_size(p["source"], comp["settings"].get("format", "original"))
    fps = min(60.0, p["source"].get("fps") or 30.0)
    words, pieces = p["words"], comp["segments"]
    jobs, owners = [], []
    for o in alvo:
        co = byid.get(o["id"])
        if not co:
            continue
        a, dur = co["a"], max(0.8, co["b"] - co["a"]) + 1.5
        ht = render.even(H * float(co.get("ht") or timeline.SPLIT["meio_h"]))
        prm = dict(o["motion"]["params"])
        if isinstance(prm.get("items"), list):
            prm["items"] = [{**it, "t": round(max(0.0, timeline.to_output(pieces, words[it["w"]]["start"]) - a
                                                  + float(it.get("off") or 0)), 3)}
                            if isinstance(it, dict) and it.get("w") is not None and 0 <= it["w"] < len(words) else it
                            for it in prm["items"]]
        prm["files"] = [(adir / f).as_uri() for f in prm.get("files", []) if (adir / f).exists()]
        prm.update(dur=round(dur, 2), vertical=False)
        jobs.append({"template": o["motion"]["template"], "params": prm, "width": W, "height": ht, "fps": fps,
                     "seconds": dur})
        owners.append(o)
    dirs = motion.ensure(jobs, pdir / "motion_cache")
    usados = set()
    for o, d in zip(owners, dirs):
        name = f"motion_{o['motion']['template']}_{Path(d).name[:10]}.mp4"
        out = adir / name
        if not out.exists():
            tmp = adir / f".{name}.part.mp4"
            subprocess.run([render.FFMPEG, "-v", "error", "-y", "-framerate", f"{fps:g}", "-i", str(Path(d) / "%05d.png"),
                            "-vf", "format=yuv420p", "-c:v", "libx264", "-crf", "15", "-movflags", "+faststart", str(tmp)],
                           check=True)
            tmp.rename(out)
        o["file"] = name
        o.pop("shot_end", None)
        usados.add(name)
    for f in adir.glob("motion_*.mp4"):                    # versões antigas (o plano mudou): saem da pasta
        if f.name not in usados and f.name.split("_")[1] in motion.TEMPLATES:
            f.unlink()

    def grava(pp):
        ids = {o["id"]: o for o in owners}
        pp["overlays"] = [ids.get(x.get("id"), x) for x in pp.get("overlays", [])]
    update(pid, grava)
    return len(owners)


def typing_times(params, dur):
    """Instantes (s, desde o começo do motion) de cada LETRA da máquina de escrever — a MESMA conta de maquina.html."""
    items = params.get("items") or []
    line_t = [float(i["t"]) for i in items if i.get("kind") == "line" and i.get("t") is not None]
    end_t = next((float(i["t"]) for i in items if i.get("kind") == "end" and i.get("t") is not None), None)
    lines = params.get("lines") or [{"text": params.get("text", ""), "style": "n"}]
    ls = []
    for k, l in enumerate(lines):
        t0 = line_t[k] if k < len(line_t) else (float(params.get("t0", 0.25)) if k == 0 else None)
        ls.append({"text": str(l.get("text", "")), "t": t0})
    out = []
    for k, l in enumerate(ls):
        if l["t"] is None:
            l["t"] = ls[k - 1]["t"] + len(ls[k - 1]["text"]) / 18
        nx = ls[k + 1]["t"] if k + 1 < len(ls) and ls[k + 1]["t"] is not None else (
            end_t if end_t is not None and k == len(ls) - 1 else dur - 0.3)
        span = max(0.4, (nx - l["t"]) * 0.85)
        cps = float(params["cps"]) if params.get("cps") and not params.get("lines") and end_t is None \
            else max(12.0, min(40.0, len(l["text"]) / span))
        out += [l["t"] + i / cps for i, ch in enumerate(l["text"]) if ch.strip()]
    return out


CLICHES_TEXT = ('Em um mundo [cada vez mais conectado], [é importante ressaltar] que a criatividade é fundamental. '
                '[Vamos mergulhar] nesse universo e [desbloquear todo o seu potencial], porque, [no cenário atual], a inovação é '
                '[a chave para o sucesso].')


def cliches_typing_times(params, dur):
    """Instantes de cada LETRA da resposta da IA no motion `cliches` — a MESMA conta de cliches.html (T0, TT)."""
    import re as _re
    plain = _re.sub(r"[\[\]]", "", str(params.get("text") or CLICHES_TEXT))
    ty = next((i.get("t") for i in params.get("items") or [] if isinstance(i, dict) and i.get("kind") == "type"), None)
    T0, TT = (0.25 if ty is None else float(ty)), min(1.6, dur * 0.32)
    L = len(plain)
    return [T0 + TT * (i + 0.5) / L for i, ch in enumerate(plain) if ch.strip()]


def ensure_mask_hq(pid):
    """Recorte de ALTA qualidade (Vision, só a pessoa) nos trechos com NÚMERO GIGANTE ou CENÁRIO (`calor` com
    `image`) atrás dele: o recorte comum
    pegava pedaços do fundo (parapeito, palmeiras) na altura dos ombros e eles ficavam por cima do número (V015 02/11:
    "não encaixou bem, ficaram espaços bugados"). Só os trechos ainda não feitos (`mask_hq` no projeto)."""
    from . import timeline, background, bignum
    p = load(pid)
    pdir = PROJECTS / pid
    if not (pdir / "mask_fg.mp4").exists():
        return 0
    c = timeline.compute(p)
    segs = c["segments"]
    want = []
    for o in c["overlays"]:
        big = o.get("type") == "behind" and o.get("big")
        cen = o.get("type") == "calor" and o.get("image")      # cenário atrás dele (fecho do V018): recorte limpo também
        if (big or cen) and "a" in o:
            a = o["a"] - 0.3
            if cen:
                b = (c.get("duration") or o["b"]) + 0.3 if (o.get("hold") or o["b"] >= (c.get("duration") or 0) - 0.1) else o["b"] + 0.3
            else:
                b = (o["b"] if o.get("cut_end") else max(o["a"] + bignum.SLIDE_S + bignum.OUT_S, o["b"])) + 0.3
            for sg in segs:
                o0, o1 = sg["out"], sg["out"] + sg["end"] - sg["start"]
                lo, hi = max(a, o0), min(b, o1)
                if hi > lo:
                    want.append([round(sg["start"] + lo - o0 - 0.2, 2), round(sg["start"] + hi - o0 + 0.2, 2)])
    def merge(rs):
        out = []
        for r in sorted(rs):
            if out and r[0] <= out[-1][1] + 0.3:
                out[-1][1] = max(out[-1][1], r[1])
            else:
                out.append(list(r))
        return out
    want = merge(want)
    done = p.get("mask_hq") or []
    todo = [r for r in want if not any(d[0] <= r[0] + 0.05 and r[1] - 0.05 <= d[1] for d in done)]
    if not todo:
        return 0
    background.patch_mask_hq(pdir, pdir / p["source"]["file"], todo)
    update(pid, lambda pp: pp.__setitem__("mask_hq", merge(done + todo)))
    return len(todo)


def dial_times(params, dur):
    """Instantes em que cada marco GRANDE da régua (a cada 1.000 anos) passa pelo centro no motion `tempo` — a MESMA
    conta de tempo.html (io, T1) — e o instante em que ela trava no alvo."""
    V = max(1.0, float(params.get("value") or 50000))
    T1 = min(dur - 0.6, max(1.2, float(params.get("run") or 1.7)))

    def inv(p):                                   # inversa da easeInOutCubic
        return (p / 4) ** (1 / 3) if p < 0.5 else 1 - ((2 - 2 * p) ** (1 / 3)) / 2
    step = 1000 if V >= 20000 else 250             # os riscos da régua: grandes a cada 1.000, pequenos a cada 250
    ts = [0.15 + T1 * inv(y / V) for y in range(step, int(V), step)]
    return ts, 0.15 + T1


def add_typing(pid):
    """Cada texto DATILOGRAFADO (motion maquina) ganha a sua trilha de teclas — um clique macio por letra, no instante em
    que ela cai na tela (Jung 22/10). Gera sfx/auto_digitar_<pid>_<id>.wav e um sfx alinhado ao começo do motion."""
    from . import timeline, sfx
    pp = load(pid)
    pp["overlays"] = [o for o in pp["overlays"] if not (o.get("type") == "sfx" and str(o.get("sfx", "")).startswith("auto_digitar_"))]
    update(pid, lambda p: p.__setitem__("overlays", pp["overlays"]))
    comp = timeline.compute(load(pid))
    TPL = ("maquina", "cliches", "tempo")
    mots = [o for o in comp["overlays"] if o.get("type") == "motion" and o.get("template") in TPL]
    # motion da TELA DIVIDIDA: a esta altura já é um media (placeholder) com o motion dentro
    W_ = load(pid)["words"]

    def _items_t(o):                              # (o compute só dá "t" aos itens de motion; aqui é um media)
        prm = dict(o["motion"].get("params") or {})
        prm["items"] = [{**it, "t": round(max(0.0, timeline.to_output(comp["segments"], W_[it["w"]]["start"]) - o["a"]
                                              + float(it.get("off") or 0)), 3)}
                        if isinstance(it, dict) and it.get("w") is not None and 0 <= it["w"] < len(W_) else it
                        for it in prm.get("items") or []]
        return prm
    mots += [{**o, "template": o["motion"]["template"], "params": _items_t(o), "layout": "meio"}
             for o in comp["overlays"] if o.get("type") == "media" and isinstance(o.get("motion"), dict)
             and o["motion"].get("template") in TPL]
    adds = []
    for o in mots:
        if o["template"] == "tempo":              # V011 02/11: o mostrador do tempo girando (no lugar do "rebobinar")
            dur = (max(0.8, o["b"] - o["a"]) + 1.5) if o.get("layout") == "meio" else (o["b"] - o["a"])
            ts, stop = dial_times(o.get("params") or {}, dur)
            name = sfx.make_dial(ts, stop, f"auto_digitar_{pid}_{o['id']}")
            adds.append({"id": uuid.uuid4().hex[:8], "type": "sfx", "sfx": name, "w0": o["w0"], "w1": o["w0"], "offset": 0.0,
                         "volume": 0.85, "auto": True, "reason": "mostrador do tempo girando (um tique por marco da régua)",
                         "_motion_a": o["a"]})
            continue
        if o["template"] == "cliches":            # V011 02/11: "barulhinho enquanto digita" a resposta genérica da IA
            dur = (max(0.8, o["b"] - o["a"]) + 1.5) if o.get("layout") == "meio" else (o["b"] - o["a"])
            times = cliches_typing_times(o.get("params") or {}, dur)
        else:
            times = typing_times(o.get("params") or {}, o["b"] - o["a"])
        if not times:
            continue
        name = sfx.make_typing(times, f"auto_digitar_{pid}_{o['id']}")
        adds.append({"id": uuid.uuid4().hex[:8], "type": "sfx", "sfx": name, "w0": o["w0"], "w1": o["w0"], "offset": 0.0,
                     "volume": 0.85, "auto": True, "reason": "teclas da máquina de escrever (uma por letra)", "_motion_a": o["a"]})
    # FRASE DE DESTAQUE com `teclas: true` (V021 16/11: "essa legenda em específico soltasse os sons ao escrever"): as
    # palavras se revelam uma a uma (render.emphasis_events) e cada letra ganha o clique macio, no ritmo da palavra
    for o in comp["overlays"]:
        if o.get("type") != "emphasis" or not o.get("teclas") or not (o.get("layout") or {}).get("lines"):
            continue
        toks = [t for ln in o["layout"]["lines"] for t in ln["words"]]
        ts = [max(o["a"], float(t.get("a", o["a"]))) for t in toks]
        times = []
        for k, t in enumerate(toks):
            letras = [ch for ch in str(t.get("w", "")) if ch.isalnum()]
            if not letras:
                continue
            nxt = ts[k + 1] if k + 1 < len(toks) else o["b"]
            passo = min(0.075, max(0.06, min(0.55, (nxt - ts[k]) * 0.8)) / len(letras))
            times += [round(ts[k] - o["a"] + i * passo, 3) for i in range(len(letras))]
        if times:
            name = sfx.make_typing(times, f"auto_digitar_{pid}_{o['id']}")
            adds.append({"id": uuid.uuid4().hex[:8], "type": "sfx", "sfx": name, "w0": o["w0"], "w1": o["w0"], "offset": 0.0,
                         "volume": 0.85, "auto": True, "reason": "teclas da frase de destaque (uma por letra, como se escrevesse)",
                         "_motion_a": o["a"]})
    # as trilhas antigas deste projeto (cada aplicação gera nomes novos) saem da pasta
    keep = {a["sfx"] for a in adds}
    for fp in sfx.SFX_DIR.glob(f"auto_digitar_{pid}_*.wav"):
        if fp.stem not in keep:
            fp.unlink(missing_ok=True)
    if not adds:
        return 0

    def put(p):
        for a in adds:
            p["overlays"].append({k: v for k, v in a.items() if k != "_motion_a"})
    update(pid, put)
    # alinha o começo da trilha exatamente com o começo do motion (os motions podem encostar num corte)
    comp = timeline.compute(load(pid))
    got = {o["sfx"]: o["a"] for o in comp["overlays"] if o.get("type") == "sfx"}

    def fix(p):
        for o in p["overlays"]:
            for a in adds:
                if o.get("sfx") == a["sfx"] and o["sfx"] in got:
                    o["offset"] = round(a["_motion_a"] - got[o["sfx"]], 3)
    update(pid, fix)
    return len(adds)


def lacunas(pid, max_s=6.0):
    """REGRA DELE: nunca mais de 5–7 s só ele falando sem nada visual (dopamina). Lista os trechos (tempo do vídeo
    final) sem B-roll/motion/tvzinha/tela verde/destaque por mais de `max_s`, com o que está sendo dito."""
    from . import timeline
    p = load(pid)
    c = timeline.compute(p)
    sp = float(p["settings"].get("speed", 1) or 1)
    vis = sorted((o["a"], o["b"]) for o in c["overlays"]
                 if o.get("type") in ("media", "motion", "greenscreen", "emphasis") and "a" in o)
    out, t = [], 0.0
    for a, b in vis + [(c["duration"], c["duration"])]:
        if a - t > max_s:
            ws = [c2 for c2 in c["captions"] if t <= c2["a"] < a]
            texto = " ".join(w["w"] for c2 in ws for w in c2["words"])
            out.append({"de": round(t / sp, 1), "ate": round(a / sp, 1), "s": round((a - t) / sp, 1), "fala": texto})
        t = max(t, b)
    return out


def montar(code, stand_in=None, voz="rapida"):
    mp4 = ensaio(code, stand_in, voz)
    r = next(x for x in roteiros.load() if x["code"] == code)
    pid = criar_projeto(mp4, f"{code} · ensaio · {r['title']}")
    corrigir_pelo_roteiro(pid, code)
    rep = aplicar(pid, code) if (EDICAO / f"{code}.json").exists() else ["(ainda sem roteiros/edicao/%s.json)" % code]
    # o vídeo já está montado antes da gravação: o card vai para a coluna "Pré-editado" (nunca volta de etapa)
    if roteiros.STATUS.index(r["status"]) < roteiros.STATUS.index("preeditado"):
        roteiros.edit(code, {"status": "preeditado"})
    return pid, rep
