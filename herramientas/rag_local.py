"""Inventario y recuperación documental privada de Testario."""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import shutil
import sqlite3
import sys
import time
from contextlib import closing
import subprocess
import tempfile
import unicodedata
import zipfile


ROOT = Path(__file__).resolve().parents[1]
DATA = Path("E:/OpoFuente-datos")
DEFAULT_DB = DATA / "rag" / "opofuente-rag.sqlite3"
FONDO = ROOT / "datos" / "fondo"
VAULT_TOOLS = Path("E:/SegundoCerebro/_meta/herramientas")
LEGACY = DATA / "datos" / "opofuente.sqlite3"
IMAGES = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff"}
TEXT = {".md", ".txt", ".csv", ".tsv", ".srt", ".vtt"}
MARKITDOWN = {".pptx", ".xlsx", ".xls", ".docx", ".html", ".htm"}
SUPPORTED = IMAGES | TEXT | MARKITDOWN | {".pdf", ".epub", ".odt", ".ods", ".odp"}
LEGACY_OFFICE = {".doc", ".ppt", ".pps", ".rtf"}
SKIP = {"datos", "rag", "_tmp", "descartados", "__macosx", ".git", "telegram", "work", "_scratch", "_tools", "__pycache__", "node_modules"}
SUBJECTS = {
    "bases de datos": r"\bsql\b|\bbbdd\b|\bsgbd\b|bases? de datos|modelo relacional",
    "redes": r"\bipv[46]\b|\btcp\b|\bvlan\b|subred|redes? de comunicaciones|\bdns\b|\bdhcp\b",
    "sistemas": r"\blinux\b|\bwindows\b|sistemas? operativos?|virtualizacion|almacenamiento",
    "desarrollo": r"\bjava\b|\bpython\b|\bxml\b|programacion|desarrollo web|\buml\b|\bapi rest\b",
    "seguridad": r"\bens\b|\bciberseguridad\b|seguridad de la informacion|identidad digital",
    "legislación": r"constitucion|ley \d+/\d+|\bebep\b|\brgpd\b|procedimiento administrativo",
    "gestión y servicios": r"\bitil\b|\bmetrica\s*v?3\b|gestion de proyectos|interoperabilidad|\beni\b",
    "arquitectura y datos": r"arquitectura de computadores|estructuras? de datos|perifericos",
}
SCHEMA = """
CREATE TABLE IF NOT EXISTS routes(
    path TEXT NOT NULL, member INTEGER NOT NULL, name TEXT NOT NULL,
    size INTEGER NOT NULL, stamp INTEGER NOT NULL, ext TEXT NOT NULL, crc INTEGER,
    exam TEXT NOT NULL, official_url TEXT, active INTEGER NOT NULL DEFAULT 1,
    sha TEXT, state TEXT NOT NULL, detail TEXT, PRIMARY KEY(path,member));
CREATE INDEX IF NOT EXISTS route_sha ON routes(sha,active);
CREATE TABLE IF NOT EXISTS documents(
    sha TEXT PRIMARY KEY, method TEXT NOT NULL, state TEXT NOT NULL, detail TEXT,
    section_count INTEGER NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS passages USING fts5(
    sha UNINDEXED, page UNINDEXED, anchor UNINDEXED, method UNINDEXED,
    matter UNINDEXED, topic UNINDEXED, title, body,
    tokenize='unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS passage_ids(
    sha TEXT NOT NULL, passage INTEGER PRIMARY KEY);
CREATE INDEX IF NOT EXISTS passage_sha ON passage_ids(sha);
CREATE TABLE IF NOT EXISTS inventory_errors(path TEXT PRIMARY KEY, detail TEXT NOT NULL);
"""


def normalized(text):
    return "".join(c for c in unicodedata.normalize("NFKD", text.casefold())
                   if not unicodedata.combining(c))


def classification(value, default):
    name = re.sub(r"[_-]+", " ", normalized(value))
    if re.search(r"\bguardia civil\b|\bcelador(?:es)?\b", name):
        return "OTRO"
    tai = re.search(r"\btai\b|tecnicos? auxiliares? de informatica", name)
    gsi = re.search(r"\bgsi\b|gestion de sistemas (?:e|de) informatica", name)
    cyl = re.search(
        r"\bcyl\b|\bjcyl\d*\b|soporte cyl|castilla y leon|"
        r"tecnic[oa]s? (?:de )?soporte informatic[oa]",
        name,
    )
    if tai and gsi:
        return "TAI/GSI"
    if gsi:
        return "GSI"
    if cyl and not tai:
        return "CYL"
    if tai:
        return "TAI"
    return default


