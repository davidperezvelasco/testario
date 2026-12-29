"""Abre la academia en localhost, con la interfaz anterior disponible desde el menú."""

import argparse
from functools import partial
from html import escape
from io import BytesIO
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import sqlite3
import subprocess
import sys
from urllib.error import URLError
from urllib.parse import parse_qs, urlsplit
from urllib.request import urlopen
import webbrowser

from rag_local import DEFAULT_DB, search
from rag_telegram import (
    DEFAULT_DB_PATH as DEFAULT_TELEGRAM_DB,
    search_with_fallback as _search_telegram_with_fallback,
)

ROOT = Path(__file__).resolve().parents[1]


def allowed_roots():
    return tuple((ROOT / name).resolve() for name in ("app", "biblioteca"))


def search_telegram(db_path, query, exam="", limit=12):
    """Busca en el índice Telegram FTS5 en solo lectura reutilizando rag_telegram."""
    return _search_telegram_with_fallback(db_path, query, exam=exam, limit=limit)


def _render_doc_cards(matches):
    cards = []
    for hit in matches:
        source = hit["path"]
        if hit["member"] >= 0:
            source += " · " + hit["name"]
        if hit["page"] is not None:
            source += " · p. " + str(hit["page"])
        if hit["anchor"]:
            source += " · " + hit["anchor"]
        tags = " · ".join(filter(None, (hit["exam"], hit["topic"], hit["matter"], hit["method"])))
        url = hit["official_url"]
        official_link = ""
        if url and urlsplit(url).scheme == "https":
            official_link = f'<p><a href="{escape(url, quote=True)}">Abrir fuente oficial</a></p>'
        cards.append(
            f"<article><h3>{escape(hit['title'])}</h3><p class=\"meta\">{escape(tags)}</p>"
            f"<blockquote>{escape(hit['excerpt'])}</blockquote><small>{escape(source)}</small>"
            f"{official_link}</article>"
        )
    return "".join(cards)


def _render_telegram_links(links):
    if not links:
        return ""
    items = []
    for raw_url in links:
        parsed = urlsplit(raw_url)
        if parsed.scheme.lower() in ("https", "http") and parsed.netloc:
            items.append(
                f'<a href="{escape(raw_url, quote=True)}" rel="noopener noreferrer">{escape(raw_url)}</a>'
            )
        else:
            items.append(f"<span>{escape(raw_url)}</span>")
    return '<p class="meta"><strong>Enlaces:</strong> ' + " · ".join(items) + "</p>"


