"""Tests de recoger_examenes_gsi.py con cuestionarios y plantillas sintéticos."""

import json

from recoger_examenes_gsi import (
    _desentrelazar_plantilla,
    _unir_bloques_i_ii,
    apply_template_keys,
    join_parts,
    parse_exam_text,
    parse_template_text,
    write_json,
)

EXAMEN_MODERNO = """\
2026 - GSI-L
Página 1 de 2
1.
¿Cuál es la respuesta correcta?
a)
Opción uno.
b)
Opción dos.
c)
Opción tres.
d)
Opción cuatro.
2.
Otra pregunta:
a) Primera.
b) Segunda.
c) Tercera.
d) Cuarta.
Página 2 de 2
Preguntas de reserva
1.
Pregunta de reserva:
a)
R1.
b)
R2.
c)
R3.
d)
R4.
"""

EXAMEN_HISTORICO = """\
BLOQUES I Y II
11/GSI L
1 /2
1. Primera pregunta:
a)\tA.\tb)\tB.
c)\tC.\td)\tD.
2) Segunda pregunta con lista:
1)\telelemento uno.
2)\telelemento dos.
a)\tOpción A.
b)\tOpción B.
c)\tOpción C.
d)\tOpción D.
"""

PLANTILLA_PROVISIONAL = """\
PLANTILLA PROVISIONAL DE RESPUESTAS
1.
a
2.
b
Preguntas de reserva
1.
c
"""

PLANTILLA_DEFINITIVA = """\
PLANTILLA DEFINITIVA DE RESPUESTAS
1.
d (MODIFICADA)
2.
ANULADA
Preguntas de reserva
1.
c
"""


def test_join_parts_normaliza_espacios_y_guiones_de_salto():
    assert join_parts(["palabra-", "partida", "  con   espacios "]) == "palabrapartida con espacios"
    assert join_parts(["texto--", "final"]) == "texto-- final"


def test_parse_examen_moderno_ignora_cabeceras_y_separa_reserva():
    preguntas = parse_exam_text(EXAMEN_MODERNO)
    assert len(preguntas) == 3
    assert [q["numero"] for q in preguntas] == [1, 2, 1]
    assert [q["reserva"] for q in preguntas] == [False, False, True]
    assert preguntas[0]["enunciado"] == "¿Cuál es la respuesta correcta?"
    assert preguntas[0]["opciones"] == ["Opción uno.", "Opción dos.", "Opción tres.", "Opción cuatro."]
    assert preguntas[1]["opciones"] == ["Primera.", "Segunda.", "Tercera.", "Cuarta."]
    assert preguntas[2]["opciones"] == ["R1.", "R2.", "R3.", "R4."]
    assert all(q["calidad"] == "ok" for q in preguntas)
    assert all(q["clave"] is None and q["clave_fuente"] == "sin-clave" for q in preguntas)


def test_parse_examen_historico_columnas_tabs_y_lista_interna():
    preguntas = parse_exam_text(EXAMEN_HISTORICO)
    assert len(preguntas) == 2
    assert preguntas[0]["bloque"] == "I-II"
    assert preguntas[0]["opciones"] == ["A.", "B.", "C.", "D."]
    assert preguntas[1]["enunciado"] == "Segunda pregunta con lista: 1) elelemento uno. 2) elelemento dos."
    assert preguntas[1]["opciones"] == ["Opción A.", "Opción B.", "Opción C.", "Opción D."]
    assert all(q["calidad"] == "ok" for q in preguntas)


def test_parse_examen_marca_dudosas_sin_inventar_texto():
    texto = """\
1. Pregunta con tres opciones:
a) Una.
b) Dos.
c) Tres.
3. Numeración rota:
a) A.
b) B.
c) C.
d) D.
"""
    preguntas = parse_exam_text(texto)
    assert len(preguntas) == 2
    assert preguntas[0]["opciones"] == ["Una.", "Dos.", "Tres."]
    assert preguntas[0]["calidad"] == "dudosa"
    assert any("3 opciones" in aviso for aviso in preguntas[0]["avisos"])
    assert preguntas[1]["numero"] == 3
    assert preguntas[1]["calidad"] == "dudosa"
    assert any("numeración rota" in aviso for aviso in preguntas[1]["avisos"])

    cortada = parse_exam_text(
        """\
1. Este enunciado se interrumpe de
a) Uno.
b) Dos.
c) Tres.
d) Cuatro.
"""
    )
    assert cortada[0]["calidad"] == "dudosa"
    assert any("enunciado cortado" in aviso for aviso in cortada[0]["avisos"])


