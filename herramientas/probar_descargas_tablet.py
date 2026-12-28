"""Prueba en Edge las descargas, el visor, la corrección y el borrado en modo avión."""

import argparse
import json
import re
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Event, Thread
from urllib.parse import urljoin

from playwright.sync_api import expect, sync_playwright

from servir_tablet import PublishedFiles


class TestServer(PublishedFiles):
    unavailable = set()
    removed = set()
    replaced = {}
    dropped = set()
    held = set()
    release = Event()

    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path.split("?", 1)[0] in self.held:
            self.release.wait(90)  # Conexión abierta que no contesta.
            self.close_connection = True
            return
        if self.path.split("?", 1)[0] in self.dropped:
            self.close_connection = True  # Sin respuesta: fallo de red.
            return
        if self.path.split("?", 1)[0] in self.unavailable:
            self.send_error(503)
            return
        if self.path.split("?", 1)[0] in self.removed:
            self.send_error(404)
            return
        body = self.replaced.get(self.path.split("?", 1)[0])
        if body is not None:
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript" if self.path.split("?", 1)[0].endswith(".mjs")
                             else "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


def download_catalog(context, url, manifest):
    """El índice partido nombra el catálogo en downloadsFile; el antiguo lo trae dentro."""
    if "downloads" in manifest:
        return manifest["downloads"]
    return context.request.get(urljoin(url, "estudio-datos/" + manifest["downloadsFile"])).json()


def wait_ready(page):
    expect(page.locator("main h1").first).to_be_visible(timeout=20000)
    page.wait_for_function("() => document.querySelector('#primary-nav') && !document.querySelector('#primary-nav').hasAttribute('inert')")


def leave_session(page):
    if not page.evaluate("() => document.body.hasAttribute('data-sesion')"):
        return
    for selector in ("#exit-session", "#exit-case", "#exit-exam", "#end-practice"):
        button = page.locator(selector)
        if button.count() and button.first.is_visible():
            button.first.click()
            page.wait_for_function("() => !document.body.hasAttribute('data-sesion')")
            expect(page.locator("main h1").first).to_be_visible(timeout=20000)
            return


def open_view(page, view):
    leave_session(page)
    wait_ready(page)
    # En escritorio la barra lateral también tiene accesos directos.
    direct = page.locator(f'#primary-nav [data-view="{view}"]')
    if view in ("home", "guided", "study", "review") or direct.is_visible():
        direct.click()
        return
    page.locator("#mas-toggle").click()
    tile = page.locator(f'#mas-sheet [data-view="{view}"]')
    expect(tile).to_be_visible()
    tile.evaluate("el => el.click()")


def open_downloads(page):
    if page.get_by_role("heading", name="Descargas", exact=True).is_visible():
        return
    leave_session(page)
    wait_ready(page)
    if page.get_by_role("heading", name="Descargas", exact=True).is_visible():
        return
    open_view(page, "downloads")
    expect(page.get_by_role("heading", name="Descargas", exact=True)).to_be_visible()


def tab(page, kind):
    section = "caso" if kind == "escrito" else kind
    page.locator(f'[data-download-tab="{section}"]').click()
    if section == "caso":
        page.locator("#download-kind").select_option(kind)


def save(page, pack_id, kind, query=""):
    page.locator("#show-catalog").click()
    tab(page, kind)
    page.locator("#download-query").fill(query)
    before = page.locator(f'#download-results [data-pack-card="{pack_id}"]')
    before.locator('[data-pack-action="download"]').click()
    expect(before.get_by_text("Listo sin conexión")).to_be_visible(timeout=30000)
    return before


def gestures(page, context):
    viewer = page.locator("#question-pdf study-pdf")
    viewport = viewer.locator(".pdf-paper")
    start = viewer.get_attribute("data-start")
    expect(viewer.locator(f'canvas[aria-label="Página {start}"]')).to_be_visible(timeout=20000)
    bounds = viewport.bounding_box()
    page.mouse.move(bounds["x"] + bounds["width"] / 2, bounds["y"] + bounds["height"] / 2)
    page.mouse.wheel(0, 900)
    expect(viewer).not_to_have_attribute("data-current-page", start)
    expect(viewer).to_have_attribute("data-controls-hidden", "")
    bounds = viewport.bounding_box()
    zoom = viewer.evaluate("node => node.zoom")
    position = viewer.evaluate("node => { const p=node.paper; return node.anchorAt(p.clientWidth/2,80); }")
    cdp = context.new_cdp_session(page)
    center_x = int(bounds["x"] + bounds["width"] / 2)
    center_y = int(bounds["y"] + 80)
    def touch(stage, spacing):
        points = [] if stage == "touchEnd" else [{"x": center_x - spacing, "y": center_y, "id": 1},
                                                        {"x": center_x + spacing, "y": center_y, "id": 2}]
        cdp.send("Input.dispatchTouchEvent", {"type": stage, "touchPoints": points})
    touch("touchStart", 50)
    for spacing in (60, 75, 90):
        touch("touchMove", spacing)
    touch("touchEnd", 0)
    assert viewer.evaluate("node => node.zoom") > zoom * 1.5
    anchor = viewer.evaluate("node => { const p=node.paper; return node.anchorAt(p.clientWidth/2,80); }")
    assert position["page"] == anchor["page"] and abs(position["fraction"] - anchor["fraction"]) < .1, (position, anchor)
    assert page.evaluate("visualViewport.scale") == 1
    page.mouse.click(center_x, center_y)
    expect(viewer).not_to_have_attribute("data-controls-hidden", "")
    viewer.locator(".pdf-menu summary").click()
    viewer.get_by_role("button", name="Ajustar página").click()
    assert viewer.evaluate("node => node.zoom") <= 1
    expect(viewer).to_have_attribute("data-current-page", str(anchor["page"]))
    assert viewer.evaluate("node => node.anchorAt(0, 0).fraction") < .02
    assert viewer.locator("canvas").count() < 7


