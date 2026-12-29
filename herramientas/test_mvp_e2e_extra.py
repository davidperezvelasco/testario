#!/usr/bin/env python3
"""Suite E2E ampliada del MVP de Opofuente sobre publicacion/web.

Reutiliza el servidor loopback y las utilidades de test_mvp_e2e.py, ejecuta sus
seis flujos y anade los flujos nuevos del diagnostico persistente, backup y
restauracion del plan, navegacion hash/Atras/recarga, paginas TAI/GSI/CyL y
comprobaciones de consola y scroll horizontal a 390 y 1280 px.

Uso (desde la raiz del repo):
    python -B -X utf8 herramientas/test_mvp_e2e_extra.py

Codigo de salida: 0 si todos los pasos PASS, 1 si alguno FAIL, 2 si falla el arranque.
"""
import json
import pathlib
import re
import sys

HERRAMIENTAS = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERRAMIENTAS))

import test_mvp_e2e as base  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

CLAVE_PLAN = "opofuente-plan-v1"
CLAVE_DIAG = "opofuente-diagnostico-v1"
TEMA_GUIADO = "b1-t01"


def nuevo_contexto_extra(browser, viewport, errores, fallos):
    contexto, pagina = base.nuevo_contexto(browser, viewport, errores)
    pagina.set_default_timeout(25000)
    pagina.on("requestfailed", lambda r: fallos.append(f"{r.url} ({r.failure})"))
    pagina.on("response", lambda r: fallos.append(f"HTTP {r.status} {r.url}") if r.status >= 400 else None)
    return contexto, pagina


def sin_errores_extra(errores, fallos, flujo):  # noqa: ARG001
    if errores:
        raise AssertionError(f"{len(errores)} error(es) de consola; primero: {errores[0][:300]}")
    if fallos:
        raise AssertionError(f"{len(fallos)} peticion(es) fallida(s); primera: {fallos[0][:300]}")
    return "0 errores de consola; 0 peticiones fallidas"


def medir_scroll(pagina, etiqueta):
    medidas = pagina.evaluate(
        "({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth})"
    )
    if medidas["sw"] > medidas["cw"]:
        raise AssertionError(f"scroll horizontal en {etiqueta}: scrollWidth={medidas['sw']} > clientWidth={medidas['cw']}")
    return f"{etiqueta}: scrollWidth={medidas['sw']} clientWidth={medidas['cw']}"


def abrir_plan_si_cerrado(pagina):
    if not pagina.evaluate("document.querySelector('#plan-settings')?.open"):
        pagina.click("#plan-settings > summary")
    base.esperar_visible(pagina, "#plan-date")


def guardar_plan(pagina, fecha, objetivo):
    abrir_plan_si_cerrado(pagina)
    pagina.fill("#plan-date", fecha)
    pagina.select_option("#plan-goal", objetivo)
    pagina.click("#plan-form button[type='submit']")
    pagina.wait_for_function("(document.querySelector('#plan-status')?.textContent || '').trim().length > 0")
    return pagina.inner_text("#plan-status").strip()


