#!/usr/bin/env python3
"""Auditoría funcional y de UI de la web pública en publicacion/web."""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import socket
import socketserver
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any


ROOT_DEFAULT = Path(r"E:\Proyectos\Opofuente")
WEB_REL = Path("publicacion") / "web"
JSON_OUT_DEFAULT = Path(r"E:\OpoFuente-datos\rag\ui-publica-2026-12-29.json")
MD_OUT_DEFAULT = ROOT_DEFAULT / "informes" / "producto" / "ui-publica-2026-12-29.md"
CAPTURAS_DIR_DEFAULT = ROOT_DEFAULT / "informes" / "producto" / "capturas"

STATIC_ROUTES = [
    "/",
    "/tai/",
    "/gsi/",
    "/cyl/",
    "/estudio.html?programa=tai",
    "/estudio.html?programa=gsi",
    "/estudio.html?programa=cyl",
    "/legal.html",
]

OPOSICION_ROUTES = {
    "/tai/": "tai",
    "/gsi/": "gsi",
    "/cyl/": "cyl",
}

VIEWPORTS = [
    {"name": "mobile", "width": 390, "height": 844},
    {"name": "desktop", "width": 1280, "height": 800},
]


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> None:
        return None


class _HTMLAuditorParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.in_title = False
        self.in_noscript = False
        self.title_parts: list[str] = []
        self.in_h1 = False
        self.h1_parts: list[str] = []
        self.h1_list: list[str] = []
        self.in_jsonld = False
        self.jsonld_parts: list[str] = []
        self.jsonld_blocks: list[str] = []
        self.meta_description: str | None = None
        self.canonical: str | None = None
        self.og: dict[str, str] = {}
        self.links: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        t = tag.lower()
        if t == "title":
            self.in_title = True
        elif t == "noscript":
            self.in_noscript = True
        elif t == "h1" and not self.in_noscript:
            self.in_h1 = True
            self.h1_parts = []
        elif t == "meta":
            name = attr_map.get("name", "").lower()
            prop = attr_map.get("property", "").lower()
            content = attr_map.get("content", "")
            if name == "description" and self.meta_description is None:
                self.meta_description = content
            if prop.startswith("og:"):
                self.og[prop] = content
        elif t == "link":
            rel = {r.strip().lower() for r in attr_map.get("rel", "").split()}
            if "canonical" in rel and self.canonical is None:
                self.canonical = attr_map.get("href", "")
        elif t == "a":
            href = attr_map.get("href", "").strip()
            if href:
                self.links.append(href)
        elif t == "script":
            stype = attr_map.get("type", "").lower().strip()
            if stype == "application/ld+json":
                self.in_jsonld = True
                self.jsonld_parts = []

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "title":
            self.in_title = False
        elif t == "noscript":
            self.in_noscript = False
        elif t == "h1" and self.in_h1:
            self.in_h1 = False
            self.h1_list.append("".join(self.h1_parts).strip())
        elif t == "script" and self.in_jsonld:
            self.in_jsonld = False
            self.jsonld_blocks.append("".join(self.jsonld_parts).strip())

    def handle_data(self, data: str) -> None:
        if self.in_title:
            self.title_parts.append(data)
        if self.in_h1:
            self.h1_parts.append(data)
        if self.in_jsonld:
            self.jsonld_parts.append(data)

    @property
    def title(self) -> str:
        return "".join(self.title_parts).strip()


def _start_server(web_dir: Path) -> tuple[socketserver.TCPServer, int]:
    handler = functools.partial(_QuietHandler, directory=str(web_dir))
    socketserver.TCPServer.allow_reuse_address = True
    server = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def _fetch_http(url: str) -> tuple[int, dict[str, str], str]:
    opener = urllib.request.build_opener(_NoRedirectHandler())
    req = urllib.request.Request(url, headers={"User-Agent": "Opofuente-UI-Auditor/1.0"})
    try:
        with opener.open(req, timeout=10) as resp:
            status = resp.status
            headers = {k.lower(): v for k, v in resp.headers.items()}
            body = resp.read().decode("utf-8", errors="replace")
            return status, headers, body
    except urllib.error.HTTPError as exc:
        headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
        body = exc.read().decode("utf-8", errors="replace") if exc.fp else ""
        return exc.code, headers, body


def _is_internal_link(href: str) -> bool:
    if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
        return False
    parsed = urllib.parse.urlparse(href)
    return parsed.scheme == "" and parsed.netloc == ""


