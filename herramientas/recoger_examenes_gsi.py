"""Extrae los exámenes de test de GSI (primer ejercicio) a ficheros crudos JSON.

Lee el catálogo de entrada/gsi/recursos/, extrae el texto de los cuestionarios
y las plantillas de respuestas oficiales, y deja un crudo por convocatoria y
modalidad en datos/fondo/aportes/preguntas/_gsi-crudo/.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import re
import shutil
import subprocess
import tempfile
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOGO = Path("entrada/gsi/recursos/catalogo.json")
SALIDA = Path("datos/fondo/aportes/preguntas/_gsi-crudo")
INFORME = Path("informes/gsi/inventario-examenes-test.md")

LETTERS = "abcd"
LETRA_A_INDICE = {"a": 0, "b": 1, "c": 2, "d": 3, "e": 4}

QUESTION_RE = re.compile(r"^(\d{1,3})\s*[\.\)]\s*(.*)$")
DECIMAL_RE = re.compile(r"^\d{1,3}\.\d")
OCR_QUESTION_RE = re.compile(r"^([SIlOsil])\s*[\.\)]\s*(.*)$")
OPTION_RE = re.compile(r"^([a-z]|[A-E])\s*(?:\)\s*|\.(?:\s+|$))(.*)$")
BARE_OPTION_RE = re.compile(r"^([A-Ea-e])\t+\s*(.*)$")
VISION_DIR = "datos/fondo/extracciones-vision/gsi"
NUEVOS = "_nuevos-2026-12-15"
# Documentos descargados el 15-12-2026 que aún no están en el catálogo (rutas relativas a entrada/gsi/recursos).
# Las plantillas de academia (espejos) se marcan siempre «provisional»: no son de la sede del INAP.
# 2009-LI y 2010-PI: ver <stem>.plantilla.txt en VISION_DIR.
FUENTES_EXTRA = [
    {"convocatoria": "2021-2024", "modalidad": "LI", "anio": 2024,
     "cuestionario": f"{NUEVOS}/GSI-2024-LI-Ejercicio-1-cuestionario.pdf"},
    {"convocatoria": "2021-2024", "modalidad": "PI", "anio": 2024,
     "cuestionario": f"{NUEVOS}/GSI-2024-PI-Ejercicio-1-cuestionario.pdf"},
    {"convocatoria": "2011", "modalidad": "PI", "anio": 2011,
     "cuestionario": f"{NUEVOS}/GSI-2011-PI-Ejercicio-1-cuestionario-zonacondeduque.pdf",
     "nota": "cuestionario tomado de un espejo de academia (cabecera INAP)"},
    # 2009-LI y 2010-PI: plantillas de espejo en tres columnas, ordenadas a mano en
    # datos/fondo/extracciones-vision/gsi/<stem>.plantilla.txt (provisionales)
    {"convocatoria": "2013", "modalidad": "PI", "anio": 2013, "kind": "provisional",
     "plantilla": f"{NUEVOS}/GSI-2013-PI-plantilla-solucion-baquedano.pdf",
     "nota": "plantilla provisional de un espejo de academia"},
]
RESERVE_RE = re.compile(r"^\(?\s*(?:PREGUNTAS\s+DE\s+)?RESERVA\s*\)?\s*:?\s*$", re.I)
BLOCK_RE = re.compile(r"^BLOQUES?\s+(.+?)\s*$", re.I)

NOISE_RES = [
    re.compile(r"^Página\s+\d+\s+de\s+\d+.*$", re.I),
    re.compile(r"^Página\s+\d+$", re.I),
    re.compile(r"^\d{1,2}\s*/\s*\d{1,2}$"),
    re.compile(r"^\d{1,2}\s*[-–]\s*TEST$", re.I),
    re.compile(r"^\d{4}\s*[-–]\s*GSI(?:\s*[-–]?\s*(?:L|LI|P|PI|LIBRE))?\s*$", re.I),
    re.compile(r"^GSI\s*PI\s*[-–]\s*2008/\d+$", re.I),
    re.compile(r"^\d{2}/GSI\s*[-–]?\s*[LP](?:[-–]?\d+)?$", re.I),
    re.compile(r"^\d{1,2}\s*[-–]\s*\d{1,2}$"),
    re.compile(r"^ÚNICA$", re.I),
    re.compile(r"^[A-Z]$"),
]

KEY_PAIR_RE = re.compile(
    r"(?<![\w])(\d{1,3})\s*[\.\)]?\s*(ANULADA|ANULADAS|\(Obsoleta\)|[A-Ea-e])(?=\s|$|[\);,.])",
    re.I,
)


def write_utf8(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)


def write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes((json.dumps(data, ensure_ascii=False, indent=1) + "\n").encode("utf-8"))


def strip_accents(text: str) -> str:
    norm = unicodedata.normalize("NFD", text.lower())
    return "".join(c for c in norm if unicodedata.category(c) != "Mn")


def clean_line(raw: str) -> str:
    line = raw.replace("\ufeff", "").replace("\xa0", " ").replace("\u00ad", "")
    return line.strip()


def is_inap_watermark(line: str) -> bool:
    tokens = line.upper().split()
    if not tokens:
        return False
    allowed = {"INAP", "NAP", "AP", "IN", "P"}
    if all(tok in allowed for tok in tokens) and (len(tokens) >= 2 or line.strip().upper() == "INAP"):
        return True
    compact = re.sub(r"\s+", "", line.upper())
    return bool(compact) and set(compact) <= set("INAP") and len(compact) >= 4 and compact in {
        "INAP",
        "INAPINAP",
        "NAPNAP",
    }


def is_noise_line(line: str, allow_single_letter: bool = True) -> bool:
    if not line:
        return True
    if is_inap_watermark(line):
        return True
    for pattern in NOISE_RES:
        if pattern.match(line):
            if pattern.pattern == r"^[A-Z]$" and not allow_single_letter:
                continue
            return True
    return False


def parse_block_heading(line: str):
    match = BLOCK_RE.match(line.strip())
    if not match:
        return None
    rest = re.sub(r"\s+", " ", match.group(1).upper().replace(".", " ").strip())
    rest = rest.replace("1", "I").replace("11", "II") if rest in {"1", "11", "1 Y 11", "1 Y II", "I Y 11"} else rest
    if rest in {"I", "II", "I Y II", "I E II", "I-II", "I Y II", "II Y I"}:
        return "I-II"
    if rest in {"III", "II1", "1II"}:
        return "III"
    if rest in {"IV", "1V"}:
        return "IV"
    return None


def is_reserve_heading(line: str) -> bool:
    return bool(RESERVE_RE.match(line.strip()))


def join_parts(parts: list[str]) -> str:
    text = ""
    for raw in parts:
        part = re.sub(r"\s+", " ", raw).strip()
        if not part:
            continue
        if not text:
            text = part
            continue
        if text.endswith("-") and not text.endswith("--") and len(text) > 1:
            if text[-2].isalpha() and part[:1].isalnum():
                text = text[:-1] + part
                continue
        text = f"{text} {part}"
    return text.strip()


def split_option_segments(line: str) -> list[str]:
    parts = []
    start = 0
    for match in re.finditer(r"(?:\t+|\s{2,})(?=(?:[a-z]|[A-E])\s*[\)\.])", line):
        prefix = line[start : match.start()]
        if re.match(r"^\s*(?:[a-z]|[A-E])\s*[\)\.]\s*$", prefix):
            continue
        parts.append(prefix)
        start = match.end()
    parts.append(line[start:])
    output = []
    for part in parts:
        stripped = part.strip()
        if re.match(r"^(?:[a-z]|[A-E])\)\s", stripped):
            first_letter = stripped[0].lower()
            cut = 0
            for match in re.finditer(r"(?<=\S)\s+(?=([a-zA-Z])\)\s)", part):
                if match.group(1).lower() == first_letter:
                    continue
                output.append(part[cut : match.start()])
                cut = match.end()
            output.append(part[cut:])
        else:
            output.append(part)
    return output


def _option_count_lookahead(lines: list[str], start: int) -> int:
    count = 0
    seen = 0
    for raw in lines[start + 1 : start + 90]:
        line = clean_line(raw)
        if is_noise_line(line) or not line:
            continue
        if parse_block_heading(line) or is_reserve_heading(line):
            break
        if QUESTION_RE.match(line) and not DECIMAL_RE.match(line):
            number = int(QUESTION_RE.match(line).group(1))
            if number == 2:
                break
        for seg in split_option_segments(line):
            seg = clean_line(seg)
            if OPTION_RE.match(seg):
                count += 1
        seen += 1
        if count >= 2:
            return count
        if seen > 70:
            break
    return count


def _find_question_start(lines: list[str]) -> int | None:
    for i, raw in enumerate(lines):
        line = clean_line(raw)
        if not line or is_noise_line(line, allow_single_letter=False):
            continue
        if parse_block_heading(line) or is_reserve_heading(line):
            continue
        if QUESTION_RE.match(line) and not DECIMAL_RE.match(line):
            number = int(QUESTION_RE.match(line).group(1))
            if number != 1:
                continue
            rest = QUESTION_RE.match(line).group(2).strip()
            if re.match(
                r"^(No abra|Este cuestionario|Todas las preguntas|Marque las respuestas|Sólo se calificarán|"
                r"Recuerde que|A los efectos|No serán valoradas|No es necesario|No separe|En la [“\"']?Hoja)",
                rest,
                re.I,
            ):
                continue
            if _option_count_lookahead(lines, i) >= 2:
                return i
        if OCR_QUESTION_RE.match(line):
            alias = OCR_QUESTION_RE.match(line).group(1).upper()
            if alias in {"I", "S", "L", "O"} and alias == "I":
                # Un "I." de portada o instrucción no basta; se exige una opción real detrás.
                if _option_count_lookahead(lines, i) >= 2:
                    return i
    return None


def _valid_question_marker(line: str, expected: int):
    if DECIMAL_RE.match(line):
        return None
    match = QUESTION_RE.match(line)
    if match:
        return int(match.group(1)), match.group(2), None
    ocr_token = re.match(r"^([0-9SIlOsil]{1,3})\s*[\.\)]\s*(.*)$", line)
    if ocr_token and any(ch.isalpha() for ch in ocr_token.group(1)):
        token = ocr_token.group(1).upper().replace("L", "I")
        mapped = token.translate(str.maketrans({"S": "5", "O": "0", "I": "1"}))
        if mapped.isdigit() and int(mapped) == expected:
            return (
                int(mapped),
                ocr_token.group(2),
                f"numeración OCR: marcador '{token}.' leído como {expected}",
            )
    fallback = re.match(r"^(\d{1,3})\s+(\S.*)$", line)
    if fallback and int(fallback.group(1)) == expected:
        rest = fallback.group(2)
        if rest[:1].isupper() or rest[:1] in "¿¡":
            return int(fallback.group(1)), rest, "marcador de pregunta sin punto ni paréntesis"
    match = OCR_QUESTION_RE.match(line)
    if match:
        char = match.group(1).upper().replace("L", "I")
        mapping = {"S": 5, "I": 1, "O": 0}
        number = mapping.get(char)
        if number is not None and number == expected:
            return number, match.group(2), f"numeración OCR: marcador leído como {number}"
    return None


def _make_question(question: dict) -> dict:
    enunciado = join_parts(question["enunciado"])
    opciones = [join_parts(option["parts"]) for option in question["options"]]
    avisos = list(dict.fromkeys(question["avisos"]))
    dudosa = bool(question["dudosa"])

    if not enunciado:
        avisos.append("enunciado vacío")
        dudosa = True
    elif re.search(
        r"(?:,|\b(?:de|la|el|los|las|que|y|o|en|con|por|para|del|al|un|una|se|es|son))\s*$",
        enunciado,
        re.I,
    ) or (enunciado.endswith("-") and not enunciado.endswith("--")):
        avisos.append("posible enunciado cortado")
        dudosa = True
    if len(opciones) != 4:
        avisos.append(f"tiene {len(opciones)} opciones en lugar de 4")
        dudosa = True
    if any(not option for option in opciones):
        avisos.append("alguna opción está vacía")
        dudosa = True

    result = {
        "numero": question["numero"],
        "enunciado": enunciado,
        "opciones": opciones,
        "clave": None,
        "clave_fuente": "sin-clave",
        "anulada": False,
        "reserva": bool(question["reserva"]),
        "calidad": "dudosa" if dudosa else "ok",
        "avisos": avisos,
    }
    if question.get("bloque") is not None:
        result["bloque"] = question["bloque"]
    return result


def parse_exam_text(text: str) -> list[dict]:
    lines = text.replace("\r", "\n").splitlines()
    start = _find_question_start(lines)
    if start is None:
        return []

    questions: list[dict] = []
    current: dict | None = None
    current_option: list[str] | None = None
    block = None
    reserve = False
    expected = 1
    started = False
    pending_block = None

    def finish():
        nonlocal current, current_option
        if current is not None:
            questions.append(_make_question(current))
        current = None
        current_option = None

    def start_question(number: int, rest: str, warning: str | None, gap_from: int | None = None):
        nonlocal current, current_option, expected
        current = {
            "numero": number,
            "enunciado": [rest] if rest.strip() else [],
            "options": [],
            "avisos": [],
            "dudosa": False,
            "bloque": block,
            "reserva": reserve,
        }
        if gap_from is not None:
            current["avisos"].append(
                f"numeración rota: se esperaba la pregunta {gap_from} y aparece la {number}"
            )
            current["dudosa"] = True
        if warning:
            current["avisos"].append(warning)
            current["dudosa"] = True
        expected = number + 1
        current_option = None

    for idx, raw in enumerate(lines):
        line = clean_line(raw)
        if not line:
            continue

        block_heading = parse_block_heading(line)
        reserve_heading = is_reserve_heading(line)

        if not started:
            if block_heading:
                pending_block = block_heading
                continue
            if is_noise_line(line):
                continue
            if idx != start:
                continue
            marker = _valid_question_marker(line, 1)
            if marker is None:
                continue
            started = True
            block = pending_block
            pending_block = None
            number, rest, warning = marker
            start_question(number, rest, warning)
            continue

        if is_noise_line(line, allow_single_letter=False):
            continue

        if block_heading:
            finish()
            block = block_heading
            reserve = False
            expected = 1
            continue

        if reserve_heading:
            finish()
            reserve = True
            expected = 1
            continue

        if current is None:
            marker = _valid_question_marker(line, expected)
            if marker is not None:
                number, rest, warning = marker
                is_expected = number == expected
                is_gap = number > expected and number <= expected + 5
                if is_expected or is_gap:
                    start_question(number, rest, warning, None if is_expected else expected)
            continue

        marker = _valid_question_marker(line, expected)
        if marker is not None:
            number, rest, warning = marker
            can_start = len(current["options"]) >= 1 or not rest.strip()
            is_expected = number == expected
            is_gap = number > expected and number <= expected + 5
            if can_start and (is_expected or is_gap):
                finish()
                start_question(number, rest, warning, None if is_expected else expected)
                continue

        option_started = False
        for segment in split_option_segments(line):
            seg = clean_line(segment)
            if not seg:
                continue
            match = OPTION_RE.match(seg)
            bare = None
            if not match:
                bare = BARE_OPTION_RE.match(seg)
            if match:
                letter = match.group(1).lower()
                rest = match.group(2)
            elif bare:
                letter = bare.group(1).lower()
                rest = bare.group(2)
                expected_letter = LETTERS[len(current["options"])] if len(current["options"]) < 4 else "e"
                if letter != expected_letter:
                    bare = None
            if match or bare:
                used_letters = [o["letra"] for o in current["options"]]
                if letter in used_letters:
                    current["avisos"].append(f"marcador de opción repetido: {letter}")
                    current["dudosa"] = True
                expected_letter = LETTERS[len(current["options"])] if len(current["options"]) < 4 else "e"
                if letter != expected_letter:
                    current["avisos"].append(
                        f"letra de opción irregular: se esperaba {expected_letter} y aparece {letter}"
                    )
                    current["dudosa"] = True
                if bare:
                    current["avisos"].append(f"marcador de opción '{letter.upper()}' sin paréntesis")
                    current["dudosa"] = True
                if re.match(r"^[a-zA-Z]\)\s", rest.strip()):
                    current["avisos"].append("marcador de opción duplicado en el texto")
                    current["dudosa"] = True
                current["options"].append({"letra": letter, "parts": [rest] if rest.strip() else []})
                current_option = current["options"][-1]["parts"]
                option_started = True
                continue
            if not option_started:
                if current_option is not None:
                    current_option.append(seg)
                else:
                    current["enunciado"].append(seg)

    finish()
    return questions


def _desentrelazar_plantilla(text: str) -> str:
    """Plantillas con tres tablas en columnas (bloques I-II, III y IV) que el PDF entrega fila a fila.

    Se detecta por tres cabeceras seguidas y claves cuya numeración se repite de tres en tres;
    se devuelve el texto reordenado por bloque (y las reservas de III y IV, en parejas).
    """
    lines = [l.strip() for l in text.replace("\r", "\n").splitlines()]
    heads = [i for i, l in enumerate(lines) if re.match(r"^BLOQUES?\s+(I\s*Y\s*II|III|IV)\b", l, re.I)]
    if len(heads) != 3 or heads[2] - heads[0] > 8:
        return text
    key_re = re.compile(r"^(\d{1,3})\s*\.\s*(ANULADA|[A-Da-d])\b", re.I)
    reserva_idx = next((i for i, l in enumerate(lines) if i > heads[2] and re.match(r"^RESERVA", l, re.I)), len(lines))
    main = [key_re.match(l) for l in lines[heads[2] + 1:reserva_idx] if key_re.match(l)]
    if not main or len(main) % 3:
        return text
    if any(int(m.group(1)) != k // 3 + 1 for k, m in enumerate(main)):
        return text
    cols = [[f"{m.group(1)}. {m.group(2)}" for m in main[c::3]] for c in range(3)]
    reserve = [key_re.match(l) for l in lines[reserva_idx:] if key_re.match(l)]
    out = list(lines[:heads[0]])
    for head, col in zip(("BLOQUES I Y II", "BLOQUE III", "BLOQUE IV"), cols):
        out.append(head)
        out.extend(col)
    if reserve and len(reserve) % 2 == 0:
        for offset, head in ((0, "BLOQUE III"), (1, "BLOQUE IV")):
            out.append(head)
            out.append("RESERVA:")
            out.extend(f"{m.group(1)}. {m.group(2)}" for m in reserve[offset::2])
    return "\n".join(out) + "\n"


def parse_template_text(text: str, kind_hint: str | None = None) -> dict:
    """Devuelve claves por (bloque, reserva, numero), y el tipo de plantilla."""
    text = _desentrelazar_plantilla(text)
    keys: dict[tuple, dict] = {}
    modificadas: set[tuple] = set()
    block = None
    reserve = False
    pending: int | None = None
    lines = text.replace("\r", "\n").splitlines()

    def record(number: int, token: str, modificada: bool = False):
        key = (block, reserve, number)
        token_norm = token.strip()
        entry = keys.setdefault(key, {"clave": None, "anulada": False})
        if token_norm.upper().startswith("ANULADA") or "obsoleta" in token_norm.lower():
            entry["clave"] = None
            entry["anulada"] = True
        else:
            letter = token_norm[0].lower()
            if letter in LETRA_A_INDICE:
                entry["clave"] = LETRA_A_INDICE[letter]
                entry["anulada"] = False
        if modificada:
            modificadas.add(key)

    for raw in lines:
        line = clean_line(raw)
        if not line or is_inap_watermark(line):
            continue
        block_heading = parse_block_heading(line)
        if block_heading:
            block = block_heading
            reserve = False
            pending = None
            continue
        if is_reserve_heading(line):
            reserve = True
            pending = None
            continue
        if is_noise_line(line, allow_single_letter=False):
            continue

        if pending is not None:
            match = re.match(r"^\s*(ANULADA|ANULADAS|\(Obsoleta\)|[A-Ea-e])(?:\s|$|\(|,)", line, re.I)
            if match:
                record(pending, match.group(1), "MODIFICADA" in line.upper())
                pending = None
                continue
            pending = None

        number_only = re.match(r"^(\d{1,3})\s*[\.\)]\s*$", line)
        if number_only:
            pending = int(number_only.group(1))
            continue

        matches = list(KEY_PAIR_RE.finditer(line))
        if matches:
            for idx, match in enumerate(matches):
                tail_end = matches[idx + 1].start() if idx + 1 < len(matches) else len(line)
                tail = line[match.end() : tail_end]
                record(int(match.group(1)), match.group(2), "MODIFICADA" in tail.upper())

    head = strip_accents(text[:2500])
    filename = ""
    if kind_hint:
        filename = strip_accents(Path(kind_hint).name)
    if (
        "provisional" in head
        or "plant_prov" in filename
        or re.search(r"plantilla[_\- ]?prov", filename)
        or "prov_" in filename
    ):
        kind = "provisional"
    elif "definitiva" in head or "definitiv" in filename:
        kind = "definitiva"
    else:
        kind = "definitiva"
    oficial = not re.search(r"\bno\s+oficial", strip_accents(text[:4000]))
    return {
        "kind": kind,
        "keys": keys,
        "modificadas": modificadas,
        "oficial": oficial,
    }


def _soffice_path() -> str | None:
    found = shutil.which("soffice") or shutil.which("libreoffice")
    if found:
        return found
    for candidate in (
        r"C:\Program Files\LibreOffice\program\soffice.exe",
        r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def _read_office_text(path: Path) -> str:
    soffice = _soffice_path()
    if not soffice:
        return ""
    with tempfile.TemporaryDirectory(prefix="gsi-crudo-", ignore_cleanup_errors=True) as tmp:
        tmp_path = Path(tmp)
        try:
            subprocess.run(
                [
                    soffice,
                    "--headless",
                    "--norestore",
                    "--convert-to",
                    "txt:Text (encoded):UTF8",
                    "--outdir",
                    str(tmp_path),
                    str(path),
                ],
                capture_output=True,
                timeout=90,
            )
        except subprocess.TimeoutExpired:
            return ""
        target = tmp_path / f"{path.stem}.txt"
        if not target.exists() and path.suffix.lower() == ".rtf":
            pandoc = shutil.which("pandoc")
            if pandoc:
                try:
                    subprocess.run(
                        [pandoc, str(path), "-t", "plain", "-o", str(target)],
                        capture_output=True,
                        timeout=90,
                    )
                except subprocess.TimeoutExpired:
                    return ""
        if not target.exists():
            return ""
        return target.read_text(encoding="utf-8-sig", errors="replace")


def read_source_text(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".txt":
        return path.read_text(encoding="utf-8-sig", errors="replace")
    if suffix == ".pdf":
        import pymupdf

        with pymupdf.open(path) as document:
            return "\n".join(page.get_text() for page in document)
    if suffix in {".doc", ".rtf"}:
        return _read_office_text(path)
    return ""


def load_catalog(root: Path = ROOT) -> dict[str, dict]:
    path = root / CATALOGO
    entries = json.loads(path.read_text(encoding="utf-8"))
    return {entry["archivo"]: entry for entry in entries}


def _convocatoria_from_folder(folder: str) -> str:
    if folder == "2020-2021-y-2022":
        return "2020-2022"
    if folder == "2021-2024":
        return "2021-2024"
    return folder


def build_plan(catalog: dict[str, dict], examenes_inap: dict[str, dict] | None = None) -> dict[tuple[str, str], dict]:
    plan: dict[tuple[str, str], dict] = {}

    def get(conv: str, mode: str) -> dict:
        return plan.setdefault(
            (conv, mode),
            {
                "convocatoria": conv,
                "modalidad": mode,
                "ejercicio": 1,
                "anio": None,
                "cuestionario": None,
                "cuestionario_entry": None,
                "source_base": "entrada/gsi/recursos",
                "plantillas": [],
                "notas": [],
            },
        )

    def add_sede(rel: str, entry: dict):
        name = Path(rel).name
        low = name.lower()
        if "/docs/" in rel:
            tail = rel.split("/docs/", 1)[1]
            match = re.match(r"^(ingreso-libre|promocion-interna)-([^_]+?)__", tail)
            if not match:
                return
            mode = "LI" if match.group(1) == "ingreso-libre" else "PI"
            folder = match.group(2)
            conv = _convocatoria_from_folder(folder)
        elif "/docs2025/" in rel:
            if name.startswith("LI__"):
                mode = "LI"
            elif name.startswith("PI__"):
                mode = "PI"
            else:
                return
            conv = "2025"
        else:
            return
        item = get(conv, mode)
        anio = entry.get("anio_inferido")
        if anio and item["anio"] is None:
            item["anio"] = int(anio)
        is_cuestionario = (
            ("cuestionario" in low or "cues_1er_ejer" in low or "cuest_1er_ejer" in low)
            and "segundo" not in low
            and not low.endswith("2ej.pdf")
        )
        if is_cuestionario:
            item["cuestionario"] = rel
            item["cuestionario_entry"] = entry
            return
        is_plantilla = (
            ("plantilla" in low or "plant_" in low)
            and "gsi" in low
        )
        if is_plantilla and low.endswith(".pdf"):
            item["plantillas"].append({"archivo": rel, "entry": entry})

    for rel, entry in sorted(catalog.items()):
        if rel.startswith("inap-historico/gsi/"):
            name = Path(rel).name
            exam = re.match(r"^GSI-(\d{4})-(LI|PI)-Ejercicio-1\.(pdf|doc|rtf)$", name, re.I)
            if exam:
                year, mode = exam.group(1), exam.group(2).upper()
                item = get(year, mode)
                item["anio"] = int(entry.get("anio_inferido") or year)
                item["cuestionario"] = rel
                item["cuestionario_entry"] = entry
                continue
            template = re.match(r"^GSI-(\d{4})-(LI|PI)(?:-Ejercicio-1)?-soluci-n\.(pdf|doc)$", name, re.I)
            if template:
                year, mode = template.group(1), template.group(2).upper()
                item = get(year, mode)
                if item["anio"] is None:
                    item["anio"] = int(entry.get("anio_inferido") or year)
                item["plantillas"].append({"archivo": rel, "entry": entry})
        elif rel.startswith("inap-sede/"):
            add_sede(rel, entry)

    # Casos históricos en los que el único PDF disponible es un "solución" combinado.
    for year, mode in (("2004", "LI"), ("2005", "LI")):
        item = plan.get((year, mode))
        if item and not item["cuestionario"] and item["plantillas"]:
            combined = item["plantillas"][0]
            item["cuestionario"] = combined["archivo"]
            item["cuestionario_entry"] = combined["entry"]
            item["plantillas"] = []
            if year == "2005":
                item["notas"].append(
                    "el PDF de solución contiene el cuestionario; no hay plantilla de texto aparte "
                    "(la última página parece una imagen)"
                )
            else:
                item["notas"].append("el PDF de solución escaneado contiene el cuestionario y las respuestas")

    # Copias de examenes-inap: se prefieren cuando el texto es mejor (2013 PI).
    if examenes_inap:
        overrides = {
            "GSI-PI-2013.pdf": ("2013", "PI"),
        }
        for name, (conv, mode) in overrides.items():
            if name not in examenes_inap:
                continue
            item = plan.get((conv, mode))
            if not item:
                continue
            old_entry = item["cuestionario_entry"] or {}
            merged = dict(old_entry)
            merged.update(examenes_inap[name])
            item["cuestionario"] = name
            item["cuestionario_entry"] = merged
            item["source_base"] = "entrada/gsi/examenes-inap"
            item["notas"].append(
                "se usa la copia de examenes-inap, que tiene el texto mucho más limpio que la histórica"
            )

    # Documentos hallados después (carpeta _nuevos): se añaden al plan sin tocar el catálogo.
    for extra in FUENTES_EXTRA:
        item = get(extra["convocatoria"], extra["modalidad"])
        if extra.get("anio"):
            item["anio"] = extra["anio"]
        if extra.get("cuestionario") and not item["cuestionario"]:
            item["cuestionario"] = extra["cuestionario"]
            item["cuestionario_entry"] = {}
        if extra.get("plantilla"):
            item["plantillas"].append({
                "archivo": extra["plantilla"],
                "entry": {},
                "kind": extra.get("kind"),
                "espejo": True,
            })
        if extra.get("nota"):
            item["notas"].append(extra["nota"])

    # Deduplicar plantillas por sha256.
    for item in plan.values():
        seen = set()
        unique = []
        for candidate in item["plantillas"]:
            digest = candidate["entry"].get("sha256") or candidate["archivo"]
            if digest in seen:
                continue
            seen.add(digest)
            unique.append(candidate)
        item["plantillas"] = unique
    return plan


def _letter(index: int | None) -> str:
    if index is None:
        return "ANULADA"
    return LETTERS[index].upper()


def _template_summary(parsed_template: dict | None) -> str:
    if not parsed_template:
        return "sin plantilla"
    return parsed_template["kind"]


def apply_template_keys(questions: list[dict], templates: list[dict]) -> dict:
    official = [t for t in templates if t["oficial"] and t["keys"]]
    defs = [t for t in official if t["kind"] == "definitiva"]
    provs = [t for t in official if t["kind"] == "provisional"]
    definitive = max(defs, key=lambda t: len(t["keys"])) if defs else None
    provisional = max(provs, key=lambda t: len(t["keys"])) if provs else None
    used = definitive or provisional
    used_kind = "plantilla-definitiva" if definitive else ("plantilla-provisional" if provisional else "sin-clave")

    exam_keys = set()
    missing_keys = []
    for question in questions:
        key = (question.get("bloque"), question["reserva"], question["numero"])
        exam_keys.add(key)
        entry = None
        if definitive and key in definitive["keys"]:
            entry = definitive["keys"][key]
        elif provisional and not definitive and key in provisional["keys"]:
            entry = provisional["keys"][key]
        elif definitive and key not in definitive["keys"] and provisional and key in provisional["keys"]:
            entry = None

        if entry is None:
            question["clave"] = None
            question["anulada"] = False
            question["clave_fuente"] = "sin-clave"
            if used is not None:
                aviso = "sin respuesta en la plantilla para esta pregunta"
                if aviso not in question["avisos"]:
                    question["avisos"].append(aviso)
                question["calidad"] = "dudosa"
                missing_keys.append(key)
        else:
            question["clave_fuente"] = used_kind
            if entry["anulada"]:
                question["clave"] = None
                question["anulada"] = True
                aviso = f"anulada según {used_kind.replace('plantilla-', 'plantilla ')}"
                if aviso not in question["avisos"]:
                    question["avisos"].append(aviso)
            else:
                question["clave"] = entry["clave"]
                question["anulada"] = False

        if definitive and key in definitive["modificadas"]:
            aviso = "marcada como MODIFICADA en la plantilla definitiva"
            if aviso not in question["avisos"]:
                question["avisos"].append(aviso)

        if definitive and provisional:
            def_entry = definitive["keys"].get(key)
            prov_entry = provisional["keys"].get(key)
            if def_entry is not None and prov_entry is not None:
                different = (
                    def_entry["anulada"] != prov_entry["anulada"]
                    or (
                        not def_entry["anulada"]
                        and not prov_entry["anulada"]
                        and def_entry["clave"] != prov_entry["clave"]
                    )
                )
                if different:
                    if def_entry["anulada"]:
                        detail = f"anulada en la definitiva (provisional: {_letter(prov_entry['clave'])})"
                    elif prov_entry["anulada"]:
                        detail = f"{_letter(def_entry['clave'])} en la definitiva (provisional: anulada)"
                    else:
                        detail = (
                            f"{_letter(def_entry['clave'])} en la definitiva "
                            f"(provisional: {_letter(prov_entry['clave'])})"
                        )
                    aviso = f"cambia respecto a la plantilla provisional: {detail}"
                    if aviso not in question["avisos"]:
                        question["avisos"].append(aviso)
            elif def_entry is None and prov_entry is not None:
                aviso = "la plantilla definitiva no trae esta pregunta"
                if aviso not in question["avisos"]:
                    question["avisos"].append(aviso)

    template_only = []
    if used is not None:
        template_only = sorted(set(used["keys"]) - exam_keys)
    return {
        "used_template": used,
        "used_kind": used_kind,
        "missing_keys": missing_keys,
        "template_only": template_only,
        "definitive": definitive,
        "provisional": provisional,
    }


def pending_plantilla_state(root: Path, candidates: list[dict]) -> str:
    if not candidates:
        return "no"
    official = False
    nonofficial = False
    without_text = False
    for candidate in candidates:
        p_path = root / "entrada/gsi/recursos" / candidate["archivo"]
        if not p_path.exists():
            continue
        p_text = read_source_text(p_path)
        if len(re.sub(r"\s+", "", p_text)) < 20:
            without_text = True
            continue
        parsed = parse_template_text(p_text, kind_hint=candidate["archivo"])
        if parsed["oficial"] and parsed["keys"]:
            official = True
        elif not parsed["oficial"]:
            nonofficial = True
    if official:
        return "sí"
    if nonofficial:
        return "no (no oficial)"
    if without_text:
        return "sí (sin texto; pendiente de OCR)"
    return "no"


def _ocr_tools() -> list[str]:
    tools = []
    if shutil.which("tesseract"):
        tools.append("tesseract")
    for module, label in (
        ("rapidocr_onnxruntime", "rapidocr_onnxruntime"),
        ("pytesseract", "pytesseract"),
        ("easyocr", "easyocr"),
    ):
        if importlib.util.find_spec(module):
            tools.append(label)
    return tools


def _fmt_percent(part: int, total: int) -> str:
    if total == 0:
        return "0 %"
    return f"{100 * part / total:.1f} %"


def _unir_bloques_i_ii(text: str) -> str:
    """Las transcripciones separan «BLOQUE I» y «BLOQUE II»; el cuestionario los numera seguidos (1-50)."""
    lines = text.splitlines()
    out = []
    for line in lines:
        head = line.strip().upper()
        if head == "BLOQUE I":
            out.append("BLOQUES I Y II")
        elif head == "BLOQUE II":
            continue
        else:
            out.append(line)
    return "\n".join(out) + "\n"


def build_all(root: Path = ROOT, output_dir: Path | None = None, report_path: Path | None = None) -> dict:
    root = Path(root)
    output_dir = Path(output_dir) if output_dir else root / SALIDA
    report_path = Path(report_path) if report_path else root / INFORME
    catalog = load_catalog(root)
    inap_catalog_path = root / "entrada/gsi/examenes-inap/catalogo.json"
    examenes_inap = {}
    if inap_catalog_path.exists():
        examenes_inap = {
            entry["archivo"]: entry
            for entry in json.loads(inap_catalog_path.read_text(encoding="utf-8"))
        }
    plan = build_plan(catalog, examenes_inap)
    output_dir.mkdir(parents=True, exist_ok=True)

    processed = []
    pending_ocr = []
    without_exam = []
    problems = []

    for (conv, mode), item in sorted(
        plan.items(), key=lambda kv: (kv[1]["anio"] or 9999, kv[0][0], kv[0][1])
    ):
        anio = item["anio"]
        if anio is None:
            anio = int(re.match(r"\d{4}", conv).group(0)) if re.match(r"\d{4}", conv) else None
        rel = item["cuestionario"]
        base = {
            "convocatoria": conv,
            "modalidad": mode,
            "anio": anio,
            "cuestionario": rel,
            "plantillas": [p["archivo"] for p in item["plantillas"]],
            "notas": list(item["notas"]),
        }
        if not rel:
            without_exam.append(base | {"motivo": "no hay cuestionario del primer ejercicio en el material"})
            continue
        source_base = item.get("source_base", "entrada/gsi/recursos")
        source_path = root / source_base / rel
        if not source_path.exists():
            without_exam.append(base | {"motivo": "fichero de cuestionario no encontrado"})
            continue
        entry = item["cuestionario_entry"] or catalog.get(rel, {})
        transcripcion = root / VISION_DIR / f"{Path(rel).stem}.txt"
        if transcripcion.exists():
            # PDF escaneado transcrito por visión (cotejado aparte contra OCR)
            text = _unir_bloques_i_ii(transcripcion.read_text(encoding="utf-8-sig"))
            base["transcripcion"] = transcripcion.relative_to(root).as_posix()
        elif entry.get("escaneado_sin_texto"):
            pending_ocr.append(
                base
                | {
                    "motivo": "PDF escaneado sin texto",
                    "plantilla_disponible": pending_plantilla_state(root, item["plantillas"]),
                }
            )
            continue
        else:
            text = read_source_text(source_path)
        if len(re.sub(r"\s+", "", text)) < 120:
            pending_ocr.append(
                base
                | {
                    "motivo": "sin texto extraíble",
                    "plantilla_disponible": pending_plantilla_state(root, item["plantillas"]),
                }
            )
            continue

        questions = parse_exam_text(text)
        if not questions:
            without_exam.append(base | {"motivo": "no se han reconocido preguntas en el texto"})
            continue

        parsed_templates = []
        for candidate in item["plantillas"]:
            p_path = root / "entrada/gsi/recursos" / candidate["archivo"]
            if not p_path.exists():
                continue
            p_text = read_source_text(p_path)
            if len(re.sub(r"\s+", "", p_text)) < 20:
                parsed_templates.append(
                    {"kind": None, "keys": {}, "modificadas": set(), "oficial": False, "archivo": candidate["archivo"]}
                )
                continue
            parsed = parse_template_text(p_text, kind_hint=candidate["archivo"])
            if candidate.get("kind"):
                parsed["kind"] = candidate["kind"]
            parsed["archivo"] = candidate["archivo"]
            parsed_templates.append(parsed)

        plantilla_vision = root / VISION_DIR / f"{Path(rel).stem}.plantilla.txt"
        if plantilla_vision.exists():
            parsed = parse_template_text(plantilla_vision.read_text(encoding="utf-8-sig"),
                                         kind_hint=plantilla_vision.name)
            parsed["archivo"] = plantilla_vision.relative_to(root).as_posix()
            parsed_templates.append(parsed)

        key_report = apply_template_keys(questions, parsed_templates)
        used_plantilla = key_report["used_template"]["archivo"] if key_report["used_template"] else None
        discarded = [t["archivo"] for t in parsed_templates if not t["oficial"]]
        empty_templates = [
            t["archivo"] for t in parsed_templates if t["oficial"] and not t["keys"] and t["kind"] is not None
        ]

        raw = {
            "fuente": {
                "cuestionario": f"{source_base}/{rel}",
                "plantilla": (used_plantilla if used_plantilla and used_plantilla.startswith("datos/")
                              else f"entrada/gsi/recursos/{used_plantilla}") if used_plantilla else None,
                "url": entry.get("url"),
                "sha256": entry.get("sha256") or hashlib.sha256(source_path.read_bytes()).hexdigest(),
                "anio": anio,
                "modalidad": mode,
                "ejercicio": 1,
            },
            "preguntas": questions,
        }
        filename = f"{conv}-{mode}-1.json"
        write_json(output_dir / filename, raw)

        total = len(questions)
        with_key = sum(1 for q in questions if q["clave"] is not None)
        annulled = sum(1 for q in questions if q["anulada"])
        doubtful = sum(1 for q in questions if q["calidad"] == "dudosa")
        processed.append(
            base
            | {
                "archivo": filename,
                "total": total,
                "con_clave": with_key,
                "anuladas": annulled,
                "dudosas": doubtful,
                "clave_fuente": key_report["used_kind"],
                "plantilla_usada": used_plantilla,
                "plantillas_descartadas": discarded,
                "plantillas_vacias": empty_templates,
                "claves_huerfanas": key_report["template_only"],
                "preguntas_sin_clave_en_plantilla": key_report["missing_keys"],
                "preguntas": questions,
                "raw_file": output_dir / filename,
            }
        )
        if key_report["missing_keys"]:
            problems.append(
                f"{conv}-{mode}: {len(key_report['missing_keys'])} preguntas sin respuesta en la plantilla"
            )
        if key_report["template_only"]:
            problems.append(
                f"{conv}-{mode}: {len(key_report['template_only'])} claves de plantilla sin pregunta"
            )
        if discarded:
            problems.append(f"{conv}-{mode}: plantilla descartada por no ser oficial ({', '.join(discarded)})")

    report = render_report(processed, pending_ocr, without_exam, problems, root)
    write_utf8(report_path, report)

    summary = {
        "examenes_procesados": len(processed),
        "preguntas_totales": sum(item["total"] for item in processed),
        "con_clave": sum(item["con_clave"] for item in processed),
        "anuladas": sum(item["anuladas"] for item in processed),
        "dudosas": sum(item["dudosas"] for item in processed),
        "pendientes_ocr": len(pending_ocr),
        "sin_cuestionario": len(without_exam),
        "problemas": problems,
        "processed": processed,
        "pending_ocr": pending_ocr,
        "without_exam": without_exam,
    }
    return summary


def _pick_examples(processed: list[dict]) -> list[dict]:
    preferred = ["2006", "2011", "2019", "2025", "2005", "2013"]
    examples = []
    used_years = set()
    for year in preferred:
        for item in processed:
            if item["convocatoria"] != year or year in used_years:
                continue
            candidate = next(
                (
                    q
                    for q in item["preguntas"]
                    if q["calidad"] == "ok"
                    and len(q["opciones"]) == 4
                    and q["enunciado"]
                    and not q["reserva"]
                ),
                None,
            )
            if candidate:
                examples.append({"anio": year, "modalidad": item["modalidad"], "pregunta": candidate})
                used_years.add(year)
                break
        if len(examples) == 3:
            break
    return examples


def render_report(processed, pending_ocr, without_exam, problems, root: Path) -> str:
    lines = []
    lines.append("# Inventario de exámenes de test de GSI")
    lines.append("")
    lines.append(
        "Crudos generados en `datos/fondo/aportes/preguntas/_gsi-crudo/`. "
        "Se han procesado únicamente los cuestionarios del primer ejercicio con texto extraíble."
    )
    lines.append("")
    lines.append("## Exámenes procesados")
    lines.append("")
    lines.append("| Convocatoria | Modalidad | Año | Preguntas | Con clave | Anuladas | Dudosas | Plantilla | Fichero |")
    lines.append("|---|---|---:|---:|---:|---:|---:|---|---|")
    for item in processed:
        plantilla_label = {
            "plantilla-definitiva": "definitiva",
            "plantilla-provisional": "provisional",
            "sin-clave": "sin plantilla",
        }.get(item["clave_fuente"], item["clave_fuente"])
        if item["plantilla_usada"] and item["clave_fuente"] == "plantilla-provisional":
            plantilla_label = "provisional"
        lines.append(
            f"| {item['convocatoria']} | {item['modalidad']} | {item['anio']} | {item['total']} | "
            f"{item['con_clave']} | {item['anuladas']} | {item['dudosas']} | {plantilla_label} | "
            f"`{item['archivo']}` |"
        )
    lines.append("")
    total = sum(item["total"] for item in processed)
    with_key = sum(item["con_clave"] for item in processed)
    annulled = sum(item["anuladas"] for item in processed)
    doubtful = sum(item["dudosas"] for item in processed)
    lines.append(
        f"Total: **{len(processed)} exámenes**, **{total} preguntas**, **{with_key} con clave** "
        f"({_fmt_percent(with_key, total)}), **{annulled} anuladas** y **{doubtful} dudosas**."
    )
    lines.append("")
    lines.append("## Exámenes sin texto extraíble (pendientes de OCR)")
    lines.append("")
    ocr_tools = _ocr_tools()
    if ocr_tools:
        lines.append(
            "Herramientas de OCR detectadas en el entorno: "
            + ", ".join(f"`{tool}`" for tool in ocr_tools)
            + ". No se ha aplicado OCR en este lote; estos exámenes quedan pendientes."
        )
    else:
        lines.append("No se ha detectado ningún motor de OCR disponible en el entorno; quedan pendientes de OCR.")
    lines.append("")
    if pending_ocr:
        lines.append("| Convocatoria | Modalidad | Año | Fichero | Plantilla disponible | Motivo |")
        lines.append("|---|---|---:|---|---|---|")
        for item in pending_ocr:
            plantilla = item.get("plantilla_disponible") or "no"
            lines.append(
                f"| {item['convocatoria']} | {item['modalidad']} | {item['anio']} | "
                f"`{item['cuestionario']}` | {plantilla} | {item['motivo']} |"
            )
        for item in pending_ocr:
            if "no oficial" in str(item.get("plantilla_disponible", "")):
                lines.append(
                    f"- {item['convocatoria']} {item['modalidad']}: la plantilla disponible se descarta "
                    "porque el propio documento la declara no oficial."
                )
    else:
        lines.append("No hay exámenes pendientes de OCR.")
    lines.append("")
    if any("no hay plantilla" in note.lower() or "sin plantilla" in note.lower() for item in processed for note in item["notas"]):
        lines.append("Notas de exámenes procesados:")
        for item in processed:
            for note in item["notas"]:
                lines.append(f"- {item['convocatoria']} {item['modalidad']}: {note}.")
        lines.append("")

    lines.append("## Exámenes sin cuestionario en el material")
    lines.append("")
    if without_exam:
        lines.append("| Convocatoria | Modalidad | Año | Motivo | Plantillas disponibles |")
        lines.append("|---|---|---:|---|---|")
        for item in without_exam:
            plantillas = ", ".join(f"`{Path(p).name}`" for p in item["plantillas"]) or "ninguna"
            lines.append(
                f"| {item['convocatoria']} | {item['modalidad']} | {item['anio']} | {item['motivo']} | {plantillas} |"
            )
    else:
        lines.append("Todos los procesos tienen cuestionario en el material.")
    lines.append("")

    lines.append("## Exámenes sin plantilla oficial")
    lines.append("")
    no_key = [item for item in processed if item["clave_fuente"] == "sin-clave"]
    if no_key:
        lines.append("| Convocatoria | Modalidad | Año | Preguntas | Motivo |")
        lines.append("|---|---|---:|---:|---|")
        for item in no_key:
            motivo = "no hay plantilla de respuestas utilizable"
            if item["plantillas_descartadas"]:
                motivo = "plantilla descartada por no ser oficial: " + ", ".join(
                    f"`{Path(p).name}`" for p in item["plantillas_descartadas"]
                )
            if item["notas"]:
                motivo += "; " + "; ".join(item["notas"])
            lines.append(
                f"| {item['convocatoria']} | {item['modalidad']} | {item['anio']} | {item['total']} | {motivo} |"
            )
    else:
        lines.append("Todos los exámenes procesados tienen plantilla oficial.")
    lines.append("")

    changed = [
        (item, q)
        for item in processed
        for q in item["preguntas"]
        if any("cambia respecto a la plantilla provisional" in aviso for aviso in q["avisos"])
    ]
    if changed:
        lines.append("## Cambios entre plantilla provisional y definitiva")
        lines.append("")
        lines.append("| Convocatoria | Modalidad | Pregunta | Aviso |")
        lines.append("|---|---|---:|---|")
        for item, q in changed:
            aviso = next(a for a in q["avisos"] if "cambia respecto a la plantilla provisional" in a)
            block_label = f" ({q['bloque']})" if q.get("bloque") else ""
            reserve_label = " reserva" if q["reserva"] else ""
            lines.append(
                f"| {item['convocatoria']}{block_label} | {item['modalidad']} | {q['numero']}{reserve_label} | {aviso} |"
            )
        lines.append("")

    lines.append("## Problemas y avisos detectados")
    lines.append("")
    if problems:
        for problem in problems:
            lines.append(f"- {problem}")
    else:
        lines.append("- Sin incidencias en el cruce cuestionario-plantilla.")
    from collections import Counter

    def short_reason(aviso: str) -> str:
        if aviso.startswith("letra de opción irregular"):
            return "letras de opción irregulares"
        if aviso.startswith("numeración OCR"):
            return "números de pregunta leídos por OCR"
        if aviso.startswith("marcador de opción repetido"):
            return "marcadores de opción repetidos"
        if aviso.startswith("marcador de opción duplicado"):
            return "marcador de opción duplicado en el texto"
        if aviso.startswith("marcador de opción"):
            return "marcadores de opción sin paréntesis"
        if aviso.startswith("marcador de pregunta"):
            return "marcador de pregunta sin punto"
        if aviso.startswith("numeración rota"):
            return "saltos en la numeración"
        if aviso.startswith("tiene "):
            return "opciones distintas de cuatro"
        if aviso.startswith("alguna opción"):
            return "opciones vacías"
        if aviso.startswith("enunciado vacío"):
            return "enunciados vacíos"
        return aviso

    for item in processed:
        doubtful = [q for q in item["preguntas"] if q["calidad"] == "dudosa"]
        if not doubtful:
            continue
        if len(doubtful) <= 12:
            for q in doubtful:
                placeholder = f" ({q['bloque']})" if q.get("bloque") else ""
                reserve = " reserva" if q["reserva"] else ""
                lines.append(
                    f"- {item['convocatoria']}-{item['modalidad']}{placeholder}, pregunta {q['numero']}{reserve}: "
                    + "; ".join(q["avisos"])
                )
        else:
            reasons = Counter()
            for q in doubtful:
                seen = set()
                for aviso in q["avisos"]:
                    reason = short_reason(aviso)
                    if reason not in seen:
                        reasons[reason] += 1
                        seen.add(reason)
            detail = ", ".join(f"{count} con {reason}" for reason, count in reasons.most_common())
            lines.append(
                f"- {item['convocatoria']}-{item['modalidad']}: {len(doubtful)} preguntas dudosas "
                f"({detail}). El texto procede de un PDF con OCR deficiente; se conserva literal."
            )
    lines.append("")

    examples = _pick_examples(processed)
    lines.append("## Ejemplos de preguntas extraídas")
    lines.append("")
    for example in examples:
        lines.append(f"### {example['anio']} · {example['modalidad']} · pregunta {example['pregunta']['numero']}")
        lines.append("")
        lines.append("```json")
        lines.append(json.dumps(example["pregunta"], ensure_ascii=False, indent=2))
        lines.append("```")
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def main():
    summary = build_all()
    print(
        f"{summary['examenes_procesados']} exámenes procesados · "
        f"{summary['preguntas_totales']} preguntas · {summary['con_clave']} con clave · "
        f"{summary['anuladas']} anuladas · {summary['dudosas']} dudosas · "
        f"{summary['pendientes_ocr']} pendientes de OCR · {summary['sin_cuestionario']} sin cuestionario"
    )
    for problem in summary["problemas"]:
        print("AVISO:", problem)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