# ---------- Flujo 7 ----------
def flujo_diagnostico_persistente(browser, base_url, errores):
    F = "7 Diagnostico persistente"
    fallos = []
    estado = {}
    contexto, pagina = nuevo_contexto_extra(browser, 1280, errores, fallos)
    try:
        def completar():
            pagina.goto(f"{base_url}/estudio.html?programa=tai")
            base.esperar_visible(pagina, "#plan-title")
            pagina.click("#home-diagnostico")
            base.esperar_visible(pagina, "#diag-start")
            pagina.click("#diag-start")
            base.esperar_visible(pagina, "#diag-pos")
            acciones = base.correr_diagnostico(pagina)
            base.esperar_visible(pagina, "#diag-title")
            if len(acciones) != 20:
                raise AssertionError(f"{len(acciones)} respuestas, esperadas 20")
            texto = pagina.inner_text(".diag-total")
            m = re.search(r"(\d+) aciertos de (\d+)", texto)
            if not m or m.group(2) != "20":
                raise AssertionError(f"marcador inesperado en .diag-total: {texto!r}")
            aciertos = int(m.group(1))
            reg = pagina.evaluate(f"JSON.parse(localStorage.getItem('{CLAVE_DIAG}'))")
            registro = ((reg or {}).get("programas") or {}).get("tai-2026") or {}
            if registro.get("aciertos") != aciertos or registro.get("total") != 20:
                raise AssertionError(f"guardado={registro.get('aciertos')}/{registro.get('total')}, visible={aciertos}/20")
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(registro.get("fecha", ""))):
                raise AssertionError(f"fecha guardada invalida: {registro.get('fecha')!r}")
            estado["aciertos"] = aciertos
            estado["fecha"] = registro["fecha"]
            return f"{aciertos}/20 guardado con fecha {registro['fecha']}"

        base.paso(F, "completa diagnostico y lo guarda en localStorage", completar)

        def aciertos():
            if "aciertos" not in estado:
                raise AssertionError("sin diagnostico completado en el paso anterior")
            return estado["aciertos"]

        def layout_resultado():
            base.esperar_visible(pagina, "#diag-title")
            partes = [medir_scroll(pagina, "resultado 1280px")]
            pagina.set_viewport_size({"width": 390, "height": 900})
            pagina.wait_for_timeout(250)
            partes.append(medir_scroll(pagina, "resultado 390px"))
            pagina.set_viewport_size({"width": 1280, "height": 900})
            pagina.wait_for_timeout(150)
            return "; ".join(partes)

        base.paso(F, "resultado del diagnostico sin scroll horizontal a 1280 y 390 px", layout_resultado)

        def resumen_inicio():
            n = aciertos()
            pagina.click("main [data-go='home']")
            base.esperar_visible(pagina, "#plan-title")
            base.esperar_visible(pagina, "#diag-ultimo")
            resumen = pagina.inner_text(".diag-ultimo-resumen").strip()
            esperado = f"Último diagnóstico: {n}/20"
            if esperado not in resumen:
                raise AssertionError(f"resumen={resumen!r}, esperado {esperado!r}")
            ver = pagina.inner_text("#diag-ultimo-ver").strip()
            repetir = pagina.inner_text("#diag-ultimo-repetir").strip()
            if ver != "Ver prioridades" or repetir != "Repetir diagnóstico":
                raise AssertionError(f"botones ver={ver!r} repetir={repetir!r}")
            partes = [medir_scroll(pagina, "inicio 1280px")]
            pagina.set_viewport_size({"width": 390, "height": 900})
            pagina.wait_for_timeout(250)
            base.esperar_visible(pagina, "#diag-ultimo")
            partes.append(medir_scroll(pagina, "inicio 390px"))
            pagina.set_viewport_size({"width": 1280, "height": 900})
            pagina.wait_for_timeout(150)
            return f"{resumen}; botones OK; " + "; ".join(partes)

        base.paso(F, "Inicio muestra 'Ultimo diagnostico: X/20' y botones 'Ver prioridades'/'Repetir diagnostico'", resumen_inicio)

        def persiste_recarga():
            n = aciertos()
            pagina.reload()
            base.esperar_visible(pagina, "#plan-title")
            base.esperar_visible(pagina, "#diag-ultimo")
            resumen = pagina.inner_text(".diag-ultimo-resumen").strip()
            if f"Último diagnóstico: {n}/20" not in resumen:
                raise AssertionError(f"tras recarga resumen={resumen!r}")
            return resumen

        base.paso(F, "el resumen persiste tras recargar Inicio", persiste_recarga)

        def en_tests():
            n = aciertos()
            pagina.click(".navitem[data-view='study']")
            base.esperar_visible(pagina, "form select[name='count']")
            base.esperar_visible(pagina, "#diag-ultimo")
            resumen = pagina.inner_text(".diag-ultimo-resumen").strip()
            if f"Último diagnóstico: {n}/20" not in resumen:
                raise AssertionError(f"en Tests resumen={resumen!r}")
            pagina.click(".navitem[data-view='home']")
            base.esperar_visible(pagina, "#diag-ultimo")
            return resumen

        base.paso(F, "el resumen tambien aparece en la vista Tests (#tests)", en_tests)

        def ver_prioridades():
            n = aciertos()
            base.esperar_visible(pagina, "#diag-ultimo-ver")
            pagina.click("#diag-ultimo-ver")
            base.esperar_visible(pagina, "#diag-title")
            titulo = pagina.inner_text("#diag-title").strip()
            if titulo != "Resultado del diagnóstico":
                raise AssertionError(f"titulo={titulo!r}")
            total = pagina.inner_text(".diag-total")
            if f"{n} aciertos de 20" not in total:
                raise AssertionError(f"resultado reabierto={total!r}, esperado {n} aciertos de 20")
            if pagina.locator("#diag-start").count() or pagina.locator("#diag-pos").count():
                raise AssertionError("Ver prioridades abrio el intro o preguntas en vez del resultado")
            texto = pagina.locator("main").inner_text()
            if "Por dónde empezar" not in texto and "Siguiente paso" not in texto:
                raise AssertionError("resultado reabierto sin prioridades")
            reg = pagina.evaluate(f"JSON.parse(localStorage.getItem('{CLAVE_DIAG}'))")
            registro = ((reg or {}).get("programas") or {}).get("tai-2026") or {}
            if registro.get("aciertos") != n or registro.get("fecha") != estado["fecha"]:
                raise AssertionError("Ver prioridades modifico el registro guardado")
            return f"{titulo}: {total.strip()}"

        base.paso(F, "'Ver prioridades' reabre el resultado guardado sin repetir preguntas", ver_prioridades)

        def repetir():
            n = aciertos()
            pagina.click("main [data-go='home']")
            base.esperar_visible(pagina, "#diag-ultimo-repetir")
            pagina.click("#diag-ultimo-repetir")
            base.esperar_visible(pagina, "#diag-start")
            titulo = pagina.inner_text("#diag-title").strip()
            if titulo != "Diagnóstico inicial":
                raise AssertionError(f"intro inesperada: {titulo!r}")
            if pagina.locator("#diag-pos").count():
                raise AssertionError("Repetir diagnostico abrio directamente una pregunta")
            pagina.click("#diag-start")
            base.esperar_visible(pagina, "#diag-pos")
            pos = pagina.inner_text("#diag-pos").strip()
            if pos != "1 / 20":
                raise AssertionError(f"posicion inicial={pos!r}, esperada '1 / 20'")
            pagina.click(".navitem[data-view='home']")
            base.esperar_visible(pagina, "#diag-ultimo")
            resumen = pagina.inner_text(".diag-ultimo-resumen").strip()
            if f"Último diagnóstico: {n}/20" not in resumen:
                raise AssertionError(f"salir a mitad altero el guardado: {resumen!r}")
            return f"intro -> {pos}; guardado intacto al salir"

        base.paso(F, "'Repetir diagnostico' inicia otro intento y no sobrescribe el guardado al salir", repetir)
        base.paso(F, "sin errores de consola ni peticiones fallidas", lambda: sin_errores_extra(errores, fallos, F))
    finally:
        contexto.close()


