import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import aplicar_pendientes_texto as pend
from explicaciones_revision import huella_opciones


def test_same_form_admite_comillas_y_controles():
    assert pend.same_form("texto con ‘comillas’", "texto con 'comillas'")
    assert pend.same_form("las \u0093 organizaciones", 'las " organizaciones')
    assert pend.same_form("palabra\u00ad partida", "palabra partida")
    assert pend.same_form("Título VIII", "Titulo VIII")
    assert not pend.same_form("el artículo 14", "el artículo 15")
    assert not pend.same_form("no se aplica", "sí se aplica")


def test_choose_pending_filtra_controla_y_aplica_solo_aceptadas():
    pending = [
        {"id": "ok", "campo": "e", "vista": "test", "confianza": "media",
         "texto_antes": "con e l artículo", "propuesta": "con el artículo"},
        {"id": "rech", "campo": "e", "vista": "test", "confianza": "media",
         "texto_antes": "con e l artículo", "propuesta": "con el artículo"},
        {"id": "caso", "campo": "e", "vista": "test", "confianza": "media",
         "texto_antes": "con e l artículo", "propuesta": "con el artículo"},
        {"id": "sinclave", "campo": "e", "vista": "test", "confianza": "alta",
         "texto_antes": "con e l artículo", "propuesta": "con el artículo"},
        {"id": "mal", "campo": "e", "vista": "test", "confianza": "media",
         "texto_antes": "no se aplica", "propuesta": "sí se aplica"},
        {"id": "sup", "campo": "e", "vista": "supuesto", "confianza": "media",
         "texto_antes": "con e l artículo", "propuesta": "con el artículo"},
    ]
    decisions = [
        {"id": "ok", "campo": "e", "vista": "test", "confianza": "media", "decision": "ACEPTAR"},
        {"id": "rech", "campo": "e", "vista": "test", "confianza": "media", "decision": "RECHAZAR"},
        {"id": "caso", "campo": "e", "vista": "test", "confianza": "media", "decision": "ACEPTAR"},
        {"id": "sinclave", "campo": "e", "vista": "test", "confianza": "alta", "decision": "ACEPTAR"},
        {"id": "mal", "campo": "e", "vista": "test", "confianza": "media", "decision": "ACEPTAR"},
        {"id": "sup", "campo": "e", "vista": "supuesto", "confianza": "media", "decision": "ACEPTAR"},
    ]
    tests = {
        "ok": {"id": "ok", "question": {"id": "ok", "e": "con e l artículo", "o": ["a", "b", "c", "d"], "c": 0}},
        "rech": {"id": "rech", "question": {"id": "rech", "e": "con e l artículo", "o": ["a", "b", "c", "d"], "c": 0}},
        "caso": {"id": "caso", "question": {"id": "caso", "e": "con e l artículo", "o": ["a", "b", "c", "d"], "c": 0}},
        "sinclave": {"id": "sinclave", "question": {"id": "sinclave", "e": "con e l artículo", "o": ["a", "b", "c", "d"]}},
        "mal": {"id": "mal", "question": {"id": "mal", "e": "no se aplica", "o": ["a", "b", "c", "d"], "c": 0}},
    }
    selected, skipped = pend.choose_pending(pending, decisions, tests, {"caso"}, set())
    assert [item["id"] for item in selected] == ["ok"]
    assert len(skipped) == 4  # caso, sinclave, mal, sup


def test_build_changes_y_huella_de_opciones():
    question = {"id": "q", "e": "con e l artículo", "o": ["uno", "d o s", "tres", "cuatro"], "c": 0, "context": ""}
    tests = {"q": {"id": "q", "question": question}}
    findings = [
        {"id": "q", "campo": "e", "vista": "test", "confianza": "media", "tipos": ["palabra_partida"],
         "texto_antes": "con e l artículo", "propuesta": "con el artículo"},
        {"id": "q", "campo": "o1", "vista": "test", "confianza": "media", "tipos": ["union_dudosa"],
         "texto_antes": "d o s", "propuesta": "dos"},
    ]
    applied, rejected = pend.build_changes(tests, findings)
    assert not rejected and len(applied) == 1
    record = applied[0]
    assert record["nuevo"]["e"] == "con el artículo"
    assert record["pregunta"]["o"][1] == "dos"
    opciones = {"q": {"huella": huella_opciones(question, ""), "w": ["", "b", "c", "d"]}}
    assert pend.base.update_opciones(question, opciones, record["pregunta"]) is True
    assert opciones["q"]["huella"] == huella_opciones({**question, "e": "con el artículo", "o": ["uno", "dos", "tres", "cuatro"]}, "")
    corrections = {"entries": []}
    pend.update_overlay_pendientes(corrections, applied, tests)
    pend.update_overlay_pendientes(corrections, applied, tests)
    assert len(corrections["entries"]) == 1
    assert corrections["entries"][0]["e"] == "con el artículo"


def test_reaplicar_sobre_texto_ya_corregido_conserva_registro():
    question = {"id": "q", "e": "con el artículo", "o": ["a", "b", "c", "d"], "c": 0}
    tests = {"q": {"id": "q", "question": question}}
    findings = [
        {"id": "q", "campo": "e", "vista": "test", "confianza": "media", "tipos": ["palabra_partida"],
         "texto_antes": "con e l artículo", "propuesta": "con el artículo"},
    ]
    selected, skipped = pend.choose_pending(
        [{**findings[0]}], [{"id": "q", "campo": "e", "vista": "test", "confianza": "media",
                             "decision": "ACEPTAR"}],
        tests, set(), set())
    assert len(selected) == 1 and not skipped
    applied, rejected = pend.build_changes(tests, selected)
    assert not rejected and applied[0]["anterior"]["e"] == "con e l artículo"
    assert applied[0]["nuevo"]["e"] == "con el artículo"


def test_campos_x_y_w_se_actualizan():
    question = {"id": "q", "e": "enunciado", "o": ["a", "b", "c", "d"], "c": 0,
                "x": "explicacion con titulo", "w": ["", "motivo con titulo", "c", "d"], "context": ""}
    tests = {"q": {"id": "q", "question": question}}
    findings = [
        {"id": "q", "campo": "x", "vista": "test", "confianza": "media", "tipos": ["tilde"],
         "texto_antes": "explicacion con titulo", "propuesta": "explicación con título"},
        {"id": "q", "campo": "w1", "vista": "test", "confianza": "media", "tipos": ["tilde"],
         "texto_antes": "motivo con titulo", "propuesta": "motivo con título"},
    ]
    applied, rejected = pend.build_changes(tests, findings)
    assert not rejected
    record = applied[0]
    corrections = {"entries": []}
    pend.update_overlay_pendientes(corrections, applied, tests)
    assert corrections["entries"][0]["x"] == "explicación con título"
    opciones = {"q": {"huella": huella_opciones(question, ""), "w": ["", "motivo con titulo", "c", "d"]}}
    changed = pend.update_opciones_w(opciones, applied, tests)
    assert changed == ["q"]
    assert opciones["q"]["w"][1] == "motivo con título"
