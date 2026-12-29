"""Tests unitarios para herramientas/simulacros_tai.py con fixtures temporales."""

from __future__ import annotations

import json
from pathlib import Path
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import simulacros_tai as st


def _escribir_json(path: Path, data: object) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def _crear_pregunta(
    qid: str,
    bloque: str,
    tema: str,
    exam: str,
    orden: int,
    *,
    enunciado: str | None = None,
    opciones: list[str] | None = None,
    c: int = 0,
    key_state: str = "definitiva",
    proof: str = "oficial",
    vigencia: str | None = None,
    study_key: str | None = None,
    explicacion: str = "Explicacion verificada.",
) -> dict:
    item = {
        "id": qid,
        "b": bloque,
        "t": tema,
        "exam": exam,
        "examOrder": orden,
        "f": f"Fuente {exam}",
        "year": 2026 if "2025" in exam else 2024,
        "e": enunciado or f"Enunciado unico {qid} de {bloque} ({tema})",
        "o": opciones or [f"Op A {qid}", f"Op B {qid}", f"Op C {qid}", f"Op D {qid}"],
        "c": c,
        "x": explicacion,
        "proof": proof,
        "keyState": key_state,
        "studyKey": study_key or f"sk-{qid}",
    }
    if vigencia is not None:
        item["vigencia"] = vigencia
    return item


def _crear_fixture_estudio(
    tmp_path: Path,
    *,
    extra_por_bloque: dict[str, list[dict]] | None = None,
    recortar_bloque: tuple[str, int] | None = None,
    mutar_espacio_app: bool = False,
) -> tuple[Path, Path]:
    web_dir = tmp_path / "web"
    app_dir = tmp_path / "app"
    web_dir.mkdir()
    app_dir.mkdir()

    # Reparto exacto igual al banco real:
    # 2025-A: 21/17/19/23 (80), 2024-A: 21/9/29/21 (80) -> total 42/26/48/44 (160)
    reparto = {
        "tai-age-2025-modelo-a": {"b1": 21, "b2": 17, "b3": 19, "b4": 23},
        "tai-li-2024-modelo-a": {"b1": 21, "b2": 9, "b3": 29, "b4": 21},
    }

    bloques_web: dict[str, list[dict]] = {b: [] for b in st.BLOQUES_ORDEN}
    bloques_app: dict[str, list[dict]] = {b: [] for b in st.BLOQUES_ORDEN}

    for exam, counts in reparto.items():
        orden = 1
        for bloque in st.BLOQUES_ORDEN:
            n = counts[bloque]
            if recortar_bloque and recortar_bloque[0] == bloque and exam == "tai-li-2024-modelo-a":
                n = max(0, n - recortar_bloque[1])
            for i in range(n):
                tema = f"{bloque}-t{(i % 6) + 1:02d}"
                qid = f"{exam}-{bloque}-{i + 1:02d}"
                q_web = _crear_pregunta(qid, bloque, tema, exam, orden)
                q_app = dict(q_web)
                if mutar_espacio_app and exam == "tai-age-2025-modelo-a" and orden == 1 and bloque == "b1":
                    q_web["e"] = "Enunciado .NET: prueba HTTP, ok"
                    q_app["e"] = "Enunciado.NET : prueba HTTP , ok"
                bloques_web[bloque].append(q_web)
                bloques_app[bloque].append(q_app)
                orden += 1

    # Anadir una pregunta de acid-tai-li-2025-ext para verificar auditoria de disponibilidad
    bloques_web["b1"].append(
        _crear_pregunta("acid-2025-1", "b1", "b1-t01", "acid-tai-li-2025-ext", 1)
    )
    bloques_app["b1"].append(
        _crear_pregunta("acid-2025-1", "b1", "b1-t01", "acid-tai-li-2025-ext", 1)
    )

    if extra_por_bloque:
        for bloque, extras in extra_por_bloque.items():
            bloques_web[bloque].extend(extras)
            bloques_app[bloque].extend(extras)

    casos = [
        {
            "id": "tai-age-2025-modelo-a-supuesto-1-caso",
            "track": "III",
            "questions": [{"id": f"c1-{i}", "keyState": "definitiva"} for i in range(20)],
        },
        {
            "id": "tai-2026-practica-ii-iii",
            "track": "II + III",
            "questions": [{"id": f"c2-{i}", "keyState": "practica"} for i in range(20)],
        },
    ]

    for target_dir, bloques_data, built in (
        (web_dir, bloques_web, "2026-12-26T10:45:00Z"),
        (app_dir, bloques_app, "2026-12-26T10:41:59Z"),
    ):
        blocks_meta = []
        for b in st.BLOQUES_ORDEN:
            fname = f"{b}-fixture.json"
            _escribir_json(target_dir / fname, bloques_data[b])
            blocks_meta.append({"id": b, "file": fname})
        _escribir_json(target_dir / "casos-fixture.json", casos)
        _escribir_json(
            target_dir / "indice.json",
            {
                "schema": 1,
                "built": built,
                "blocks": blocks_meta,
                "caseFile": "casos-fixture.json",
            },
        )

    return web_dir, app_dir


