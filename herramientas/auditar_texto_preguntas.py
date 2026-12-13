"""Audita la calidad tipográfica del banco de estudio publicado.

Lee la instantánea que consume la app (`app/estudio-datos`), detecta texto roto
por la extracción desde PDF u OCR y deja propuestas separadas por confianza.
No modifica nada: la aplicación de correcciones vive en
`aplicar_correcciones_texto.py`.
"""

import argparse
import json
import re
import unicodedata
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
D = ROOT / "datos"
DATA = ROOT / "app" / "estudio-datos"
OUT = ROOT / "informes" / "calidad-texto"

WORD = re.compile(r"[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+")
LATEX_CMD = re.compile(r"\\[A-Za-z]+")
CODE_HINT = re.compile(
    r"```|`|\t|::|&lt;|&gt;|&quot;|[{}]|<[A-Za-z/!]|"
    r"\b(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|UNION|FROM|WHERE|JOIN|INNER|GROUP|ORDER|HAVING|LIMIT|NULL|VALUES|INTO|ALL|class|public|private|void|int|String|import|return|def|function)\b|"
    r"\b(?:iptables|ip6tables|dport|sport|ACCEPT|REJECT|sudo|chmod|chown|systemctl|apt-get|yum|dnf|ssh|scp|grep|awk|sed|echo|export|PATH)\b"
)
TECH_HINT = re.compile(
    r"_|\b\w+\s*=\s*[^=]|\b\w+\.\w+\(|\b\w+\.(?:csv|java|py|js|sh|bat|exe|dll|xml|json|html|css|sql|zip)\b|"
    r"\b(?:useradd|usernew|usermod|groupadd|passwd|chmod|chown|netsh|ipconfig|ifconfig|tar|curl|wget|git|docker|kubectl|mysql|psql|nginx|apache)\b|"
    r"\b(?:tabla|campo|clase|elemento|variable|usuario|columna|atributo|fragmento|array|paquete)\s+"
    r"(?!(?:de|del|la|el|los|las|un|una|en|a|que|se|no|su|con|por|para|como|es|son|está|esta)\b)"
    r"[A-Za-z_][A-Za-z0-9_]*",
    re.I,
)
TECH_WORDS = re.compile(
    r"\b(?:programación|clase|método|variable|array|vector|matriz|bucle|script|algoritmo|tabla|columna|"
    r"fichero|servidor|subred|máscara|byte|bit|procesador|disco|kernel|shell|comando|framework|"
    r"API|HTTP|HTTPS|TCP|UDP|IP|DNS|DHCP|RAID|SQL|HTML|CSS|XML|XSD|XPath|XSLT|Java|Python|"
    r"JavaScript|Linux|Windows|PowerShell|router|switch|firewall|cortafuegos|base de datos)\b",
    re.I,
)
SQL_KEYWORDS = {
    "select", "insert", "update", "delete", "create", "alter", "drop", "union", "from",
    "where", "join", "inner", "group", "order", "having", "limit", "null", "values",
    "into", "all", "and", "or", "table", "index", "primary", "key", "foreign",
}

