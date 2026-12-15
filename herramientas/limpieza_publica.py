"""Pasada cosmética segura para el build público (solo ``--publica``).

Limpia, como post-proceso de texto sobre las copias ya publicables, los
rastros de generación automática citados en
``informes/publicacion/auditoria-neon.md`` (sección de datos): etiquetas
fijas («Regla:», «Atajo:», …), aperturas redundantes («La correcta es…»
cuando la interfaz ya muestra la clave), negrita de oración completa,
viñetas OCR en enunciados, enlaces Markdown sin renderizar y fugas
internas visibles («(propuesta IA)», «foto 0010», mojibakes, nombres de
agentes en contexto meta, etc.).

Reglas duras:

- Nunca se tocan ``c`` (clave), ``o`` (opciones) y su orden/número, ``id``,
  ``proof`` ni ``keyState``: este módulo solo reescribe textos visibles
  (``x``, ``w``, ``e`` y, para las fugas, cualquier cadena visible).
- Los datos de origen (``datos/``) y el build privado no se modifican: el
  publicador invoca estas funciones únicamente en modo ``--publica``.
- Cada regex es estrecha (anclas de inicio de texto/oración, guardas de
  longitud y mayúscula). Una regla que afectara a más del 2 % de un campo
  se limita a los patrones seguros del informe, verificados con tests de
  casos que NO deben cambiar (p. ej. «Spark» como tecnología, la «IA» de
  un tema oficial, «una regla de cantidad:» en mitad de una frase).
- Las referencias a letras de opción solo se sustituyen con las opciones
  y la clave delante (sustitución por el texto de la opción o por «la
  respuesta correcta» cuando la letra es la clave). Si no hay sustitución
  segura, el texto se deja tal cual.
"""

import re

__all__ = [
    "quitar_fugas_visibles",
    "quitar_enlaces_markdown",
    "quitar_etiquetas",
    "quitar_aperturas",
    "quitar_negrita_oracion",
    "quitar_referencias_letras",
    "limpiar_explicacion",
    "limpiar_distractor",
    "limpiar_enunciado",
    "limpiar_pregunta",
    "limpiar_banco_publico",
    "limpiar_casos_abiertos",
]


# ---------------------------------------------------------------------------
# Utilidades internas
# ---------------------------------------------------------------------------

def _capitalizar(texto):
    """Capitaliza la primera letra alfabética si venía en minúscula.

    Respeta siglas y nombres ya capitalizados («IaaS», «Nagios») porque
    solo actúa cuando la primera letra es minúscula. Tolera comillas o
    símbolos de apertura delante («¿», «¡», ««», comillas).
    """
    for posicion, caracter in enumerate(texto):
        if caracter.isalpha():
            if caracter.islower():
                return texto[:posicion] + caracter.upper() + texto[posicion + 1:]
            return texto
        if caracter in "«\"'¿¡([{":
            continue
        return texto
    return texto


def _limpiar_espacios(texto):
    """Colapsa espacios repetidos y despega la puntuación pegada."""
    texto = re.sub(r"[ \t]{2,}", " ", texto)
    texto = re.sub(r" +([,.;:»])", r"\1", texto)
    texto = texto.replace("· ·", "·").replace("· .", "·")
    return texto.strip()


def _normalizar(texto):
    """Normaliza para comparar el texto citado con el de una opción."""
    texto = (texto or "").casefold()
    texto = re.sub(r"^[«\"“](.*)[»\"”]$", r"\1", texto.strip())
    return " ".join(re.findall(r"\w+", texto))


# ---------------------------------------------------------------------------
# Fugas internas visibles
# ---------------------------------------------------------------------------

# Mojibake «inv?lida/inv?lido» heredado de un volcado con codificación rota.
_MOJIBAKE_INVALIDA = re.compile(r"\binv\?lid([ao]s?)\b")

# «(propuesta IA)» y coletillas meta de generación con IA. La «IA» como
# tema (p. ej. «Reglamento europeo de IA», «créditos de IA») NO se toca:
# solo se retiran las menciones de procedencia automática.
_PROPUESTA_IA = re.compile(r"\s*\(\s*propuesta\s+IA\s*\)|\bpropuesta\s+IA\b", re.I)
_IA_META = re.compile(
    r"\b(?:generad[oa]|redactad[oa]|cread[oa]|elaborad[oa])\s+(?:con|por)\s+IA\b", re.I)

