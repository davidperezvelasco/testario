"""Tests unitarios para herramientas/calidad_banco.py con fixtures temporales."""

from __future__ import annotations

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import calidad_banco as cb


def _politica_minima() -> dict:
    return {
        "version": 1,
        "familias": [
            {
                "id": "haddouche",
                "licencia": "licencia_abierta_con_atribucion",
                "estado": "licencia_abierta_con_atribucion",
                "publicar_en_build_publico": True,
                "collection_author": ["haddouche"],
                "prefijos_id": ["haddouche-"],
            },
            {
                "id": "practica-propia",
                "licencia": "propio",
                "estado": "propio",
                "publicar_en_build_publico": True,
                "prefijos_id": ["practica-"],
                "proofs": ["practica"],
            },
            {
                "id": "pastilla",
                "licencia": "terceros_sin_licencia_clara",
                "estado": "terceros_sin_licencia_clara",
                "publicar_en_build_publico": True,
                "prefijos_id": ["pastilla-"],
                "prefijos_exam": ["pastilla-"],
                "patrones_texto": ["pastilla"],
            },
            {
                "id": "oficial-tai",
                "licencia": "oficial_publico",
                "estado": "oficial_publico",
                "publicar_en_build_publico": True,
                "prefijos_id": ["tai-"],
                "prefijos_exam": ["tai-"],
            },
            {
                "id": "oficial-generica",
                "licencia": "oficial_publico",
                "estado": "oficial_publico",
                "publicar_en_build_publico": True,
                "clausulas": [
                    {"prefijos_id": ["p-"], "proofs": ["oficial"]},
                ],
            },
        ],
    }


def _escribir_json(path: Path, data: object) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def _crear_fixture(tmp_path: Path) -> tuple[Path, Path, Path]:
    datos = tmp_path / "pub"
    datos.mkdir()
    app = tmp_path / "app"
    app.mkdir()
    politica_path = tmp_path / "politica.json"
    _escribir_json(politica_path, _politica_minima())

    preguntas_b1 = [
        # Propia completa (TAI)
        {
            "id": "practica-1",
            "e": "¿Cuál es la capital de España?",
            "o": ["Madrid", "Barcelona", "Sevilla", "Valencia"],
            "c": 0,
            "x": "Es Madrid.",
            "proof": "practica",
            "keyState": "practica",
            "t": "b1-t01",
            "f": "practica",
        },
        # Duplicado exacto en distinto orden y otra familia (terceros con proof oficial!)
        {
            "id": "p-dup-pastilla",
            "e": "Cual es la capital de Espana",
            "o": ["Valencia", "Madrid", "Sevilla", "Barcelona"],
            "c": 1,
            "x": "Madrid.",
            "proof": "oficial",
            "keyState": "oficial_sin_etiqueta",
            "t": "b1-t01",
            "f": "pastilla-verde",
        },
        # Duplicado exacto mismo orden de practica-1
        {
            "id": "tai-dup-1",
            "e": "¿Cuál es la capital de España?",
            "o": ["Madrid", "Barcelona", "Sevilla", "Valencia"],
            "c": 0,
            "x": "Es Madrid.",
            "proof": "oficial",
            "keyState": "definitiva",
            "t": "g1-t01",
            "f": "TAI 2024",
        },
        # Haddouche MIT (pregunta), solo clave sin explicacion
        {
            "id": "haddouche-q1",
            "e": "Pregunta MIT",
            "o": ["A", "B", "C", "D"],
            "c": 2,
            "x": "",
            "proof": "fuente",
            "keyState": "cotejada_fuente",
            "t": "cyl-soporte-2026-comun-t01",
            "collectionAuthor": "haddouche",
        },
        # Sin clave ni explicacion, opciones invalidas, sin tema, desconocida
        {
            "id": "mystery-1",
            "e": "Sin familia",
            "o": ["A", "A", "B"],
            "c": None,
            "x": "   ",
            "proof": None,
            "keyState": None,
            "t": "",
            "f": "origen raro",
        },
        # Sin verificar pero con clave
        {
            "id": "tai-2",
            "e": "Pregunta sin verificar",
            "o": ["1", "2", "3", "4"],
            "c": 0,
            "x": "",
            "proof": "oficial",
            "keyState": "sin_verificar",
            "t": "b1-t02",
            "f": "TAI 2023",
        },
    ]

    casos = [
        {
            "id": "haddouche-caso-1",
            "title": "Caso NC",
            "questions": [
                {"id": "haddouche-cq-1", "e": "Q1", "o": ["a", "b", "c", "d"], "c": 0, "x": "ok", "collectionAuthor": "haddouche"}
            ],
        },
        {
            "id": "practica-caso-1",
            "title": "Caso propio",
            "questions": [
                {"id": "practica-cq-1", "e": "Q1", "o": ["a", "b", "c", "d"], "c": 1, "x": "ok", "proof": "practica"}
            ],
        },
    ]
    abiertos = [
        {"id": "haddouche-abierto-1", "title": "Abierto NC", "collectionAuthor": "haddouche"},
        {"id": "tai-abierto-1", "title": "Abierto oficial"},
    ]
    examenes = [
        {"id": "tai-2024", "title": "TAI 2024", "organizer": "INAP", "count": 100, "keyStatus": "oficial"},
        {"id": "pastilla-verde", "title": "Pastilla Verde", "organizer": "Academia", "count": 50, "keyStatus": "oficial"},
    ]
    creditos = {
        "atribuciones": [
            {"familia": "haddouche", "autor": "Ismail Haddouche", "licencia_repo": "MIT", "licencia_casos": "CC BY-NC-SA 4.0"}
        ]
    }

    _escribir_json(datos / "b1.json", preguntas_b1)
    _escribir_json(datos / "casos.json", casos)
    _escribir_json(datos / "abiertos.json", abiertos)
    _escribir_json(datos / "examenes.json", examenes)
    _escribir_json(datos / "creditos.json", creditos)
    _escribir_json(datos / "indice.json", {
        "schema": 1,
        "built": "2026-12-29T00:00:00Z",
        "blocks": [{"id": "b1", "file": "b1.json", "playable": 5, "explained": 3}],
        "caseFile": "casos.json",
        "openFile": "abiertos.json",
        "examsFile": "examenes.json",
        "creditosFile": "creditos.json",
        "cases": [{"id": c["id"]} for c in casos],
        "openCases": [{"id": o["id"]} for o in abiertos],
    })

    # Snapshot app con campo extra
    app_b1 = [{**preguntas_b1[0], "provenance": "fuente-interna"}] + preguntas_b1[1:]
    _escribir_json(app / "b1.json", app_b1)
    _escribir_json(app / "indice.json", {
        "schema": 1,
        "built": "2026-12-28T00:00:00Z",
        "blocks": [{"id": "b1", "file": "b1.json", "playable": 5, "explained": 3}],
        "cases": [{"id": c["id"]} for c in casos],
        "openCases": [{"id": o["id"]} for o in abiertos],
    })

    return datos, politica_path, app