# ---------- Flujo 8 ----------
def flujo_plan_backup(browser, base_url, errores):
    F = "8 Plan backup/restore"
    fallos = []
    estado = {}
    contexto, pagina = nuevo_contexto_extra(browser, 1280, errores, fallos)
    try:
        def configurar():
            pagina.goto(f"{base_url}/estudio.html?programa=tai")
            base.esperar_visible(pagina, "#plan-title")
            status = guardar_plan(pagina, "2027-06-15", "25")
            if status != "Plan guardado.":
                raise AssertionError(f"estado del plan={status!r}")
            guardado = json.loads(pagina.evaluate(f"localStorage.getItem('{CLAVE_PLAN}')"))
            if guardado.get("dailyGoal") != 25 or (guardado.get("exams") or {}).get("tai-2026") != "2027-06-15":
                raise AssertionError(f"plan guardado inesperado: {guardado}")
            return f"guardado {guardado}"

        base.paso(F, "configura plan TAI con fecha 2027-06-15 y objetivo 25", configurar)

        def exportar():
            pagina.click(".navitem[data-view='progress']")
            base.esperar_visible(pagina, "#export")
            with pagina.expect_download() as info:
                pagina.click("#export")
            descarga = info.value
            datos = pathlib.Path(descarga.path()).read_bytes()
            doc = json.loads(datos.decode("utf-8"))
            if doc.get("format") != "opofuente" or doc.get("version") != 1:
                raise AssertionError(f"cabecera de copia inesperada: format={doc.get('format')!r} version={doc.get('version')!r}")
            plan = doc.get("plan")
            if plan != {"dailyGoal": 25, "exams": {"tai-2026": "2027-06-15"}}:
                raise AssertionError(f"plan exportado inesperado: {plan}")
            estado["copia"] = datos
            estado["nombre"] = descarga.suggested_filename
            return f"{descarga.suggested_filename} ({len(datos)} bytes) con plan={plan}"

        base.paso(F, "'Exportar progreso' descarga JSON con fecha y objetivo del plan", exportar)

        def restaurar():
            if "copia" not in estado:
                raise AssertionError("sin copia exportada en el paso anterior")
            pagina.click(".navitem[data-view='home']")
            base.esperar_visible(pagina, "#plan-title")
            status = guardar_plan(pagina, "2028-03-01", "40")
            if status != "Plan guardado.":
                raise AssertionError(f"al cambiar el plan, estado={status!r}")
            cambiado = json.loads(pagina.evaluate(f"localStorage.getItem('{CLAVE_PLAN}')"))
            if (cambiado.get("exams") or {}).get("tai-2026") != "2028-03-01" or cambiado.get("dailyGoal") != 40:
                raise AssertionError(f"el plan no cambio antes de importar: {cambiado}")
            pagina.click(".navitem[data-view='progress']")
            pagina.wait_for_selector("#import-file", state="attached")
            pagina.set_input_files("#import-file", {"name": estado["nombre"], "mimeType": "application/json", "buffer": estado["copia"]})
            pagina.wait_for_function("(document.querySelector('#notification')?.textContent || '').includes('Progreso importado')")
            base.esperar_visible(pagina, "#export")
            restaurado = json.loads(pagina.evaluate(f"localStorage.getItem('{CLAVE_PLAN}')"))
            if restaurado.get("dailyGoal") != 25 or (restaurado.get("exams") or {}).get("tai-2026") != "2027-06-15":
                raise AssertionError(f"plan tras importar: {restaurado}")
            pagina.click(".navitem[data-view='home']")
            base.esperar_visible(pagina, "#plan-title")
            abrir_plan_si_cerrado(pagina)
            fecha, objetivo = pagina.input_value("#plan-date"), pagina.input_value("#plan-goal")
            if (fecha, objetivo) != ("2027-06-15", "25"):
                raise AssertionError(f"UI tras importar date={fecha!r} goal={objetivo!r}")
            pagina.reload()
            base.esperar_visible(pagina, "#plan-title")
            abrir_plan_si_cerrado(pagina)
            fecha2, objetivo2 = pagina.input_value("#plan-date"), pagina.input_value("#plan-goal")
            if (fecha2, objetivo2) != ("2027-06-15", "25"):
                raise AssertionError(f"UI tras recargar date={fecha2!r} goal={objetivo2!r}")
            return f"plan sobrescrito y restaurado a date={fecha} goal={objetivo} (persiste tras recarga)"

        base.paso(F, "importar la copia restaura fecha y objetivo sobre un plan distinto", restaurar)

        def restaurar_limpio():
            if "copia" not in estado:
                raise AssertionError("sin copia exportada en el paso anterior")
            errores2, fallos2 = [], []
            ctx2, pg2 = nuevo_contexto_extra(browser, 1280, errores2, fallos2)
            try:
                pg2.goto(f"{base_url}/estudio.html?programa=tai#progreso")
                base.esperar_visible(pg2, "#export")
                pg2.set_input_files("#import-file", {"name": estado["nombre"], "mimeType": "application/json", "buffer": estado["copia"]})
                pg2.wait_for_function("(document.querySelector('#notification')?.textContent || '').includes('Progreso importado')")
                base.esperar_visible(pg2, "#export")
                plan = json.loads(pg2.evaluate(f"localStorage.getItem('{CLAVE_PLAN}')"))
                if plan.get("dailyGoal") != 25 or (plan.get("exams") or {}).get("tai-2026") != "2027-06-15":
                    raise AssertionError(f"plan restaurado en contexto limpio: {plan}")
                pg2.goto(f"{base_url}/estudio.html?programa=tai#inicio")
                base.esperar_visible(pg2, "#plan-title")
                abrir_plan_si_cerrado(pg2)
                fecha, objetivo = pg2.input_value("#plan-date"), pg2.input_value("#plan-goal")
                if (fecha, objetivo) != ("2027-06-15", "25"):
                    raise AssertionError(f"UI en contexto limpio date={fecha!r} goal={objetivo!r}")
                sin_errores_extra(errores2, fallos2, F)
                return f"copia restaurada en contexto nuevo: date={fecha} goal={objetivo}"
            finally:
                ctx2.close()

        base.paso(F, "la misma copia restaura el plan en un contexto limpio", restaurar_limpio)
        base.paso(F, "sin errores de consola ni peticiones fallidas", lambda: sin_errores_extra(errores, fallos, F))
    finally:
        contexto.close()


