import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from auditar_texto_preguntas import detect, visible
import aplicar_correcciones_texto as overlay
from explicaciones_revision import huella_opciones


def high(text):
    return detect(text).get("alta", {})


def test_palabras_partidas():
    data = high("De acuerdo con e l artículo 167, la composición parita ria presentará un text o.")
    assert data["propuesta"] == "De acuerdo con el artículo 167, la composición paritaria presentará un texto."
    assert "palabra_partida" in data["tipos"]


def test_no_une_etiquetas_de_opciones():
    assert high("Las opciones a, b y d son falsas.") == {}
    assert high("La opción b es incorrecta.") == {}
    assert high("Ni A ni B son correctas.") == {}


def test_no_une_ingles_ni_identificadores():
    assert high("Session layer y Transmission Control Protocol.") == {}
    assert high("CurrentVersion y getAñoPresentacion.") == {}


def test_corte_de_guion():
    data = high("La lealtad ins- titucional y el buen go- bierno.")
    assert data["propuesta"] == "La lealtad institucional y el buen gobierno."


def test_tildes_claras():
    data = high("Segun el Titulo VIII y la Constitucion, la Administracion y la Union.")
    assert data["propuesta"] == "Según el Título VIII y la Constitución, la Administración y la Unión."
    assert "informacion" not in data["propuesta"]


def test_tilde_corpus_pero_no_ingles():
    assert high("Session y Transmission son términos ingleses.") == {}
    assert high('El usuario "migracion" existe.') == {}


def test_mayuscula_en_opciones():
    assert high("Dos Capítulos")["propuesta"] == "Dos capítulos"
    assert high("Tres Capítulos")["propuesta"] == "Tres capítulos"
    assert high("El Capítulo II.") == {}


def test_espacios_y_puntuacion():
    data = high("Con los países  integrantes de la Unión Europea , en el año 2024.")
    assert data["propuesta"] == "Con los países integrantes de la Unión Europea, en el año 2024."


def test_caracteres_de_control():
    data = high("iden\u00adtidad y régi\u00admen")
    assert data["propuesta"] == "identidad y régimen"


def test_visible_solo_admite_forma():
    assert visible("Título VIII, paritaria") == visible("Titulo VIII, paritaria")
    assert visible("con el artículo") == visible("con e l artículo")
    assert visible("información") == visible("informacion")
    assert visible("a b c") != visible("a b d")


def test_filtro_de_aplicacion_descarta_compartidas_y_sin_clave():
    tests = {
        "ok": {"id": "ok", "question": {"id": "ok", "e": "con e l artículo", "o": ["a", "b", "c", "d"], "c": 0}},
        "caso": {"id": "caso", "question": {"id": "caso", "e": "con e l artículo", "o": ["a", "b", "c", "d"], "c": 0}},
        "sinclave": {"id": "sinclave", "question": {"id": "sinclave", "e": "con e l artículo", "o": ["a", "b", "c", "d"]}},
    }
    findings = [
        {"id": "ok", "vista": "test", "campo": "e", "confianza": "alta",
         "texto_antes": "con e l artículo", "propuesta": "con el artículo", "tipos": ["palabra_partida"]},
        {"id": "caso", "vista": "test", "campo": "e", "confianza": "alta",
         "texto_antes": "con e l artículo", "propuesta": "con el artículo", "tipos": ["palabra_partida"]},
        {"id": "sinclave", "vista": "test", "campo": "e", "confianza": "alta",
         "texto_antes": "con e l artículo", "propuesta": "con el artículo", "tipos": ["palabra_partida"]},
    ]
    by_id, skipped = overlay.choose_applications(findings, tests, {"caso"}, set())
    assert set(by_id) == {"ok"}
    assert len(skipped) == 2


def test_overlay_idempotente():
    tests = {"q": {"id": "q", "question": {"id": "q", "e": "con e l artículo", "o": ["a", "b", "c", "d"], "c": 0}}}
    applied = [{"id": "q", "nuevo": {"e": "con el artículo"}, "pregunta": tests["q"]["question"],
                "clave_antes": 0, "anterior": {}, "tipos": []}]
    data = {"entries": []}
    overlay.update_overlay(data, applied, tests)
    overlay.update_overlay(data, applied, tests)
    assert len(data["entries"]) == 1
    assert data["entries"][0]["e"] == "con el artículo"


def test_huella_de_opciones_se_mantiene():
    question = {"id": "q", "e": "con e l artículo", "o": ["a", "b", "c", "d"], "c": 0, "context": ""}
    almacen = {"q": {"huella": huella_opciones(question, ""), "w": ["", "b", "c", "d"]}}
    nuevo = {"e": "con el artículo", "o": question["o"], "c": 0}
    assert overlay.update_opciones(question, almacen, nuevo) is True
    assert almacen["q"]["huella"] == huella_opciones({**question, "e": "con el artículo"}, "")
    assert overlay.update_opciones(question, almacen, nuevo) is False