# Palabras con tilde que no se confunden con otra palabra española válida.
SAFE_ACCENTS = {
    "titulo": "título", "articulo": "artículo", "capitulo": "capítulo",
    "parrafo": "párrafo", "parrafos": "párrafos", "capitulos": "capítulos",
    "articulos": "artículos", "titulos": "títulos",
    "organica": "orgánica", "organico": "orgánico",
    "organicas": "orgánicas", "organicos": "orgánicos",
    "union": "unión", "camara": "cámara", "camaras": "cámaras",
    "espana": "españa", "espanol": "español", "espanola": "española",
    "espanoles": "españoles", "espanolas": "españolas",
    "segun": "según", "tambien": "también", "despues": "después",
    "ademas": "además", "asi": "así", "estandar": "estándar",
    "ambito": "ámbito", "caracter": "carácter", "regimen": "régimen",
    "referendum": "referéndum", "indice": "índice", "indices": "índices",
    "maximo": "máximo", "maxima": "máxima", "maximos": "máximos", "maximas": "máximas",
    "minimo": "mínimo", "minima": "mínima", "minimos": "mínimos", "minimas": "mínimas",
    "proximo": "próximo", "proxima": "próxima", "proximos": "próximos", "proximas": "próximas",
    "dia": "día", "dias": "días", "via": "vía", "vias": "vías",
    "area": "área", "areas": "áreas",
    "tecnologia": "tecnología", "tecnologias": "tecnologías",
    "mayoria": "mayoría", "mayorias": "mayorías", "minoria": "minoría",
    "policia": "policía", "policias": "policías",
    "economia": "economía", "economias": "economías",
    "autonomia": "autonomía", "autonomias": "autonomías",
    "categoria": "categoría", "categorias": "categorías",
    "energia": "energía", "energias": "energías",
    "compania": "compañía", "companias": "compañías",
    "jerarquia": "jerarquía", "jerarquias": "jerarquías",
    "monarquia": "monarquía", "telefonia": "telefonía",
    "academia": None, "democracia": None, "historia": None,
    "electronico": "electrónico", "electronica": "electrónica",
    "electronicos": "electrónicos", "electronicas": "electrónicas",
    "informatico": "informático", "informatica": "informática",
    "informaticos": "informáticos", "informaticas": "informáticas",
    "juridico": "jurídico", "juridica": "jurídica",
    "juridicos": "jurídicos", "juridicas": "jurídicas",
    "fisico": "físico", "fisica": "física", "fisicos": "físicos", "fisicas": "físicas",
    "quimico": "químico", "quimica": "química",
    "biologico": "biológico", "biologica": "biológica",
    "tecnico": "técnico", "tecnica": "técnica", "tecnicos": "técnicos", "tecnicas": "técnicas",
    "politico": "político", "politica": "política", "politicos": "políticos", "politicas": "políticas",
    "publico": None, "publica": None, "publicos": None, "publicas": None,
    "economico": "económico", "economica": "económica",
    "basico": "básico", "basica": "básica", "basicos": "básicos", "basicas": "básicas",
    "unico": "único", "unica": "única", "unicos": "únicos", "unicas": "únicas",
    "logico": "lógico", "logica": "lógica",
    "historico": "histórico", "historica": "histórica",
    "estadistico": "estadístico", "estadistica": "estadística",
    "automatico": "automático", "automatica": "automática",
    "magnetico": "magnético", "magnetica": "magnética",
    "optico": "óptico", "optica": "óptica",
    "generico": "genérico", "generica": "genérica",
    "genetico": "genético", "genetica": "genética",
    "tramite": "trámite", "tramites": "trámites",
    "pagina": "página", "paginas": "páginas",
    "maquina": "máquina", "maquinas": "máquinas",
    "arbol": "árbol", "arboles": "árboles",
    "boton": "botón", "botones": "botones",
    "telefono": "teléfono", "telefonos": "teléfonos",
    "catalogo": "catálogo", "catalogos": "catálogos",
    "periferico": "periférico", "perifericos": "periféricos",
    "clausula": "cláusula", "clausulas": "cláusulas",
    "unico": "único", "util": "útil", "utiles": "útiles",
    "dificil": "difícil", "dificiles": "difíciles",
    "facil": "fácil", "faciles": "fáciles",
    "movil": "móvil", "moviles": "móviles",
    "anteriormente": "anteriormente", "posteriormente": "posteriormente",
    "rapido": "rápido", "rapida": "rápida",
    "ultimo": None, "ultima": None,
    "numero": None, "codigo": None, "calculo": None, "practico": None,
    "practica": None, "linea": None, "continua": None, "publica": None,
    "valida": None, "fabrica": None, "llevara": None, "quedara": None,
}

