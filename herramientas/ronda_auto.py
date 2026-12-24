"""Ronda automática multi-proveedor: Opus/Sonnet (Claude) y GPT-6.3 (Codex).

Usa cada proveedor mientras tenga cuota; si ambos están agotados termina sin
tocar nada. Cada ronda que cambia código pasa las mismas puertas y solo
entonces hace commit/push a main y despliega en gh-pages.

Uso: python -B -X utf8 herramientas/ronda_auto.py [--max-rondas N] [--estado]
"""
import argparse
import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ronda_claude_auto as claude_auto

ROOT = claude_auto.ROOT
INFORMES = claude_auto.INFORMES
CODEX = shutil.which("codex.cmd") or shutil.which("codex") or r"C:\Users\David\AppData\Roaming\npm\codex.cmd"


def gpt_available():
    if not Path(CODEX).is_file() and not shutil.which("codex"):
        return False, "no se encontró codex"
    with tempfile.TemporaryDirectory(prefix="codex-probe-") as tmp:
        out = Path(tmp) / "probe.txt"
        try:
            r = subprocess.run([CODEX, "exec", "--ephemeral", "--skip-git-repo-check", "-C", str(ROOT),
                                "--sandbox", "read-only", "-o", str(out),
                                "Responde solo con: GPT-DISPONIBLE"], cwd=str(ROOT), capture_output=True,
                               text=True, encoding="utf-8", errors="replace", timeout=120)
        except subprocess.TimeoutExpired:
            return False, "timeout en la comprobación"
        texto = out.read_text(encoding="utf-8", errors="replace").strip() if out.is_file() else ""
        if r.returncode == 0 and "GPT-DISPONIBLE" in texto:
            return True, texto[:80]
        detalle = ((r.stderr or "") + (r.stdout or "")).strip().splitlines()
        return False, (detalle[-1] if detalle else f"código {r.returncode}")[:180]


def codex_exec(prompt, out_path, timeout, read_only):
    cmd = [CODEX, "exec", "--ephemeral", "--skip-git-repo-check", "-C", str(ROOT), "-o", str(out_path)]
    cmd += ["--sandbox", "read-only"] if read_only else ["--dangerously-bypass-approvals-and-sandbox"]
    cmd.append(prompt)
    return subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=timeout)


def commit_deploy(mensaje):
    if claude_auto.git("status", "--porcelain").stdout.strip() == "":
        claude_auto.log("sin cambios que commitear")
        return False, "sin cambios"
    r = claude_auto.git("add", "-A")
    if r.returncode != 0:
        return False, "git add falló"
    r = claude_auto.git("commit", "-m", mensaje, timeout=180)
    if r.returncode != 0:
        return False, "git commit falló"
    for _ in range(5):
        if claude_auto.git("push", "origin", "main", timeout=300).returncode == 0:
            break
        time.sleep(8)
    else:
        return False, "no se pudo empujar main"
    deploy = claude_auto.run([sys.executable, "-B", "-X", "utf8", "herramientas/desplegar_gh_pages.py",
                              "--mensaje", mensaje], timeout=1200)
    if deploy.returncode != 0:
        return False, "despliegue gh-pages falló"
    return True, "ok"


