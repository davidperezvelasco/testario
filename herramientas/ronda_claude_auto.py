"""Ronda automática de mejora: Opus 5.6 audita y Sonnet 5.6 implementa.

- Si Claude no tiene cuota/disponibilidad, termina sin tocar nada (código 0).
- Solo actúa con el árbol git limpio y en main.
- Si las pruebas pasan: minifica/verifica la web, comprueba la publicación,
  reconstruye el ZIP privado, lo prueba en Edge sin red, hace commit/push a
  main y despliega en gh-pages. Si algo falla, deja los cambios locales.
- No reconstruye el APK (se regenera aparte cuando cambia el shell); el resumen
  avisa de los que se quedan atrás. Los informes van a informes/publicacion/.
"""
import argparse
import datetime as dt
import glob
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from zipfile import BadZipFile, ZipFile

ROOT = Path(__file__).resolve().parents[1]
CLAUDE = r"C:\Users\David\AppData\Roaming\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe"
INFORMES = ROOT / "informes" / "publicacion"
LOG = INFORMES / "ronda-auto.log"


def log(msg):
    INFORMES.mkdir(parents=True, exist_ok=True)
    line = f"[{dt.datetime.now().isoformat(timespec='seconds')}] {msg}"
    print(line, flush=True)
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def run(cmd, cwd=ROOT, timeout=300, input_text=None):
    return subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=timeout, input=input_text)


def git(*args, timeout=120):
    return run(["git", *args], timeout=timeout)


def claude_available():
    if not Path(CLAUDE).is_file():
        return False, "no se encontró claude.exe"
    try:
        r = run([CLAUDE, "-p", "--model", "claude-opus-5-6", "--effort", "low", "--max-turns", "1",
                 "--no-session-persistence", "Responde solo con: DISPONIBLE"], timeout=120)
    except subprocess.TimeoutExpired:
        return False, "timeout en la comprobación"
    text = (r.stdout or "").strip()
    if r.returncode == 0 and "DISPONIBLE" in text:
        return True, text[:80]
    err = ((r.stderr or "") + (r.stdout or "")).strip().splitlines()
    return False, (err[-1] if err else f"código {r.returncode}")[:180]


def run_claude(model, effort, turns, prompt, timeout):
    return run([CLAUDE, "-p", "--model", model, "--effort", effort, "--dangerously-skip-permissions",
                "--max-turns", str(turns), "--no-session-persistence", prompt], timeout=timeout)


def comprobar_git():
    if git("status", "--porcelain").stdout.strip():
        return False, "árbol de trabajo sucio (hay cambios pendientes de revisar)"
    if git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip() != "main":
        return False, "la rama actual no es main"
    pull = git("pull", "--ff-only", "origin", "main", timeout=120)
    if pull.returncode != 0:
        return False, "no se pudo actualizar main: " + ((pull.stderr or pull.stdout) or "").strip()[-200:]
    return True, "ok"


def pruebas():
    node_files = sorted(glob.glob(str(ROOT / "herramientas" / "test_estudio_*.mjs")))
    for etiqueta, cmd, timeout in (
        ("node", ["node", "--test", *node_files], 300),
        ("pytest", [sys.executable, "-B", "-X", "utf8", "-m", "pytest", "-q", "herramientas"], 600),
    ):
        log(f"ejecutando {etiqueta}")
        r = run(cmd, timeout=timeout)
        if r.returncode != 0:
            log(f"{etiqueta} FALLA")
            return False, etiqueta + ":\n" + ((r.stdout or "") + (r.stderr or ""))[-2500:]
    return True, "ok"


# En orden: la prueba de Edge lee el ZIP que deja empaquetar_estudio.
PUERTAS = (
    ("empaquetar_web", (), 600),
    ("verificar_web", (), 600),
    ("auditar_explicaciones_estudio", (), 600),
    ("probar_publicacion", (), 600),
    ("empaquetar_estudio", ("--con-pdf",), 900),
    ("probar_descargas_tablet", (), 1200),
)


