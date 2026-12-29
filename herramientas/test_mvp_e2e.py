#!/usr/bin/env python3
"""E2E del MVP de Opofuente sobre publicacion/web.

Sirve publicacion/web con un servidor stdlib en loopback (127.0.0.1, puerto libre)
y automatiza Microsoft Edge con Playwright. No modifica la app ni escribe ficheros.

Uso (desde la raiz del repo):
    python -B -X utf8 herramientas/test_mvp_e2e.py

Flujos:
  1. /tai/ -> CTA -> estudio.html?programa=tai con programa seleccionado.
  2. Inicio: panel "Tu plan de estudio"; fecha/objetivo guardan y persisten tras recarga.
  3. Diagnostico inicial TAI (20 preguntas: elige opciones o deja en blanco) -> resultado con desglose; repite una vez.
  4. Test rapido de 15 preguntas con correccion visible.
  5. Navegacion por hash: #tests, #progreso, #inicio, ?programa=gsi#tests.
  6. Sin errores de consola ni scroll horizontal a 390 y 1280 px.

Codigo de salida: 0 si todos los pasos PASS, 1 si alguno FAIL, 2 si falla el arranque.
"""
import functools
import http.server
import pathlib
import random
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

RAIZ = pathlib.Path(__file__).resolve().parent.parent
WEB = RAIZ / "publicacion" / "web"
VIEWPORTS = (390, 1280)
CLAVE_PROGRAMA = "opofuente-programa-v1"
RESULTADOS = []


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "text/javascript",
        ".js": "text/javascript",
        ".css": "text/css",
        ".webmanifest": "application/manifest+json",
    }

    def log_message(self, *args):  # silencio en consola
        pass


class Servidor(socketserver.ThreadingTCPServer):
    request_queue_size = 64
    allow_reuse_address = True


def servir():
    manejador = functools.partial(Handler, directory=str(WEB))
    servidor = Servidor(("127.0.0.1", 0), manejador)
    servidor.daemon_threads = True
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    return servidor, f"http://127.0.0.1:{servidor.server_address[1]}"


def paso(flujo, nombre, fn):
    try:
        detalle = fn() or ""
        RESULTADOS.append((flujo, nombre, True, str(detalle)))
        print(f"PASS | {flujo} | {nombre} | {detalle}", flush=True)
        return True
    except Exception as exc:  # noqa: BLE001 - se registra el fallo y se sigue
        linea = str(exc).splitlines()[0][:400] if str(exc) else ""
        RESULTADOS.append((flujo, nombre, False, f"{type(exc).__name__}: {linea}"))
        print(f"FAIL | {flujo} | {nombre} | {type(exc).__name__}: {linea}", flush=True)
        return False


def nuevo_contexto(browser, viewport, errores):
    contexto = browser.new_context(
        viewport={"width": viewport, "height": 900},
        locale="es-ES",
        service_workers="block",  # sin cache de SW entre pruebas
    )
    pagina = contexto.new_page()
    pagina.set_default_timeout(10000)
    pagina.on("console", lambda m: errores.append(f"console.error: {m.text}") if m.type == "error" else None)
    pagina.on("pageerror", lambda e: errores.append(f"pageerror: {e}"))
    return contexto, pagina


def esperar_visible(pagina, selector):
    pagina.locator(selector).first.wait_for(state="visible")


def abrir_plan(pagina):
    if not pagina.evaluate("document.querySelector('#plan-settings')?.open"):
        pagina.click("#plan-settings > summary")
    esperar_visible(pagina, "#plan-date")
    return "formulario visible"


def cerrar_dialogo(pagina):
    dlg = pagina.locator("dialog[open] button[value='confirm']")
    if dlg.count():
        dlg.first.click()
        return True
    return False