def read_only(path):
    conn = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)
    conn.row_factory = sqlite3.Row
    return conn


def settings():
    return [
        (DATA, "SIN_CLASIFICAR"),
        (Path("E:/bruto"), "SIN_CLASIFICAR"),
        (Path("E:/OpoFuente-archivo/zips"), "TAI"),
        (ROOT / "entrada", "SIN_CLASIFICAR"),
        (FONDO / "originales-locales", "SIN_CLASIFICAR"),
        *((ROOT / "datos" / name, "SIN_CLASIFICAR") for name in
          ("bruto", "bruto-docs", "bruto-texto", "c_all", "estudio-c1-ocr", "temario", "tema_largo")),
        (ROOT / "biblioteca" / "pdf", "SIN_CLASIFICAR"),
    ]


def files(root, errors):
    for folder, dirs, names in os.walk(root, onerror=lambda e: errors.update({e.filename: str(e)})):
        dirs[:] = sorted(d for d in dirs if d.casefold() not in SKIP
                          and not (Path(folder) / d).is_junction()
                          and not (Path(folder) / d).is_symlink())
        for name in sorted(names):
            if not name.startswith("~$"):
                path = Path(folder) / name
                if not path.is_symlink():
                    yield path


def source_urls():
    result = {}
    manifest = DATA / "fuentes" / "inap-tai" / "MANIFIESTO.md"
    if manifest.is_file():
        for line in manifest.read_text(encoding="utf-8").splitlines():
            match = re.match(r"^\|\s*\d+\s*\|\s*\x60([^\x60]+)\x60.*?<(?P<url>https://sede\.inap\.gob\.es/[^>]+)>", line)
            if match:
                result[str(manifest.parent / match[1])] = match["url"]
    directory = ROOT / "entrada" / "gsi" / "recursos"
    catalog = directory / "catalogo.json"
    if catalog.is_file():
        for row in json.loads(catalog.read_bytes()):
            if row.get("url", "").startswith(("https://sede.inap.gob.es/", "https://administracionelectronica.gob.es/")):
                path = directory / row["archivo"]
                result[str(path)] = row["url"]
                if path.suffix == ".pdf":
                    result[str(path.with_suffix(".txt"))] = row["url"]
    for year, number in ((2025, 26262), (2026, 24839)):
        for ext in (".pdf", ".txt"):
            path = directory.parent / f"BOE-A-{year}-{number}{ext}"
            result[str(path)] = f"https://www.boe.es/diario_boe/txt.php?id=BOE-A-{year}-{number}"
    return result


def sources(roots, errors):
    for root, default in roots:
        if not root.exists():
            errors[str(root)] = "ruta no disponible"
            continue
        for path in ([root] if root.is_file() else files(root, errors)):
            try:
                info = path.stat()
                relative = path.name if path == root else path.relative_to(root).as_posix()
                exam = classification(path.name, classification(relative, default))
                if root == DATA and relative.split("/")[0].casefold() in {
                    "apuntes", "apuntes-anteriores", "banco", "banco-oficial", "resumenes",
                } and exam == "SIN_CLASIFICAR":
                    exam = "TAI"
                yield str(path), -1, relative, info.st_size, info.st_mtime_ns, path.suffix.lower(), None, exam
                if path.suffix.lower() == ".zip":
                    with zipfile.ZipFile(path) as archive:
                        for item in archive.infolist():
                            if not item.is_dir():
                                name = item.filename
                                exam_member = classification(PurePosixPath(name).name, classification(name, exam))
                                yield (str(path), item.header_offset, name, item.file_size,
                                       info.st_mtime_ns, PurePosixPath(name).suffix.lower(), item.CRC, exam_member)
            except (OSError, zipfile.BadZipFile, UnicodeError) as exc:
                errors[str(path)] = repr(exc)