def _audit_static_route(base_url: str, route: str, link_cache: dict[str, int]) -> dict[str, Any]:
    url = f"{base_url}{route}"
    status, headers, body = _fetch_http(url)
    parser = _HTMLAuditorParser()
    parser.feed(body)

    jsonld_results: list[dict[str, Any]] = []
    for idx, raw in enumerate(parser.jsonld_blocks):
        try:
            parsed = json.loads(raw)
            jsonld_results.append({"index": idx, "valid": True, "type": parsed.get("@type") if isinstance(parsed, dict) else type(parsed).__name__})
        except json.JSONDecodeError as exc:
            jsonld_results.append({"index": idx, "valid": False, "error": str(exc)})

    internal_links = [h for h in parser.links if _is_internal_link(h)]
    broken_links: list[dict[str, Any]] = []
    checked_links = 0
    for href in sorted(set(internal_links)):
        resolved = urllib.parse.urljoin(url, href)
        resolved_no_frag, _ = urllib.parse.urldefrag(resolved)
        if resolved_no_frag not in link_cache:
            st, _, _ = _fetch_http(resolved_no_frag)
            link_cache[resolved_no_frag] = st
        checked_links += 1
        st = link_cache[resolved_no_frag]
        if st >= 400:
            broken_links.append({"href": href, "resolved": resolved_no_frag, "status": st})

    return {
        "route": route,
        "status": status,
        "location": headers.get("location"),
        "title": parser.title,
        "meta_description": parser.meta_description,
        "canonical": parser.canonical,
        "og": parser.og,
        "h1_count": len(parser.h1_list),
        "h1_texts": parser.h1_list,
        "jsonld": jsonld_results,
        "internal_links_checked": checked_links,
        "broken_internal_links": broken_links,
        "all_links": parser.links,
    }


def _launch_browser(pw: Any) -> tuple[Any, str]:
    errors: list[str] = []
    for label, kwargs in [
        ("chromium", {"headless": True}),
        ("msedge", {"channel": "msedge", "headless": True}),
        ("chrome", {"channel": "chrome", "headless": True}),
    ]:
        try:
            browser = pw.chromium.launch(**kwargs)
            return browser, label
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{label}: {exc}")
    raise RuntimeError("No se pudo iniciar ningún navegador Playwright (" + "; ".join(errors) + ")")


def _audit_playwright(base_url: str, capturas_dir: Path) -> dict[str, Any]:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        return {"available": False, "reason": f"Playwright no instalado: {exc}", "pages": []}

    capturas_dir.mkdir(parents=True, exist_ok=True)
    results: list[dict[str, Any]] = []
    browser_name = "unknown"

    try:
        with sync_playwright() as pw:
            browser, browser_name = _launch_browser(pw)
            try:
                for route in STATIC_ROUTES:
                    for vp in VIEWPORTS:
                        context = browser.new_context(viewport={"width": vp["width"], "height": vp["height"]})
                        page = context.new_page()
                        console_errors: list[str] = []
                        page_errors: list[str] = []

                        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
                        page.on("pageerror", lambda err: page_errors.append(str(err)))

                        target_url = f"{base_url}{route}"
                        resp = page.goto(target_url, wait_until="networkidle", timeout=15000)
                        page.wait_for_timeout(350)

                        final_url = page.url
                        metrics = page.evaluate(
                            """() => {
                                const doc = document.documentElement;
                                const scrollWidth = doc.scrollWidth;
                                const innerWidth = window.innerWidth;
                                const homeProgram = document.querySelector('#home-program');
                                const homeProgramValue = homeProgram ? homeProgram.value : null;

                                const nav = document.querySelector('nav, header nav, [role="navigation"]');
                                let navVisible = false;
                                if (nav) {
                                    const rect = nav.getBoundingClientRect();
                                    const style = window.getComputedStyle(nav);
                                    navVisible = rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
                                }

                                const controls = Array.from(document.querySelectorAll('button, input, select, textarea'));
                                const unlabeledControls = [];
                                for (const el of controls) {
                                    const style = window.getComputedStyle(el);
                                    if (style.display === 'none' || style.visibility === 'hidden') continue;
                                    const rect = el.getBoundingClientRect();
                                    if (rect.width === 0 || rect.height === 0) continue;
                                    const ariaLabel = (el.getAttribute('aria-label') || '').trim();
                                    const ariaLabelledBy = (el.getAttribute('aria-labelledby') || '').trim();
                                    const title = (el.getAttribute('title') || '').trim();
                                    const text = (el.innerText || el.textContent || '').trim();
                                    const id = el.id;
                                    const hasForLabel = id ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : false;
                                    const hasParentLabel = Boolean(el.closest('label'));
                                    if (!ariaLabel && !ariaLabelledBy && !title && !text && !hasForLabel && !hasParentLabel) {
                                        unlabeledControls.push({
                                            tag: el.tagName.toLowerCase(),
                                            id: id || null,
                                            className: el.className || null,
                                        });
                                    }
                                }

                                return {
                                    scrollWidth,
                                    innerWidth,
                                    horizontalOverflow: scrollWidth > innerWidth,
                                    homeProgramValue,
                                    navPresent: Boolean(nav),
                                    navVisible,
                                    unlabeledControlsCount: unlabeledControls.length,
                                    unlabeledControls: unlabeledControls.slice(0, 10),
                                };
                            }"""
                        )

                        safe_route = route.strip("/").replace("/", "_").replace("?", "_").replace("=", "_") or "root"
                        screenshot_path: str | None = None
                        if metrics["horizontalOverflow"] or console_errors or page_errors or (route == "/" and vp["name"] == "mobile") or (route.startswith("/estudio.html") and vp["name"] == "desktop"):
                            shot_file = capturas_dir / f"{safe_route}_{vp['name']}.png"
                            page.screenshot(path=str(shot_file), full_page=False)
                            screenshot_path = str(shot_file)

                        results.append(
                            {
                                "route": route,
                                "viewport": vp["name"],
                                "width": vp["width"],
                                "status": resp.status if resp else None,
                                "final_url": final_url,
                                "console_errors": console_errors,
                                "page_errors": page_errors,
                                "horizontal_overflow": metrics["horizontalOverflow"],
                                "scroll_width": metrics["scrollWidth"],
                                "inner_width": metrics["innerWidth"],
                                "home_program_value": metrics["homeProgramValue"],
                                "nav_present": metrics["navPresent"],
                                "nav_visible": metrics["navVisible"],
                                "unlabeled_controls_count": metrics["unlabeledControlsCount"],
                                "unlabeled_controls": metrics["unlabeledControls"],
                                "screenshot": screenshot_path,
                            }
                        )
                        context.close()
            finally:
                browser.close()
    except Exception as exc:  # noqa: BLE001
        return {"available": False, "reason": str(exc), "pages": results}

    return {"available": True, "browser": browser_name, "pages": results}