# Formas que no deben corregirse nunca por corpus: son palabras válidas distintas.
AMBIGUOUS = {
    "de", "el", "la", "los", "las", "a", "o", "e", "u", "y", "que", "quien", "quienes",
    "cual", "cuales", "como", "cuando", "cuanto", "cuanta", "cuantos", "cuantas",
    "donde", "porque", "si", "solo", "mas", "aun", "este", "esta", "estos", "estas",
    "se", "mi", "tu", "te", "me", "le", "les", "no", "ser", "estar", "esta", "estan",
    "uso", "proceso", "registro", "documento", "trabajo", "desarrollo", "cambio",
    "marco", "completo", "fallo", "inicio", "paso", "empleo", "fijo", "apoyo",
    "activo", "hacia", "intento", "refresco", "reemplazo", "traslado", "amplio",
    "continuo", "formateo", "lleno", "tomo", "salto", "funcionaria", "seria",
    "periodo", "video", "cache", "cluster", "duplex", "simplex", "opera",
    "tipado", "consultan", "autentica", "replica", "genero", "limite", "valida",
    "el", "tu", "mi", "se", "si", "te", "de", "mas", "aun", "solo", "que",
}

ENGLISH_TECH = {
    "session", "sessions", "permission", "permissions", "submission", "submissions",
    "transmission", "transmissions", "collision", "collisions", "subversion", "subversions",
    "intrusion", "intrusions", "possession", "possessions", "procession", "processions",
}

COMMON_JOINS = {
    "el", "al", "de", "la", "un", "no", "se", "me", "te", "lo", "le", "mi", "tu", "su",
    "es", "en", "ha", "he", "si", "ya", "ni", "del", "los", "las", "una", "que", "por",
    "con", "para", "como", "son", "fue", "ser", "ver", "dan", "dar", "tan", "mas", "sus",
    "esa", "ese", "eso", "muy", "nos", "les", "mis", "tus", "otro", "otra", "hay", "sea",
}

LATEX_ARTIFACTS = {
    "text", "begin", "end", "item", "section", "subsection", "label", "ref", "cite",
    "frac", "sqrt", "cdot", "left", "right", "mathrm", "mathbf", "mathit", "emph",
    "hspace", "vspace", "includegraphics", "caption", "documentclass", "usepackage",
    "textbf", "textit", "underline", "table", "figure", "centering", "hline",
    "cline", "multicolumn", "parbox", "footnote", "url", "href", "quad", "qquad",
}
SINGLE_CONSONANTS = set("bcdfghjklmnñpqrstvwxz")

NUMBER_WORDS = "Un|Una|Uno|Dos|Tres|Cuatro|Cinco|Seis|Siete|Ocho|Nueve|Diez|Once|Doce"
STRUCTURE = {
    "capítulo": "Capítulo", "capítulos": "Capítulos",
    "artículo": "Artículo", "artículos": "Artículos",
    "título": "Título", "títulos": "Títulos",
    "libro": "Libro", "libros": "Libros",
    "sección": "Sección", "secciones": "Secciones",
    "apartado": "Apartado", "apartados": "Apartados",
    "disposición": "Disposición", "disposiciones": "Disposiciones",
    "párrafo": "Párrafo", "párrafos": "Párrafos",
}
STRUCTURE_START = {value: key for key, value in STRUCTURE.items()}


def fold(text):
    """Minúsculas y sin tildes, para comparar sin alterar el sentido."""
    return "".join(
        char for char in unicodedata.normalize("NFKD", (text or "").casefold())
        if not unicodedata.combining(char)
    )


def visible(text):
    """Quita controles y espacios para comprobar que solo cambia la forma."""
    text = "".join(char for char in text if unicodedata.category(char) not in ("Cc", "Cf"))
    return re.sub(r"[\s\-–—]+", "", fold(text))


def cover_case(original, correct):
    if original.isupper() and len(original) > 1:
        return correct.upper()
    if original[:1].isupper():
        return correct[:1].upper() + correct[1:]
    return correct


@lru_cache(maxsize=1)
def corpus_frequency():
    freq = Counter()
    for path in sorted((ROOT / "biblioteca" / "tex").rglob("tema.tex")):
        text = LATEX_CMD.sub(" ", path.read_text(encoding="utf-8", errors="ignore"))
        for word in WORD.findall(text):
            freq[word.lower()] += 1
    return freq