def run(browser, url, output):
    context = browser.new_context(viewport={"width": 1024, "height": 768}, has_touch=True, reduced_motion="reduce")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    manifest = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    theme_pack = next(pack for pack in download_catalog(context, url, manifest) if pack["id"] == "tema-b1-t01")
    theme_count = theme_pack["count"]
    rows = context.request.get(urljoin(url, f'estudio-datos/{theme_pack["file"]}')).json()["rows"]
    question = rows[0]
    assert any(q.get("collectionAuthor") == "haddouche" for q in rows)
    page.goto(url)
    open_downloads(page)
    page.locator("#show-saved").click()
    expect(page.get_by_text("Aún no tienes descargas.")).to_be_visible()
    topic = save(page, "tema-b1-t01", "tema", "constitución")
    expect(topic.get_by_text(f"{theme_count} preguntas", exact=False)).to_be_visible()
    save(page, "bloque-b2", "bloque")
    save(page, "caso-sup4-supuesto-06", "caso", "recuperar el servicio")
    save(page, "escrito-csic-ciencia-datos-2026-buque", "escrito", "oceanográficos")
    context.set_offline(True)
    page.reload()
    open_downloads(page)
    expect(page.locator("#download-catalog")).to_be_hidden()
    expect(page.locator("#download-saved .download-row")).to_have_count(1)
    topic = page.locator('#download-saved [data-pack-card="tema-b1-t01"]')
    if output:
        page.screenshot(path=str(output / "descargas-tablet.png"))
    topic.locator('[data-pack-action="read"]').click()
    expect(page.locator("dialog study-pdf canvas").first).to_be_visible(timeout=20000)
    page.locator("dialog [data-next]").click()
    expect(page.locator('dialog input[type="number"]')).to_have_value("2")
    page.locator("dialog [data-close]").click()
    topic.locator('[data-pack-action="open"]').click()
    expect(page.locator(".session-position")).to_have_text(f"1 / {theme_count}")
    page.locator(f'[data-choice="{(question["c"] + 1) % len(question["o"])}"]').click()
    expect(page.locator(".answer-key-idea")).to_be_visible()
    if not page.locator("#question-pdf").is_visible():
        page.locator("#answer-pdf").click()
    expect(page.locator("#question-pdf canvas").first).to_be_visible(timeout=20000)
    left = page.locator("#question-flow").bounding_box()
    right = page.locator("#question-pdf").bounding_box()
    assert left["x"] < right["x"] and right["width"] > left["width"]
    if output:
        page.screenshot(path=str(output / "correccion-sin-red-tablet.png"))
    gestures(page, context)
    page.locator("#question-pdf .pdf-menu summary").click()
    page.locator("#question-pdf [data-text-mode]").click()
    expect(page.locator("#question-pdf .pdf-reflow")).to_be_visible()
    page.locator("#question-pdf .pdf-menu summary").click()
    page.locator("#question-pdf [data-text-mode]").click()
    expect(page.locator("#question-pdf canvas").first).to_be_visible(timeout=20000)
    page.locator("#next").click()
    expect(page.locator(".session-position")).to_have_text(f"2 / {theme_count}")
    sheet = page.locator("#study-sheet")
    cells = sheet.locator("[data-index]")
    expect(cells).to_have_count(0)
    sheet.locator("summary").click()
    expect(cells).to_have_count(100)
    sheet.locator('[data-sheet-filter="bad"]').click()
    expect(cells).to_have_count(1)
    expect(cells).to_have_attribute("data-index", "0")
    sheet.locator('[data-sheet-filter="all"]').click()
    sheet.locator("select").select_option(index=(theme_count - 1) // 100)
    expect(cells.last).to_have_attribute("data-index", str(theme_count - 1))
    cells.last.click()
    expect(page.locator(".session-position")).to_have_text(f"{theme_count} / {theme_count}")
    sheet.locator("select").select_option(index=0)
    sheet.locator('[data-index="1"]').click()
    expect(page.locator(".session-position")).to_have_text(f"2 / {theme_count}")
    sheet.locator("summary").click()
    expect(cells).to_have_count(0)
    page.reload()
    wait_ready(page)
    open_view(page, "home")
    expect(page.locator("#resume-practice")).to_contain_text("pregunta 2", timeout=15000)
    page.locator("#resume-practice").click()
    expect(page.locator(".session-position")).to_have_text(f"2 / {theme_count}")
    if not page.locator("#answer-pdf").is_visible():
        page.locator("#question-more summary").click()
    page.locator("#answer-pdf").click()
    expect(page.locator("#question-pdf canvas").first).to_be_visible(timeout=20000)
    open_downloads(page)
    tab(page, "tema")
    page.locator("#show-saved").click()
    topic.locator('[data-pack-action="short"]').click()
    expect(page.locator(".session-position")).to_have_text("1 / 15")
    open_downloads(page)
    expect(topic.locator('[data-pack-action="open"]')).to_contain_text("2")
    for _ in range(2):
        topic.get_by_text("Gestionar", exact=True).click()
        topic.locator('[data-pack-action="missed"]').click()
        expect(page.locator(".session-position")).to_have_text("1 / 1")
        page.locator(f'[data-choice="{question["c"]}"]').click()
        expect(page.locator(".answer-key-idea")).to_be_visible()
        expect(page.locator("#next")).to_be_visible()
        open_downloads(page)
    expect(topic.locator('[data-pack-action="missed"]')).to_have_count(0)
    tab(page, "bloque")
    pack = page.locator('[data-pack-card="bloque-b2"]')
    pack.locator('[data-pack-action="open"]').click()
    expect(page.locator(".session-position")).not_to_have_text("1 / 15")
    expect(page.locator('[data-choice="0"]')).to_be_visible()
    open_downloads(page)
    tab(page, "caso")
    page.locator('[data-pack-card="caso-sup4-supuesto-06"] [data-pack-action="open"]').click()
    expect(page.locator(".case-guide")).to_contain_text("diferencial")
    page.locator("#start-case").click()
    expect(page.locator(".session-position")).to_have_text("1 / 36")
    page.locator("#show-case-context").click()
    expect(page.locator("#case-inline")).to_have_attribute("open", "")
    expect(page.locator("#question-flow")).to_contain_text("Cómo plantear el supuesto")
    page.locator('[data-choice="0"]').click()
    page.locator("#next").click()
    expect(page.locator(".session-position")).to_have_text("2 / 36")
    page.locator("#exit-case").click()
    expect(page.get_by_role("heading", name="Descargas", exact=True)).to_be_visible()
    page.locator('[data-pack-card="caso-sup4-supuesto-06"] [data-pack-action="open"]').click()
    page.locator("#start-case").click()
    expect(page.locator(".session-position")).to_have_text("2 / 36")
    open_downloads(page)
    tab(page, "escrito")
    page.locator('[data-pack-card="escrito-csic-ciencia-datos-2026-buque"] [data-pack-action="open"]').click()
    page.locator(".case-solution summary").first.click()
    expect(page.locator(".case-solution[open] .reading").first).to_be_visible()
    open_downloads(page)
    tab(page, "tema")
    topic.get_by_text("Gestionar", exact=True).click()
    topic.locator('[data-pack-action="delete"]').click()
    expect(topic).to_have_count(0)
    remaining = page.evaluate('''async () => (await (await caches.open("opofuente-descargas-v1")).keys()).map(item => item.url)''')
    assert not any("b1-t01" in path for path in remaining)
    assert page.evaluate('''() => Boolean(JSON.parse(localStorage.getItem("opofuente-practicas-descargables-v1"))["tema-b1-t01"])''')
    expect(page.locator("#download-saved .download-row")).to_have_count(0)
    tab(page, "bloque")
    expect(page.locator("#download-saved .download-row")).to_have_count(1)
    assert not errors, errors
    context.close()


def interrupted(browser, url):
    context = browser.new_context()
    page = context.new_page()
    page.goto(url)
    open_downloads(page)
    page.locator("#show-saved").click()
    expect(page.get_by_text("Aún no tienes descargas.")).to_be_visible()
    TestServer.unavailable.add("/biblioteca/pdf/lecturas/b1-t01.pdf")
    try:
        page.locator("#show-catalog").click()
        page.locator("#download-query").fill("constitución")
        pack = page.locator('[data-pack-card="tema-b1-t01"]')
        pack.locator('[data-pack-action="download"]').click()
        expect(pack.locator(".pack-feedback")).to_contain_text("No se pudo guardar todo el material")
        expect(page.locator("#download-saved .download-row")).to_have_count(0)
        # Descarga reanudable: lo bajado se conserva bajo un registro parcial.
        state = page.evaluate('''async () => {
            const urls = async name => (await (await caches.open(name)).keys()).map(key => key.url);
            const index = await caches.open("opofuente-descargas-indice-v1");
            const records = await Promise.all((await index.keys()).map(async key => (await index.match(key)).json()));
            return { records, urls: await urls("opofuente-descargas-v1") };
        }''')
        assert [record["partial"] for record in state["records"]] == [True]
        assert set(state["urls"]) <= {asset["url"] for asset in state["records"][0]["assets"]}
        assert not any("/pdf/lecturas/b1-t01.pdf" in saved for saved in state["urls"])
    finally:
        TestServer.unavailable.clear()
    save(page, "tema-b1-t01", "tema", "constitución")
    context.close()


def failed_update(browser, url):
    """Se publica otra edición y «Actualizar» se corta: la anterior sigue abriendo sin red."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    page.goto(url)
    open_downloads(page)
    save(page, "tema-b1-t01", "tema", "constitución")
    manifest = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    catalog = download_catalog(context, url, manifest)
    pack = next(item for item in catalog if item["id"] == "tema-b1-t01")
    pdf = next(item for item in pack["pdfs"] if item["path"] == "pdf/lecturas/b1-t01.pdf")
    old, pdf["version"] = pdf["version"], "0" * len(pdf["version"])
    name = "descargas-" + "f" * 16 + ".json"
    previous = manifest["downloadsFile"]
    manifest.pop("downloads", None)
    manifest["downloadsFile"] = name
    TestServer.replaced.update({
        "/estudio-datos/indice.json": json.dumps(manifest).encode("utf-8"),
        "/estudio-datos/" + name: json.dumps(catalog).encode("utf-8"),
    })
    TestServer.unavailable.add("/biblioteca/pdf/lecturas/b1-t01.pdf")
    row = '#download-saved [data-pack-card="tema-b1-t01"]'

    def update():
        open_downloads(page)
        tab(page, "tema")
        page.locator("#show-saved").click()
        page.locator(row).get_by_text("Gestionar", exact=True).click()
        page.locator(f'{row} [data-pack-action="download"]').click()

    try:
        # Los 200 defectuosos no deben confirmar el índice ni quedarse en
        # caché HTTP. La copia anterior sigue abriendo al recargar sin red.
        path = "/estudio-datos/" + name
        for invalid in (b"<html>Acceso</html>", b'[{"id":', b'{"error":true}', b'[{}]'):
            TestServer.replaced[path] = invalid
            current = page.evaluate("""async () =>
                (await (await fetch("estudio-datos/indice.json", {cache: "no-cache"})).json()).downloadsFile""")
            assert current == previous, current
        context.set_offline(True)
        page.reload()
        open_downloads(page)
        tab(page, "tema")
        expect(page.locator(row).get_by_text("Listo sin conexión")).to_be_visible()
        context.set_offline(False)
        TestServer.replaced[path] = json.dumps(catalog).encode("utf-8")
        # La primera recarga sirve el índice guardado y deja el nuevo, con su catálogo, en caché.
        page.reload()
        wait_ready(page)
        page.wait_for_function("""async name => {
            for (const key of await caches.keys()) {
                if (!key.startsWith('opofuente-estudio-shell-')) continue;
                const saved = await (await caches.open(key)).match(new URL('estudio-datos/indice.json', location.href));
                if (saved && (await saved.json()).downloadsFile === name) return true;
            }
            return false;
        }""", arg=name)
        page.reload()
        update()
        expect(page.locator(f"{row} .pack-feedback")).to_contain_text("No se pudo guardar todo el material")
        context.set_offline(True)
        page.reload()
        open_downloads(page)
        tab(page, "tema")
        expect(page.locator(row).get_by_text("Listo sin conexión")).to_be_visible()
        page.locator(f'{row} [data-pack-action="read"]').click()
        expect(page.locator("dialog study-pdf canvas").first).to_be_visible(timeout=20000)
        page.locator("dialog [data-close]").click()
        context.set_offline(False)
        TestServer.unavailable.clear()
        page.reload()
        update()
        expect(page.locator("#notification")).to_contain_text("Descarga lista", timeout=30000)
        saved = page.evaluate('''async () => (await (await caches.open("opofuente-descargas-v1")).keys()).map(item => item.url)''')
        assert any(item.endswith("b1-t01.pdf?v=" + pdf["version"]) for item in saved), saved
        assert not any(item.endswith("lecturas/b1-t01.pdf?v=" + old) for item in saved), saved
    finally:
        TestServer.unavailable.clear()
        TestServer.replaced.clear()
    context.close()


def bulk_update(browser, url):
    """«Actualizar todas» se corta en el segundo tema, se reanuda y ambos abren sin red."""
    context = browser.new_context(viewport={"width": 1024, "height": 768})
    page = context.new_page()
    page.goto(url)
    open_downloads(page)
    ids = ("tema-b1-t01", "tema-b1-t02")
    save(page, ids[0], "tema", "constitución")
    save(page, ids[1], "tema")
    manifest = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    catalog = download_catalog(context, url, manifest)
    pdfs = []
    for identifier in ids:
        pack = next(item for item in catalog if item["id"] == identifier)
        pdf = next(item for item in pack["pdfs"] if item["path"].startswith("pdf/lecturas/"))
        pdf["version"] = "0" * len(pdf["version"])
        pdfs.append(pdf)
    name = "descargas-" + "e" * 16 + ".json"
    manifest.pop("downloads", None)
    manifest["downloadsFile"] = name
    TestServer.replaced.update({
        "/estudio-datos/indice.json": json.dumps(manifest).encode("utf-8"),
        "/estudio-datos/" + name: json.dumps(catalog).encode("utf-8"),
    })
    TestServer.unavailable.add("/biblioteca/" + pdfs[1]["path"])

    def device():
        open_downloads(page)
        tab(page, "tema")
        page.locator("#show-saved").click()

    def update_all(expected):
        button = page.locator("#download-update-all")
        expect(button).to_contain_text(f"Actualizar todas ({expected} · ")
        button.focus()
        page.keyboard.press("Enter")

    try:
        page.reload()
        wait_ready(page)
        page.wait_for_function("""async name => {
            for (const key of await caches.keys()) {
                if (!key.startsWith('opofuente-estudio-shell-')) continue;
                const saved = await (await caches.open(key)).match(new URL('estudio-datos/indice.json', location.href));
                if (saved && (await saved.json()).downloadsFile === name) return true;
            }
            return false;
        }""", arg=name)
        page.reload()
        device()
        expect(page.locator("#download-saved").get_by_text("Hay una edición nueva")).to_have_count(2)
        update_all(2)
        status = page.locator("#download-update-status")
        expect(status).to_contain_text("1 de 2 actualizadas", timeout=30000)
        expect(status).to_have_attribute("role", "status")
        assert page.evaluate("document.activeElement.id") == "download-update-status"
        expect(page.locator("#download-saved").get_by_text("Hay una edición nueva")).to_have_count(1)
        context.set_offline(True)
        page.reload()
        device()
        for identifier in ids:
            page.locator(f'#download-saved [data-pack-card="{identifier}"] [data-pack-action="read"]').click()
            expect(page.locator("dialog study-pdf canvas").first).to_be_visible(timeout=20000)
            page.locator("dialog [data-close]").click()
        context.set_offline(False)
        TestServer.unavailable.clear()
        page.reload()
        device()
        update_all(1)
        expect(status).to_contain_text("1 descarga actualizada", timeout=30000)
        expect(page.locator("#download-saved").get_by_text("Hay una edición nueva")).to_have_count(0)
        expect(page.locator("#download-update-all")).to_be_hidden()
        context.set_offline(True)
        page.reload()
        device()
        page.locator(f'#download-saved [data-pack-card="{ids[1]}"] [data-pack-action="read"]').click()
        expect(page.locator("dialog study-pdf canvas").first).to_be_visible(timeout=20000)
    finally:
        TestServer.unavailable.clear()
        TestServer.replaced.clear()
    context.close()


def topic_documents(browser, url):
    """Un botón por documento disponible, también en GSI sin lectura."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    page.goto(url)
    open_downloads(page)
    manifest = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    topics = {"b1-t01": "tai-2026", "cyl-c01": "cyl-soporte-2026", "g1-t01": "gsi-2026"}
    for topic, program in topics.items():
        page.locator("#show-catalog").click()
        page.locator("#download-group").select_option(program)
        save(page, "tema-" + topic, "tema", "constitución")
    save(page, "bloque-b1", "bloque")
    context.set_offline(True)
    page.reload()
    open_downloads(page)
    for topic, program in topics.items():
        row = page.locator(f'#download-saved [data-pack-card="tema-{topic}"]')
        documents = {"summary": "resumenes", "pdf": program}
        if topic == "g1-t01":
            expect(row.locator('[data-pack-action="read"]')).to_have_count(0)
        else:
            documents["read"] = "lecturas"
        for action, folder in documents.items():
            row.locator(f'[data-pack-action="{action}"]').click()
            viewer = page.locator("dialog study-pdf")
            expect(viewer.locator("canvas").first).to_be_visible(timeout=20000)
            assert f"/pdf/{folder}/{topic}.pdf?" in viewer.get_attribute("data-pdf")
            viewer.locator("[data-close]").click()

    # Un bloque completo no necesita volver a leer los JSON de tema.
    block = next(b["file"] for b in manifest["blocks"] if b["id"] == "b1")
    files = []
    page.on("request", lambda request: files.append(request.url.split("/")[-1]))
    open_view(page, "study")
    page.locator("details.study-more summary").click()
    page.locator('#study-form [name="block"]').select_option("b1")
    page.locator("#study-start").click()
    expect(page.locator(".session-position")).to_have_text("1 / 15")
    assert block in files and not any(name.startswith("descarga-tema-") for name in files), files
    context.close()


def old_download(browser, url, summary=False):
    """Una descarga a la que le falta un archivo ofrece «Actualizar» y sirve sin red."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    page.goto(url)
    open_downloads(page)
    save(page, "tema-b1-t01", "tema", "constitución")
    missing = page.evaluate('''async summary => {
        const index = await caches.open("opofuente-descargas-indice-v1");
        const [key] = await index.keys();
        const record = await (await index.match(key)).json();
        const asset = summary ? record.assets.find(item => item.url.includes("/pdf/resumenes/"))
            : record.assets.find(item => item.url.includes("/pdf-texto-"))
            ?? record.assets.find(item => item.url.includes("examenes"));
        record.assets = record.assets.filter(item => item !== asset);
        await index.put(key, new Response(JSON.stringify(record)));
        await (await caches.open("opofuente-descargas-v1")).delete(asset.url);
        return asset.url;
    }''', summary)
    row = '#download-saved [data-pack-card="tema-b1-t01"]'

    def manage():
        open_downloads(page)
        tab(page, "tema")
        page.locator("#show-saved").click()
        page.locator(row).get_by_text("Gestionar", exact=True).click()

    if summary:
        context.set_offline(True)
        page.reload()
        open_downloads(page)
        expect(page.locator(row)).to_be_visible()
        expect(page.locator(row + ' [data-pack-action="summary"]')).to_have_count(0)
        context.set_offline(False)
    page.reload()
    manage()
    page.locator(row).get_by_role("button", name="Actualizar").click()
    expect(page.locator("#notification")).to_contain_text("Descarga lista", timeout=30000)
    page.reload()
    manage()
    expect(page.locator(row).get_by_role("button", name="Actualizar")).to_have_count(0)
    context.set_offline(True)
    assert page.evaluate("async url => (await fetch(url)).ok", missing), missing
    if summary:
        page.reload()
        open_downloads(page)
        page.locator(row + ' [data-pack-action="summary"]').click()
        expect(page.locator("dialog study-pdf canvas").first).to_be_visible(timeout=20000)
        assert page.locator("dialog study-pdf").get_attribute("data-pdf").split("#")[0] == missing
    context.close()


def reading_position(browser, url):
    """El visor vuelve a la página donde se cerró; cada PDF guarda la suya."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    open_downloads(page)
    save(page, "tema-b1-t01", "tema", "constitución")
    number = page.locator('dialog input[type="number"]')
    notice = page.locator("dialog .pdf-resume p")
    restart = page.locator("dialog [data-restart]")

    def reopen(action="pdf"):
        open_downloads(page)
        tab(page, "tema")
        page.locator("#show-saved").click()
        page.locator(f'#download-saved [data-pack-card="tema-b1-t01"] [data-pack-action="{action}"]').click()
        expect(page.locator("dialog study-pdf canvas").first).to_be_visible(timeout=20000)

    reopen()
    expect(restart).to_be_hidden()
    number.fill("3")
    number.press("Enter")
    expect(page.locator("dialog study-pdf")).to_have_attribute("data-current-page", "3")
    page.keyboard.press("Escape")
    expect(page.locator("dialog")).to_have_count(0)
    page.reload()
    reopen()
    expect(notice).to_have_text("Continúas en la p. 3")
    expect(number).to_have_value("3")
    page.locator("dialog [data-close]").click()
    reopen("read")
    expect(restart).to_be_hidden()
    page.locator("dialog [data-close]").click()
    reopen()
    restart.focus()
    page.keyboard.press("Enter")
    expect(number).to_have_value("1")
    expect(restart).to_be_hidden()
    page.evaluate("() => window.opofuenteAtras()")
    expect(page.locator("dialog")).to_have_count(0)
    reopen()
    expect(restart).to_be_hidden()
    expect(number).to_have_value("1")
    text_position(page, number)
    assert not errors, errors
    context.close()


def text_position(page, number):
    """«Leer texto» conserva el párrafo leído al cambiar de letra, de ancho y de vista."""
    viewer = page.locator("dialog study-pdf")
    paper = viewer.locator(".pdf-paper")

    def mode():
        viewer.locator(".pdf-menu summary").click()
        viewer.locator("[data-text-mode]").click()

    def first():
        page.wait_for_timeout(250)
        return paper.evaluate("""paper => {
            const edge = paper.getBoundingClientRect().top;
            return [...paper.querySelectorAll(".pdf-reflow p")]
                .findIndex(p => p.getBoundingClientRect().bottom > edge + 1);
        }""")

    def zoom(button, times):
        for _ in range(times):
            viewer.locator(f"[data-{button}-main]").click()
            page.wait_for_timeout(60)

    number.fill("3")
    number.press("Enter")
    mode()
    expect(viewer.locator(".pdf-reflow p").first).to_be_visible()
    zoom("more", 2)
    paper.evaluate("paper => { paper.scrollTop = (paper.scrollHeight - paper.clientHeight) * .6; }")
    read = first()
    assert read > 0, read
    for button, times in (("more", 3), ("less", 3), ("less", 2), ("more", 2)):
        zoom(button, times)
        assert abs(first() - read) <= 1, (button, times, first(), read)
    for width, height in ((412, 800), (1100, 680)):
        page.set_viewport_size({"width": width, "height": height})
        assert abs(first() - read) <= 1, (width, first(), read)
    mode()
    expect(viewer.locator("canvas").first).to_be_visible(timeout=20000)
    mode()
    expect(viewer.locator(".pdf-reflow p").first).to_be_visible()
    assert abs(first() - read) <= 1, ("página y texto", first(), read)
    # Al cerrar se guarda la zona leída, no el principio de la página.
    page.keyboard.press("Escape")
    expect(page.locator("dialog")).to_have_count(0)
    places = page.evaluate("JSON.parse(localStorage.getItem('opofuente-pdf-posiciones-v1'))")
    assert places[-1][1] == 3 and places[-1][2] > .2, places


def retired_pack(browser, url):
    """Se publica otra edición y el pack cambia de nombre: el tema abre sin recargar."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    manifest = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    catalog = download_catalog(context, url, manifest)
    pack = next(item for item in catalog if item["id"] == "tema-b3-t07")
    old_file, new_file = pack["file"], "descarga-tema-b3-t07-" + "f" * 16 + ".json"
    body = context.request.get(urljoin(url, "estudio-datos/" + old_file)).body()
    page.goto(url)
    wait_ready(page)
    open_view(page, "guided")
    topic = page.locator('[data-guided="open"][data-value="b3-t07"]')
    expect(topic).to_be_visible(timeout=20000)
    pack["file"] = new_file
    name = "descargas-" + "e" * 16 + ".json"
    manifest.pop("downloads", None)
    manifest["downloadsFile"] = name
    TestServer.replaced.update({
        "/estudio-datos/indice.json": json.dumps(manifest).encode("utf-8"),
        "/estudio-datos/" + name: json.dumps(catalog).encode("utf-8"),
        "/estudio-datos/" + new_file: body,
    })
    TestServer.removed.add("/estudio-datos/" + old_file)
    try:
        with page.expect_response(lambda response: response.url.endswith(new_file)):
            topic.click()
        expect(page.locator('.route [data-guided="read"]').first).to_be_visible(timeout=20000)
    finally:
        TestServer.removed.clear()
        TestServer.replaced.clear()
    context.close()


def offline_practice(browser, url):
    """Sin red y con otra descarga, reanudar no borra la tanda que no puede cubrir."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    page.goto(url)
    open_view(page, "library")
    page.locator('[data-pdf-block="2"]').click()
    page.locator('.pdf-topic:has([data-practice="b3-t03"]) details.topic-more summary').click()
    page.locator('[data-practice="b3-t03"]').click()
    page.get_by_role("button", name="15 nuevas", exact=True).click()
    page.locator('[data-choice="0"]').click()
    page.locator("#next").click()
    expect(page.locator(".session-position")).to_have_text("2 / 15")
    open_downloads(page)
    save(page, "tema-b1-t01", "tema", "constitución")
    saved = page.evaluate('() => localStorage.getItem("opofuente-practica-v1")')
    context.set_offline(True)
    page.reload()
    wait_ready(page)
    open_view(page, "home")
    page.locator("#resume-practice").click()
    expect(page.locator("#notification")).to_contain_text("Queda guardada")
    assert page.evaluate('() => localStorage.getItem("opofuente-practica-v1")') == saved
    context.set_offline(False)
    page.reload()
    wait_ready(page)
    open_view(page, "home")
    page.locator("#resume-practice").click()
    expect(page.locator(".session-position")).to_have_text("2 / 15")
    context.close()


def flaky_practice(browser, url):
    """Con red aparente pero sin respuesta del banco, el tema descargado se practica."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    manifest = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    page.goto(url)
    open_downloads(page)
    save(page, "tema-b1-t01", "tema", "constitución")
    TestServer.dropped.update("/estudio-datos/" + block["file"] for block in manifest["blocks"])
    try:
        page.reload()
        open_view(page, "library")
        page.locator('[data-pdf-block="0"]').click()
        page.locator('.pdf-topic:has([data-practice="b1-t01"]) details.topic-more summary').click()
        page.locator('[data-practice="b1-t01"]').click()
        page.get_by_role("button", name="15 nuevas", exact=True).click()
        expect(page.locator(".session-position")).to_have_text("1 / 15")
        expect(page.locator("#notification")).to_contain_text("descargas")
    finally:
        TestServer.dropped.clear()
    context.close()


def imported_practice(browser, url):
    """En otro dispositivo las tandas importadas continúan; la de una descarga, al bajarla."""
    viewport = {"width": 1100, "height": 680}
    # Sin compartir ficheros, exportar descarga el archivo.
    no_share = "Object.defineProperty(Navigator.prototype, 'canShare', { value: undefined })"
    origin = browser.new_context(viewport=viewport, accept_downloads=True)
    origin.add_init_script(no_share)
    page = origin.new_page()
    page.goto(url)
    open_view(page, "library")
    page.locator('[data-pdf-block="2"]').click()
    page.locator('.pdf-topic:has([data-practice="b3-t03"]) details.topic-more summary').click()
    page.locator('[data-practice="b3-t03"]').click()
    page.get_by_role("button", name="15 nuevas", exact=True).click()
    page.locator('[data-choice="0"]').click()
    page.locator("#next").click()
    expect(page.locator(".session-position")).to_have_text("2 / 15")
    open_downloads(page)
    card = save(page, "tema-b1-t01", "tema", "constitución")
    card.locator('[data-pack-action="open"]').click()
    page.locator('[data-choice="0"]').click()
    page.locator("#next").click()
    expect(page.locator(".session-position")).to_have_text(re.compile(r"^2 / "))
    open_view(page, "progress")
    with page.expect_download() as exported:
        page.locator("#export").click()
    copy = Path(exported.value.path()).read_bytes()
    origin.close()

    target = browser.new_context(viewport=viewport)
    page = target.new_page()
    page.goto(url)
    wait_ready(page)
    open_view(page, "progress")
    page.locator("#import-file").set_input_files(
        {"name": "copia.json", "mimeType": "application/json", "buffer": copy})
    notice = page.locator("#import-pending")
    expect(notice.get_by_role("status")).to_contain_text("1 tanda a medias necesita")
    expect(notice.locator("button")).to_be_focused()
    # La de Tests continúa a la primera, sin recargar.
    open_view(page, "home")
    page.locator("#resume-practice").click()
    expect(page.locator(".session-position")).to_have_text("2 / 15")
    page.locator('[data-choice="0"]').click()
    page.locator("#next").click()
    expect(page.locator(".session-position")).to_have_text("3 / 15")
    open_view(page, "progress")
    page.locator("#import-file").set_input_files(
        {"name": "copia.json", "mimeType": "application/json", "buffer": copy})
    page.locator("#import-pending button").press("Enter")
    card = page.locator('[data-pack-card="tema-b1-t01"]')
    expect(card).to_contain_text("Tanda a medias · pregunta 2")
    expect(card.locator('[data-pack-action="download"]')).to_be_focused()
    card.locator('[data-pack-action="download"]').click()
    expect(card.get_by_text("Listo sin conexión")).to_be_visible(timeout=30000)
    target.set_offline(True)
    page.reload()
    wait_ready(page)
    open_downloads(page)
    page.locator("#show-saved").click()
    card.locator('[data-pack-action="open"]').click()
    expect(page.locator(".session-position")).to_have_text(re.compile(r"^2 / "))
    page.locator("#previous").click()
    expect(page.locator(".session-position")).to_have_text(re.compile(r"^1 / "))
    expect(page.locator('[data-choice="0"]')).to_be_disabled()
    target.close()


def hung_network(browser, url):
    """Red muda: se practica el tema descargado y se abre su PDF de otra edición."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    manifest = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    page.goto(url)
    open_downloads(page)
    save(page, "tema-b1-t01", "tema", "constitución")
    # La copia guardada pasa a ser de una edición anterior (otra ?v).
    page.evaluate("""async () => {
        const content = await caches.open('opofuente-descargas-v1');
        const index = await caches.open('opofuente-descargas-indice-v1');
        for (const key of await index.keys()) {
            const record = await (await index.match(key)).json();
            for (const asset of record.assets) {
                if (!asset.url.includes('.pdf?v=')) continue;
                const old = asset.url.replace(/v=.*/, 'v=0000');
                await content.put(old, await content.match(asset.url));
                await content.delete(asset.url);
                asset.url = old;
            }
            await index.put(key, new Response(JSON.stringify(record)));
        }
    }""")
    TestServer.release.clear()
    TestServer.held.update("/estudio-datos/" + block["file"] for block in manifest["blocks"])
    TestServer.held.update(f"/biblioteca/pdf/{folder}/b1-t01.pdf" for folder in ("tai-2026", "lecturas"))
    try:
        page.reload()
        open_downloads(page)
        page.locator("#show-saved").click()
        page.locator('#download-saved [data-pack-card="tema-b1-t01"] [data-pack-action="pdf"]').click()
        reader = page.locator("dialog.pdf-reader study-pdf")
        expect(reader.locator("canvas").first).to_be_visible(timeout=40000)
        expect(reader.locator(".pdf-resume p")).to_contain_text("edición anterior")
        reader.locator("[data-close]").click()
        open_view(page, "library")
        page.locator('[data-pdf-block="0"]').click()
        page.locator('.pdf-topic:has([data-practice="b1-t01"]) details.topic-more summary').click()
        page.locator('[data-practice="b1-t01"]').click()
        page.get_by_role("button", name="15 nuevas", exact=True).click()
        expect(page.locator(".session-position")).to_have_text("1 / 15", timeout=40000)
        expect(page.locator("#notification")).to_contain_text("descargas")
    finally:
        TestServer.held.clear()
        TestServer.release.set()
    context.close()


def leave_exam(browser, url):
    page = browser.new_page(viewport={"width": 1100, "height": 680})
    page.goto(url)
    expect(page.get_by_role("heading", name="Tu estudio de hoy", exact=True)).to_be_visible()
    open_view(page, "exam")
    page.locator('#exam-form select[name="count"]').select_option("15")
    page.get_by_role("button", name="Iniciar simulacro").click()
    page.locator('[data-choice="0"]').click()
    page.locator("#next").click()
    expect(page.locator(".session-position")).to_contain_text("2 / 15")
    page.locator("#exam-more summary").click()
    page.locator("#exit-exam").click()
    expect(page.locator("#resume-exam")).to_be_visible()
    page.reload()
    page.locator("#resume-exam").click()
    expect(page.locator(".session-position")).to_contain_text("2 / 15")
    expect(page.locator("#exam-sheet [data-index]")).to_have_count(0)
    page.locator("#exam-sheet summary").click()
    expect(page.locator('[data-index="0"]')).to_have_attribute("data-answered", "true")
    page.locator("#exam-sheet summary").click()
    expect(page.locator("#answer-pdf")).to_have_count(0)
    before = clock_seconds(page)
    suspend_clock(page)
    page.wait_for_function("before => { const [m,s] = document.querySelector('#clock').textContent.split(':'); "
                           "return m*60 + Number(s) <= before - 300; }", arg=before)
    assert abs(before - clock_seconds(page) - 300) <= 1
    page.close()


def clock_seconds(page):
    minutes, seconds = page.locator("#clock").inner_text().split(":")
    return int(minutes) * 60 + int(seconds)


def suspend_clock(page):
    """Cinco minutos en segundo plano, sin esperar cinco minutos de pared."""
    page.evaluate("""() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      const now = Date.now;
      Date.now = () => now() + 300000;
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    }""")


def repository_case(browser, url):
    context = browser.new_context(viewport={"width": 1100, "height": 680}, has_touch=True)
    page = context.new_page()
    page.goto(url)
    open_downloads(page)
    case_id = "caso-telegram-tai-2026-caso-01-enunciado"
    save(page, case_id, "caso", "diseño relacional y desarrollo sql")
    context.set_offline(True)
    page.reload()
    open_downloads(page)
    tab(page, "caso")
    selector = f'#download-saved [data-pack-card="{case_id}"] [data-pack-action="open"]'
    page.locator(selector).click()
    expect(page.locator("main h1")).to_contain_text("Diseño relacional y desarrollo SQL")
    expect(page.locator("#case-edition")).to_have_count(0)
    page.locator("#start-case").click()
    expect(page.locator(".session-position")).to_have_text("1 / 20")
    if not page.locator("#answer-pdf").is_visible():
        page.locator("#question-more summary").click()
    page.locator("#answer-pdf").click()
    expect(page.locator("#question-pdf canvas").first).to_be_visible(timeout=20000)
    page.locator('[data-choice="0"]').click()
    expect(page.locator(".answer-key-idea")).to_contain_text("optimiza")
    page.locator("#next").click()
    page.locator("#exit-case").click()
    page.locator(selector).click()
    expect(page.locator("#start-case")).to_have_text("Continuar · pregunta 2")
    # El cronómetro se conserva al ocultar, salir y recargar.
    page.locator("#case-timer").check()
    page.locator("#start-case").click()
    expect(page.locator("#clock")).to_have_text(re.compile(r"^(40:00|39:\d\d)$"))
    before = clock_seconds(page)
    suspend_clock(page)
    assert abs(before - clock_seconds(page)) <= 1
    page.locator("#exit-case").click()
    page.reload()
    open_downloads(page)
    tab(page, "caso")
    page.locator(selector).click()
    expect(page.locator("#case-timer")).to_be_checked()
    page.locator("#start-case").click()
    expect(page.locator("#clock")).to_have_text(re.compile(r"^(40:00|39:\d\d)$"))
    page.locator("#exit-case").click()
    # Edición anterior con una retirada, una inserción y dos cambios de orden.
    key = f"opofuente-{case_id}-v1"
    saved = page.evaluate("key => JSON.parse(localStorage.getItem(key))", key)
    ids = saved["questionIds"]
    old = {**saved, "index": len(ids), "questionIds": [ids[1], *ids[3:], "baja1", "baja2", ids[0]],
           "answers": {"0": 1}, "consulted": {"0": True}}
    for view in ("home", "cases", "downloads"):
        page.evaluate("([key, copy]) => localStorage.setItem(key, JSON.stringify(copy))", [key, old])
        page.reload()
        wait_ready(page)
        if view == "home":
            open_view(page, "home")
            page.locator("#resume-practice").click()
        else:
            if view == "cases":
                open_view(page, "cases")
                page.locator(f'[data-case="{saved["caseId"]}"]').click()
            else:
                open_downloads(page)
                tab(page, "caso")
                page.locator(selector).click()
            expect(page.locator("#start-case")).to_have_text("Continuar · pregunta 1")
            page.locator("#start-case").click()
        expect(page.locator(".session-position")).to_have_text(re.compile(r"^1 / 20(?: · \d{2}:\d{2})?$"))
        current = page.evaluate("key => JSON.parse(localStorage.getItem(key))", key)
        assert current["questionIds"] == ids
        assert current["answers"] == {"1": 1} and current["consulted"] == {"1": True}
        page.locator("#exit-case").click()
    page.evaluate("([key, copy]) => localStorage.setItem(key, JSON.stringify(copy))", [key, saved])
    # Borrar la descarga no borra el avance: Supuestos abre la misma copia.
    context.set_offline(False)
    page.reload()
    open_downloads(page)
    page.locator("#show-saved").click()
    tab(page, "caso")
    row = page.locator(f'#download-saved [data-pack-card="{case_id}"]')
    row.get_by_text("Gestionar", exact=True).click()
    row.locator('[data-pack-action="delete"]').click()
    expect(row).to_have_count(0)
    open_view(page, "cases")
    entry = page.locator(f'[data-case="{case_id.removeprefix("caso-")}"]')
    expect(entry).to_contain_text("En curso · preg. 2")
    entry.click()
    expect(page.locator("#start-case")).to_have_text("Continuar · pregunta 2")
    context.close()


def guided_study(browser, url, output):
    context = browser.new_context(viewport={"width": 1097, "height": 650}, has_touch=True, reduced_motion="reduce")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    expect(page.locator("main h1")).to_have_text("Tu estudio de hoy", timeout=20000)
    open_view(page, "library")
    page.locator('[data-pdf-block="2"]').click()
    expect(page.locator(".pdf-block-heading")).to_contain_text("Desarrollo")
    assert len(page.locator(".pdf-rows").evaluate("node => getComputedStyle(node).gridTemplateColumns.split(' ')")) >= 3
    if output:
        page.screenshot(path=str(output / "temario-por-bloques.png"))
    page.locator('.pdf-topic:has([data-practice="b3-t03"]) details.topic-more summary').click()
    page.locator('[data-practice="b3-t03"]').click()
    page.get_by_role("button", name="15 nuevas", exact=True).click()
    expect(page.locator(".session-position")).to_have_text("1 / 15")
    stem = page.locator(".question-title").inner_text()
    expect(page.locator("#question-pdf")).to_be_hidden()
    if not page.locator("#answer-pdf").is_visible():
        page.locator("#question-more summary").click()
    page.locator("#answer-pdf").click()
    viewer = page.locator("#question-pdf study-pdf")
    expect(viewer.locator("canvas").first).to_be_visible(timeout=20000)
    viewer.locator(".pdf-menu summary").tap()
    expect(viewer.locator(".pdf-menu")).to_have_attribute("open", "")
    viewer.locator(".pdf-paper").tap(position={"x": 40, "y": 170})
    expect(viewer.locator(".pdf-menu")).not_to_have_attribute("open", "")
    expect(viewer).not_to_have_attribute("data-controls-hidden", "")
    viewer.locator(".pdf-menu summary").tap()
    page.locator(".question-title").tap()
    expect(viewer.locator(".pdf-menu")).not_to_have_attribute("open", "")
    if output:
        page.screenshot(path=str(output / "consulta-antes-de-responder.png"))
    page.locator('[data-choice="0"]').click()
    expect(page.locator("#feedback-title")).to_be_visible()
    expect(viewer).to_be_visible()
    page.locator("#next").click()
    expect(page.locator("#question-pdf")).to_be_hidden()
    open_view(page, "home")
    page.locator("#resume-practice").click()
    expect(page.locator(".session-position")).to_have_text("2 / 15")
    open_view(page, "library")
    page.locator('.pdf-topic:has([data-practice="b3-t03"]) details.topic-more summary').click()
    page.locator('[data-practice="b3-t03"]').click()
    page.get_by_role("button", name="15 nuevas", exact=True).click()
    expect(page.get_by_role("heading", name="Tienes una tanda a medias")).to_be_visible()
    page.get_by_role("button", name="Empezar otra").click()
    expect(page.locator(".question-title")).not_to_have_text(stem)
    open_view(page, "study")
    page.locator("details.study-more summary").click()
    page.locator("#study-form").evaluate("form => form.dispatchEvent(new Event('change', {bubbles: true}))")
    expect(page.locator("#bank-coverage")).to_contain_text("con apartado concreto", timeout=15000)
    open_view(page, "priorities")
    page.locator("#priority-sort").select_option("changes")
    expect(page.locator(".program-change")).to_have_count(6)
    page.locator('[data-roadmap-track="desarrollo"]').click()
    expect(page.locator("#case-track")).to_have_value("desarrollo")
    page.locator("#cases-written").click()
    written = page.locator("[data-case]").first
    identifier = written.get_attribute("data-case")
    written.click()
    page.locator("#written-complete").click()
    expect(page.locator("#written-complete")).to_have_attribute("aria-pressed", "true")
    page.locator("#open-practice-back").click()
    page.locator("#case-status").select_option("done")
    expect(page.locator(f'[data-case="{identifier}"]')).to_contain_text("resuelto")
    assert not errors, errors
    context.close()


def guided_topic(browser, url, output):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, reduced_motion="reduce")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        index = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
        pack = next(item for item in download_catalog(context, url, index) if item["id"] == "tema-b3-t07")
        payload = context.request.get(urljoin(url, "estudio-datos/" + pack["file"])).json()
        route = payload["guided"]
        chapter = next(s for s in route["sections"] if s["title"] == "HTML para reconocer la intención")
        # La primera pregunta del control puede variar: se busca por su enunciado.
        preguntas_control = [q for q in payload["rows"] if q["id"] in set(chapter["questionIds"])]
        page.goto(url)
        open_downloads(page)
        save(page, pack["id"], "tema", "aplicaciones web")
        context.set_offline(True)
        page.reload()
        wait_ready(page)
        open_view(page, "home")
        page.locator('main [data-go="guided"]').first.tap()
        page.locator('[data-guided="open"][data-value="b3-t07"]').tap()
        page.locator(f'.route [data-guided="read"][data-value="{chapter["id"]}"]').tap()
        checkpoint = page.locator("#guided-checkpoint")
        expect(checkpoint).to_contain_text("5 preguntas")
        if output:
            checkpoint.scroll_into_view_if_needed()
            page.screenshot(path=str(output / "lectura-movil-sin-red.png"))
        checkpoint.locator('[data-guided="start"]').tap()
        enunciado = " ".join(page.locator(".guided-question h1.prompt").inner_text().split())
        actual = next((q for q in preguntas_control if " ".join(q["e"].split()) == enunciado), None)
        if actual is None:
            actual = next(q for q in preguntas_control if " ".join(q["e"].split()).startswith(enunciado[:60]))
        opcion_erronea = (actual["c"] + 1) % len(actual["o"])
        page.locator(f'.guided-question [data-choice="{opcion_erronea}"]').tap()
        expect(page.locator(".guided-correction")).to_be_visible()
        expect(page.get_by_role("heading", name="Tu respuesta: por qué no")).to_be_visible()
        page.locator("details.guided-distractors summary").tap()
        expect(page.locator("details.guided-distractors")).to_have_attribute("open", "")
        for button in page.locator(".guided button:visible").all():
            assert button.bounding_box()["height"] >= 44
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        if output:
            page.locator(".guided-correction").scroll_into_view_if_needed()
            page.screenshot(path=str(output / "control-movil-sin-red.png"))
        page.locator('[data-guided="pause"]').tap()
        expect(checkpoint).to_contain_text("1 de 5 respondidas")
        checkpoint.locator('[data-guided="start"]').tap()
        expect(page.locator(".guided-quiz-header")).to_contain_text("Pregunta 2 de 5")
        assert not errors, errors
    finally:
        context.close()