def _render_telegram_cards(matches):
    cards = []
    for hit in matches:
        source_file = hit["source_file"]
        msg_id = hit["id"]
        title = f"{source_file}#{msg_id}" if msg_id else source_file
        date_text = hit["date"] or "Sin fecha"
        links_html = _render_telegram_links(hit["links"])
        attachments_html = ""
        if hit["attachments"]:
            joined = " · ".join(escape(att) for att in hit["attachments"])
            attachments_html = f'<p class="meta"><strong>Adjuntos:</strong> {joined}</p>'
        cards.append(
            f"<article><h3>{escape(title)}</h3>"
            f'<p class="meta"><span class="badge">Telegram</span> · '
            f"<strong>Examen:</strong> {escape(hit['exam'])} · "
            f"<strong>Fecha:</strong> {escape(date_text)}</p>"
            f"<blockquote>{escape(hit['extract'])}</blockquote>"
            f"<small><strong>Archivo fuente:</strong> {escape(source_file)}"
            + (f" · <strong>ID:</strong> {escape(msg_id)}" if msg_id else "")
            + "</small>"
            f"{links_html}{attachments_html}</article>"
        )
    return "".join(cards)


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".webmanifest": "application/manifest+json",
    }

    def end_headers(self):
        if "estudio" in self.path:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _host_allowed(self):
        expected_hosts = {f"{host}:{self.server.server_port}" for host in ("127.0.0.1", "localhost")}
        return self.headers.get("Host", "").lower() in expected_hosts

    def list_directory(self, path):
        self.send_error(404)
        return None

    def send_rag_page(self, query_string):
        if not self._host_allowed():
            self.send_error(404)
            return None
        query = parse_qs(query_string)
        terms = query.get("q", [""])[0][:400].strip()
        exam = query.get("exam", [""])[0]
        if exam not in ("TAI", "GSI"):
            exam = ""
        status = 200
        doc_matches = []
        doc_message = ""
        doc_error = False
        doc_available = DEFAULT_DB.is_file()
        tg_matches = []
        tg_message = ""
        tg_error = False
        tg_used_or = False
        tg_available = DEFAULT_TELEGRAM_DB.is_file()
        if terms:
            if doc_available:
                try:
                    doc_matches = search(DEFAULT_DB, terms, exam=exam)
                except (sqlite3.Error, OSError):
                    doc_error = True
                    doc_message = "El índice documental no está disponible."
                else:
                    if not doc_matches:
                        doc_message = "No se encontraron fragmentos documentales para esa consulta."
            else:
                doc_message = "El índice documental no está disponible."

            if tg_available:
                try:
                    tg_matches, tg_used_or = search_telegram(DEFAULT_TELEGRAM_DB, terms, exam=exam)
                except (sqlite3.Error, OSError):
                    tg_error = True
                    tg_message = "El índice de Telegram no está disponible."
                else:
                    if not tg_matches:
                        tg_message = "No se encontraron mensajes de Telegram para esa consulta."
                    elif tg_used_or:
                        tg_message = "Sin coincidencias exactas con todas las palabras; mostrando resultados con alguna."
            else:
                tg_message = "El índice de Telegram no está disponible."

            if (not doc_available and not tg_available) or (doc_error and (tg_error or not tg_available)) or (tg_error and not doc_available):
                status = 503
        elif not doc_available and not tg_available:
            status = 503
            doc_message = "No hay índices RAG disponibles."

        doc_cards = _render_doc_cards(doc_matches)
        tg_cards = _render_telegram_cards(tg_matches)
        options = "".join(
            f'<option value="{code}"{" selected" if code == exam else ""}>{label}</option>'
            for code, label in (("", "Todo el fondo"), ("TAI", "TAI"), ("GSI", "GSI"))
        )
        doc_count = f" ({len(doc_matches)})" if terms and doc_available and not doc_error else ""
        tg_count = f" ({len(tg_matches)})" if terms and tg_available and not tg_error else ""
        nav_html = (
            '<nav class="jump" aria-label="Secciones de resultados">'
            f'<a href="#documentos">Documentos{doc_count}</a> · '
            f'<a href="#telegram">Telegram{tg_count}</a>'
            "</nav>"
        )
        body = f"""<!doctype html>
<html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Buscar en el fondo · Testario</title>
<style>
:root {{color-scheme:light dark;font:100%/1.5 system-ui}}
body {{max-width:62rem;margin:2rem auto;padding:0 1rem}}
form {{display:flex;flex-wrap:wrap;gap:.65rem;align-items:end}}
label {{display:grid;gap:.2rem}} input,select,button {{font:inherit;padding:.45rem}}
input {{width:min(70vw,28rem)}} h2 {{font-size:1.3rem;margin-top:2rem}} h3 {{font-size:1.05rem;margin-bottom:.25rem}}
.jump {{margin:.9rem 0}}
.meta {{margin:.2rem 0 .45rem;overflow-wrap:anywhere}}
.badge {{display:inline-block;padding:.08rem .4rem;border:1px solid GrayText;border-radius:.3rem;font-size:.85rem}}
section {{margin-top:1.25rem}}
article {{border-top:1px solid GrayText;margin-top:1.1rem;padding-top:.45rem}}
blockquote {{white-space:pre-wrap;overflow-wrap:anywhere;margin:0 0 .55rem}}
small {{overflow-wrap:anywhere}}
</style>
<a href="/app/estudio.html">Volver a Testario</a>
<h1>Buscar en el fondo</h1>
<form action="/rag" method="get">
<label>Palabras <input type="search" name="q" value="{escape(terms, quote=True)}" required maxlength="400"></label>
<label>Oposición <select name="exam">{options}</select></label><button>Buscar</button>
</form>
{nav_html}
<section id="documentos" aria-labelledby="documentos-title">
<h2 id="documentos-title">Documentos{doc_count}</h2>
<p role="status">{escape(doc_message)}</p>
{doc_cards}
</section>
<section id="telegram" aria-labelledby="telegram-title">
<h2 id="telegram-title">Telegram{tg_count}</h2>
<p role="status">{escape(tg_message)}</p>
{tg_cards}
</section>
""".encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'")
        self.end_headers()
        return BytesIO(body)

    def send_head(self):
        if not self._host_allowed():
            self.send_error(404)
            return None
        request = urlsplit(self.path)
        if request.path == "/rag":
            return self.send_rag_page(request.query)
        if request.path == "/app/estudio.html" and (DEFAULT_DB.is_file() or DEFAULT_TELEGRAM_DB.is_file()):
            html = (ROOT / "app" / "estudio.html").read_bytes()
            marker = b'<h3 class="mas-group-title">Consulta</h3>'
            links = b'<a class="tile" href="/rag"><strong>Buscar en el fondo</strong></a>'
            if DEFAULT_TELEGRAM_DB.is_file():
                links += b'<a class="tile" href="/rag#telegram"><strong>Buscar en Telegram</strong></a>'
            html = html.replace(marker, marker + links, 1)
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            return BytesIO(html)
        ruta = Path(self.translate_path(request.path)).resolve()
        if not any(ruta.is_relative_to(permitida) for permitida in allowed_roots()):
            self.send_error(404)
            return None
        return super().send_head()


def open_browser(url):
    try:
        if os.name == "nt":
            os.startfile(url)
        else:
            webbrowser.open(url)
    except OSError:
        print(f"Abre esta dirección en tu navegador: {url}", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--puerto", type=int, default=8765)
    parser.add_argument("--sin-abrir", action="store_true")
    args = parser.parse_args()
    if not (ROOT / "app" / "estudio-datos" / "indice.json").is_file():
        subprocess.run([sys.executable, "-B", str(ROOT / "herramientas" / "publicar_estudio.py")],
                       cwd=ROOT, check=True)
    path = f"http://127.0.0.1:{args.puerto}/app/estudio.html"
    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.puerto), partial(Handler, directory=str(ROOT)))
    except OSError:
        try:
            with urlopen(path, timeout=3) as response:
                same_app = b"./estudio.mjs" in response.read(4096)
        except (URLError, TimeoutError):
            same_app = False
        if not same_app:
            raise SystemExit(f"No se puede usar el puerto {args.puerto}. Indica otro con --puerto.")
        print(path, flush=True)
        if not args.sin_abrir:
            open_browser(path)
        return
    with server:
        print(path, flush=True)
        if not args.sin_abrir:
            open_browser(path)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