# ---------- Flujo 9 ----------
def flujo_navegacion(browser, base_url, errores):
    F = "9 Navegacion hash/Atras/recarga"
    fallos = []
    contexto, pagina = nuevo_contexto_extra(browser, 1280, errores, fallos)
    try:
        def cargar(hash_, selector, nombre):
            pagina.goto(f"{base_url}/estudio.html?programa=tai{hash_}")
            pagina.locator(selector).first.wait_for(state="visible", timeout=25000)
            actual = pagina.evaluate("location.hash")
            if actual != hash_:
                raise AssertionError(f"hash={actual!r}, esperado {hash_!r}")
            return f"{nombre}: hash={actual}"

        base.paso(F, "#inicio carga Inicio", lambda: cargar("#inicio", "#plan-title", "Inicio"))

        def recarga_inicio():
            pagina.reload()
            base.esperar_visible(pagina, "#plan-title")
            actual = pagina.evaluate("location.hash")
            if actual != "#inicio":
                raise AssertionError(f"hash tras recarga={actual!r}")
            return f"recarga mantiene {actual} e Inicio visible"

        base.paso(F, "#inicio persiste tras recarga", recarga_inicio)

        base.paso(F, "#tests carga Tests", lambda: cargar("#tests", "form select[name='count']", "Tests"))

        def recarga_tests():
            pagina.reload()
            base.esperar_visible(pagina, "form select[name='count']")
            actual = pagina.evaluate("location.hash")
            if actual != "#tests":
                raise AssertionError(f"hash tras recarga={actual!r}")
            return f"recarga mantiene {actual} y el formulario de Tests visible"

        base.paso(F, "#tests persiste tras recarga", recarga_tests)

        base.paso(F, "#progreso carga Progreso", lambda: cargar("#progreso", "#export", "Progreso"))

        def recarga_progreso():
            pagina.reload()
            base.esperar_visible(pagina, "#export")
            actual = pagina.evaluate("location.hash")
            if actual != "#progreso":
                raise AssertionError(f"hash tras recarga={actual!r}")
            titulo = pagina.locator("h1").first.inner_text().strip()
            if titulo != "Mi progreso":
                raise AssertionError(f"titulo={titulo!r}")
            return f"recarga mantiene {actual} y '{titulo}'"

        base.paso(F, "#progreso persiste tras recarga", recarga_progreso)

        def tema_carga():
            detalle = cargar(f"#tema/{TEMA_GUIADO}", "[data-guided='catalog']", "Tema")
            h1 = pagina.locator(".guided h1").first.inner_text().strip()
            if "Constitución Española" not in h1:
                raise AssertionError(f"h1 del tema inesperado: {h1!r}")
            return f"{detalle}; h1={h1[:60]!r}"

        base.paso(F, f"#tema/{TEMA_GUIADO} abre la lectura guiada del tema", tema_carga)

        def recarga_tema():
            pagina.reload()
            pagina.locator("[data-guided='catalog']").first.wait_for(state="visible", timeout=25000)
            actual = pagina.evaluate("location.hash")
            if actual != f"#tema/{TEMA_GUIADO}":
                raise AssertionError(f"hash tras recarga={actual!r}")
            h1 = pagina.locator(".guided h1").first.inner_text().strip()
            if "Constitución Española" not in h1:
                raise AssertionError(f"h1 tras recarga: {h1!r}")
            return f"recarga mantiene {actual} y el tema abierto"

        base.paso(F, f"#tema/{TEMA_GUIADO} persiste tras recarga", recarga_tema)

        def atras_tests():
            pagina.goto("about:blank")
            pagina.goto(f"{base_url}/estudio.html?programa=tai#inicio")
            base.esperar_visible(pagina, "#plan-title")
            pagina.click(".navitem[data-view='study']")
            base.esperar_visible(pagina, "form select[name='count']")
            if pagina.evaluate("location.hash") != "#tests":
                raise AssertionError(f"hash antes de Atras={pagina.evaluate('location.hash')!r}")
            pagina.go_back()
            base.esperar_visible(pagina, "#plan-title")
            actual = pagina.evaluate("location.hash")
            if actual not in ("#inicio", ""):
                raise AssertionError(f"Atras desde Tests dejo hash={actual!r}")
            if "estudio.html" not in pagina.url:
                raise AssertionError(f"Atras saco de la app: {pagina.url}")
            return f"Inicio -> Tests -> Atras vuelve a {actual or '(sin hash)'} con Inicio visible"

        base.paso(F, "Atras tras navegar de Inicio a Tests vuelve a Inicio", atras_tests)

        def atras_tema():
            pagina.goto(f"{base_url}/estudio.html?programa=tai#tema/{TEMA_GUIADO}")
            pagina.locator("[data-guided='catalog']").first.wait_for(state="visible", timeout=25000)
            pagina.go_back()
            base.esperar_visible(pagina, ".guided-catalog-head")
            actual = pagina.evaluate("location.hash")
            if actual != "#temas":
                raise AssertionError(f"Atras desde el tema dejo hash={actual!r}, esperado '#temas'")
            titulo = pagina.locator(".guided-catalog-head h1").inner_text().strip()
            if titulo != "Temas":
                raise AssertionError(f"catalogo inesperado: {titulo!r}")
            return f"Atras desde #tema/{TEMA_GUIADO} vuelve a {actual} ({titulo})"

        base.paso(F, "Atras desde un tema abierto vuelve al catalogo de Temas", atras_tema)

        def atras_progreso():
            pagina.goto(f"{base_url}/estudio.html?programa=tai#progreso")
            base.esperar_visible(pagina, "#export")
            pagina.go_back()
            base.esperar_visible(pagina, "#plan-title")
            actual = pagina.evaluate("location.hash")
            if actual not in ("#inicio", ""):
                raise AssertionError(f"Atras desde Progreso dejo hash={actual!r}")
            if "estudio.html" not in pagina.url:
                raise AssertionError(f"Atras saco de la app: {pagina.url}")
            return f"Progreso -> Atras vuelve a {actual or '(sin hash)'} con Inicio visible"

        base.paso(F, "Atras desde Progreso vuelve a Inicio", atras_progreso)

        def hash_desde_tema():
            pagina.goto(f"{base_url}/estudio.html?programa=tai#tema/{TEMA_GUIADO}")
            pagina.locator("[data-guided='catalog']").first.wait_for(state="visible", timeout=25000)
            pagina.goto(f"{base_url}/estudio.html?programa=tai#inicio")
            pagina.wait_for_timeout(1500)
            actual = pagina.evaluate("location.hash")
            h1 = " | ".join(texto.strip() for texto in pagina.locator("h1").all_inner_texts()[:2])
            inicio_visible = pagina.locator("#plan-title").count() > 0 and pagina.locator("#plan-title").first.is_visible()
            if actual != "#inicio" or not inicio_visible:
                raise AssertionError(f"desde #tema/{TEMA_GUIADO} a #inicio acaba en hash={actual!r} vista={h1!r}, Inicio no visible")
            return f"#tema/{TEMA_GUIADO} -> #inicio correcto"

        base.paso(F, "cambio directo de hash desde un tema abierto a #inicio", hash_desde_tema)
        base.paso(F, "sin errores de consola ni peticiones fallidas", lambda: sin_errores_extra(errores, fallos, F))
    finally:
        contexto.close()