def inventory(conn, roots):
    errors = {}
    urls = source_urls()
    with conn:
        conn.execute("UPDATE routes SET active=0")
        conn.execute("DELETE FROM inventory_errors")
        for path, member, name, size, stamp, ext, crc, exam in sources(roots, errors):
            words = normalized(name.replace("_", " "))
            telegram_chat = bool(re.search(r"(?:^|[/\\])messages\d*\.html$", name, flags=re.I))
            if member == -1:
                telegram_chat |= "chatexport" in normalized(path) and ext in {".html", ".htm"}
            excluded = exam == "OTRO" or telegram_chat or bool(re.search(
                r"\b(?:dni|nomina|curriculum vitae|justificante|credenciales)\b", words))
            if telegram_chat:
                exam = "OTRO"
            state = "pending" if ext in SUPPORTED and not excluded and size else (
                "excluded" if excluded else "unsupported" if size else "empty")
            conn.execute("""
                INSERT INTO routes(path,member,name,size,stamp,ext,crc,exam,active,state,official_url)
                VALUES(?,?,?,?,?,?,?,?,1,?,?)
                ON CONFLICT(path,member) DO UPDATE SET
                    active=1,name=excluded.name,size=excluded.size,stamp=excluded.stamp,
                    ext=excluded.ext,crc=excluded.crc,exam=excluded.exam,official_url=excluded.official_url,
                    sha=CASE WHEN routes.stamp=excluded.stamp AND routes.size=excluded.size
                              AND routes.name=excluded.name THEN routes.sha END,
                    state=CASE WHEN routes.stamp=excluded.stamp AND routes.size=excluded.size
                                AND routes.name=excluded.name AND routes.state!='excluded'
                                AND excluded.state!='excluded' THEN routes.state ELSE excluded.state END
                """, (path, member, name, size, stamp, ext, crc, exam, state, urls.get(path) if member < 0 else None))
        conn.executemany("INSERT INTO inventory_errors VALUES(?,?)", errors.items())


def original_bytes(row):
    path = Path(row["path"])
    before = path.stat()
    if before.st_mtime_ns != row["stamp"] or (row["member"] < 0 and before.st_size != row["size"]):
        raise ValueError("El original cambió tras el inventario")
    if row["member"] < 0:
        data = path.read_bytes()
    else:
        with zipfile.ZipFile(path) as archive:
            info = next(i for i in archive.infolist() if i.header_offset == row["member"])
            if (info.filename, info.file_size, info.CRC) != (row["name"], row["size"], row["crc"]):
                raise ValueError("El miembro ZIP cambió tras el inventario")
            data = archive.read(info)
    if len(data) != row["size"] or path.stat().st_mtime_ns != row["stamp"]:
        raise ValueError("El original cambió durante la lectura")
    return data


def caches():
    result = {}
    for path in sorted((FONDO / "extracciones").glob("*.json")):
        try:
            row = json.loads(path.read_bytes())
            if row.get("status") == "extraído" and row.get("sha256"):
                result[row["sha256"]] = path
        except (OSError, ValueError):
            continue
    return result


def html_text(data):
    from bs4 import BeautifulSoup
    parser = "xml" if data.lstrip().startswith(b"<?xml") else "html.parser"
    soup = BeautifulSoup(data, parser)
    for node in soup.select("script, style, nav, noscript"):
        node.decompose()
    return soup.get_text("\n", strip=True)


def xml_book(data, ext):
    from xml.etree import ElementTree as ET
    with zipfile.ZipFile(BytesIO(data)) as book:
        if ext == ".epub":
            root = ET.fromstring(book.read("META-INF/container.xml"))
            package = root.find(".//{*}rootfile").get("full-path")
            document = ET.fromstring(book.read(package))
            ids = {x.get("id"): x.get("href") for x in document.findall(".//{*}manifest/{*}item")}
            for item in document.findall(".//{*}spine/{*}itemref"):
                chapter = posixpath.normpath(posixpath.join(posixpath.dirname(package), ids[item.get("idref")]))
                from urllib.parse import unquote
                yield None, chapter, html_text(book.read(unquote(chapter))), "EPUB"
        else:
            root = ET.fromstring(book.read("content.xml"))
            tags = ("}p", "}h")
            body = "\n".join("".join(node.itertext()) for node in root.iter() if node.tag.endswith(tags))
            yield None, "content.xml", body, "OpenDocument"


def legacy_cache():
    if not LEGACY.is_file():
        return {}
    with closing(read_only(LEGACY)) as conn:
        return {r["sha256"]: r["text_storage_key"] for r in conn.execute("""
            SELECT a.sha256,r.text_storage_key FROM extracted_representations r
            JOIN source_artifacts a ON r.artifact_id=a.id
            WHERE r.status='extracted' AND r.quality='good' AND NOT r.ocr_candidate
              AND r.text_storage_key IS NOT NULL AND a.quarantine_status='none'
            ORDER BY r.char_count
            """)}


