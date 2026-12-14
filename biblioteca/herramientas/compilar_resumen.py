"""Compila los resúmenes exprés (`resumen.tex`) de los temas.

Uso:
  python compilar_resumen.py <tema>          compila uno (seguro en paralelo) e informa de páginas y tope
  python compilar_resumen.py --todo [--hilos N]  compila todos los que existan, los copia a biblioteca/pdf/resumenes/
                                                 y escribe biblioteca/pdf/resumenes/indice.json
El tope de páginas es 2 si el PDF completo tiene <30 págs; si no clamp(round(páginas / 40), 3, 8).
"""
import argparse
import json
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256

import construir_temario as ct

SALIDA = ct.PDF / "resumenes"


def tope_de(tema_id: str) -> int:
    temas = ct.leer_json(ct.PDF / "indice.json")["temas"]
    ficha = next((v for v in temas.values() if v["id"] == tema_id), None)
    paginas = ficha["paginas"] if ficha else 0
    return 2 if paginas < 30 else max(3, min(8, round(paginas / 40)))


def compilar_uno(tema_id: str) -> dict:
    dirs = [d for d in ct.TEX.glob(f"*/{tema_id}") if (d / "resumen.tex").exists()]
    if not dirs:
        return {"id": tema_id, "estado": "sin_resumen"}
    dirt = dirs[0]
    ok, log = ct.compilar(dirt, "resumen")
    if not ok:
        return {"id": tema_id, "estado": "error", "log": log}
    lg = (dirt / "resumen.log").read_text(encoding="utf-8", errors="replace")
    graves = [float(m) for m in re.findall(r"Overfull \\hbox \((\d+\.?\d*)pt too wide\)", lg) if float(m) > 20]
    glifos = sorted(set(re.findall(r"Missing character: There is no (.) in font", lg)))
    paginas = ct.datos_pdf(dirt / "resumen.pdf").get("paginas")
    tope = tope_de(tema_id)
    return {"id": tema_id, "estado": "ok", "paginas": paginas, "tope": tope, "graves": len(graves),
            "excede": paginas > tope, "glifos": glifos, "dir": str(dirt)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("tema", nargs="?")
    ap.add_argument("--todo", action="store_true")
    ap.add_argument("--hilos", type=int, default=4)
    a = ap.parse_args()
    if not a.todo:
        if not a.tema:
            ap.error("indica un tema o --todo")
        r = compilar_uno(a.tema)
        if r["estado"] == "ok":
            marca = "OK" if not r["excede"] and r["graves"] == 0 and not r["glifos"] else "REVISAR"
            print(f"{marca} {a.tema}: {r['paginas']} páginas (tope {r['tope']}); desbordamientos horizontales >20pt: {r['graves']}"
                  + (f"; GLIFOS SIN FUENTE (escribe las flechas y símbolos con $...$ como en tema.tex, no el carácter Unicode): {' '.join(r['glifos'])}" if r["glifos"] else ""))
        else:
            print(f"ERROR {a.tema}: {r.get('log') or r['estado']}")
            raise SystemExit(1)
        return
    ids = sorted({d.name for d in ct.TEX.glob("*/*") if (d / "resumen.tex").exists()})
    SALIDA.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(a.hilos) as pool:
        resultados = list(pool.map(compilar_uno, ids))
    indice, fallos = {}, []
    for r in resultados:
        if r["estado"] != "ok":
            fallos.append((r["id"], r.get("log", r["estado"])))
            continue
        origen = ct.Path(r["dir"]) / "resumen.pdf"
        destino = SALIDA / f"{r['id']}.pdf"
        shutil.copyfile(origen, destino)
        indice[r["id"]] = {"pdf": f"pdf/resumenes/{r['id']}.pdf", "pages": r["paginas"], "tope": r["tope"],
                           "version": sha256(destino.read_bytes()).hexdigest()[:20]}
        marca = "ok  " if not r["excede"] and r["graves"] == 0 else "AVISO"
        print(f"{marca} {r['id']}: {r['paginas']} págs (tope {r['tope']}), graves {r['graves']}")
    (SALIDA / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    print(f"{len(indice)} resúmenes, {sum(v['pages'] for v in indice.values())} páginas; fallos: {[f[0] for f in fallos]}")
    for tid, log in fallos:
        print(f"-- {tid}\n{log}")


if __name__ == "__main__":
    main()