# ---------- Flujo 10 ----------
PAGINAS = (
    ("/tai/", "TAI", "tai", "tai-2026", "Practicar TAI gratis", "Oposiciones TAI 2026"),
    ("/gsi/", "GSI", "gsi", "gsi-2026", "Practicar GSI gratis", "Oposiciones GSI 2026"),
    ("/cyl/", "CyL", "cyl", "cyl-soporte-2026", "Practicar Soporte CyL gratis", "Soporte Informático"),
)


def flujo_paginas(browser, base_url):
    for ruta, nombre, slug, programa, texto_cta, titulo_esperado in PAGINAS:
        F = f"10 Pagina {nombre}"
        errores, fallos = [], []
        contexto, pagina = nuevo_contexto_extra(browser, 1280, errores, fallos)
        try:
            def cargar():
                respuesta = pagina.goto(f"{base_url}{ruta}")
                if respuesta is None or respuesta.status != 200:
                    raise AssertionError(f"HTTP {getattr(respuesta, 'status', None)}")
                pagina.wait_for_timeout(250)
                titulo = pagina.title()
                if titulo_esperado not in titulo:
                    raise AssertionError(f"title={titulo!r}, esperado que contenga {titulo_esperado!r}")
                h1 = pagina.locator("h1").first.inner_text().strip()
                if not h1:
                    raise AssertionError("h1 vacio")
                cta = pagina.locator(f"a.btn.lime[href='../estudio.html?programa={slug}']").first
                cta.wait_for(state="visible")
                etiqueta = " ".join(cta.inner_text().split())
                if etiqueta != texto_cta:
                    raise AssertionError(f"CTA={etiqueta!r}, esperado {texto_cta!r}")
                partes = [medir_scroll(pagina, "landing 1280px")]
                pagina.set_viewport_size({"width": 390, "height": 900})
                pagina.wait_for_timeout(250)
                partes.append(medir_scroll(pagina, "landing 390px"))
                pagina.set_viewport_size({"width": 1280, "height": 900})
                pagina.wait_for_timeout(150)
                return f"{titulo!r}; h1={h1[:60]!r}; CTA={etiqueta!r}; " + "; ".join(partes)

            base.paso(F, f"abre {ruta} con CTA y sin scroll horizontal a 390/1280", cargar)

            def cta_estudio():
                cta = pagina.locator(f"a.btn.lime[href='../estudio.html?programa={slug}']").first
                cta.click()
                pagina.wait_for_url(f"**/estudio.html?programa={slug}")
                base.esperar_visible(pagina, "#plan-title")
                valor = pagina.evaluate(f"localStorage.getItem('{base.CLAVE_PROGRAMA}')")
                if valor != programa:
                    raise AssertionError(f"{base.CLAVE_PROGRAMA}={valor!r}, esperado {programa!r}")
                partes = [medir_scroll(pagina, "estudio 1280px")]
                pagina.set_viewport_size({"width": 390, "height": 900})
                pagina.wait_for_timeout(250)
                partes.append(medir_scroll(pagina, "estudio 390px"))
                pagina.set_viewport_size({"width": 1280, "height": 900})
                pagina.wait_for_timeout(150)
                return f"programa={valor}; " + "; ".join(partes)

            base.paso(F, f"CTA lleva a estudio.html?programa={slug} y selecciona {programa}", cta_estudio)
            base.paso(F, "sin errores de consola ni peticiones fallidas", lambda: sin_errores_extra(errores, fallos, F))
        finally:
            contexto.close()