# Marcas de lote/fase de producción editorial: «(lote bloque1y2)»,
# «(fase 1)», «foto 0010», «solución 0046» tras separador, «Drive ·»
# como prefijo de procedencia.
_LOTE_PARENTESIS = re.compile(r"\s*\(\s*lote\s+[^)]+\)", re.I)
_FASE_PARENTESIS = re.compile(r"\s*\(\s*fase\s+\d+\s*\)", re.I)
_FOTO_CODIGO = re.compile(r"(?:\s*·\s*foto\s+\d+|\s*\bfoto\s+\d{4}\b"
                          r"|\s*·\s*soluci[oó]n\s+\d{3,})", re.I)
_DRIVE_PREFIJO = re.compile(r"\bDrive\s*·\s*|\s*·\s*Drive\b")

# Frases de procedencia por escaneo fotográfico (solo las fórmulas fijas).
_FOTOGRAFIADO = (
    (re.compile(r"\bTemario TAI fotografiado\b", re.I), "Temario TAI"),
    (re.compile(r"\bPreguntas fotografiadas\b", re.I), "Preguntas"),
    (re.compile(r"\bSupuestos pr[aá]cticos fotografiados\b", re.I), "Supuestos prácticos"),
)

# Rondas de agentes (deepseek/astra/ember/spark) solo en contexto meta:
# paréntesis de consenso o con número. La frontera de palabra evita tocar
# «arrastra…» (contiene «astra») y «Spark» apelativo tecnológico queda
# intacto salvo que aparezca como firma de ronda.
_AGENTE_META = re.compile(
    r"\(\s*(?:consenso\s+)?(?:deepseek|astra|ember|spark)\s*(?:\d+\w*)?\s*\)"
    r"|\bconsenso\s+(?:deepseek|astra|ember|spark)\s*\d*\b"
    r"|\bU\d{1,2}[a-z]?\s*\(\s*(?:deepseek|astra|ember|spark)\b[^)]*\)",
    re.I)

# Menciones domésticas de la herramienta privada. «PC» como tema TIC
# (p. ej. «el PC del agente» en una pregunta de telefonía) es contenido
# legítimo y no se toca; solo se retiran las fórmulas de uso privado.
_WIFI_CASA = (
    (re.compile(r"\ben\s+la\s+Wi-?Fi\s+de\s+casa\b", re.I), "con conexión a internet"),
    (re.compile(r"\bla\s+Wi-?Fi\s+de\s+casa\b", re.I), "internet"),
    (re.compile(r"\bWi-?Fi\s+de\s+casa\b", re.I), "internet"),
)
_PC_PRIVADO = re.compile(r"\bel\s+PC\s+de\s+David\b", re.I)


def quitar_fugas_visibles(texto):
    """Retira fugas internas conocidas de un texto visible.

    Aplica mojibakes, «(propuesta IA)» y fórmulas meta de IA, marcas de
    lote/fase/foto, el prefijo «Drive ·», las fórmulas fijas de material
    fotografiado, las firmas de agentes en contexto meta y las menciones
    domésticas («Wi-Fi de casa», «el PC de David»). No toca la «IA» ni
    «Spark»/«PC» cuando son tema de la pregunta.
    """
    if not isinstance(texto, str) or not texto:
        return texto
    texto = _MOJIBAKE_INVALIDA.sub(r"inválid\1", texto)
    texto = _PROPUESTA_IA.sub("", texto)
    texto = _IA_META.sub("", texto)
    texto = _LOTE_PARENTESIS.sub("", texto)
    texto = _FASE_PARENTESIS.sub("", texto)
    texto = _FOTO_CODIGO.sub("", texto)
    texto = _DRIVE_PREFIJO.sub("", texto)
    for patron, sustituto in _FOTOGRAFIADO:
        texto = patron.sub(sustituto, texto)
    texto = _AGENTE_META.sub("", texto)
    for patron, sustituto in _WIFI_CASA:
        texto = patron.sub(sustituto, texto)
    texto = _PC_PRIVADO.sub("el equipo", texto)
    return _limpiar_espacios(texto)


# ---------------------------------------------------------------------------
# Enlaces Markdown sin renderizar
# ---------------------------------------------------------------------------