def legacy_pages(key, ext):
    base = (LEGACY.parent / "extracted").resolve()
    path = (base / key).resolve()
    if not path.is_relative_to(base):
        return []
    try:
        body = path.read_text(encoding="utf-8")
        structure = json.loads(path.with_name("estructura.json").read_bytes())
        sections = structure["sections"]
    except (OSError, ValueError, KeyError):
        return []
    if not sections or (ext == ".pdf" and (
        any(not item.get("page_start") for item in sections)
        or len({item["page_start"] for item in sections}) != structure.get("page_count")
    )):
        return []
    return [(item.get("page_start"), item.get("label") or "", body[item["char_start"]:item["char_end"]],
             "Opofuente histórico") for item in sections
            if 0 <= item["char_start"] < item["char_end"] <= len(body)]


def layout_pdf(data, name, args):
    from docling.datamodel.base_models import DocumentStream, InputFormat
    from docling.datamodel.pipeline_options import PdfPipelineOptions
    from docling.document_converter import DocumentConverter, PdfFormatOption

    if not hasattr(layout_pdf, "converter"):
        options = PdfPipelineOptions(artifacts_path=args.docling_models, do_ocr=False,
                                     enable_remote_services=False, do_table_structure=True,
                                     document_timeout=50)
        layout_pdf.converter = DocumentConverter(allowed_formats=[InputFormat.PDF],
            format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)})
    stream = DocumentStream(name=name, stream=BytesIO(data))
    result = layout_pdf.converter.convert(stream, page_range=(1, args.docling_pages), raises_on_error=False)
    doc = result.document
    for page in sorted(doc.pages):
        text = doc.export_to_markdown(page_no=page)
        if text.strip():
            yield page, text


def convert_legacy_office(data, ext, executable):
    """Genera un PDF temporal con un perfil aislado y macros deshabilitadas."""
    with tempfile.TemporaryDirectory(prefix="opofuente-office-") as directory:
        root = Path(directory)
        profile = root / "perfil"
        user_config = profile / "user"
        user_config.mkdir(parents=True)
        (user_config / "registrymodifications.xcu").write_text(
            '''<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting">
<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>
</item>
</oor:items>''',
            encoding="utf-8",
        )
        source = root / f"origen{ext}"
        source.write_bytes(data)
        subprocess.run(
            [str(executable), f"-env:UserInstallation={profile.as_uri()}", "--headless",
             "--nologo", "--nodefault", "--norestore", "--convert-to", "pdf",
             "--outdir", str(root), str(source)],
            capture_output=True, check=True, timeout=60,
        )
        result = source.with_suffix(".pdf")
        if not result.is_file():
            raise ValueError("LibreOffice no generó el PDF temporal")
        return result.read_bytes()


def extractor(row, data, digest, preserved, historic, args):
    from extraer_fondo_estudio import extract, image_ocr
    ext = row["ext"]
    if digest in preserved and not (ext == ".pdf" and args.docling_models):
        prior = json.loads(preserved[digest].read_bytes())
        for page in prior["pages"]:
            yield page["page"], "", page["text"], "Testario: " + page["method"]
        return
    if digest in historic and ext in {".pdf", ".docx"} and not (ext == ".pdf" and args.docling_models):
        previous = legacy_pages(historic[digest], ext)
        if previous:
            yield from previous
            return
    if ext == ".pdf" or ext in LEGACY_OFFICE:
        import pymupdf
        import numpy as np
        if ext in LEGACY_OFFICE:
            data = convert_legacy_office(data, ext, args.libreoffice)
        spent = 0
        layout = {}
        if args.docling_models and ext == ".pdf":
            layout = dict(layout_pdf(data, PurePosixPath(row["name"]).name, args))
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            for page in doc:
                body = page.get_text(sort=True).strip()
                method = "PDF" if ext == ".pdf" else "LibreOffice offline"
                layout_text = layout.get(page.number + 1, "")
                if len(layout_text) >= max(45, len(body) * 0.75):
                    body, method = layout_text, "Docling offline"
                if len(re.sub(r"\W+", "", body)) < 45 and page.get_images():
                    method = "OCR pendiente"
                    if args.ocr and spent < args.ocr_pages:
                        spent += 1
                        pix = page.get_pixmap(dpi=165, colorspace=pymupdf.csGRAY)
                        array = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
                        try:
                            candidate = image_ocr(array, args, rotate=False)
                        except (TimeoutError, subprocess.TimeoutExpired):
                            candidate = ""
                        if len(candidate) > len(body) and len(re.sub(r"\W+", "", candidate)) >= 25:
                            method, body = "OCR Tesseract", candidate
                yield page.number + 1, "", body, method
        return
    if ext in IMAGES and (not args.ocr or not args.ocr_images):
        yield 1, "", "", "OCR pendiente"
        return
    if ext in {".docx"} | TEXT | IMAGES:
        for page in extract(data, ext, args):
            method = page["method"]
            if ext == ".docx" and not page["text"].strip():
                break
            yield page["page"], "", page["text"], method
            if page.get("embedded_media") and not page["text"].strip():
                yield None, "", "", "OCR pendiente"
            return
        if ext != ".docx":
            return
    if ext in {".epub", ".odt", ".ods", ".odp"}:
        yield from xml_book(data, ext)
        return
    if ext in {".html", ".htm"}:
        body = html_text(data)
        if body.strip():
            yield None, "", body, "HTML"
            return
    from markitdown import MarkItDown, StreamInfo
    if not hasattr(extractor, "markitdown"):
        extractor.markitdown = MarkItDown(enable_plugins=False)
    result = extractor.markitdown.convert_stream(BytesIO(data), stream_info=StreamInfo(extension=ext))
    yield None, "", result.text_content or "", "MarkItDown"