@lru_cache(maxsize=1)
def corpus_accents():
    mapping = {}
    for word, count in corpus_frequency().items():
        key = "".join(c for c in unicodedata.normalize("NFD", word) if unicodedata.category(c) != "Mn")
        if key == word:
            continue
        current = mapping.get(key)
        if current is None or count > current[1]:
            mapping[key] = (word, count)
    return mapping


def is_word(token):
    """¿El fragmento puede ser una palabra suelta del corpus?"""
    low = token.lower()
    if len(low) == 1 and low in SINGLE_CONSONANTS:
        return False
    if low in LATEX_ARTIFACTS:
        return False
    return corpus_frequency().get(low, 0) > 0


def mixed_identifier(token):
    return token.isupper() is False and any(char.isupper() for char in token[1:])


def accent_high(token):
    low = token.lower()
    if mixed_identifier(token) or low in ENGLISH_TECH:
        return None
    if low.endswith(("cion", "sion")) and len(low) >= 6:
        entry = corpus_accents().get(low)
        if not entry:
            return None
        correct, count = entry
        suffix = "ción" if low.endswith("cion") else "sión"
        if count < 20 or not correct.endswith(suffix):
            return None
        return cover_case(token, correct)
    correct = SAFE_ACCENTS.get(low)
    if correct:
        return cover_case(token, correct)
    return None


def accent_medium(token):
    low = token.lower()
    if len(low) < 5 or low in AMBIGUOUS or low in SAFE_ACCENTS:
        return None
    if low.endswith(("cion", "sion")):
        return None
    entry = corpus_accents().get(low)
    if not entry:
        return None
    correct, count = entry
    if count < 100 or corpus_frequency().get(low, 0) > 2:
        return None
    if correct == low:
        return None
    return cover_case(token, correct)


def join_allowed(window, joined_low):
    singles = [len(item[2]) == 1 for item in window]
    if all(singles):
        return joined_low in COMMON_JOINS
    if any(singles):
        letters = [item[2] for item, single in zip(window, singles) if single]
        others = [item[2] for item, single in zip(window, singles) if not single]
        if any(letter.isupper() for letter in letters) and all(is_word(other) for other in others):
            return False
        if all(is_word(other) for other in others):
            return joined_low in COMMON_JOINS
    return True


def split_candidates(text):
    """Fragmentos separados por un espacio que, unidos, forman una palabra frecuente."""
    tokens = [(match.start(), match.end(), match.group()) for match in WORD.finditer(text)]
    found = []
    for index in range(len(tokens)):
        for size in (2, 3):
            if index + size > len(tokens):
                continue
            window = tokens[index:index + size]
            if any(text[a[1]:b[0]] != " " for a, b in zip(window, window[1:])):
                continue
            joined = "".join(item[2] for item in window)
            low = joined.lower()
            frequency = corpus_frequency().get(low, 0)
            if frequency < 8 or len(low) < 2:
                continue
            parts = [is_word(item[2]) for item in window]
            zeros = sum(1 for value in parts if not value)
            if size == 2 and zeros < 1:
                continue
            if size == 3 and zeros < 2:
                continue
            if not join_allowed(window, low):
                continue
            confidence = "alta"
            found.append({
                "inicio": window[0][0], "fin": window[-1][1],
                "antes": " ".join(item[2] for item in window),
                "despues": joined, "tipo": "palabra_partida",
                "confianza": confidence, "frecuencia": frequency,
            })
    found.sort(key=lambda item: (-(item["fin"] - item["inicio"]), item["inicio"]))
    chosen, occupied = [], []
    for item in found:
        start, end = item["inicio"], item["fin"]
        if any(not (end <= a or start >= b) for a, b in occupied):
            continue
        chosen.append(item)
        occupied.append((start, end))
    return sorted(chosen, key=lambda item: item["inicio"])