# Solo enlaces http(s) y nunca imágenes «![alt](figuras/…)»: la interfaz
# no convierte «[texto](url)» en enlace, así que se deja el texto visible.
_ENLACE_MD = re.compile(r"(?<!!)\[([^\]]+)\]\(https?://[^)\s]+\)")


def quitar_enlaces_markdown(texto):
    """Sustituye «[texto](https://…)» por su texto visible (o la URL)."""
    if not isinstance(texto, str):
        return texto
    return _ENLACE_MD.sub(lambda m: m.group(1).strip() or m.group(0), texto)


# ---------------------------------------------------------------------------
# Etiquetas fijas («Regla:», «Atajo:», …)
# ---------------------------------------------------------------------------

# Etiqueta al inicio del texto o tras punto/¿/¡ con espacio, o tras salto
# de línea. Exige mayúscula inicial y «:» inmediata (con calificadores
# cerrados o una sigla), para no tocar usos en mitad de frase como
# «Es una regla de cantidad:» o «La trampa es léxica:».
_ETIQUETA = re.compile(
    r"(?P<pref>(?:^|[.!?]\*\*\s+|[.!?]\s+|\n[ \t]*))"
    r"(?:\*\*)?"
    r"(?:Regla(?:\s+(?:pr[aá]ctica|hist[oó]rica|de\s+examen))?"
    r"|Atajo(?:\s+(?:num[eé]rico|de\s+examen|del\s+\d+|\d{3,4}|por\s+\w+)"
    r"|\s+[A-ZÁÉÍÓÚÑ]{2,}(?=\s*:)|\s+[a-záéíóúñ]{4,}(?=\s*:))?"
    r"|Clave(?:\s+de\s+examen)?"
    r"|(?:La\s+distinci[oó]n|Distinci[oó]n)(?:\s+clave)?"
    r"|Ojo(?:\s+a\s+la\s+trampa|\s+al\s+\w+)?"
    r"|Truco(?:\s+(?:de|del)\s+examen)?"
    r"|Pista|Recuerda|Trampa"
    r"|Ejemplo(?:\s+de\s+\w+)?"
    r"|Aplicaci[oó]n|Nota)"
    r"(?:\*\*)?\s*:\s+")


def quitar_etiquetas(texto):
    """Quita las etiquetas fijas dejando la frase capitalizada.

    «Regla: incremental marca lo copiado.» → «Incremental marca lo copiado.»
    Solo actúa al inicio o tras puntuación de oración. Si tras la etiqueta
    viene una lista de definiciones con «=» repetido («IaaS = …; PaaS = …»),
    los «=» de ese primer enunciado pasan a «:» para que no quede un
    telegrama; el resto del texto no se toca.
    """
    if not isinstance(texto, str) or ":" not in texto:
        return texto
    # Sustitución de una en una hasta agotar las etiquetas (pocas por texto).
    resultado = texto
    while True:
        match = _ETIQUETA.search(resultado)
        if match is None:
            return resultado
        resto = resultado[match.end():]
        corte = re.search(r"[.!?](?:\s|$)", resto)
        primer_enunciado = resto[:corte.start()] if corte else resto[:120]
        if primer_enunciado.count(" = ") >= 2:
            resto = primer_enunciado.replace(" = ", ": ") + resto[len(primer_enunciado):]
        resultado = resultado[:match.start()] + match.group("pref") + _capitalizar(resto)


# ---------------------------------------------------------------------------
# Aperturas redundantes («La correcta es…»)
# ---------------------------------------------------------------------------

# Encabezados que repiten la clave que la interfaz ya muestra. Solo se
# retiran si detrás queda prosa autónoma (mayúscula y longitud mínima).
_APERTURA_BOLD = re.compile(
    r"^\*\*La respuesta correcta es\s+(?:[«\"][^*]+?[»\"]|[A-Da-d]\)[^\n*]{0,80}?)\.?\*\*\s+")
_APERTURA_RESPUESTA_LETRA = re.compile(
    r"^La respuesta correcta es\s+[A-Da-d]\)\s+[^\n.]{1,80}\.\s+")
_APERTURA_RESPUESTA_CITA = re.compile(
    r"^La respuesta correcta es\s+[«\"][^»\"]+[»\"]\.?\s+")