def chunks(text):
    start = 0
    while start < len(text):
        end = min(start + 1500, len(text))
        if end < len(text):
            split = max(text.rfind("\n", start + 850, end), text.rfind(" ", start + 850, end))
            if split >= 0:
                end = split
        body = text[start:end].strip()
        if len(re.sub(r"\W+", "", body)) >= 16:
            yield body
        if end == len(text):
            break
        start = end - 150


def topic_data(title, body):
    head = normalized(title).replace("_", " ")
    text = normalized(body)
    scores = [(len(re.findall(pattern, head)) * 4 + len(re.findall(pattern, text)), label)
              for label, pattern in SUBJECTS.items()]
    hits, matter = max(scores)
    cyl_code = re.search(r"(?:^|/)(cyl-[ce]\d{2})(?=\b|[.\s_-])", head)
    if cyl_code:
        return matter if hits else "", cyl_code[1]
    code = re.search(r"(?:^|/)([1-4]\.\d{1,2})(?=\s|[-_])", head)
    if not code:
        code = re.search(r"(?:bloque\s*|/b)([iv]{1,3}|[1-4])[^/]*(?:/|.*?\s)t(?:ema\s*)?0?(\d{1,2})(?!\d)", head)
        if code:
            block = {"i": "1", "ii": "2", "iii": "3", "iv": "4"}.get(code[1], code[1])
            return (matter if hits else "", f"{block}.{int(code[2])}")
    return matter if hits else "", code[1] if code else ""


def index_document(conn, row, digest, pages):
    title = PurePosixPath(row["name"].replace("\\", "/")).name
    methods = Counter()
    count = 0
    old_ids = conn.execute("SELECT passage FROM passage_ids WHERE sha=?", (digest,)).fetchall()
    conn.executemany("DELETE FROM passages WHERE rowid=?", old_ids)
    conn.execute("DELETE FROM passage_ids WHERE sha=?", (digest,))
    for page, anchor, text, method in pages:
        methods[method] += 1
        for body in chunks(text.replace("\x00", "")):
            matter, topic = topic_data(row["name"], body)
            insert = conn.execute("INSERT INTO passages VALUES(?,?,?,?,?,?,?,?)",
                                  (digest, page, anchor, method, matter, topic, title, body))
            conn.execute("INSERT INTO passage_ids VALUES(?,?)", (digest, insert.lastrowid))
            count += 1
    pending = any("pendiente" in name.lower() or "sin texto" in name.lower() and "ocr" in name.lower()
                  for name in methods)
    state = "partial" if count and pending else "indexed" if count else "ocr_pending" if pending else "empty"
    conn.execute("INSERT OR REPLACE INTO documents VALUES(?,?,?,?,?)",
                 (digest, ", ".join(sorted(methods)), state, json.dumps(methods, ensure_ascii=False), count))
    return state


def low_space_for_index(args):
    units = {args.db.resolve().anchor, Path(tempfile.gettempdir()).resolve().anchor}
    minimum = args.min_free_gib * 1024**3
    return [drive for drive in sorted(units) if shutil.disk_usage(drive).free < minimum]