# ---------- Flujo 11 ----------
def flujo_layout_ampliado(browser, base_url):
    rutas = (
        ("#inicio", "#plan-title", "Inicio"),
        ("#tests", "form select[name='count']", "Tests"),
        ("#progreso", "#export", "Progreso"),
        ("#temas", ".guided-catalog-head", "catalogo Temas"),
        (f"#tema/{TEMA_GUIADO}", "[data-guided='catalog']", f"tema {TEMA_GUIADO}"),
    )
    for ancho in (390, 1280):
        F = f"11 Layout ampliado {ancho}px"
        errores, fallos = [], []
        contexto, pagina = nuevo_contexto_extra(browser, ancho, errores, fallos)
        try:
            for hash_, selector, nombre in rutas:
                def revisar(hash_=hash_, selector=selector, nombre=nombre):
                    pagina.goto(f"{base_url}/estudio.html?programa=tai{hash_}")
                    pagina.locator(selector).first.wait_for(state="visible", timeout=25000)
                    pagina.wait_for_timeout(250)
                    return medir_scroll(pagina, nombre)

                base.paso(F, f"sin scroll horizontal en {nombre} ({hash_})", revisar)
            base.paso(F, "sin errores de consola ni peticiones fallidas", lambda: sin_errores_extra(errores, fallos, F))
        finally:
            contexto.close()