_CORRECTA_PUNTO = re.compile(r"^La correcta es\s+la\s+[A-D]\.\s+")
_CORRECTA_PORQUE = re.compile(r"^La correcta es\s+la\s+[A-D],?\s+porque\s+")
_CORRECTA_DOS_PUNTOS = re.compile(r"^La correcta es\s+la\s+[A-D]:\s+")
_CORRECTA_COMA = re.compile(r"^La correcta es\s+la\s+[A-D],\s+")
_CORRECTA_LETRA = re.compile(r"^La correcta es\s+[A-Da-d]\)\s+[^\n.]{1,60}\.\s+")


def _resto_autonomo(resto, minimo=40):
    """True si tras la apertura queda una oración completa aprovechable."""
    resto = resto.lstrip()
    return len(resto) >= minimo and resto[:1].isupper()


def quitar_aperturas(texto):
    """Retira la fórmula de apertura redundante al inicio de la explicación.

    Cubre «**La respuesta correcta es «X».**», «La correcta es la A.»,
    «La correcta es la C porque …» (capitalizando), «La correcta es la A:
    Frase completa.» y «La correcta es la A, Nagios.» (nombre corto de la
    opción). En el caso «porque» (con o sin coma) se exige el resto largo
    del informe; en el de «:» se capitaliza y se exige resto largo si la
    cláusula venía en minúscula.
    """
    if not isinstance(texto, str):
        return texto
    resultado = texto
    for _ in range(3):
        match = _APERTURA_BOLD.match(resultado)
        if match and _resto_autonomo(resultado[match.end():]):
            resultado = resultado[match.end():]
            continue
        match = _APERTURA_RESPUESTA_LETRA.match(resultado) or _CORRECTA_LETRA.match(resultado)
        if match and _resto_autonomo(resultado[match.end():]):
            resultado = resultado[match.end():]
            continue
        match = _APERTURA_RESPUESTA_CITA.match(resultado)
        if match and _resto_autonomo(resultado[match.end():]):
            resultado = resultado[match.end():]
            continue
        match = _CORRECTA_PUNTO.match(resultado)
        if match and _resto_autonomo(resultado[match.end():], minimo=20):
            resultado = resultado[match.end():]
            continue
        match = _CORRECTA_PORQUE.match(resultado)
        if match and len(resultado[match.end():]) >= 40:
            resultado = _capitalizar(resultado[match.end():])
            continue
        match = _CORRECTA_DOS_PUNTOS.match(resultado)
        if match:
            resto = resultado[match.end():]
            # Oración con mayúscula, o cláusula completa en minúscula
            # («el teletexto no está regulado…») si el resto es largo.
            if resto[:1].isupper() or len(resto) >= 40:
                resultado = _capitalizar(resto)
                continue
        match = _CORRECTA_COMA.match(resultado)
        if match:
            resto = resultado[match.end():]
            corte = resto.find(".")
            segmento = resto[:corte] if corte > 0 else ""
            if segmento and len(segmento) <= 40 and resto[:1].isupper():
                resultado = resto
                continue
        break
    return resultado


# ---------------------------------------------------------------------------
# Negrita de oración completa al inicio
# ---------------------------------------------------------------------------

# Patrón del informe: oración entera en negrita seguida de prosa normal.
_BOLD_ORACION = re.compile(r"^\*\*([^*]{45,}[.!?])\*\*\s+")


def quitar_negrita_oracion(texto):
    """Desnuda la primera oración completa en negrita, si hay prosa detrás."""
    if not isinstance(texto, str):
        return texto
    return _BOLD_ORACION.sub(r"\1 ", texto, count=1)


# ---------------------------------------------------------------------------
# Referencias a letras de opción
# ---------------------------------------------------------------------------

_GENERICAS_LETRA = {"opción", "opciones", "alternativa", "alternativas",
                    "respuesta", "letra", "la", "el", "una", "uno"}


def _opcion_cerca(previo, opcion):
    """True si el texto citado justo antes de «(L)» es el de esa opción."""
    opcion_norm = _normalizar(opcion)
    if not opcion_norm:
        return False
    palabras = opcion_norm.split()
    previo_norm = _normalizar(previo[-90:])
    if opcion_norm in previo_norm:
        return True
    # «UltraEdit (B) es…»: el inicio de la opción cierra el tramo previo.
    for n in (3, 2, 1):
        if len(palabras) >= n and previo_norm.endswith(" ".join(palabras[:n])):
            return True
    return False


