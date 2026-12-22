"""Despliega publicacion/web en la rama gh-pages en lotes pequeños y reintentos.

Uso: python -B -X utf8 herramientas/desplegar_gh_pages.py [--mensaje TEXTO]
No toca main ni los datos originales. Pensado para publicaciones grandes de PDFs
(rama gh-pages con commits por lotes de ~11 MB) y para rondas automáticas.
"""
import argparse
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "publicacion" / "web"
BASE = "origin/gh-pages"
MAX = 11 * 1024 * 1024


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--mensaje", default="App: publicación automática")
    args = ap.parse_args()
    wt = Path(os.environ.get("TEMP", ROOT)) / "opencode" / "ghpages-deploy"

    def run(cmd, cwd=wt, check=True):
        r = subprocess.run(cmd, cwd=str(cwd), text=True, encoding="utf-8", errors="replace",
                           capture_output=True)
        if check and r.returncode != 0:
            raise RuntimeError(f"{cmd}: {(r.stdout or '')[-1200:]}\n{(r.stderr or '')[-1200:]}")
        return r

    if wt.exists():
        run(["git", "worktree", "remove", "--force", str(wt)], cwd=ROOT, check=False)
    run(["git", "worktree", "prune"], cwd=ROOT, check=False)
    run(["git", "fetch", "origin", "gh-pages"], cwd=ROOT)
    run(["git", "worktree", "add", "--detach", str(wt), BASE], cwd=ROOT)
    robocopy = subprocess.run(["robocopy", str(WEB), str(wt), "/MIR", "/NFL", "/NDL", "/NJH", "/NJS",
                               "/NP", "/XF", ".git", "/XD", ".git"], capture_output=True)
    if robocopy.returncode >= 8:
        raise RuntimeError("robocopy falló:\n" + (robocopy.stdout or b"").decode("utf-8", "replace")[-1200:])

    changes = []
    for line in run(["git", "status", "--porcelain"]).stdout.splitlines():
        if not line.strip():
            continue
        code, path = line[:2], line[3:].strip().strip('"')
        if " -> " in path:
            path = path.split(" -> ", 1)[1]
        changes.append((code, path))

    def size_of(p):
        try:
            return (wt / p).stat().st_size
        except OSError:
            return 0

    pdfs = [(s, p) for s, p in changes if p.startswith("pdf/")]
    datos = [(s, p) for s, p in changes if p.startswith("estudio-datos/")]
    otros = [(s, p) for s, p in changes if not p.startswith("pdf/") and not p.startswith("estudio-datos/")]
    final_data_names = {"estudio-datos/indice.json", "estudio-datos/creditos.json"}

    def es_final_data(s, p):
        return p in final_data_names or "D" in s or p.startswith("estudio-datos/descargas-")

    final_data = [(s, p) for s, p in datos if es_final_data(s, p)]
    data_add = [(s, p) for s, p in datos if not es_final_data(s, p)]

    def batches(items):
        items = sorted(items, key=lambda sp: -size_of(sp[1]))
        out = []
        for s, p in items:
            sz = size_of(p)
            for b in out:
                if b[0] + sz <= MAX:
                    b[0] += sz
                    b[1].append((s, p))
                    break
            else:
                out.append([sz, [(s, p)]])
        return [b[1] for b in out]

    def commit_push(items, msg):
        for s, p in items:
            run(["git", "add", "-A", "--", p])
        if not run(["git", "diff", "--cached", "--name-only"]).stdout.strip():
            return
        run(["git", "commit", "-m", msg])
        for intento in range(1, 8):
            r = run(["git", "-c", "http.postBuffer=524288000", "-c", "http.version=HTTP/1.1",
                     "push", "origin", "HEAD:gh-pages"], check=False)
            if r.returncode == 0:
                print("push ok:", msg, flush=True)
                return
            time.sleep(7)
        raise RuntimeError(f"No se pudo empujar: {msg}")

    n = 0
    for b in batches(pdfs):
        n += 1
        commit_push(b, f"{args.mensaje} · PDFs ({n})")
    n = 0
    for b in batches(data_add):
        n += 1
        commit_push(b, f"{args.mensaje} · datos ({n})")
    commit_push(final_data + otros, args.mensaje)
    rest = run(["git", "status", "--porcelain"]).stdout.strip()
    if rest:
        commit_push([(l[:2], l[3:].strip()) for l in rest.splitlines() if l.strip()], args.mensaje + " · restos")
    run(["git", "worktree", "remove", "--force", str(wt)], cwd=ROOT, check=False)
    run(["git", "worktree", "prune"], cwd=ROOT, check=False)
    print("gh-pages actualizado", flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"ERROR: {error}", file=sys.stderr)
        raise SystemExit(1)