def _build_findings(static_results: list[dict[str, Any]], pw_result: dict[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []

    def add(sev: str, area: str, route: str, msg: str) -> None:
        findings.append({"severity": sev, "area": area, "route": route, "message": msg})

    for item in static_results:
        route = item["route"]
        if item["status"] != 200:
            add("P0", "HTTP", route, f"Estado HTTP {item['status']} (esperado 200).")
        if route == "/" and item["location"] and "estudio.html" in item["location"]:
            add("P0", "Redirect", route, f"La raíz redirige a {item['location']}.")
        if not item["title"]:
            add("P1", "SEO", route, "Falta <title> o está vacío.")
        if not item["meta_description"]:
            add("P1", "SEO", route, "Falta <meta name='description'>.")
        if not item["canonical"]:
            add("P2", "SEO", route, "Falta <link rel='canonical'>.")
        if not item["og"].get("og:title") or not item["og"].get("og:description"):
            add("P2", "SEO", route, "Faltan etiquetas OpenGraph básicas (og:title / og:description).")
        if item["h1_count"] != 1:
            add("P1", "Estructura", route, f"Se esperaban 1 <h1> y hay {item['h1_count']}.")
        for jld in item["jsonld"]:
            if not jld["valid"]:
                add("P1", "JSON-LD", route, f"JSON-LD inválido: {jld.get('error')}")
        if item["broken_internal_links"]:
            sample = ", ".join(f"{b['href']} ({b['status']})" for b in item["broken_internal_links"][:5])
            add("P0", "Enlaces", route, f"Enlaces internos rotos: {sample}")

        if route in OPOSICION_ROUTES:
            prog = OPOSICION_ROUTES[route]
            expected_q = f"?programa={prog}"
            if not any(expected_q in href for href in item["all_links"]):
                add("P1", "Navegación", route, f"No se encontró enlace con '{expected_q}'.")

    if not pw_result.get("available"):
        add("P2", "Playwright", "global", f"Auditoría de navegador degradada: {pw_result.get('reason')}")
    else:
        for p in pw_result.get("pages", []):
            route = p["route"]
            vp = p["viewport"]
            if route == "/" and "estudio.html" in (p.get("final_url") or ""):
                add("P0", "Redirect", route, f"En {vp}, '/' terminó en {p['final_url']}.")
            if p["console_errors"] or p["page_errors"]:
                add("P0", "Consola", f"{route} ({vp})", f"Errores JS: {len(p['console_errors'])} console, {len(p['page_errors'])} pageerror.")
            if p["horizontal_overflow"]:
                add("P1", "Responsive", f"{route} ({vp})", f"Scroll horizontal detectado: scrollWidth={p['scroll_width']} > innerWidth={p['inner_width']}.")
            if "programa=" in route:
                short = urllib.parse.parse_qs(urllib.parse.urlparse(route).query).get("programa", [""])[0]
                expected_prog = {"tai": "tai-2026", "gsi": "gsi-2026", "cyl": "cyl-soporte-2026"}.get(short, short)
                if p["home_program_value"] != expected_prog:
                    add("P0", "App", f"{route} ({vp})", f"#home-program='{p['home_program_value']}' (esperado '{expected_prog}').")
            if p["nav_present"] and not p["nav_visible"]:
                add("P1", "Navegación", f"{route} ({vp})", "La navegación principal existe pero no es visible.")
            if p["unlabeled_controls_count"] > 0:
                add("P2", "Accesibilidad", f"{route} ({vp})", f"{p['unlabeled_controls_count']} controles visibles sin etiqueta accesible.")

    return findings


def _write_markdown(
    md_path: Path,
    report: dict[str, Any],
) -> None:
    md_path.parent.mkdir(parents=True, exist_ok=True)
    findings = report["findings"]
    counts = {
        "P0": sum(1 for f in findings if f["severity"] == "P0"),
        "P1": sum(1 for f in findings if f["severity"] == "P1"),
        "P2": sum(1 for f in findings if f["severity"] == "P2"),
    }

    lines = [
        "# Auditoría UI Pública (2026-12-29)",
        "",
        f"- Fecha UTC: `{report['timestamp_utc']}`",
        f"- Directorio auditado: `{report['web_dir']}`",
        f"- Playwright: `{report['playwright'].get('available')}` ({report['playwright'].get('browser', report['playwright'].get('reason', 'n/a'))})",
        f"- Resumen hallazgos: **P0={counts['P0']}**, **P1={counts['P1']}**, **P2={counts['P2']}**",
        "",
        "## Hallazgos",
        "",
    ]

    if not findings:
        lines.append("Sin hallazgos P0, P1 ni P2.")
    else:
        for sev in ("P0", "P1", "P2"):
            sev_items = [f for f in findings if f["severity"] == sev]
            lines.append(f"### {sev} ({len(sev_items)})")
            if not sev_items:
                lines.append("- Ninguno.")
            else:
                for f in sev_items:
                    lines.append(f"- **[{f['area']}]** `{f['route']}`: {f['message']}")
            lines.append("")

    shots = [p["screenshot"] for p in report["playwright"].get("pages", []) if p.get("screenshot")]
    if shots:
        lines.append("## Capturas")
        lines.append("")
        for s in shots:
            lines.append(f"- `{s}`")
        lines.append("")

    md_path.write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description="Audita publicacion/web en loopback temporal.")
    ap.add_argument("--root", type=Path, default=ROOT_DEFAULT)
    ap.add_argument("--json-out", type=Path, default=JSON_OUT_DEFAULT)
    ap.add_argument("--md-out", type=Path, default=MD_OUT_DEFAULT)
    ap.add_argument("--capturas-dir", type=Path, default=CAPTURAS_DIR_DEFAULT)
    args = ap.parse_args()

    web_dir = args.root / WEB_REL
    if not web_dir.is_dir():
        print(f"ERROR: No existe {web_dir}", file=sys.stderr)
        return 2

    server, port = _start_server(web_dir)
    base_url = f"http://127.0.0.1:{port}"
    try:
        link_cache: dict[str, int] = {}
        static_results = [_audit_static_route(base_url, r, link_cache) for r in STATIC_ROUTES]
        pw_result = _audit_playwright(base_url, args.capturas_dir)
    finally:
        server.shutdown()
        server.server_close()

    findings = _build_findings(static_results, pw_result)
    report = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "web_dir": str(web_dir),
        "static": static_results,
        "playwright": pw_result,
        "findings": findings,
    }

    args.json_out.parent.mkdir(parents=True, exist_ok=True)
    args.json_out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    _write_markdown(args.md_out, report)

    p0 = sum(1 for f in findings if f["severity"] == "P0")
    p1 = sum(1 for f in findings if f["severity"] == "P1")
    p2 = sum(1 for f in findings if f["severity"] == "P2")
    print(f"Auditoría completada: P0={p0}, P1={p1}, P2={p2}")
    print(f"JSON: {args.json_out}")
    print(f"Informe: {args.md_out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