_CITA_LETRA = re.compile(r"(?P<cita>[«\"][^»\"]{2,90}[»\"])\s*\((?P<letra>[A-D])\)")
_OPCION_LETRA = re.compile(r"\b(?:(?:la|una)\s+)?opci[oó]n\s+(?P<letra>[A-Da-d])\b", re.I)
_LETRA_SUELTA = re.compile(r"\s*\((?P<letra>[A-D])\)")


def quitar_referencias_letras(texto, opciones=None, clave=None):
    """Elimina o sustituye referencias a letras solo si es seguro.

    Con ``opciones`` y ``clave`` delante:

    - ««Texto de la opción» (B)» → ««Texto de la opción»» cuando la cita
      coincide (normalizada) con la opción B.
    - «la opción C» (C = clave) → «la respuesta correcta».
    - «Texto (B)» → «Texto» cuando el tramo previo es el texto de la
      opción B, salvo que la palabra anterior sea genérica («opción (B)»).

    Sin opciones/clave, o si la sustitución no es segura, el texto no se
    toca. Nunca se sustituye «la letra A» en contextos de contenido
    (p. ej. dígitos hexadecimales), que la gramática conservaría mal.
    """
    if not isinstance(texto, str) or not texto:
        return texto
    opciones = list(opciones or [])

    def indice_letra(letra):
        indice = ord(letra.upper()) - ord("A")
        return indice if 0 <= indice < len(opciones) else None

    def es_cita(match):
        indice = indice_letra(match.group("letra"))
        if indice is None:
            return match.group(0)
        if _normalizar(match.group("cita")) == _normalizar(opciones[indice]):
            return match.group("cita")
        return match.group(0)

    texto = _CITA_LETRA.sub(es_cita, texto)

    def es_opcion(match):
        indice = indice_letra(match.group("letra"))
        if indice is None or type(clave) is not int or indice != clave:
            return match.group(0)
        return "la respuesta correcta"

    texto = _OPCION_LETRA.sub(es_opcion, texto)

    # «(L)» suelta: se recorre con contexto hacia atrás sobre el texto ya
    # parcialmente limpio (las sustituciones anteriores no crean «(L)»s).
    salida = []
    fin = 0
    for match in _LETRA_SUELTA.finditer(texto):
        indice = indice_letra(match.group("letra"))
        quitar = False
        if indice is not None:
            previo = texto[max(fin, match.start() - 90):match.start()]
            ultima = re.findall(r"\w+", previo.casefold())
            generica = bool(ultima) and ultima[-1] in _GENERICAS_LETRA
            if not generica and _opcion_cerca(previo, opciones[indice]):
                quitar = True
        salida.append(texto[fin:match.start()] if quitar else texto[fin:match.end()])
        fin = match.end()
    salida.append(texto[fin:])
    return "".join(salida)


# ---------------------------------------------------------------------------
# Limpiadores por campo
# ---------------------------------------------------------------------------

# Viñeta OCR al inicio de un enunciado: «- La Constitución…» (también
# con minúscula: «- en un sistema operativo…»); un guión inicial seguido
# de letra en un enunciado solo puede ser la viñeta, no un signo menos.
_GUION_ENUNCIADO = re.compile(r"^-\s+(?=[A-ZÁÉÍÓÚÑ¿¡a-záéíóúñ])")


def limpiar_enunciado(texto):
    """Limpia un enunciado ``e``: viñeta OCR, fugas y enlaces sin renderizar."""
    if not isinstance(texto, str):
        return texto
    texto = _GUION_ENUNCIADO.sub("", texto)
    texto = quitar_enlaces_markdown(texto)
    texto = quitar_fugas_visibles(texto)
    return texto


def limpiar_explicacion(texto, opciones=None, clave=None):
    """Limpia una explicación ``x`` completa, en orden seguro.

    Orden: fugas → enlaces → apertura redundante → negrita de oración →
    etiquetas → referencias a letras (con opciones/clave). No altera el
    contenido jurídico/técnico: solo retira fórmulas de plantilla y
    referencias sustituibles.
    """
    if not isinstance(texto, str) or not texto.strip():
        return texto
    texto = quitar_fugas_visibles(texto)
    texto = quitar_enlaces_markdown(texto)
    texto = quitar_aperturas(texto)
    texto = quitar_negrita_oracion(texto)
    texto = quitar_etiquetas(texto)
    texto = quitar_referencias_letras(texto, opciones, clave)
    return _limpiar_espacios(texto)