def index(conn, args):
    sys.path.insert(0, str(VAULT_TOOLS))
    from ingerir_documentos import _find_tesseract
    if args.ocr:
        cmd, _ = _find_tesseract()
        if not cmd or not (args.ocr / "spa.traineddata").is_file():
            raise SystemExit("Falta Tesseract o spa.traineddata")
        args.tesseract = cmd
    if args.docling_models:
        if not args.docling_models.is_dir():
            raise SystemExit("La ruta de modelos Docling locales no existe")
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
    if args.libreoffice is not None:
        args.libreoffice = args.libreoffice.resolve()
        if not args.libreoffice.is_file():
            raise SystemExit("No se encontró el ejecutable de LibreOffice")
    preserved = caches()
    historic = legacy_cache()
    pending = ("pending", "large")
    if args.retry:
        pending += ("error", "partial", "ocr_pending", "empty")
        if args.docling_models:
            pending += ("indexed",)
    if args.libreoffice:
        pending += ("unsupported",)
    rows = conn.execute("""
        SELECT * FROM routes WHERE active=1 AND state IN ({})
        ORDER BY CASE
          WHEN ext IN ('.jpg','.jpeg','.png','.webp','.tif','.tiff') THEN 3
          WHEN official_url IS NOT NULL THEN 0
          WHEN exam IN ('TAI','GSI','TAI/GSI','CYL') THEN 1 ELSE 2 END,
          member>=0, size, path, member
        """.format(",".join("?" * len(pending))), pending).fetchall()
    rows = [r for r in rows if r["ext"] not in LEGACY_OFFICE or args.libreoffice]
    rows = [r for r in rows if r["state"] != "unsupported" or r["ext"] in LEGACY_OFFICE]
    if args.exam:
        exams = set(args.exam)
        rows = [r for r in rows if r["exam"] in exams]
    if args.ext:
        formats = set(args.ext)
        rows = [r for r in rows if r["ext"] in formats]
    if args.state:
        states = set(args.state)
        rows = [r for r in rows if r["state"] in states]
    if args.match:
        pattern = re.compile(args.match, re.IGNORECASE)
        rows = [r for r in rows if pattern.search(r["name"])]
    if args.sample:
        # Recorre estratos por formato y oposición, con originales y miembros ZIP.
        selected = {}
        for row in rows:
            key = row["ext"], row["exam"], row["member"] >= 0
            if 1024 <= row["size"] <= 3 * 1024**2:
                selected.setdefault(key, row)
        rows = list(selected.values())
    start = time.monotonic()
    counts = Counter()
    retried = set()
    for pos, row in enumerate(rows):
        if pos >= args.limit or time.monotonic() - start > args.seconds:
            break
        low_space = low_space_for_index(args)
        if low_space:
            print(f"Pausa por espacio libre en {', '.join(low_space)} (umbral {args.min_free_gib:g} GiB)", flush=True)
            break
        wal = args.db.with_name(args.db.name + "-wal")
        if args.db.stat().st_size + (wal.stat().st_size if wal.exists() else 0) > args.max_db_mib * 1024**2:
            print("Límite de espacio alcanzado", flush=True)
            break
        digest = row["sha"]
        prior = None
        detail = None
        try:
            with conn:
                if row["size"] > args.max_mib * 1024**2:
                    state = "large"
                else:
                    data = None
                    if not digest:
                        data = original_bytes(row)
                        digest = hashlib.sha256(data).hexdigest()
                    prior = conn.execute("SELECT state FROM documents WHERE sha=?", (digest,)).fetchone()
                    retry = args.retry and digest not in retried and prior and (
                        prior["state"] in {"partial", "ocr_pending", "empty"} or args.docling_models)
                    if prior and not retry:
                        state = prior["state"]
                    else:
                        if data is None:
                            data = original_bytes(row)
                        state = index_document(conn, row, digest, extractor(row, data, digest, preserved, historic, args))
                        retried.add(digest)
                        conn.execute("UPDATE routes SET state=? WHERE sha=? AND active=1 AND state!='excluded'",
                                     (state, digest))
                conn.execute("UPDATE routes SET sha=?,state=?,detail=? WHERE path=? AND member=?",
                             (digest, state, detail, row["path"], row["member"]))
        except sqlite3.Error:
            raise
        except Exception as exc:  # Los extractores de documentos usan excepciones propias.
            state = prior["state"] if prior else "error"
            with conn:
                conn.execute("UPDATE routes SET sha=?,state=?,detail=? WHERE path=? AND member=?",
                             (digest, state, f"{type(exc).__name__}: {exc}", row["path"], row["member"]))
        counts[state] += 1
        if (pos + 1) % 250 == 0:
            print(pos + 1, dict(counts), flush=True)
    print(json.dumps(dict(counts), ensure_ascii=False), flush=True)


