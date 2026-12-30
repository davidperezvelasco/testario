#!/usr/bin/env python3
r"""Auditoría automática de frontera público/privado para Opofuente.

Comprueba que `publicacion/web` y `publicacion/opofuente-estudio.zip` no
contienen rutas/ficheros prohibidos, enlaces a rutas privadas ni referencias
a SQLite/RAG o secretos.

Uso CLI:
    python herramientas/test_frontera_publica.py [--root E:\Proyectos\Opofuente]
    Códigos de salida: 0 = limpio, 1 = hallazgos P0, 2 = solo hallazgos P1.

Uso pytest:
    python -m pytest herramientas/test_frontera_publica.py -v
"""

from __future__ import annotations

import argparse
import re
import sys
import zipfile
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any


ROOT_DEFAULT = Path(r"E:\Proyectos\Opofuente")

TEXT_EXTENSIONS = {
    ".html",
    ".htm",
    ".json",
    ".js",
    ".mjs",
    ".css",
    ".txt",
    ".xml",
    ".svg",
    ".webmanifest",
    ".md",
    ".csv",
    ".yml",
    ".yaml",
}

FORBIDDEN_PATH_PATTERNS: list[tuple[str, re.Pattern[str], str]] = [
    ("ruta_env", re.compile(r"(^|[\\/])\.env(\.|$)", re.IGNORECASE), "P0"),
    ("ruta_sqlite", re.compile(r"\.(sqlite3?|db)$", re.IGNORECASE), "P0"),
    ("ruta_rag", re.compile(r"(opofuente-rag|telegram-rag)", re.IGNORECASE), "P0"),
    ("ruta_informes", re.compile(r"informes[\\/]producto", re.IGNORECASE), "P0"),
    ("ruta_token_secret", re.compile(r"(^|[\\/._-])(token|secret)([\\/._-]|$)", re.IGNORECASE), "P0"),
]

FORBIDDEN_CONTENT_P0: list[tuple[str, re.Pattern[str]]] = [
    ("api_route", re.compile(r"/api/", re.IGNORECASE)),
    ("sqlite3", re.compile(r"\bsqlite3?\b", re.IGNORECASE)),
    ("opofuente_rag", re.compile(r"opofuente-rag", re.IGNORECASE)),
    ("telegram_rag", re.compile(r"telegram-rag", re.IGNORECASE)),
    ("ruta_local_e", re.compile(r"E:[\\/]+OpoFuente", re.IGNORECASE)),
    ("ruta_local_d", re.compile(r"\bD:[\\/]+", re.IGNORECASE)),
    ("dotenv_ref", re.compile(r"(^|[\s'\"`/\\])\.env\b", re.IGNORECASE)),
    ("informes_producto", re.compile(r"informes[\\/]producto", re.IGNORECASE)),
]

FORBIDDEN_CONTENT_P1: list[tuple[str, re.Pattern[str]]] = [
    ("token_ref", re.compile(r"\btoken\b", re.IGNORECASE)),
    ("secret_ref", re.compile(r"\bsecret\b", re.IGNORECASE)),
]

PRIVATE_LINK_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("enlace_api", re.compile(r"^/api/|^https?://[^/]+/api/", re.IGNORECASE)),
    ("enlace_informes", re.compile(r"informes/producto", re.IGNORECASE)),
    ("enlace_local_win", re.compile(r"^(file://|[A-Za-z]:[\\/])", re.IGNORECASE)),
    ("enlace_localhost", re.compile(r"^https?://(localhost|127\.0\.0\.1)(:|/|$)", re.IGNORECASE)),
]


@dataclass
class Hallazgo:
    severidad: str  # "P0" | "P1"
    origen: str  # "web" | "zip" | "sistema"
    archivo: str
    regla: str
    detalle: str


class _LinkExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.urls: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "").strip() for k, v in attrs}
        for attr in ("href", "src", "action"):
            if attr in attr_map and attr_map[attr]:
                if t in {"a", "link", "script", "img", "form", "iframe"}:
                    self.urls.append(attr_map[attr])


def _is_text_file(rel_path: str) -> bool:
    return Path(rel_path).suffix.lower() in TEXT_EXTENSIONS


def _check_path(origen: str, rel_path: str) -> list[Hallazgo]:
    hallazgos: list[Hallazgo] = []
    norm = rel_path.replace("\\", "/")
    for regla, pattern, sev in FORBIDDEN_PATH_PATTERNS:
        if pattern.search(norm):
            hallazgos.append(
                Hallazgo(
                    severidad=sev,
                    origen=origen,
                    archivo=norm,
                    regla=regla,
                    detalle=f"Ruta o fichero prohibido detectado: {norm}",
                )
            )
    return hallazgos