def test_parse_plantilla_moderna_y_cruce_definitiva_sobre_provisional():
    exam = parse_exam_text(
        """\
1. Uno?
a) A.
b) B.
c) C.
d) D.
2. Dos?
a) A.
b) B.
c) C.
d) D.
Preguntas de reserva
1. Tres?
a) A.
b) B.
c) C.
d) D.
"""
    )
    provisional = parse_template_text(PLANTILLA_PROVISIONAL)
    definitiva = parse_template_text(PLANTILLA_DEFINITIVA)
    assert provisional["kind"] == "provisional"
    assert definitiva["kind"] == "definitiva"
    assert definitiva["oficial"] is True

    info = apply_template_keys(exam, [provisional, definitiva])
    assert info["used_kind"] == "plantilla-definitiva"
    assert exam[0]["clave"] == 3
    assert exam[0]["clave_fuente"] == "plantilla-definitiva"
    assert any("MODIFICADA" in aviso for aviso in exam[0]["avisos"])
    assert any("provisional: A" in aviso for aviso in exam[0]["avisos"])
    assert exam[1]["clave"] is None
    assert exam[1]["anulada"] is True
    assert exam[1]["clave_fuente"] == "plantilla-definitiva"
    assert any("provisional: B" in aviso for aviso in exam[1]["avisos"])
    assert exam[2]["reserva"] is True
    assert exam[2]["clave"] == 2
    assert exam[2]["clave_fuente"] == "plantilla-definitiva"


def test_parse_plantilla_por_bloques_reserva_y_ocr():
    texto = """\
PLANTILLA DEFINITIVA DE RESPUESTAS
Bloque I
1.
a
2.
b
Bloque II
21.
c
Bloque III
1.
ANULADA
(Reserva)
1.
b
Bloque IV
1.
c
(Reserva)
1.
a
"""
    plantilla = parse_template_text(texto)
    claves = plantilla["keys"]
    assert claves[("I-II", False, 1)]["clave"] == 0
    assert claves[("I-II", False, 2)]["clave"] == 1
    assert claves[("I-II", False, 21)]["clave"] == 2
    assert claves[("III", False, 1)]["anulada"] is True
    assert claves[("III", True, 1)]["clave"] == 1
    assert claves[("IV", False, 1)]["clave"] == 2
    assert claves[("IV", True, 1)]["clave"] == 0

    ocr = parse_template_text("PLANTILLA DEFINITIVA\nBLOQUES 1 Y 11\n1. a\n")
    assert ocr["keys"][("I-II", False, 1)]["clave"] == 0


def test_plantilla_no_oficial_no_aporta_clave():
    texto = "Soluciones NO oficiales Cuerpo Gestión 1º ejercicio libre 2003\nPREGUNTA\tRESPUESTA\n68\ta\n"
    plantilla = parse_template_text(texto)
    assert plantilla["oficial"] is False
    preguntas = [{"numero": 1, "reserva": False, "bloque": None, "avisos": [], "calidad": "ok"}]
    info = apply_template_keys(preguntas, [plantilla])
    assert info["used_kind"] == "sin-clave"
    assert preguntas[0]["clave"] is None
    assert preguntas[0]["clave_fuente"] == "sin-clave"


def test_write_json_utf8_sin_bom(tmp_path):
    ruta = tmp_path / "crudo.json"
    write_json(ruta, {"fuente": {"anio": 2026}, "preguntas": [{"enunciado": "¿Español?"}]})
    datos = ruta.read_bytes()
    assert not datos.startswith(b"\xef\xbb\xbf")
    assert json.loads(datos.decode("utf-8"))["preguntas"][0]["enunciado"] == "¿Español?"



def test_unir_bloques_i_ii_de_las_transcripciones():
    texto = "BLOQUE I\n1.\nEnunciado\nBLOQUE II\n2.\nOtro\nBLOQUE III\n"
    unido = _unir_bloques_i_ii(texto)
    assert "BLOQUES I Y II" in unido
    assert "BLOQUE II\n" not in unido.replace("BLOQUES I Y II", "")
    assert "BLOQUE III" in unido


def test_desentrelazar_plantilla_de_tres_columnas():
    # El PDF entrega las filas de tres tablas (I-II, III, IV) mezcladas: 1-I, 1-III, 1-IV, 2-I...
    texto = "\n".join([
        "PLANTILLA", "BLOQUES I Y II", "BLOQUE III", "BLOQUE IV",
        "1. A", "1. B", "1. C", "2. D", "2. A", "2. ANULADA",
    ]) + "\n"
    lineas = _desentrelazar_plantilla(texto).splitlines()
    assert lineas[0] == "PLANTILLA"
    assert lineas[1:] == ["BLOQUES I Y II", "1. A", "2. D", "BLOQUE III", "1. B", "2. A",
                          "BLOQUE IV", "1. C", "2. ANULADA"]


def test_desentrelazar_deja_intacta_una_plantilla_normal():
    texto = "BLOQUES I Y II\n1. A\n2. B\nBLOQUE III\n1. C\n"
    assert _desentrelazar_plantilla(texto) == texto