def search_legacy(expression, limit):
    if not LEGACY.is_file() or limit <= 0:
        return []
    with closing(read_only(LEGACY)) as conn:
        return [dict(row) for row in conn.execute("""
            SELECT d.canonical_title AS title, e.page, e.citation_label AS anchor,
                   'FTS histórico' AS method, '' AS matter, '' AS topic,
                   substr(e.text,1,1500) AS excerpt,
                   coalesce((SELECT a.source_path_display FROM artifact_origins a
                        WHERE a.artifact_id=v.artifact_id AND a.source_path_display IS NOT NULL
                        ORDER BY a.source_path_display LIMIT 1), d.canonical_title) AS path,
                   d.canonical_title AS name,-1 AS member,'TAI' AS exam,v.official_url,s.sha256 AS sha
            FROM evidence_fts
            JOIN evidence_spans e ON e.rowid=evidence_fts.rowid
            JOIN document_versions v ON v.id=e.document_version_id
            JOIN logical_documents d ON d.id=v.logical_document_id
            JOIN source_artifacts s ON s.id=v.artifact_id
            WHERE evidence_fts MATCH ? AND v.status='accepted' AND s.quarantine_status='none'
              AND e.quality IN ('good','usable_with_warnings')
              AND EXISTS (
                  SELECT 1 FROM curriculum_mappings m
                  JOIN curriculum_nodes n ON n.id=m.curriculum_node_id
                  JOIN convocation_versions c ON c.id=n.convocation_version_id
                  JOIN oppositions o ON o.id=c.opposition_id
                  WHERE m.subject_type='document_version' AND m.subject_id=v.id
                    AND m.status='accepted' AND o.code='tai-age')
            ORDER BY rank LIMIT ?
            """, (expression, limit))]


def search(db, query, exam="", limit=12):
    tokens = re.findall(r"[^\W_]+", query[:400], flags=re.UNICODE)[:24]
    if not tokens:
        return []
    expression = " AND ".join('"' + word + '"' for word in tokens)
    limit = min(50, max(1, int(limit)))
    with closing(read_only(Path(db))) as conn:
        for shortlist in (max(150, limit * 12), 1600, -1):
            cursor = conn.execute("""
                WITH ranked AS MATERIALIZED (
                    SELECT rowid,rank FROM passages
                    WHERE passages MATCH ? AND rank MATCH 'bm25(0,0,0,0,0,0,2,1)'
                    ORDER BY rank LIMIT ?
                )
                SELECT p.title,p.page,p.anchor,replace(p.method,'hist?rico','histórico') AS method,p.matter,
                       CASE WHEN r.exam='GSI' AND lower(p.title) GLOB 'g[1-4]-t[0-9][0-9].*'
                            THEN substr(p.title,1,6)
                            WHEN r.exam='CYL' AND lower(p.title) GLOB 'cyl-[ce][0-9][0-9].*'
                            THEN substr(lower(p.title),1,7)
                            WHEN r.exam IN ('TAI','TAI/GSI','CYL') THEN p.topic ELSE '' END AS topic,
                       substr(p.body,1,1500) AS excerpt,r.path,r.name,r.member,r.exam,r.official_url,p.sha
                FROM ranked
                JOIN passages p ON p.rowid=ranked.rowid
                JOIN routes r ON r.rowid=(
                    SELECT x.rowid FROM routes x
                    WHERE x.sha=p.sha AND x.active=1 AND x.state IN ('indexed','partial')
                      AND (?='' OR x.exam=? OR (? IN ('TAI','GSI','CYL') AND x.exam IN ('TAI/GSI','SIN_CLASIFICAR')))
                    ORDER BY CASE x.exam WHEN ? THEN 0 WHEN 'SIN_CLASIFICAR' THEN 2 ELSE 1 END,x.member>=0,x.path LIMIT 1)
                ORDER BY ranked.rank LIMIT ?
                """, (expression, shortlist, exam, exam, exam, exam, limit))
            hits = [dict(row) for row in cursor]
            if len(hits) >= limit or shortlist < 0:
                break
    if Path(db).resolve() == DEFAULT_DB.resolve() and exam in ("", "TAI") and len(hits) < limit:
        known = {hit["sha"] for hit in hits}
        try:
            historic = search_legacy(expression, limit * 2)
        except sqlite3.Error:
            historic = []
        hits.extend(hit for hit in historic if hit["sha"] not in known)
    return hits[:limit]