# ---------- Flujo 1 ----------
def flujo_cta(browser, base, errores):
    F = "1 CTA TAI"
    contexto, pagina = nuevo_contexto(browser, 1280, errores)
    try:
        paso(F, "abre /tai/", lambda: (pagina.goto(f"{base}/tai/"), pagina.title())[1])

        def pulsar_cta():
            cta = pagina.locator("a.btn.lime[href='../estudio.html?programa=tai']").first
            cta.wait_for(state="visible")
            cta.click()
            pagina.wait_for_url("**/estudio.html?programa=tai")
            return pagina.url

        paso(F, "CTA 'Practicar TAI gratis' -> estudio.html?programa=tai", pulsar_cta)

        def programa_tai():
            esperar_visible(pagina, "#plan-title")
            valor = pagina.evaluate(f"localStorage.getItem('{CLAVE_PROGRAMA}')")
            if valor != "tai-2026":
                raise AssertionError(f"{CLAVE_PROGRAMA}={valor!r}, esperado 'tai-2026'")
            return f"{CLAVE_PROGRAMA}={valor}"

        paso(F, "programa TAI seleccionado al llegar", programa_tai)
        paso(F, "sin errores de consola", lambda: _sin_errores(errores, F))
    finally:
        contexto.close()


# ---------- Flujo 2 ----------
def flujo_plan(browser, base, errores):
    F = "2 Plan"
    contexto, pagina = nuevo_contexto(browser, 1280, errores)
    try:
        def inicio():
            pagina.goto(f"{base}/estudio.html?programa=tai")
            esperar_visible(pagina, "#plan-title")
            return pagina.inner_text("#plan-title")

        paso(F, "Inicio muestra panel 'Tu plan de estudio' (#plan-title)", inicio)
        paso(F, "abre 'Ajustar fecha y objetivo' (#plan-settings)", lambda: abrir_plan(pagina))

        def guardar():
            pagina.fill("#plan-date", "2027-06-15")
            pagina.select_option("#plan-goal", "25")
            pagina.click("#plan-form button[type='submit']")
            pagina.wait_for_function("(document.querySelector('#plan-status')?.textContent || '').trim().length > 0")
            return pagina.inner_text("#plan-status").strip()

        paso(F, "guardar fecha 2027-06-15 y objetivo 25 (#plan-form)", guardar)

        def persistir():
            pagina.reload()
            esperar_visible(pagina, "#plan-title")
            abrir_plan(pagina)
            fecha = pagina.input_value("#plan-date")
            objetivo = pagina.input_value("#plan-goal")
            if (fecha, objetivo) != ("2027-06-15", "25"):
                raise AssertionError(f"tras recarga date={fecha!r} goal={objetivo!r}")
            return f"tras recarga date={fecha} goal={objetivo}"

        paso(F, "fecha y objetivo persisten tras recarga", persistir)
        paso(F, "sin errores de consola", lambda: _sin_errores(errores, F))
    finally:
        contexto.close()


# ---------- Flujo 3 ----------
def correr_diagnostico(pagina):
    """Responde hasta ver el resultado. Pasos 3, 6, ...: en blanco; resto: opcion al azar."""
    azar = random.Random(20261229)
    acciones = []
    resultado = pagina.locator("#diag-title", has_text="Resultado del diagnóstico")
    for n in range(1, 61):
        if resultado.count():
            return acciones
        pos = pagina.locator("#diag-pos").inner_text() if pagina.locator("#diag-pos").count() else "?"
        opciones = pagina.locator("[data-choice]").count()
        if n % 3 == 0 and pagina.locator("#diag-skip").count():
            pagina.click("#diag-skip")  # en blanco; avanza solo salvo en la ultima
            acciones.append(f"{pos}:blanco")
            tras_respuesta = False
        elif opciones:
            pagina.locator("[data-choice]").nth(azar.randrange(opciones)).click()
            acciones.append(f"{pos}:opcion")
            tras_respuesta = True
        else:
            raise AssertionError(f"sin opciones ni resultado en {pos} (#diag-q / [data-choice])")
        siguiente = pagina.locator("#diag-next")
        if tras_respuesta and siguiente.count() and siguiente.first.is_visible():
            siguiente.first.click()
        else:
            # Solo finaliza en la ultima pregunta (pos "N / N"); nunca el cierre anticipado.
            a, _, b = pos.partition("/")
            en_ultima = a.strip() and a.strip() == b.strip()
            fin = pagina.locator("#diag-finish")
            if en_ultima and fin.count() and fin.first.is_visible():
                fin.first.click()
                cerrar_dialogo(pagina)
        pagina.wait_for_timeout(120)
    raise AssertionError("el diagnostico no llego a resultado en 60 pasos")