def split_medium(text):
    """Uniones plausibles donde ambos fragmentos sí son palabras del corpus."""
    tokens = [(match.start(), match.end(), match.group()) for match in WORD.finditer(text)]
    found = []
    for index in range(len(tokens) - 1):
        left, right = tokens[index], tokens[index + 1]
        if text[left[1]:right[0]] != " ":
            continue
        joined = (left[2] + right[2]).lower()
        if len(joined) < 5 or corpus_frequency().get(joined, 0) < 100:
            continue
        left_freq = corpus_frequency().get(left[2].lower(), 0)
        right_freq = corpus_frequency().get(right[2].lower(), 0)
        if left_freq < 20 or right_freq < 20:
            continue
        if left_freq + right_freq > corpus_frequency().get(joined, 0):
            continue
        found.append({
            "inicio": left[0], "fin": right[1], "antes": f"{left[2]} {right[2]}",
            "despues": left[2] + right[2], "tipo": "union_dudosa",
            "confianza": "media", "frecuencia": corpus_frequency().get(joined, 0),
        })
    return found


def hyphen_candidates(text):
    found = []
    for match in re.finditer(r"(\w+)-\s+(\w+)", text):
        left, right = match.group(1), match.group(2)
        joined = (left + right).lower()
        if len(joined) >= 4 and corpus_frequency().get(joined, 0) >= 10:
            found.append({
                "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
                "despues": left + right, "tipo": "corte_guion", "confianza": "alta",
                "frecuencia": corpus_frequency().get(joined, 0),
            })
        else:
            found.append({
                "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
                "despues": left + "-" + right, "tipo": "corte_guion", "confianza": "media",
                "frecuencia": corpus_frequency().get(joined, 0),
            })
    return found


def inside_quotes(text, start, end):
    before = text[start - 1] if start > 0 else ""
    after = text[end] if end < len(text) else ""
    return bool(before) and bool(after) and before in "\"'“”«»‘’" and after in "\"'“”«»‘’"


def code_adjacent(text, start, end):
    before = text[start - 1] if start > 0 else ""
    after = text[end] if end < len(text) else ""
    if (before and before in "@_/\\$<>=`") or (after and after in "_/\\$<>=`"):
        return True
    if before == "." and start >= 2 and text[start - 2].isalnum():
        return True
    if after == "." and end + 1 < len(text) and text[end + 1].isalnum():
        return True
    return False


def accent_candidates(text):
    found = []
    for match in WORD.finditer(text):
        token = match.group()
        if code_adjacent(text, match.start(), match.end()) or inside_quotes(text, match.start(), match.end()):
            continue
        if token.isupper() and (len(token) <= 4 or token.lower() in SQL_KEYWORDS):
            continue
        if token.lower() == "union":
            previous = re.search(r"(\w+)\s+$", text[:match.start()])
            if previous and previous.group(1).lower() in {"european", "soviet", "african"}:
                continue
        high = accent_high(token)
        if high and high != token:
            found.append({
                "inicio": match.start(), "fin": match.end(), "antes": token,
                "despues": high, "tipo": "tilde", "confianza": "alta",
            })
            continue
        medium = accent_medium(token)
        if medium and medium != token:
            found.append({
                "inicio": match.start(), "fin": match.end(), "antes": token,
                "despues": medium, "tipo": "tilde", "confianza": "media",
            })
    return found


def capital_high(text):
    pattern = re.compile(
        rf"^(\s*)({NUMBER_WORDS})(\s+)(" + "|".join(re.escape(word) for word in STRUCTURE.values()) +
        r")(\s*[.:]?\s*)$"
    )
    match = pattern.match(text)
    if not match:
        return []
    noun = match.group(4)
    low = STRUCTURE_START.get(noun)
    if not low:
        return []
    start = match.start(4)
    return [{
        "inicio": start, "fin": match.end(4), "antes": noun, "despues": low,
        "tipo": "mayuscula_indebida", "confianza": "alta",
    }]


def capital_medium(text):
    found = []
    for match in re.finditer(r"(?<=\s)(Capítulos?|Artículos?|Títulos?|Libros?|Secciones?|Apartados?|Disposiciones?|Párrafos?)(?=\s|[,.;:]|$)", text):
        noun = match.group(1)
        low = STRUCTURE_START.get(noun)
        if not low:
            continue
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": noun, "despues": low,
            "tipo": "mayuscula_indebida", "confianza": "media",
        })
    return found


