"""Tests de validar_programa.py con registros de ejemplo (nunca datos vivos)."""
import pytest

from programas import ids_tema
from validar_programa import validar_preguntas, validar_supuesto_desarrollo

TEMAS = ids_tema("gsi-2026")
TEMA = sorted(TEMA := TEMAS)[0]


def pregunta(**cambios):
    base = {
        "id": "gsi-2026-1-001",
        "e": "¿Qué norma regula la firma electrónica en España?",
        "o": ["Ley 6/2020", "Ley 39/2015", "Ley 40/2015", "Ley 19/2013"],
        "c": 0,
        "x": "La Ley 6/2020 regula los servicios electrónicos de confianza; el resto son procedimiento, régimen jurídico y transparencia.",
        "b": "b1",
        "t": TEMA,
        "program": "gsi-2026",
    }
    return base | cambios


def desarrollo(**cambios):
    base = {
        "id": "abierto-gsi-01",
        "tipo": "desarrollo",
        "title": "Supuesto de ejemplo",
        "context": "Enunciado del supuesto con sus datos.",
        "minutos": 180,
        "guide": ["Lee el enunciado y subraya los datos."],
        "sources": [{"label": "BOE", "url": "https://www.boe.es/x"}],
        "questions": [
            {"number": n, "e": f"Pregunta {n}", "o": [],
             "solution": f"Solución modelo {n}",
             "topic": TEMA,
             "criterios": [{"criterio": "Planteamiento", "puntos": 4},
                           {"criterio": "Resultado", "puntos": 6}]}
            for n in range(1, 6)
        ],
    }
    return base | cambios


def test_pregunta_gsi_valida():
    assert validar_preguntas([pregunta()], "gsi-2026") == []


def test_pregunta_gsi_rechaza_fallos():
    assert validar_preguntas([pregunta(o=["A", "B", "C"])], "gsi-2026")
    assert validar_preguntas([pregunta(c=4)], "gsi-2026")
    assert validar_preguntas([pregunta(x="")], "gsi-2026")
    assert validar_preguntas([pregunta(t="b1-t01")], "gsi-2026")
    assert validar_preguntas([pregunta(b="cyl")], "gsi-2026")
    assert validar_preguntas([pregunta(id="tai-2026-1-001")], "gsi-2026")
    assert validar_preguntas([pregunta(), pregunta()], "gsi-2026")


def test_opciones_solo_se_repiten_si_son_iguales_texto_a_texto():
    # Opciones que solo difieren en puntuación o signos son distintas (ADSL2+, <?php, 0 0,12 ...)
    assert validar_preguntas([pregunta(o=["ADSL2", "ADSL2+", "ADSL", "VDSL"])], "gsi-2026") == []
    assert validar_preguntas([pregunta(o=["<?php", "<php", "<%php", "<?"])], "gsi-2026") == []
    assert validar_preguntas([pregunta(o=["0 0,12 * * *", "0 0-12 * * *", "0 0/12 * * *", "0 12 * * *"])],
                             "gsi-2026") == []
    # La misma opción con otras mayúsculas, tildes o espacios sí cuenta como repetida
    assert validar_preguntas([pregunta(o=["Preventivo.", "preventivo.", "Correctivo", "Adaptativo"])], "gsi-2026")
    assert validar_preguntas([pregunta(o=["Pagina  web", "Página web", "Correctivo", "Adaptativo"])], "gsi-2026")


def test_pregunta_gsi_acepta_dict_indexado():
    assert validar_preguntas({"gsi-2026-1-001": {k: v for k, v in pregunta().items() if k != "id"}},
                             "gsi-2026") == []


def test_pregunta_otro_programa_usa_sus_temas():
    tai = pregunta(id="tai-2026-1-001", b="b1", t="b1-t01", program="tai-2026")
    assert validar_preguntas([tai], "tai-2026") == []


def test_desarrollo_valido():
    assert validar_supuesto_desarrollo(desarrollo()) == []


def test_desarrollo_rechaza_fallos():
    assert validar_supuesto_desarrollo(desarrollo(questions=[]))
    caso = desarrollo()
    caso["questions"] = caso["questions"][:4]
    assert validar_supuesto_desarrollo(caso)
    assert validar_supuesto_desarrollo(desarrollo(minutos=120))
    assert validar_supuesto_desarrollo(desarrollo(context=""))
    malas = desarrollo()
    malas["questions"][0]["criterios"] = [{"criterio": "Todo", "puntos": 9}]
    assert validar_supuesto_desarrollo(malas)
    con_opciones = desarrollo()
    con_opciones["questions"][0]["o"] = ["A", "B", "C", "D"]
    assert validar_supuesto_desarrollo(con_opciones)
    sin_solucion = desarrollo()
    sin_solucion["questions"][0]["solution"] = ""
    assert validar_supuesto_desarrollo(sin_solucion)


def test_los_temas_referenciados_existen_en_el_json_oficial():
    assert len(TEMAS) == 58
    assert TEMA.startswith("g1-t")