def limpiar_distractor(texto, opciones=None, clave=None):
    """Limpia un texto de ``w``: sin aperturas (no las usan) y con la misma cautela."""
    if not isinstance(texto, str) or not texto.strip():
        return texto
    texto = quitar_fugas_visibles(texto)
    texto = quitar_enlaces_markdown(texto)
    texto = quitar_etiquetas(texto)
    texto = quitar_referencias_letras(texto, opciones, clave)
    return _limpiar_espacios(texto)


# ---------------------------------------------------------------------------
# Limpiadores de estructuras del publicador
# ---------------------------------------------------------------------------

_CAMPOS_PREGUNTA = ("e", "x", "w", "context", "f")


def limpiar_pregunta(pregunta):
    """Devuelve una copia de la pregunta con los textos visibles limpios.

    Solo reescribe ``e``, ``x``, ``w`` (lista alineada con ``o``),
    ``context`` y ``f``. Todos los demás campos —en particular ``c``,
    ``o``, ``id``, ``proof`` y ``keyState``— se copian intactos. La
    entrada no se muta.
    """
    limpia = dict(pregunta)
    opciones = pregunta.get("o") or []
    clave = pregunta.get("c")
    if isinstance(limpia.get("e"), str):
        limpia["e"] = limpiar_enunciado(limpia["e"])
    if isinstance(limpia.get("x"), str):
        limpia["x"] = limpiar_explicacion(limpia["x"], opciones, clave)
    if isinstance(limpia.get("w"), list):
        limpia["w"] = [limpiar_distractor(item, opciones, clave)
                       if isinstance(item, str) else item
                       for item in limpia["w"]]
    if isinstance(limpia.get("context"), str):
        limpia["context"] = limpiar_enunciado(limpia["context"])
    if isinstance(limpia.get("f"), str):
        limpia["f"] = quitar_fugas_visibles(limpia["f"])
    return limpia


def _aplicar_en_sitio(pregunta):
    """Sustituye en el dict dado los campos limpios de ``limpiar_pregunta``."""
    limpia = limpiar_pregunta(pregunta)
    for campo in _CAMPOS_PREGUNTA:
        if campo in limpia and limpia[campo] != pregunta.get(campo):
            pregunta[campo] = limpia[campo]


def limpiar_banco_publico(grupos_preguntas, casos):
    """Limpia en sitio preguntas de banco y de supuestos (modo público).

    ``grupos_preguntas`` es un iterable de listas de preguntas (los valores
    del dict de bloques del publicador); ``casos`` es la lista de supuestos
    con su clave ``questions``. Los títulos/contextos de cada caso pasan
    por ``quitar_fugas_visibles`` (y el contexto, por ``limpiar_enunciado``).
    """
    for filas in grupos_preguntas:
        for pregunta in filas or []:
            if isinstance(pregunta, dict):
                _aplicar_en_sitio(pregunta)
    for caso in casos or []:
        if not isinstance(caso, dict):
            continue
        for pregunta in caso.get("questions") or []:
            if isinstance(pregunta, dict):
                _aplicar_en_sitio(pregunta)
        if isinstance(caso.get("context"), str):
            caso["context"] = limpiar_enunciado(caso["context"])
        for campo in ("title", "studyTitle", "category"):
            if isinstance(caso.get(campo), str):
                caso[campo] = quitar_fugas_visibles(caso[campo])


def limpiar_casos_abiertos(casos_abiertos):
    """Limpia supuestos escritos públicos: título, contexto, enunciados y soluciones."""
    for caso in casos_abiertos or []:
        if not isinstance(caso, dict):
            continue
        for campo in ("title", "studyTitle"):
            if isinstance(caso.get(campo), str):
                caso[campo] = quitar_fugas_visibles(caso[campo])
        if isinstance(caso.get("context"), str):
            caso["context"] = limpiar_enunciado(caso["context"])
        for pregunta in caso.get("questions") or []:
            if not isinstance(pregunta, dict):
                continue
            if isinstance(pregunta.get("e"), str):
                pregunta["e"] = limpiar_enunciado(pregunta["e"])
            if isinstance(pregunta.get("solution"), str):
                solucion = quitar_fugas_visibles(pregunta["solution"])
                solucion = quitar_enlaces_markdown(solucion)
                solucion = quitar_etiquetas(solucion)
                pregunta["solution"] = _limpiar_espacios(solucion)