def report(conn):
    groups = {}
    for label, where in [("physical", "member<0"), ("archive_members", "member>=0")]:
        groups[label] = {
            "total": dict(conn.execute(f"SELECT count(*) AS files,coalesce(sum(size),0) AS bytes FROM routes WHERE active=1 AND {where}").fetchone()),
            "formats": [dict(row) for row in conn.execute(
                f"SELECT ext,count(*) AS files,sum(size) AS bytes FROM routes WHERE active=1 AND {where} GROUP BY ext ORDER BY files DESC")],
            "exam": dict(conn.execute(f"SELECT exam,count(*) FROM routes WHERE active=1 AND {where} GROUP BY exam")),
        }
    groups["states"] = dict(conn.execute("SELECT state,count(*) FROM routes WHERE active=1 GROUP BY state"))
    groups["unique_indexed"] = conn.execute(
        "SELECT count(DISTINCT sha) FROM routes WHERE active=1 AND state IN ('indexed','partial')").fetchone()[0]
    groups["unique_duplicates"] = dict(conn.execute("""
        SELECT count(*) AS groups,coalesce(sum(n-1),0) AS extra_paths FROM
        (SELECT count(*) AS n FROM routes WHERE active=1 AND sha IS NOT NULL GROUP BY sha HAVING n>1)
        """).fetchone())
    groups["passages"] = conn.execute("""
        SELECT count(*) FROM passage_ids p WHERE EXISTS (
            SELECT 1 FROM routes r WHERE r.sha=p.sha AND r.active=1 AND r.state IN ('indexed','partial'))
        """).fetchone()[0]
    groups["errors"] = [dict(row) for row in conn.execute("SELECT * FROM inventory_errors ORDER BY path")]
    groups["by_exam_state"] = [dict(row) for row in conn.execute(
        "SELECT exam,state,count(*) AS paths,count(DISTINCT sha) AS known_hashes FROM routes WHERE active=1 GROUP BY exam,state")]
    return groups


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    sub = parser.add_subparsers(dest="action", required=True)
    inv = sub.add_parser("inventory")
    inv.add_argument("--root", type=Path, action="append", help="Sustituye los orígenes predeterminados")
    run = sub.add_parser("index")
    run.add_argument("--limit", type=int, default=50000)
    run.add_argument("--seconds", type=int, default=900)
    run.add_argument("--max-mib", type=int, default=80)
    run.add_argument("--max-db-mib", type=int, default=2048)
    run.add_argument("--ocr", type=Path)
    run.add_argument("--ocr-pages", type=int, default=4, help="Máximo de páginas OCR por PDF")
    run.add_argument("--ocr-images", action="store_true")
    run.add_argument("--docling-models", type=Path, help="Modelos locales ya descargados de Docling")
    run.add_argument("--docling-pages", type=int, default=3)
    run.add_argument("--retry", action="store_true")
    run.add_argument("--sample", action="store_true")
    run.add_argument("--match", help="Expresión regular sobre el nombre inventariado")
    run.add_argument("--exam", action="append", choices=("TAI", "GSI", "TAI/GSI", "CYL", "SIN_CLASIFICAR", "OTRO"))
    run.add_argument("--ext", action="append", choices=sorted(SUPPORTED | LEGACY_OFFICE))
    run.add_argument("--state", action="append",
                     choices=("pending", "large", "error", "partial", "ocr_pending", "empty", "indexed", "unsupported"),
                     help="Acota los estados elegibles en esta pasada. Usa --retry para reintentos.")
    run.add_argument("--libreoffice", type=Path, help="Ejecutable para convertir DOC, PPT, PPS o RTF en local")
    run.add_argument("--min-free-gib", type=float, default=15, help="Espacio libre mínimo en unidades de escritura")
    sub.add_parser("report")
    query = sub.add_parser("search")
    query.add_argument("query")
    query.add_argument("--exam", choices=("TAI", "GSI", "CYL", "SIN_CLASIFICAR"), default="")
    query.add_argument("--limit", type=int, default=12)
    args = parser.parse_args()
    if args.action == "search":
        print(json.dumps(search(args.db, args.query, args.exam, args.limit), ensure_ascii=False, indent=2))
        return
    if args.action == "report":
        with closing(read_only(args.db)) as conn:
            conn.execute("BEGIN")
            print(json.dumps(report(conn), ensure_ascii=False, indent=2))
        return
    if args.db.resolve() == LEGACY.resolve():
        parser.error("Indica un índice independiente de la base histórica")
    if args.action == "index":
        low_space = low_space_for_index(args)
        if low_space:
            print(f"Pausa por espacio libre en {', '.join(low_space)} (umbral {args.min_free_gib:g} GiB)", flush=True)
            return
    args.db.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(args.db, timeout=10)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.executescript(SCHEMA)
        if args.action == "inventory":
            roots = [(p.resolve(), "SIN_CLASIFICAR") for p in args.root] if args.root else settings()
            inventory(conn, roots)
            print(json.dumps(report(conn)["states"], ensure_ascii=False))
        else:
            index(conn, args)


if __name__ == "__main__":
    main()