def flujo_diagnostico(browser, base, errores):
    F = "3 Diagnostico TAI"
    contexto, pagina = nuevo_contexto(browser, 1280, errores)
    try:
        def abrir():
            pagina.goto(f"{base}/estudio.html?programa=tai")
            esperar_visible(pagina, "#plan-title")
            pagina.click("#home-diagnostico")
            esperar_visible(pagina, "#diag-start")
            pagina.click("#diag-start")
            esperar_visible(pagina, "#diag-pos")
            return pagina.inner_text("#diag-pos")

        paso(F, "abre diagnostico desde Inicio (#home-diagnostico -> #diag-start)", abrir)

        def primera_vuelta():
            acciones = correr_diagnostico(pagina)
            if len(acciones) != 20:
                raise AssertionError(f"{len(acciones)} preguntas respondidas, esperadas 20")
            blancos = sum(1 for a in acciones if a.endswith("blanco"))
            return f"{len(acciones)} respuestas ({len(acciones) - blancos} opcion, {blancos} blanco)"

        paso(F, "recorre preguntas hasta resultado (#diag-title)", primera_vuelta)

        def desglose():
            esperar_visible(pagina, "#diag-title")
            bloques = pagina.locator("[data-diag-bloque]").count()
            texto = pagina.locator("main").inner_text()
            if bloques == 0 and "Por dónde empezar" not in texto and "Siguiente paso" not in texto:
                raise AssertionError("resultado sin desglose por bloque ni prioridades")
            return f"botones de bloque={bloques}; prioridades visibles={'Por dónde empezar' in texto or 'Siguiente paso' in texto}"

        paso(F, "resultado con desglose por bloque/prioridades", desglose)

        def repetir():
            pagina.click("#diag-repeat")
            esperar_visible(pagina, "#diag-start")
            pagina.click("#diag-start")
            esperar_visible(pagina, "#diag-pos")
            acciones = correr_diagnostico(pagina)
            return f"segunda vuelta OK, {len(acciones)} respuestas"

        paso(F, "repetir diagnostico (#diag-repeat) y llegar a resultado", repetir)
        paso(F, "sin errores de consola", lambda: _sin_errores(errores, F))
    finally:
        contexto.close()


# ---------- Flujo 4 ----------
def flujo_test_rapido(browser, base, errores):
    F = "4 Test 15"
    contexto, pagina = nuevo_contexto(browser, 1280, errores)
    try:
        def abrir():
            pagina.goto(f"{base}/estudio.html?programa=tai#tests")
            esperar_visible(pagina, "form select[name='count']")
            pagina.locator("form select[name='count']").first.select_option("15")
            pagina.click("#study-start")
            esperar_visible(pagina, "[data-choice]")
            return "test iniciado con 15 preguntas"

        paso(F, "inicia test de 15 preguntas (#tests -> #study-start)", abrir)

        def responder():
            corregidas = 0
            for k in range(1, 16):
                esperar_visible(pagina, "[data-choice]")
                opciones = pagina.locator("[data-choice]")
                opciones.nth(k % opciones.count()).click()
                pagina.wait_for_selector(".option.correct, .option.wrong", state="attached", timeout=5000)
                corregidas += 1
                pagina.click("#next")
                cerrar_dialogo(pagina)
                pagina.wait_for_timeout(120)
            return f"15 respondidas; correccion visible en {corregidas}"

        paso(F, "responde 15 preguntas con correccion visible (.option.correct/.wrong)", responder)

        def cierre():
            pagina.wait_for_timeout(300)
            quedan = pagina.locator("[data-choice]").count()
            if quedan:
                raise AssertionError(f"siguen visibles {quedan} opciones tras la 15.a")
            return f"titulo: {pagina.locator('h1').first.inner_text()[:80]!r}"

        paso(F, "termina el test tras la 15.a pregunta", cierre)
        paso(F, "sin errores de consola", lambda: _sin_errores(errores, F))
    finally:
        contexto.close()