def _check_text_content(origen: str, rel_path: str, text: str) -> list[Hallazgo]:
    hallazgos: list[Hallazgo] = []
    norm = rel_path.replace("\\", "/")
    didactic_json = norm.startswith("estudio-datos/") and norm.endswith(".json")

    for regla, pattern in FORBIDDEN_CONTENT_P0:
        if didactic_json and regla in {"api_route", "sqlite3", "ruta_local_d", "dotenv_ref"}:
            continue
        m = pattern.search(text)
        if m:
            hallazgos.append(
                Hallazgo(
                    severidad="P0",
                    origen=origen,
                    archivo=norm,
                    regla=regla,
                    detalle=f"Contenido prohibido ({regla}): '{m.group(0)}'",
                )
            )

    for regla, pattern in FORBIDDEN_CONTENT_P1:
        if didactic_json or norm.startswith("vendor/"):
            continue
        m = pattern.search(text)
        if m:
            hallazgos.append(
                Hallazgo(
                    severidad="P1",
                    origen=origen,
                    archivo=norm,
                    regla=regla,
                    detalle=f"Posible referencia sensible ({regla}): '{m.group(0)}'",
                )
            )

    if Path(norm).suffix.lower() in {".html", ".htm"}:
        parser = _LinkExtractor()
        try:
            parser.feed(text)
        except Exception:
            pass
        for url in parser.urls:
            for regla, pattern in PRIVATE_LINK_PATTERNS:
                if pattern.search(url):
                    hallazgos.append(
                        Hallazgo(
                            severidad="P0",
                            origen=origen,
                            archivo=norm,
                            regla=regla,
                            detalle=f"Enlace a ruta privada en HTML: '{url}'",
                        )
                    )
                    break

    return hallazgos