def test_seleccion_determinista_cuotas_y_cero_solape(tmp_path: Path) -> None:
    web_dir, app_dir = _crear_fixture_estudio(tmp_path, mutar_espacio_app=True)

    m1 = st.construir_manifiesto(web_dir=web_dir, app_dir=app_dir)
    m2 = st.construir_manifiesto(web_dir=web_dir, app_dir=app_dir)

    assert m1["manifiesto_hash"] == m2["manifiesto_hash"]
    assert m1["formularios"]["A"]["ids"] == m2["formularios"]["A"]["ids"]
    assert m1["formularios"]["B"]["ids"] == m2["formularios"]["B"]["ids"]
    assert m1["formularios"]["A"]["hash"] == m2["formularios"]["A"]["hash"]
    assert m1["formularios"]["B"]["hash"] == m2["formularios"]["B"]["hash"]

    aud = m1["auditoria"]
    assert aud["valido_teoria_80"] is True
    assert aud["cuotas_ok"] is True
    assert aud["cero_solape_ok"] is True
    assert aud["cuotas_A"] == {"b1": 21, "b2": 13, "b3": 24, "b4": 22}
    assert aud["cuotas_B"] == {"b1": 21, "b2": 13, "b3": 24, "b4": 22}
    assert aud["solapes"]["ids"] == 0
    assert aud["solapes"]["studyKeys"] == 0
    assert aud["solapes"]["huellas"] == 0

    # Equilibrio entre convocatorias (40/40)
    assert aud["distribucion_exam_A"] == {
        "tai-age-2025-modelo-a": 40,
        "tai-li-2024-modelo-a": 40,
    }
    assert aud["distribucion_exam_B"] == {
        "tai-age-2025-modelo-a": 40,
        "tai-li-2024-modelo-a": 40,
    }

    # Paridad web/app: la diferencia de puntuacion/espaciado se detecta sin romper paridad canonica
    paridad = aud["paridad_web_app"]
    assert paridad["paridad_canonica_ok"] is True
    assert len(paridad["diferencias_solo_espaciado_puntuacion"]) == 1


def test_excluye_duplicados_huella_y_claves_no_definitivas(tmp_path: Path) -> None:
    # Inyectamos:
    # 1) Un duplicado por huella normalizada (mismo texto/opciones reordenadas, distinto id/studyKey)
    # 2) Una pregunta con keyState='propuesta' y otra con vigencia='historica'
    extras = {
        "b1": [
            _crear_pregunta(
                "dup-huella-b1",
                "b1",
                "b1-t01",
                "tai-age-2025-modelo-a",
                99,
                enunciado="ENUNCIADO UNICO tai-age-2025-modelo-a-b1-01 DE b1 (b1-t01)!",
                opciones=[
                    "Op D tai-age-2025-modelo-a-b1-01",
                    "Op C tai-age-2025-modelo-a-b1-01",
                    "Op B tai-age-2025-modelo-a-b1-01",
                    "Op A tai-age-2025-modelo-a-b1-01",
                ],
                study_key="sk-distinto",
            ),
            _crear_pregunta(
                "propuesta-b1",
                "b1",
                "b1-t01",
                "tai-age-2025-modelo-a",
                100,
                key_state="propuesta",
            ),
            _crear_pregunta(
                "historica-b1",
                "b1",
                "b1-t01",
                "tai-age-2025-modelo-a",
                101,
                vigencia="historica",
            ),
        ]
    }
    web_dir, app_dir = _crear_fixture_estudio(tmp_path, extra_por_bloque=extras)
    m = st.construir_manifiesto(web_dir=web_dir, app_dir=app_dir)

    todos_ids = set(m["formularios"]["A"]["ids"]) | set(m["formularios"]["B"]["ids"])
    assert "dup-huella-b1" not in todos_ids
    assert "propuesta-b1" not in todos_ids
    assert "historica-b1" not in todos_ids
    assert m["pool_auditoria"]["descartadas"]["duplicado_huella"] == 1
    assert m["pool_auditoria"]["descartadas"]["keyState:propuesta"] == 1
    assert m["pool_auditoria"]["descartadas"]["vigencia_historica"] == 1


def test_falla_si_pool_insuficiente(tmp_path: Path) -> None:
    web_dir, app_dir = _crear_fixture_estudio(tmp_path, recortar_bloque=("b2", 1))
    with pytest.raises(ValueError, match="Pool insuficiente en bloque b2"):
        st.construir_manifiesto(web_dir=web_dir, app_dir=app_dir)


def test_cli_generar_y_resumen_json_out(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    web_dir, app_dir = _crear_fixture_estudio(tmp_path)
    manifiesto_out = tmp_path / "out" / "manifiesto.json"
    resumen_out = tmp_path / "out" / "resumen.json"

    rc = st.main(
        [
            "generar",
            "--web-dir",
            str(web_dir),
            "--app-dir",
            str(app_dir),
            "--out",
            str(manifiesto_out),
        ]
    )
    assert rc == 0
    assert manifiesto_out.is_file()
    manifiesto = json.loads(manifiesto_out.read_text(encoding="utf-8"))
    assert len(manifiesto["formularios"]["A"]["preguntas"]) == 80
    assert len(manifiesto["formularios"]["B"]["preguntas"]) == 80
    assert manifiesto["formularios"]["A"]["preguntas"][0]["orden"] == 1
    assert manifiesto["formularios"]["A"]["preguntas"][-1]["orden"] == 80

    capsys.readouterr()
    rc2 = st.main(
        [
            "resumen",
            "--web-dir",
            str(web_dir),
            "--app-dir",
            str(app_dir),
            "--manifiesto",
            str(manifiesto_out),
            "--json",
            "--out",
            str(resumen_out),
        ]
    )
    assert rc2 == 0
    stdout_data = json.loads(capsys.readouterr().out)
    file_data = json.loads(resumen_out.read_text(encoding="utf-8"))
    assert stdout_data == file_data
    assert file_data["auditoria"]["valido_teoria_80"] is True
    codigos_huecos = {h["codigo"] for h in file_data["auditoria"]["huecos"]}
    assert "teoria_80_mas_5_pendiente" in codigos_huecos
    assert "supuestos_20_mas_5_pendiente" in codigos_huecos