def space_candidates(text, code_like):
    if code_like:
        return []
    found = []
    for match in re.finditer(r"[ \t]{2,}", text):
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
            "despues": " ", "tipo": "espacio_doble", "confianza": "alta",
        })
    for match in re.finditer(r"[ \t]+([,;:])", text):
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
            "despues": match.group(1), "tipo": "espacio_puntuacion", "confianza": "alta",
        })
    for match in re.finditer(r"([,;])\1+", text):
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
            "despues": match.group(1), "tipo": "puntuacion_duplicada", "confianza": "alta",
        })
    return found


def newline_candidates(text, code_like):
    if code_like or "```" in text or "\n\n" in text:
        return []
    found = []
    for match in re.finditer(r"\n", text):
        index = match.start()
        before = text[:index].rstrip()
        after = text[index + 1:].lstrip()
        if not before or not after:
            continue
        if before[-1] in ".!?;:" or after[:1].isupper():
            continue
        if re.match(r"^(?:[-*•]|\d+[.)])\s+", after):
            continue
        found.append({
            "inicio": index, "fin": index + 1, "antes": "\n", "despues": " ",
            "tipo": "salto_linea", "confianza": "alta",
        })
    return found


def quote_candidates(text):
    found = []
    for match in re.finditer(r"[\u2018\u2019]", text):
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
            "despues": "'", "tipo": "comilla_rara", "confianza": "media",
        })
    for match in re.finditer(r"\u00b4", text):
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
            "despues": "", "tipo": "comilla_rara", "confianza": "media",
        })
    for match in re.finditer(r"[\u0093\u0094]", text):
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
            "despues": '"', "tipo": "comilla_rara", "confianza": "media",
        })
    return found


def control_candidates(text):
    found = []
    for match in re.finditer(r"[\u00ad\u007f]", text):
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
            "despues": "", "tipo": "caracter_control", "confianza": "alta",
        })
    for match in re.finditer(r"[\u0093\u0094]", text):
        found.append({
            "inicio": match.start(), "fin": match.end(), "antes": match.group(0),
            "despues": '"', "tipo": "caracter_control", "confianza": "media",
        })
    return found


def non_overlapping(fixes):
    order = {"palabra_partida": 0, "corte_guion": 1, "tilde": 2, "mayuscula_indebida": 2,
             "caracter_control": 3, "espacio_puntuacion": 4, "puntuacion_duplicada": 4,
             "salto_linea": 5, "espacio_doble": 6, "comilla_rara": 7, "union_dudosa": 8}
    ranked = sorted(fixes, key=lambda item: (order.get(item["tipo"], 9), -(item["fin"] - item["inicio"]), item["inicio"]))
    chosen, occupied = [], []
    for item in ranked:
        if any(not (item["fin"] <= a or item["inicio"] >= b) for a, b in occupied):
            continue
        chosen.append(item)
        occupied.append((item["inicio"], item["fin"]))
    return sorted(chosen, key=lambda item: item["inicio"])


def apply_fixes(text, fixes):
    result = text
    for fix in sorted(fixes, key=lambda item: item["inicio"], reverse=True):
        result = result[:fix["inicio"]] + fix["despues"] + result[fix["fin"]:]
    return result


def detect(text, *, allow_capitals=True, apply_high=True):
    """Devuelve los hallazgos de un campo, agrupados por confianza."""
    code_like = bool(CODE_HINT.search(text) or TECH_HINT.search(text) or TECH_WORDS.search(text))
    fixes = []
    fixes.extend(split_candidates(text))
    fixes.extend(split_medium(text))
    fixes.extend(hyphen_candidates(text))
    fixes.extend(accent_candidates(text))
    if allow_capitals:
        fixes.extend(capital_high(text))
        fixes.extend(capital_medium(text))
    fixes.extend(space_candidates(text, code_like))
    fixes.extend(newline_candidates(text, code_like))
    fixes.extend(control_candidates(text))
    fixes.extend(quote_candidates(text))
    buckets = {"alta": [], "media": [], "baja": []}
    for item in fixes:
        buckets[item.get("confianza", "media")].append(item)
    if code_like or not apply_high:
        buckets["media"].extend(buckets["alta"])
        buckets["alta"] = []
    groups = {}
    for confidence in ("alta", "media", "baja"):
        items = buckets[confidence]
        if not items:
            continue
        selected = non_overlapping(items)
        groups[confidence] = {
            "propuesta": apply_fixes(text, selected),
            "tipos": sorted({item["tipo"] for item in selected}),
            "detalle": selected,
        }
    return groups