def retry_catalog(browser, url):
    """Una pestaña sin caché puede recuperar el catálogo sin volver a cargar la página."""
    context = browser.new_context(service_workers="block")
    page = context.new_page()
    index = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    path = "/estudio-datos/" + index["pdfTopicsFile"]
    TestServer.removed.add(path)
    try:
        page.goto(url)
        open_view(page, "guided")
        expect(page.locator('main [role="alert"]')).to_contain_text("catálogo de temas")
        TestServer.removed.remove(path)
        page.get_by_role("button", name="Reintentar").click()
        expect(page.locator('[data-guided="open"]').first).to_be_visible(timeout=20000)
    finally:
        TestServer.removed.discard(path)
        context.close()


def catalog_update(browser, url):
    """Dos pestañas con índice A pueden abrir Temas sin red aunque ya se sirva B."""
    context = browser.new_context()
    page = context.new_page()
    page.goto(url)
    wait_ready(page)
    page.wait_for_function("() => navigator.serviceWorker.controller")
    open_downloads(page)
    save(page, "tema-b3-t07", "tema", "aplicaciones web")
    page.reload()
    wait_ready(page)
    path = "/estudio-datos/indice.json"
    index = context.request.get(urljoin(url, path)).json()
    name = "pdf-catalogo-" + "e" * 16 + ".json"
    catalog = context.request.get(urljoin(url, "estudio-datos/" + index["pdfTopicsFile"])).body()
    TestServer.replaced[path] = json.dumps({**index, "pdfTopicsFile": name}).encode()
    TestServer.replaced["/estudio-datos/" + name] = catalog
    try:
        other = context.new_page()
        with other.expect_response("**/estudio-datos/indice.json") as first:
            other.goto(url)
        assert first.value.json()["pdfTopicsFile"] == index["pdfTopicsFile"]
        wait_ready(other)
        other.wait_for_function("""async name => {
          const saved = await caches.match("estudio-datos/indice.json");
          return saved && (await saved.json()).pdfTopicsFile === name;
        }""", arg=name)
        context.set_offline(True)
        for tab in (page, other):
            open_view(tab, "guided")
            tab.locator('[data-guided="open"][data-value="b3-t07"]').click()
            expect(tab.locator('.route [data-guided="read"]').first).to_be_visible(timeout=20000)
        with other.expect_response("**/estudio-datos/indice.json") as second:
            other.reload()
        assert second.value.json()["pdfTopicsFile"] == name
        open_view(other, "guided")
        expect(other.locator('[data-guided="open"]').first).to_be_visible(timeout=20000)
    finally:
        TestServer.replaced.clear()
        context.close()