def construir_y_verificar():
    for etiqueta, args, timeout in PUERTAS:
        log(f"ejecutando {etiqueta}")
        try:
            r = run([sys.executable, "-B", "-X", "utf8", f"herramientas/{etiqueta}.py", *args], timeout=timeout)
        except subprocess.TimeoutExpired:
            log(f"{etiqueta} FALLA")
            return False, f"{etiqueta}: agotó {timeout} s"
        if r.returncode != 0:
            log(f"{etiqueta} FALLA")
            return False, etiqueta + ":\n" + ((r.stdout or "") + (r.stderr or ""))[-2500:]
    return True, "ok"


APKS = ("testario-publico.apk", "opofuente-tablet.apk")


def version_armazon(datos):
    hallado = re.search(rb"opofuente-estudio-shell-(v\d+)", datos)
    return hallado.group(1).decode() if hallado else None


def estado_apks(root=ROOT):
    """Línea del resumen: APK cuyo armazón (SHELL_CACHE) no es el de app/."""
    web = version_armazon((root / "app" / "estudio-sw.mjs").read_bytes())
    atrasadas = []
    for nombre in APKS:
        ruta = root / "publicacion" / nombre
        if not ruta.is_file():
            atrasadas.append(f"{nombre} no existe")
            continue
        try:
            with ZipFile(ruta) as apk:
                version = version_armazon(apk.read("assets/web/estudio-sw.mjs"))
        except (OSError, KeyError, BadZipFile):
            version = None
        if version != web:
            atrasadas.append(f"{nombre} lleva {version or 'una versión ilegible'}")
    if not atrasadas:
        return f"- APK al día ({web})."
    return f"- AVISO, APK desfasadas: app/ va por {web}; {'; '.join(atrasadas)}."