# ---------- Flujo 5 ----------
def flujo_hash(browser, base, errores):
    F = "5 Hash"
    contexto, pagina = nuevo_contexto(browser, 1280, errores)
    try:
        def tests():
            pagina.goto(f"{base}/estudio.html#tests")
            esperar_visible(pagina, "form select[name='count']")
            return f"url={pagina.url.split('/', 3)[-1]}"

        paso(F, "#tests muestra vista Test", tests)

        def progreso():
            pagina.goto(f"{base}/estudio.html#progreso")
            pagina.wait_for_function("!document.querySelector('#plan-title') || getComputedStyle(document.querySelector('#plan-title')).display === 'none' || document.querySelector('#plan-title').offsetParent === null", timeout=10000)
            pagina.wait_for_timeout(300)
            if pagina.locator("#plan-title").count() and pagina.locator("#plan-title").first.is_visible():
                raise AssertionError("#progreso sigue mostrando Inicio (#plan-title visible)")
            return f"url hash={pagina.evaluate('location.hash')}"

        paso(F, "#progreso muestra vista Progreso (no Inicio)", progreso)

        def inicio():
            pagina.goto(f"{base}/estudio.html#inicio")
            esperar_visible(pagina, "#plan-title")
            return f"hash={pagina.evaluate('location.hash')}"

        paso(F, "#inicio muestra Inicio (#plan-title)", inicio)

        def cambio_en_vivo():
            pagina.evaluate("location.hash = '#tests'")
            esperar_visible(pagina, "form select[name='count']")
            return "hashchange a #tests aplicado"

        paso(F, "cambio de hash en vivo a #tests", cambio_en_vivo)

        def gsi():
            pagina.goto(f"{base}/estudio.html?programa=gsi#tests")
            esperar_visible(pagina, "form select[name='count']")
            programa = pagina.evaluate(f"localStorage.getItem('{CLAVE_PROGRAMA}')")
            if programa != "gsi-2026":
                raise AssertionError(f"programa={programa!r}, esperado 'gsi-2026'")
            return f"programa={programa} y vista Test"

        paso(F, "?programa=gsi#tests selecciona GSI y abre Test", gsi)
        paso(F, "sin errores de consola", lambda: _sin_errores(errores, F))
    finally:
        contexto.close()


# ---------- Flujo 6 ----------
def flujo_layout(browser, base, errores):
    for ancho in VIEWPORTS:
        F = f"6 Layout {ancho}px"
        contexto, pagina = nuevo_contexto(browser, ancho, errores)
        try:
            for ruta in ("/estudio.html?programa=tai", "/estudio.html#tests", "/estudio.html#progreso"):
                def revisar(ruta=ruta):
                    pagina.goto(f"{base}{ruta}")
                    pagina.wait_for_load_state("networkidle")
                    pagina.wait_for_timeout(300)
                    medidas = pagina.evaluate(
                        "({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})"
                    )
                    if medidas["sw"] > medidas["cw"]:
                        raise AssertionError(f"scroll horizontal: scrollWidth={medidas['sw']} > clientWidth={medidas['cw']}")
                    return f"scrollWidth={medidas['sw']} clientWidth={medidas['cw']}"

                paso(F, f"sin scroll horizontal en {ruta}", revisar)
            paso(F, "sin errores de consola", lambda: _sin_errores(errores, F))
        finally:
            contexto.close()


def _sin_errores(errores, flujo):  # noqa: ARG001 - flujo solo para legibilidad
    if errores:
        ejemplo = errores[0][:300]
        raise AssertionError(f"{len(errores)} error(es) de consola; primero: {ejemplo}")
    return "0 errores"


def main():
    if not (WEB / "estudio.html").exists():
        print(f"No encuentro {WEB}/estudio.html", file=sys.stderr)
        return 2
    servidor, base = servir()
    print(f"Servidor loopback: {base} (raiz {WEB})", flush=True)
    try:
        with sync_playwright() as p:
            navegador = p.chromium.launch(channel="msedge", headless=True)
            try:
                # Los errores de consola se acumulan por contexto: cada flujo usa su lista.
                for flujo in (flujo_cta, flujo_plan, flujo_diagnostico, flujo_test_rapido, flujo_hash, flujo_layout):
                    errores = []
                    try:
                        flujo(navegador, base, errores)
                    except Exception as exc:  # noqa: BLE001
                        RESULTADOS.append((flujo.__name__, "flujo abortado", False, f"{type(exc).__name__}: {exc}"))
                        print(f"FAIL | {flujo.__name__} | flujo abortado | {exc}", flush=True)
            finally:
                navegador.close()
    finally:
        servidor.shutdown()
        servidor.server_close()

    total = len(RESULTADOS)
    fallos = [r for r in RESULTADOS if not r[2]]
    print(f"\nResumen: {total - len(fallos)}/{total} pasos PASS, {len(fallos)} FAIL", flush=True)
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