def main():
    if not (base.WEB / "estudio.html").exists():
        print(f"No encuentro {base.WEB}/estudio.html", file=sys.stderr)
        return 2
    servidor, base_url = base.servir()
    print(f"Servidor loopback: {base_url} (raiz {base.WEB})", flush=True)
    flujos = (
        base.flujo_cta, base.flujo_plan, base.flujo_diagnostico, base.flujo_test_rapido, base.flujo_hash, base.flujo_layout,
        flujo_diagnostico_persistente, flujo_plan_backup, flujo_navegacion, flujo_paginas, flujo_layout_ampliado,
    )
    try:
        with sync_playwright() as p:
            navegador = p.chromium.launch(channel="msedge", headless=True)
            try:
                for flujo in flujos:
                    errores = []
                    try:
                        if flujo is base.flujo_layout:
                            flujo(navegador, base_url, errores)
                        elif flujo is flujo_paginas:
                            flujo(navegador, base_url)
                        elif flujo is flujo_layout_ampliado:
                            flujo(navegador, base_url)
                        else:
                            flujo(navegador, base_url, errores)
                    except Exception as exc:  # noqa: BLE001
                        base.RESULTADOS.append((flujo.__name__, "flujo abortado", False, f"{type(exc).__name__}: {exc}"))
                        print(f"FAIL | {flujo.__name__} | flujo abortado | {exc}", flush=True)
            finally:
                navegador.close()
    finally:
        servidor.shutdown()
        servidor.server_close()

    total = len(base.RESULTADOS)
    fallos = [r for r in base.RESULTADOS if not r[2]]
    print(f"\nResumen: {total - len(fallos)}/{total} pasos PASS, {len(fallos)} FAIL", flush=True)
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