def ronda():
    INFORMES.mkdir(parents=True, exist_ok=True)
    disponible, detalle = claude_available()
    if not disponible:
        log(f"sin cuota/disponibilidad de Claude: {detalle}")
        return 0
    log("Claude disponible; comprobando estado de git")
    ok, detalle = comprobar_git()
    if not ok:
        log(f"ronda omitida: {detalle}")
        return 0

    sello = dt.datetime.now().strftime("%Y-%m-%d-%H%M")
    fecha = dt.datetime.now().strftime("%d-%m-%Y %H:%M")
    audit_path = INFORMES / f"opus-auditoria-auto-{sello}.md"
    act_path = INFORMES / f"sonnet-actuacion-auto-{sello}.md"
    resumen_path = INFORMES / f"ronda-auto-{sello}.md"
    logs = []

    prompt_opus = (
        f"Eres Opus 5.6, AUDITOR de Testario (E:\\Proyectos\\Opofuente) el {fecha}. "
        "Lee el estado actual del repositorio (app/, herramientas/, informes/publicacion/ y los últimos "
        "informes de auditoría) y busca mejoras reales para usuarios: bugs de UX/lector, accesibilidad, "
        "rendimiento, offline/PWA, datos, seguridad y regresiones. No repitas lo ya resuelto. "
        "Devuelve en español como máximo 900 palabras: 1) diagnóstico breve; 2) top 4 hallazgos P0/P1/P2 "
        "con archivo/línea, problema, propuesta, esfuerzo y ganancia; 3) para cada uno del top 3, criterios "
        "de aceptación y pruebas concretas. No modifiques archivos."
    )
    log("Opus: auditoría")
    try:
        r = run_claude("claude-opus-5-6", "medium", 12, prompt_opus, 600)
        audit_path.write_text(r.stdout or r.stderr or "", encoding="utf-8")
        logs.append(("opus", r.returncode, len(r.stdout or "")))
        if r.returncode != 0 or len((r.stdout or "").strip()) < 80:
            log("Opus no produjo auditoría válida; se aborta la ronda")
            resumen_path.write_text(f"# Ronda automática {fecha}\n\nOpus falló: {r.returncode}\n", encoding="utf-8")
            return 1
    except subprocess.TimeoutExpired:
        log("Opus agotó el tiempo; se aborta")
        return 1

    prompt_sonnet = (
        f"Eres Sonnet, ACTUADOR. Implementa en E:\\Proyectos\\Opofuente las mejoras del top 3 de la auditoría "
        f"de Opus en {audit_path.relative_to(ROOT).as_posix()} (léela primero, junto con el código actual). "
        "No hagas commit, push ni despliegue; no modifiques publicacion/, app/estudio-datos/, biblioteca/ "
        "ni datos de contenido. Trabaja en app/, herramientas/ y sus pruebas, con cambios pequeños y seguros. "
        "Mantén el estilo, sin dependencias nuevas ni rehacer la UI. Sube SHELL_CACHE si cambias el armazón "
        "y actualiza los tests. Ejecuta node --test herramientas/test_estudio_*.mjs y pytest de lo tocado; "
        "corrige lo que falle. Devuelve un resumen de ≤400 palabras: archivos, decisiones y pruebas."
    )
    log("Sonnet: implementación")
    try:
        r = run_claude("sonnet", "high", 45, prompt_sonnet, 1500)
        act_path.write_text(r.stdout or r.stderr or "", encoding="utf-8")
        logs.append(("sonnet", r.returncode, len(r.stdout or "")))
    except subprocess.TimeoutExpired:
        log("Sonnet agotó el tiempo; se revisan los cambios locales")
    if not git("status", "--porcelain").stdout.strip():
        log("Sonnet no dejó cambios; fin de la ronda")
        resumen_path.write_text(f"# Ronda automática {fecha}\n\nSin cambios de código.\n{estado_apks()}\n",
                                encoding="utf-8")
        return 0

    log("pruebas tras Sonnet")
    ok, detalle = pruebas()
    if not ok:
        log("pruebas fallaron; cambios quedan en el árbol para revisión")
        resumen_path.write_text(f"# Ronda automática {fecha}\n\nPruebas fallidas; cambios sin commitear.\n\n```\n{detalle}\n```\n",
                                encoding="utf-8")
        return 1
    ok, detalle = construir_y_verificar()
    if not ok:
        log("build/verificación falló; cambios sin commitear")
        resumen_path.write_text(f"# Ronda automática {fecha}\n\nBuild/verificación fallida.\n\n```\n{detalle}\n```\n",
                                encoding="utf-8")
        return 1

    mensaje = f"Ronda automática Opus/Sonnet {sello}: mejoras y pruebas"
    log("commit y push a main")
    r = git("add", "-A")
    if r.returncode != 0:
        log("git add falló: " + (r.stderr or "")[-300:])
        return 1
    r = git("commit", "-m", mensaje, timeout=180)
    if r.returncode != 0:
        log("git commit falló: " + ((r.stderr or r.stdout) or "")[-300:])
        return 1
    empuje = 0
    for intento in range(1, 6):
        empuje = git("push", "origin", "main", timeout=300).returncode
        if empuje == 0:
            break
        time.sleep(8)
    if empuje != 0:
        log("no se pudo empujar main; commit local conservado")
        return 1

    log("desplegando gh-pages")
    deploy = run([sys.executable, "-B", "-X", "utf8", "herramientas/desplegar_gh_pages.py",
                  "--mensaje", mensaje], timeout=1200)
    deploy_ok = deploy.returncode == 0
    if not deploy_ok:
        log("despliegue gh-pages falló: " + ((deploy.stderr or deploy.stdout) or "")[-300:])
    resumen_path.write_text(
        f"# Ronda automática Opus/Sonnet {fecha}\n\n"
        f"- Auditoría: `{audit_path.relative_to(ROOT).as_posix()}`\n"
        f"- Actuación: `{act_path.relative_to(ROOT).as_posix()}`\n"
        f"- Logs de modelos: {logs}\n"
        f"- Pruebas OK: node, pytest, {', '.join(etiqueta for etiqueta, _, _ in PUERTAS)}.\n"
        f"- Commit en main: `{git('rev-parse', '--short', 'HEAD').stdout.strip()}`\n"
        f"- Despliegue gh-pages: {'OK' if deploy_ok else 'FALLÓ'}\n"
        "- ZIP privado reconstruido; las APK no se regeneran aquí.\n"
        f"{estado_apks()}\n",
        encoding="utf-8")
    log("ronda terminada; resumen en " + resumen_path.name)
    return 0 if deploy_ok else 1


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--estado", action="store_true", help="Solo comprueba cuota/disponibilidad de Claude")
    args = ap.parse_args()
    if args.estado:
        disponible, detalle = claude_available()
        print(json.dumps({"disponible": disponible, "detalle": detalle}, ensure_ascii=False))
        return 0
    return ronda()


if __name__ == "__main__":
    raise SystemExit(main())