def ronda_gpt():
    INFORMES.mkdir(parents=True, exist_ok=True)
    disponible, detalle = gpt_available()
    if not disponible:
        claude_auto.log(f"sin cuota/disponibilidad de GPT: {detalle}")
        return 0
    claude_auto.log("GPT disponible; comprobando estado de git")
    ok, detalle = claude_auto.comprobar_git()
    if not ok:
        claude_auto.log(f"ronda GPT omitida: {detalle}")
        return 0
    sello = dt.datetime.now().strftime("%Y-%m-%d-%H%M")
    fecha = dt.datetime.now().strftime("%d-%m-%Y %H:%M")
    audit_path = INFORMES / f"gpt-auditoria-auto-{sello}.md"
    act_path = INFORMES / f"gpt-actuacion-auto-{sello}.md"
    resumen_path = INFORMES / f"ronda-gpt-auto-{sello}.md"
    logs = []

    prompt_audit = (
        f"Eres GPT auditor de Testario (E:\\Proyectos\\Opofuente) el {fecha}. Lee el estado actual del "
        "repositorio (app/, herramientas/, informes/publicacion/ y últimos informes) y busca mejoras reales "
        "para usuarios: bugs de UX/lector, accesibilidad, rendimiento, offline/PWA, datos, seguridad y "
        "regresiones. No repitas lo ya resuelto. Devuelve en español ≤900 palabras: 1) diagnóstico breve; "
        "2) top 4 hallazgos P0/P1/P2 con archivo/línea, problema, propuesta, esfuerzo y ganancia; "
        "3) criterios de aceptación y pruebas del top 3. No modifiques archivos."
    )
    claude_auto.log("GPT: auditoría")
    try:
        r = codex_exec(prompt_audit, audit_path, 600, read_only=True)
        logs.append(("gpt-audit", r.returncode))
        if not audit_path.is_file() or len(audit_path.read_text(encoding="utf-8", errors="replace").strip()) < 80:
            claude_auto.log("GPT no produjo auditoría válida; se aborta")
            return 1
    except subprocess.TimeoutExpired:
        claude_auto.log("GPT auditor agotó el tiempo; se aborta")
        return 1

    prompt_act = (
        f"Eres GPT actuador. Implementa en E:\\Proyectos\\Opofuente el top 3 de la auditoría en "
        f"{audit_path.relative_to(ROOT).as_posix()} (léela y lee el código actual). No hagas commit, push ni "
        "despliegue; no modifiques publicacion/, app/estudio-datos/, biblioteca/ ni datos de contenido. "
        "Trabaja en app/, herramientas/ y pruebas con cambios pequeños y seguros; mantén el estilo, sin "
        "dependencias nuevas ni rehacer la UI. Sube SHELL_CACHE si cambias el armazón y actualiza pruebas. "
        "Ejecuta node --test herramientas/test_estudio_*.mjs y pytest -q herramientas; corrige fallos. "
        "Devuelve resumen ≤400 palabras: archivos, decisiones y pruebas."
    )
    claude_auto.log("GPT: implementación")
    try:
        r = codex_exec(prompt_act, act_path, 1500, read_only=False)
        logs.append(("gpt-act", r.returncode))
    except subprocess.TimeoutExpired:
        claude_auto.log("GPT actuador agotó el tiempo; se revisan cambios locales")
    if not claude_auto.git("status", "--porcelain").stdout.strip():
        claude_auto.log("GPT no dejó cambios; fin de la ronda")
        resumen_path.write_text(f"# Ronda GPT {fecha}\n\nSin cambios de código.\n", encoding="utf-8")
        return 0
    ok, detalle = claude_auto.pruebas()
    if not ok:
        claude_auto.log("pruebas fallaron tras GPT; cambios sin commitear")
        resumen_path.write_text(f"# Ronda GPT {fecha}\n\nPruebas fallidas.\n\n```\n{detalle}\n```\n", encoding="utf-8")
        return 1
    ok, detalle = claude_auto.construir_y_verificar()
    if not ok:
        claude_auto.log("build/verificación falló tras GPT; cambios sin commitear")
        resumen_path.write_text(f"# Ronda GPT {fecha}\n\nBuild/verificación fallida.\n\n```\n{detalle}\n```\n", encoding="utf-8")
        return 1
    mensaje = f"Ronda automática GPT {sello}: mejoras y pruebas"
    ok, detalle = commit_deploy(mensaje)
    resumen_path.write_text(
        f"# Ronda automática GPT {fecha}\n\n"
        f"- Auditoría: `{audit_path.relative_to(ROOT).as_posix()}`\n"
        f"- Actuación: `{act_path.relative_to(ROOT).as_posix()}`\n"
        f"- Logs: {logs}\n"
        f"- Pruebas OK: node, pytest y puertas de publicación.\n"
        f"- Commit: `{claude_auto.git('rev-parse', '--short', 'HEAD').stdout.strip()}`\n"
        f"- Despliegue: {'OK' if ok else 'FALLÓ: ' + detalle}\n", encoding="utf-8")
    claude_auto.log("ronda GPT terminada; resumen en " + resumen_path.name)
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--max-rondas", type=int, default=2, help="Máximo de rondas con éxito en esta ejecución")
    ap.add_argument("--estado", action="store_true", help="Solo comprueba cuota de Claude y GPT")
    args = ap.parse_args()
    if args.estado:
        c, cd = claude_auto.claude_available()
        g, gd = gpt_available()
        print(json.dumps({"claude": {"disponible": c, "detalle": cd},
                          "gpt": {"disponible": g, "detalle": gd}}, ensure_ascii=False))
        return 0
    hechas = 0
    claude_ok = gpt_ok = True
    while hechas < args.max_rondas:
        avanzado = False
        if claude_ok:
            before = claude_auto.git("rev-parse", "HEAD").stdout.strip()
            disponible, _ = claude_auto.claude_available()
            if not disponible:
                claude_ok = False
            else:
                claude_auto.ronda()
                if claude_auto.git("rev-parse", "HEAD").stdout.strip() != before:
                    hechas += 1
                    avanzado = True
                    continue
                claude_ok = False
        if gpt_ok:
            before = claude_auto.git("rev-parse", "HEAD").stdout.strip()
            disponible, _ = gpt_available()
            if not disponible:
                gpt_ok = False
            else:
                ronda_gpt()
                if claude_auto.git("rev-parse", "HEAD").stdout.strip() != before:
                    hechas += 1
                    avanzado = True
                    continue
                gpt_ok = False
        if not avanzado:
            break
    c, _ = claude_auto.claude_available()
    g, _ = gpt_available()
    claude_auto.log(f"fin ronda_auto: {hechas} ronda(s); Claude={'sí' if c else 'no'}, GPT={'sí' if g else 'no'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