def paper_selection(browser, url):
    """Impresión y arranque usan las mismas preguntas y distinguen las propuestas."""
    for exam, count, proposed in (("diputacion-huesca-tai-2026-ej1", 99, True),
                                  ("web:TSI_ejer_1_promo_jcyl_2016", 53, False)):
        page = browser.new_page()
        try:
            page.goto(url)
            open_view(page, "exam")
            origin = page.locator('#exam-form select[name="origin"]')
            origin.select_option(exam)
            if proposed:
                expect(page.locator("#exam-note")).to_contain_text("Respuesta orientativa")
            page.locator("#exam-printable").click()
            expect(page.locator(".print-questions > li")).to_have_count(count)
            if proposed:
                expect(page.locator("main h1")).to_contain_text("Práctica orientativa")
            page.locator("#print-back").click()
            origin.select_option(exam)
            page.get_by_role("button", name="Iniciar simulacro").click()
            expect(page.locator(".session-position")).to_contain_text(f"1 / {count}")
        finally:
            page.close()


def version_update(browser, url):
    """Publicar otra versión no rompe la página abierta: entra al pulsar «Actualizar»."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    wait_ready(page)
    page.wait_for_function("() => navigator.serviceWorker.controller")
    worker = context.request.get(urljoin(url, "estudio-sw.mjs")).text()
    current = re.search(r'opofuente-estudio-shell-v\d+', worker).group(0)
    following = current + "-prueba"
    open_downloads(page)
    save(page, "tema-b3-t07", "tema", "aplicaciones web")
    index = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    name = "pdf-catalogo-" + "f" * 16 + ".json"
    path = "/estudio-datos/" + name
    catalog = context.request.get(urljoin(url, "estudio-datos/" + index["pdfTopicsFile"])).body()
    TestServer.replaced["/estudio-datos/indice.json"] = json.dumps({**index, "pdfTopicsFile": name}).encode()
    TestServer.removed.add(path)
    TestServer.replaced["/estudio-sw.mjs"] = worker.replace(current, following).encode("utf-8")
    shells = """async () => (await caches.keys()).filter(key => key.startsWith('opofuente-estudio-shell-')).sort()"""

    def wait_shells(expected, timeout=10):
        fin = time.time() + timeout
        current_shells = None
        while True:
            try:
                current_shells = page.evaluate(shells)
            except Exception:
                current_shells = None
            if current_shells == expected or time.time() >= fin:
                assert current_shells == expected, (current_shells, expected)
                return
            page.wait_for_timeout(100)
    try:
        # La instalación incompleta no debe sustituir a la activa.
        page.evaluate("""async () => {
          const reg = await navigator.serviceWorker.ready;
          reg.addEventListener("updatefound", () => { window.candidate = reg.installing; }, { once: true });
          await reg.update();
        }""")
        page.wait_for_function("() => window.candidate?.state === 'redundant'")
        context.set_offline(True)
        page.reload()
        open_view(page, "guided")
        page.locator('[data-guided="open"][data-value="b3-t07"]').click()
        expect(page.locator('.route [data-guided="read"]').first).to_be_visible(timeout=20000)
        context.set_offline(False)
        TestServer.removed.remove(path)
        TestServer.replaced[path] = catalog
        other = context.new_page()
        other.on("pageerror", lambda error: errors.append(str(error)))
        other.goto(url)
        wait_ready(other)
        other.evaluate("() => { window.sinRecargar = true; }")
        page.reload()
        wait_ready(page)
        open_view(page, "home")
        expect(page.locator("#app-update")).to_be_visible(timeout=30000)
        wait_shells([current, following])
        with page.expect_navigation():
            page.locator("#app-update").click()
        wait_ready(page)
        wait_shells([following])
        expect(page.locator("#app-update")).to_have_count(0)
        # La otra pestaña no se recarga sola y sigue abriendo Temas y el temario.
        assert other.evaluate("() => window.sinRecargar === true")
        open_view(other, "guided")
        expect(other.locator('[data-guided="open"]').first).to_be_visible(timeout=20000)
        assert not errors, errors
    finally:
        TestServer.removed.discard(path)
        TestServer.replaced.clear()
        context.close()


def blank_questions(browser, url):
    """«Saltar» y «Terminar» en la última no cierran la tanda con preguntas en blanco."""
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    page.goto(url)
    open_view(page, "library")
    page.locator('[data-pdf-block="2"]').click()
    page.locator('.pdf-topic:has([data-practice="b3-t03"]) details.topic-more summary').click()
    page.locator('[data-practice="b3-t03"]').click()
    page.get_by_role("button", name="15 nuevas", exact=True).click()
    position = page.locator(".session-position")
    page.locator('[data-choice="0"]').click()
    expect(page.locator("#feedback-title")).to_be_visible()

    def last():
        if not page.locator('#study-sheet [data-index="14"]').is_visible():
            page.locator("#study-sheet summary").click()
        page.locator('#study-sheet [data-index="14"]').click()
        expect(position).to_have_text("15 / 15")

    last()
    page.keyboard.press("s")
    expect(position).to_have_text("2 / 15")
    last()
    page.locator('[data-choice="0"]').click()
    expect(page.locator("#next")).to_have_text("Terminar")
    saved = page.evaluate('() => localStorage.getItem("opofuente-practica-v1")')
    dialog = page.locator("dialog[open]")
    page.locator("#next").click()
    expect(dialog).to_contain_text("Quedan 13 sin responder")
    page.keyboard.press("Escape")
    expect(dialog).to_have_count(0)
    expect(position).to_have_text("15 / 15")
    assert json.loads(page.evaluate('() => localStorage.getItem("opofuente-practica-v1")'))["state"]["answers"] \
        == json.loads(saved)["state"]["answers"]
    page.locator("#next").click()
    dialog.get_by_role("button", name="Volver a la primera").click()
    expect(position).to_have_text("2 / 15")
    last()
    page.locator("#next").click()
    dialog.get_by_role("button", name="Terminar").click()
    expect(page).to_have_title(re.compile("Corrección"))
    assert page.evaluate('() => localStorage.getItem("opofuente-practica-v1")') is None
    context.close()


def written_practice(browser, url):
    """«Practicar» en Simulacros abre el supuesto escrito descargado, también sin red."""
    case_id = "abierto-ua-infra-seguridad-c11-25-ej2"
    context = browser.new_context(viewport={"width": 1100, "height": 680})
    page = context.new_page()
    index = context.request.get(urljoin(url, "estudio-datos/indice.json")).json()
    pack = next(item for item in download_catalog(context, url, index) if item["id"] == "escrito-" + case_id)
    page.goto(url)

    def practise():
        open_view(page, "library")
        open_view(page, "exam")
        button = page.locator(f'[data-archive-practice="{case_id}"]')
        expect(page.locator(".archive-item").first).to_be_visible(timeout=20000)
        while not button.count():
            page.locator("#archive-more").click()
        button.click()
        expect(page).to_have_title(re.compile("Práctica escrita"))
        expect(page.locator("#open-practice-back")).to_be_visible()

    practise()
    open_downloads(page)
    save(page, pack["id"], "escrito", pack["title"])
    page.reload()
    wait_ready(page)
    practise()
    context.set_offline(True)
    page.reload()
    wait_ready(page)
    practise()
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url")
    parser.add_argument("--capturas", type=Path)
    args = parser.parse_args()
    if args.capturas:
        args.capturas.mkdir(parents=True, exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1", 0), TestServer) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        local = f"http://127.0.0.1:{server.server_port}/estudio.html"
        browser = pw.chromium.launch(channel="msedge")
        try:
            run(browser, args.url or local, args.capturas)
            interrupted(browser, local)
            failed_update(browser, local)
            bulk_update(browser, local)
            old_download(browser, local)
            old_download(browser, local, summary=True)
            topic_documents(browser, local)
            reading_position(browser, local)
            retired_pack(browser, local)
            offline_practice(browser, local)
            imported_practice(browser, local)
            flaky_practice(browser, local)
            hung_network(browser, local)
            leave_exam(browser, local)
            blank_questions(browser, local)
            written_practice(browser, local)
            retry_catalog(browser, local)
            catalog_update(browser, local)
            paper_selection(browser, local)
            version_update(browser, local)
            repository_case(browser, local)
            guided_study(browser, local, args.capturas)
            guided_topic(browser, args.url or local, args.capturas)
        finally:
            browser.close()
            server.shutdown()
    print("Descargas, PDF continuo, tandas, supuestos, simulacros y recorrido móvil sin conexión verificados.")


if __name__ == "__main__":
    main()