def auditar_frontera(
    web_dir: Path,
    zip_path: Path,
) -> dict[str, Any]:
    hallazgos: list[Hallazgo] = []
    web_files_checked = 0
    zip_entries_checked = 0

    if not web_dir.exists() or not web_dir.is_dir():
        hallazgos.append(
            Hallazgo(
                severidad="P0",
                origen="sistema",
                archivo=str(web_dir),
                regla="web_dir_ausente",
                detalle=f"No existe el directorio público: {web_dir}",
            )
        )
    else:
        for path in sorted(web_dir.rglob("*")):
            if not path.is_file():
                continue
            rel = path.relative_to(web_dir).as_posix()
            web_files_checked += 1
            hallazgos.extend(_check_path("web", rel))
            if _is_text_file(rel):
                try:
                    text = path.read_text(encoding="utf-8", errors="replace")
                except OSError as exc:
                    hallazgos.append(
                        Hallazgo(
                            severidad="P1",
                            origen="web",
                            archivo=rel,
                            regla="error_lectura",
                            detalle=str(exc),
                        )
                    )
                    continue
                hallazgos.extend(_check_text_content("web", rel, text))

    if not zip_path.exists() or not zip_path.is_file():
        hallazgos.append(
            Hallazgo(
                severidad="P0",
                origen="sistema",
                archivo=str(zip_path),
                regla="zip_ausente",
                detalle=f"No existe el paquete zip público: {zip_path}",
            )
        )
    else:
        try:
            with zipfile.ZipFile(zip_path, "r") as zf:
                for info in zf.infolist():
                    if info.is_dir():
                        continue
                    rel = info.filename
                    zip_entries_checked += 1
                    hallazgos.extend(_check_path("zip", rel))
                    if _is_text_file(rel):
                        raw = zf.read(info.filename)
                        text = raw.decode("utf-8", errors="replace")
                        hallazgos.extend(_check_text_content("zip", rel, text))
        except zipfile.BadZipFile as exc:
            hallazgos.append(
                Hallazgo(
                    severidad="P0",
                    origen="zip",
                    archivo=str(zip_path),
                    regla="zip_corrupto",
                    detalle=f"Zip inválido: {exc}",
                )
            )

    p0_count = sum(1 for h in hallazgos if h.severidad == "P0")
    p1_count = sum(1 for h in hallazgos if h.severidad == "P1")
    exit_code = 1 if p0_count > 0 else (2 if p1_count > 0 else 0)

    return {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "web_dir": str(web_dir),
        "zip_path": str(zip_path),
        "web_files_checked": web_files_checked,
        "zip_entries_checked": zip_entries_checked,
        "p0_count": p0_count,
        "p1_count": p1_count,
        "exit_code": exit_code,
        "hallazgos": [asdict(h) for h in hallazgos],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Auditoría de frontera público/privado.")
    parser.add_argument("--root", type=Path, default=ROOT_DEFAULT, help="Raíz del repositorio")
    args = parser.parse_args(argv)

    web_dir = args.root / "publicacion" / "web"
    zip_path = args.root / "publicacion" / "opofuente-estudio.zip"
    res = auditar_frontera(web_dir, zip_path)

    print(
        f"Frontera pública: web={res['web_files_checked']} ficheros, "
        f"zip={res['zip_entries_checked']} entradas, "
        f"P0={res['p0_count']}, P1={res['p1_count']}, exit_code={res['exit_code']}"
    )
    for h in res["hallazgos"]:
        print(f"  [{h['severidad']}] ({h['origen']}) {h['archivo']} -> {h['regla']}: {h['detalle']}")

    return int(res["exit_code"])


# ---------------------------------------------------------------------------
# Tests con fixtures temporales limpios y sucios (pytest)
# ---------------------------------------------------------------------------


def _crear_zip(zip_path: Path, entries: dict[str, str]) -> None:
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, content in entries.items():
            zf.writestr(name, content)


def test_fixture_limpio(tmp_path: Path) -> None:
    web = tmp_path / "publicacion" / "web"
    web.mkdir(parents=True)
    (web / "index.html").write_text(
        '<html><body><a href="/tai/">TAI</a><script src="/app.js"></script></body></html>',
        encoding="utf-8",
    )
    (web / "datos.json").write_text('{"programa": "tai", "temas": 20}', encoding="utf-8")
    zip_path = tmp_path / "publicacion" / "opofuente-estudio.zip"
    _crear_zip(
        zip_path,
        {
            "index.html": '<html><body><a href="./estudio.html">Estudio</a></body></html>',
            "datos.json": '{"ok": true}',
        },
    )

    res = auditar_frontera(web, zip_path)
    assert res["p0_count"] == 0
    assert res["p1_count"] == 0
    assert res["exit_code"] == 0
    assert res["web_files_checked"] == 2
    assert res["zip_entries_checked"] == 2


def test_fixture_sucio_web_p0_y_p1(tmp_path: Path) -> None:
    web = tmp_path / "publicacion" / "web"
    web.mkdir(parents=True)
    (web / ".env").write_text("API_KEY=123", encoding="utf-8")
    (web / "index.html").write_text(
        '<html><body><a href="/api/privado">API</a></body></html>',
        encoding="utf-8",
    )
    (web / "config.json").write_text(
        '{"db": "sqlite3", "rag": "opofuente-rag", "ruta": "E:\\\\OpoFuente", "token": "abc"}',
        encoding="utf-8",
    )
    zip_path = tmp_path / "publicacion" / "opofuente-estudio.zip"
    _crear_zip(zip_path, {"ok.html": "<html></html>"})

    res = auditar_frontera(web, zip_path)
    assert res["p0_count"] >= 5
    assert res["p1_count"] >= 1
    assert res["exit_code"] == 1
    reglas = {h["regla"] for h in res["hallazgos"]}
    assert "ruta_env" in reglas
    assert "api_route" in reglas
    assert "enlace_api" in reglas
    assert "sqlite3" in reglas
    assert "opofuente_rag" in reglas
    assert "ruta_local_e" in reglas
    assert "token_ref" in reglas


def test_fixture_sucio_zip(tmp_path: Path) -> None:
    web = tmp_path / "publicacion" / "web"
    web.mkdir(parents=True)
    (web / "index.html").write_text("<html><body>OK</body></html>", encoding="utf-8")
    zip_path = tmp_path / "publicacion" / "opofuente-estudio.zip"
    _crear_zip(
        zip_path,
        {
            "informes/producto/secreto.md": "privado",
            "app.js": 'const url = "D:\\\\datos"; const x = "telegram-rag";',
        },
    )

    res = auditar_frontera(web, zip_path)
    assert res["p0_count"] >= 3
    assert res["exit_code"] == 1
    reglas = {h["regla"] for h in res["hallazgos"]}
    assert "ruta_informes" in reglas
    assert "ruta_local_d" in reglas
    assert "telegram_rag" in reglas


def test_exit_code_solo_p1(tmp_path: Path) -> None:
    web = tmp_path / "publicacion" / "web"
    web.mkdir(parents=True)
    (web / "nota.txt").write_text("Este texto menciona token una vez.", encoding="utf-8")
    zip_path = tmp_path / "publicacion" / "opofuente-estudio.zip"
    _crear_zip(zip_path, {"ok.txt": "limpio"})

    code = main(["--root", str(tmp_path)])
    assert code == 2


def test_frontera_real_opofuente() -> None:
    web = ROOT_DEFAULT / "publicacion" / "web"
    zip_path = ROOT_DEFAULT / "publicacion" / "opofuente-estudio.zip"
    res = auditar_frontera(web, zip_path)
    reglas_criticas_reales = {
        "ruta_env",
        "ruta_sqlite",
        "ruta_rag",
        "ruta_informes",
        "ruta_token_secret",
        "opofuente_rag",
        "telegram_rag",
        "ruta_local_e",
        "dotenv_ref",
        "informes_producto",
        "enlace_api",
        "enlace_informes",
        "enlace_local_win",
        "enlace_localhost",
    }
    criticos = [
        h
        for h in res["hallazgos"]
        if h["regla"] in reglas_criticas_reales
        and not (h["regla"] == "dotenv_ref" and h["archivo"].startswith("estudio-datos/"))
    ]
    assert criticos == [], f"Hallazgos críticos de infraestructura en frontera real: {criticos}"


if __name__ == "__main__":
    sys.exit(main())