def test_resumen_metricas_derechos_e_incoherencias(tmp_path: Path) -> None:
    datos, politica_path, app = _crear_fixture(tmp_path)
    res = cb.generar_resumen(datos_dir=datos, politica_path=politica_path, app_dir=app)

    t = res["totales"]
    assert t["preguntas_bloque"] == 6
    assert t["con_clave"] == 5
    assert t["con_explicacion"] == 3
    assert t["con_ambas"] == 3
    assert t["solo_clave"] == 2
    assert t["solo_explicacion"] == 0
    assert t["sin_clave_ni_explicacion"] == 1
    assert t["con_opciones_validas"] == 5
    assert t["casos_cerrados"] == 2
    assert t["casos_abiertos"] == 2
    assert t["examenes"] == 2

    # Distribucion por programa
    assert res["distribucion"]["por_programa"] == {
        "tai": 3,
        "cyl": 1,
        "gsi": 1,
        "sin_tema": 1,
    }

    # Comercial limpio con MIT incluye practica-1, tai-dup-1, tai-2, haddouche-q1 (4)
    # y excluye pastilla (terceros) y mystery-1 (desconocida) y casos haddouche (CC BY-NC-SA 4.0)
    cl = res["subconjuntos_comerciales"]["comercial_limpio_con_mit"]
    assert cl["preguntas_bloque"] == 4
    assert cl["casos_cerrados"] == 1  # solo practica-caso-1
    assert cl["casos_abiertos"] == 1  # solo tai-abierto-1
    assert cl["examenes"] == 1  # solo tai-2024

    est = res["subconjuntos_comerciales"]["comercial_limpio_estricto_sin_mit"]
    assert est["preguntas_bloque"] == 3

    nc = res["subconjuntos_comerciales"]["excluidos_cc_by_nc_sa"]
    assert nc == {"casos_cerrados": 1, "preguntas_casos_cerrados": 1, "casos_abiertos": 1}

    # Duplicados exactos
    dup = res["duplicados_exactos"]
    assert dup["grupos_mismo_orden"] == 1
    assert dup["preguntas_redundantes_mismo_orden"] == 1
    assert dup["grupos_opciones_reordenadas"] == 1
    assert dup["preguntas_redundantes_reordenadas"] == 2
    assert dup["grupos_que_cruzan_familias"] == 1

    # Incoherencias
    inc = res["incoherencias"]["conteo"]
    assert inc["proof_oficial_en_terceros"] == 1
    assert res["incoherencias"]["proof_oficial_en_terceros_por_familia"] == {"pastilla": 1}
    assert inc["keystate_oficial_en_terceros"] == 1
    assert inc["sin_clave"] == 1
    assert inc["sin_explicacion"] == 3
    assert inc["sin_clave_ni_explicacion"] == 1
    assert inc["opciones_invalidas"] == 1
    assert inc["sin_tema"] == 1
    assert inc["familias_desconocidas"] == 1
    assert inc["keystate_sin_verificar_con_clave"] == 1

    # Comparacion app
    comp = res["comparacion_app_estudio_datos"]
    assert comp["presente"] is True
    assert comp["campos_muestra_solo_en_app"] == ["provenance"]


def test_cli_json_y_out(tmp_path: Path, capsys) -> None:
    datos, politica_path, _ = _crear_fixture(tmp_path)
    out = tmp_path / "salida" / "informe.json"
    rc = cb.main([
        "resumen",
        "--datos-dir", str(datos),
        "--politica", str(politica_path),
        "--sin-app",
        "--json",
        "--out", str(out),
    ])
    assert rc == 0
    assert out.is_file()
    captured = capsys.readouterr().out
    payload_stdout = json.loads(captured)
    payload_file = json.loads(out.read_text(encoding="utf-8"))
    assert payload_stdout == payload_file
    assert payload_file["comparacion_app_estudio_datos"]["presente"] is False
