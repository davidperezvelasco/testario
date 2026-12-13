"""Aplica al overlay editorial solo las correcciones tipográficas de confianza alta.

No toca los bancos brutos regenerables. Escribe en
`datos/fondo/aportes/preguntas/correcciones-editoriales.json` y mantiene la
huella de `opciones-incorrectas.json` y los textos de `revision-banco.json`,
de modo que las explicaciones sigan aplicándose.

Uso:
    python -B -X utf8 herramientas/aplicar_correcciones_texto.py --aplicar
    python -B -X utf8 herramientas/aplicar_correcciones_texto.py --verificar
"""

import argparse
import json
import shutil
from collections import defaultdict
from datetime import datetime
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "herramientas"))

from auditar_texto_preguntas import published_items, visible  # noqa: E402
from explicaciones_revision import huella_explicacion, huella_opciones  # noqa: E402

D = ROOT / "datos"
DATA = ROOT / "app" / "estudio-datos"
REPORT = ROOT / "informes" / "calidad-texto"
HALLAZGOS = REPORT / "hallazgos.json"
APLICADAS = REPORT / "aplicadas.json"
PENDIENTES = REPORT / "pendientes-revision.json"
BACKUP = REPORT / "backup"

CORRECCIONES = D / "fondo" / "aportes" / "preguntas" / "correcciones-editoriales.json"
OPCIONES = D / "fondo" / "aportes" / "opciones-incorrectas.json"
REVISION_BANCO = D / "fondo" / "aportes" / "preguntas" / "revision-banco.json"
ESTUDIO_CORRECCIONES = D / "estudio-correcciones.json"
REVISION_X = D / "fondo" / "aportes" / "explicaciones-revisadas.json"


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def dump(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(f".{path.name}.tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temp.replace(path)


def key_valid(value):
    return type(value) is int and 0 <= value < 4


def published_maps():
    tests = {}
    duplicates = set()
    cases = set()
    for item in published_items():
        if item["vista"] == "test":
            if item["id"] in tests:
                duplicates.add(item["id"])
            tests.setdefault(item["id"], item)
        else:
            cases.add(item["id"])
    for qid in duplicates:
        tests.pop(qid, None)
    return tests, cases, duplicates


def normalized_same(before, after):
    return visible(before) == visible(after)


def choose_applications(findings, tests, cases, duplicates):
    by_id = defaultdict(lambda: defaultdict(dict))
    skipped = []
    for finding in findings:
        if finding["confianza"] != "alta":
            continue
        qid = finding["id"]
        if finding["vista"] != "test" or qid in cases or qid in duplicates:
            skipped.append({"hallazgo": finding, "motivo": "aparece también en supuestos o está duplicada"})
            continue
        item = tests.get(qid)
        if not item:
            skipped.append({"hallazgo": finding, "motivo": "no está en los bloques de test"})
            continue
        if not key_valid(item["question"].get("c")):
            skipped.append({"hallazgo": finding, "motivo": "la pregunta no tiene clave válida para el overlay"})
            continue
        if item["question"].get("collectionAuthor"):
            skipped.append({"hallazgo": finding,
                            "motivo": "el texto se reconstruye desde una colección y el overlay no lo alcanza"})
            continue
        field = finding["campo"]
        if field != "e" and not field.startswith("o"):
            skipped.append({"hallazgo": finding, "motivo": "campo sin aplicación tipográfica"})
            continue
        before = (item["question"].get("o") or [])
        if field.startswith("o"):
            index = int(field[1:])
            if index >= len(before):
                skipped.append({"hallazgo": finding, "motivo": "índice de opción fuera de rango"})
                continue
        if not normalized_same(finding["texto_antes"], finding["propuesta"]):
            skipped.append({"hallazgo": finding, "motivo": "el cambio altera algo más que forma"})
            continue
        by_id[qid][field] = finding
    return by_id, skipped


def build_new(tests, by_id):
    applied = []
    rejected = []
    for qid, fields in by_id.items():
        question = tests[qid]["question"]
        new = dict(question)
        changes = {}
        for field, finding in fields.items():
            if field == "e":
                if not normalized_same(question.get("e", ""), finding["propuesta"]):
                    rejected.append((qid, field, "normalización del enunciado"))
                    continue
                new["e"] = changes["e"] = finding["propuesta"]
            else:
                index = int(field[1:])
                options = list(new.get("o") or question["o"])
                if not normalized_same(options[index], finding["propuesta"]):
                    rejected.append((qid, field, "normalización de la opción"))
                    continue
                options[index] = finding["propuesta"]
                new["o"] = changes[field] = options
        if not changes:
            continue
        applied.append({
            "id": qid,
            "clave_antes": question.get("c"),
            "anterior": {field: question.get(field) if field == "e" else question["o"][int(field[1:])]
                         for field in changes},
            "nuevo": {field: changes[field] if field == "e" else new["o"][int(field[1:])]
                      for field in changes},
            "tipos": sorted({tipo for finding in fields.values() for tipo in finding["tipos"]}),
            "pregunta": new,
        })
    return applied, rejected


def update_overlay(data, applied, tests):
    entries = data.setdefault("entries", [])
    index = {entry.get("id"): entry for entry in entries if entry.get("id")}
    added = []
    for record in applied:
        qid = record["id"]
        question = tests[qid]["question"]
        item = index.get(qid)
        if item is None:
            item = {"id": qid, "c": question.get("c")}
            entries.append(item)
            index[qid] = item
            added.append(qid)
        if "e" in record["nuevo"]:
            item["e"] = record["nuevo"]["e"]
        if any(field.startswith("o") for field in record["nuevo"]):
            item["o"] = record["pregunta"]["o"]
        item.setdefault("source", "herramientas/auditar_texto_preguntas.py")
        item.setdefault("note", "Limpieza tipográfica de texto extraído de PDF u OCR; no altera la clave.")
    return added


def update_opciones(question, old, new):
    entry = old.get(question["id"])
    if not entry:
        return False
    context = question.get("context") or ""
    if entry.get("huella") != huella_opciones(question, context):
        return False
    updated = huella_opciones({**question, "e": new.get("e", question["e"]),
                               "o": new.get("o", question["o"]), "c": question["c"]}, context)
    if updated == entry.get("huella"):
        return False
    entry["huella"] = updated
    return True


def filter_revision_banco(data, applied, tests, skipped):
    """Aparta las preguntas cuya entrada de revision-banco ya no coincide."""
    entries = {entry.get("id"): entry for entry in data.get("entries", [])}
    kept = []
    for record in applied:
        entry = entries.get(record["id"])
        if entry and (entry.get("e") != tests[record["id"]]["question"].get("e")
                      or entry.get("o") != tests[record["id"]]["question"].get("o")):
            skipped.append({"id": record["id"], "motivo": "revision-banco desactualizada"})
            continue
        kept.append(record)
    return kept


def update_revision_banco(data, applied, tests):
    entries = {entry.get("id"): entry for entry in data.get("entries", [])}
    changed = []
    for record in applied:
        entry = entries.get(record["id"])
        if not entry:
            continue
        if "e" in record["nuevo"]:
            entry["e"] = record["nuevo"]["e"]
        if any(field.startswith("o") for field in record["nuevo"]):
            entry["o"] = record["pregunta"]["o"]
        changed.append(record["id"])
    return changed


def update_estudio_correcciones(data, applied, tests):
    changed = []
    for record in applied:
        entry = data.get(record["id"])
        if not isinstance(entry, dict) or "e" not in record["nuevo"]:
            continue
        question = tests[record["id"]]["question"]
        if entry.get("e") == question.get("e"):
            entry["e"] = record["nuevo"]["e"]
            changed.append(record["id"])
    return changed


def hashes_for(question):
    context = question.get("context") or ""
    values = [huella_explicacion(question, "")]
    if context:
        values.append(huella_explicacion({**question, "context": None}, context))
    return values


def update_revision_x(data, old_question, new_question):
    entry = data.get(old_question["id"])
    if not entry:
        return False
    old_hashes = hashes_for(old_question)
    new_hashes = hashes_for(new_question)
    for old_hash, new_hash in zip(old_hashes, new_hashes):
        if entry.get("huella") == old_hash:
            if entry["huella"] == new_hash:
                return False
            entry["huella"] = new_hash
            return True
    return False


def make_backups():
    BACKUP.mkdir(parents=True, exist_ok=True)
    for path in (CORRECCIONES, OPCIONES, REVISION_BANCO, ESTUDIO_CORRECCIONES, REVISION_X):
        target = BACKUP / f"{path.name}.antes.json"
        if not target.exists():
            shutil.copy2(path, target)


def aplicar():
    hallazgos = load(HALLAZGOS)
    tests, cases, duplicates = published_maps()
    by_id, skipped = choose_applications(hallazgos["hallazgos"], tests, cases, duplicates)
    applied, rejected = build_new(tests, by_id)

    corrections = load(CORRECCIONES)
    opciones = load(OPCIONES)
    revision = load(REVISION_BANCO)
    estudio = load(ESTUDIO_CORRECCIONES)
    revision_x = load(REVISION_X)

    # revision-banco: si una entrada no coincide con el texto publicado, se aparta esa pregunta.
    applied = filter_revision_banco(revision, applied, tests, skipped)
    added = update_overlay(corrections, applied, tests)
    huellas = sum(update_opciones(tests[record["id"]]["question"], opciones, record["pregunta"])
                  for record in applied)
    revision_changed = update_revision_banco(revision, applied, tests)
    estudio_changed = update_estudio_correcciones(estudio, applied, tests)
    revision_x_changed = sum(update_revision_x(revision_x, tests[record["id"]]["question"], record["pregunta"])
                             for record in applied)

    make_backups()
    if applied:
        dump(CORRECCIONES, corrections)
        dump(OPCIONES, opciones)
        dump(REVISION_BANCO, revision)
        dump(ESTUDIO_CORRECCIONES, estudio)
        dump(REVISION_X, revision_x)

    records = [{key: value for key, value in record.items() if key != "pregunta"} for record in applied]
    APLICADAS.write_text(json.dumps({"aplicadas": records}, ensure_ascii=False, indent=1), encoding="utf-8")

    pending = []
    for finding in hallazgos["hallazgos"]:
        if finding["confianza"] != "alta":
            pending.append({**finding, "motivo": "confianza " + finding["confianza"]})
    for item in skipped:
        if "hallazgo" in item:
            pending.append({**item["hallazgo"], "motivo": item["motivo"]})
        else:
            pending.append({"motivo": item["motivo"]})
    for qid, field, reason in rejected:
        pending.append({"id": qid, "campo": field, "motivo": reason})
    PENDIENTES.write_text(json.dumps({"pendientes": pending}, ensure_ascii=False, indent=1), encoding="utf-8")

    print(json.dumps({
        "aplicadas_preguntas": len(applied),
        "aplicadas_campos": sum(len(record["nuevo"]) for record in applied),
        "entradas_nuevas_overlay": len(added),
        "huellas_actualizadas": huellas,
        "revision_banco_actualizadas": len(revision_changed),
        "estudio_correcciones_actualizadas": len(estudio_changed),
        "huellas_revision_x_actualizadas": revision_x_changed,
        "pendientes": len(pending),
    }, ensure_ascii=False))


def actualizar_huellas():
    data = load(APLICADAS)
    tests, _, _ = published_maps()
    revision_x = load(REVISION_X)
    changed = []
    for record in data.get("aplicadas", []):
        item = tests.get(record["id"])
        if not item:
            continue
        old = dict(item["question"])
        for field, before in record["anterior"].items():
            if field == "e":
                old["e"] = before
            else:
                options = list(old["o"])
                options[int(field[1:])] = before
                old["o"] = options
        if update_revision_x(revision_x, old, item["question"]):
            changed.append(record["id"])
    if changed:
        make_backups()
        dump(REVISION_X, revision_x)
    print(json.dumps({"huellas_revision_x_actualizadas": len(changed)}, ensure_ascii=False))
    return 0


def verificar():
    data = load(APLICADAS)
    tests, _, _ = published_maps()
    errors = []
    checked = 0
    for record in data.get("aplicadas", []):
        item = tests.get(record["id"])
        if not item:
            errors.append((record["id"], "no está en el banco publicado"))
            continue
        question = item["question"]
        if question.get("c") != record["clave_antes"]:
            errors.append((record["id"], "ha cambiado la clave"))
        for field, before in record["anterior"].items():
            current = question.get("e") if field == "e" else question["o"][int(field[1:])]
            expected = record["nuevo"][field]
            if current != expected:
                errors.append((record["id"], f"{field}: el overlay no se reflejó"))
            if not normalized_same(before, current):
                errors.append((record["id"], f"{field}: el cambio altera el contenido"))
            checked += 1
    print(json.dumps({"preguntas": len(data.get("aplicadas", [])), "campos": checked,
                      "errores": errors[:20], "total_errores": len(errors)}, ensure_ascii=False, indent=1))
    return 1 if errors else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--aplicar", action="store_true", help="escribe el overlay y los archivos dependientes")
    group.add_argument("--verificar", action="store_true", help="comprueba la instantánea publicada")
    group.add_argument("--huellas", action="store_true", help="reajusta las huellas de explicaciones revisadas")
    args = parser.parse_args()
    if args.aplicar:
        aplicar()
        return 0
    if args.huellas:
        return actualizar_huellas()
    return verificar()


if __name__ == "__main__":
    raise SystemExit(main())