def published_items():
    """Recorre los bloques de test y los supuestos interactivos publicados."""
    saw = defaultdict(list)
    for path in sorted(DATA.glob("*.json")):
        name = path.name
        if any(name.startswith(prefix) for prefix in ("b1-", "b2-", "b3-", "b4-", "c1-", "cyl-", "sin-")):
            for question in json.loads(path.read_text(encoding="utf-8")):
                yield {"vista": "test", "id": question["id"], "question": question, "context": question.get("context") or ""}
        elif name.startswith("casos-"):
            for case in json.loads(path.read_text(encoding="utf-8")):
                for question in case.get("questions") or []:
                    yield {"vista": "supuesto", "id": question["id"], "question": question,
                           "context": case.get("context") or "", "caso": case.get("id")}


FIELDS = [("e", "enunciado")] + [(f"o{i}", f"opción {i + 1}") for i in range(8)] + [("x", "explicación")] \
    + [(f"w{i}", f"motivo opción {i + 1}") for i in range(8)]


def question_fields(question):
    if isinstance(question.get("e"), str) and question["e"]:
        yield "e", "enunciado", question["e"]
    for index, option in enumerate(question.get("o") or []):
        if isinstance(option, str) and option:
            yield f"o{index}", f"opción {index + 1}", option
    if isinstance(question.get("x"), str) and question["x"]:
        yield "x", "explicación", question["x"]
    for index, reason in enumerate(question.get("w") or []):
        if isinstance(reason, str) and reason:
            yield f"w{index}", f"motivo opción {index + 1}", reason


def build_findings():
    findings = []
    ids = defaultdict(set)
    for item in published_items():
        ids[item["id"]].add(item["vista"])
        for field, label, text in question_fields(item["question"]):
            groups = detect(text, allow_capitals=field in ("e",) or field.startswith("o"),
                            apply_high=field == "e" or field.startswith("o"))
            for confidence, data in groups.items():
                if not data["propuesta"] or data["propuesta"] == text:
                    continue
                findings.append({
                    "id": item["id"],
                    "vista": item["vista"],
                    "caso": item.get("caso"),
                    "campo": field,
                    "campo_visible": label,
                    "confianza": confidence,
                    "tipos": data["tipos"],
                    "clave": item["question"].get("c"),
                    "texto_antes": text,
                    "propuesta": data["propuesta"],
                    "detalle": [
                        {key: value for key, value in fix.items() if key in ("inicio", "fin", "antes", "despues", "tipo")}
                        for fix in data["detalle"]
                    ],
                })
    conflicts = {qid for qid, views in ids.items() if len(views) > 1}
    return findings, conflicts


def summarize(findings, conflicts):
    by_confidence = Counter(item["confianza"] for item in findings)
    by_type = Counter(tipo for item in findings for tipo in item["tipos"])
    by_field = Counter(item["campo"][0] for item in findings)
    by_view = Counter(item["vista"] for item in findings)
    return {
        "total": len(findings),
        "confianza": dict(by_confidence),
        "tipo": dict(by_type),
        "campo": dict(by_field),
        "vista": dict(by_view),
        "ids_en_test_y_supuesto": sorted(conflicts),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--salida", type=Path, default=OUT / "hallazgos.json")
    args = parser.parse_args()
    findings, conflicts = build_findings()
    OUT.mkdir(parents=True, exist_ok=True)
    payload = {
        "generado": "auditar_texto_preguntas.py",
        "resumen": summarize(findings, conflicts),
        "hallazgos": findings,
    }
    args.salida.parent.mkdir(parents=True, exist_ok=True)
    args.salida.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(payload["resumen"], ensure_ascii=False))


if __name__ == "__main__":
    main()
