"""Aplica las correcciones tipográficas revisadas manualmente de `decisiones-pendientes.json`.

Reutiliza el overlay editorial, el cálculo de huellas, las comprobaciones de
forma y las copias de seguridad de `aplicar_correcciones_texto.py`. Solo aplica
las incidencias cuya decisión es ACEPTAR y que el overlay puede alcanzar.

Uso:
    python -B -X utf8 herramientas/aplicar_pendientes_texto.py --aplicar
    python -B -X utf8 herramientas/aplicar_pendientes_texto.py --verificar
"""

import argparse
import json
import unicodedata
from collections import Counter
from pathlib import Path

import aplicar_correcciones_texto as base
from auditar_texto_preguntas import published_items, visible  # noqa: E402
from explicaciones_revision import huella_opciones  # noqa: E402

ROOT = base.ROOT
REPORT = base.REPORT
PENDIENTES = base.PENDIENTES
DECISIONES = REPORT / "decisiones-pendientes.json"
APLICADAS = REPORT / "aplicadas-pendientes.json"
BACKUP = base.BACKUP

CORRECCIONES = base.CORRECCIONES
OPCIONES = base.OPCIONES
REVISION_BANCO = base.REVISION_BANCO
ESTUDIO_CORRECCIONES = base.ESTUDIO_CORRECCIONES
REVISION_X = base.REVISION_X

load = base.load
dump = base.dump
key_valid = base.key_valid
published_maps = base.published_maps


def normalize_quotes(text):
    return (text.replace("\u2018", "'").replace("\u2019", "'")
                .replace("\u00b4", "'").replace("\u0093", '"').replace("\u0094", '"'))


def same_form(before, after):
    """Misma forma salvo tildes, mayúsculas, espacios, guiones, controles o comillas tipográficas."""
    return visible(normalize_quotes(before or "")) == visible(normalize_quotes(after or ""))


def pending_key(item):
    return (item["id"], item["campo"], item["vista"], item["confianza"])


def decision_key(item):
    return (item["id"], item["campo"], item.get("vista"), item.get("confianza"))


def decision_index(decisions):
    return {decision_key(item): item for item in decisions}


def field_value(question, field):
    if field == "e":
        return question.get("e", "")
    if field == "x":
        return question.get("x", "")
    if field.startswith("o"):
        index = int(field[1:])
        options = question.get("o") or []
        return options[index] if index < len(options) else None
    if field.startswith("w"):
        index = int(field[1:])
        reasons = question.get("w") or []
        return reasons[index] if index < len(reasons) else None
    return None


def choose_pending(pending, decisions, tests, cases, duplicates):
    by_decision = decision_index(decisions)
    selected = []
    skipped = []
    seen = set()
    for finding in pending:
        decision = by_decision.get(pending_key(finding))
        if not decision or decision.get("decision") != "ACEPTAR":
            continue
        key = pending_key(finding)
        if key in seen:
            skipped.append({"id": finding["id"], "campo": finding["campo"], "motivo": "decisión duplicada"})
            continue
        seen.add(key)
        qid = finding["id"]
        if finding["vista"] != "test":
            skipped.append({"id": qid, "campo": finding["campo"], "motivo": "vista de supuesto"})
            continue
        if qid in cases or qid in duplicates:
            skipped.append({"id": qid, "campo": finding["campo"], "motivo": "compartida con supuestos o duplicada"})
            continue
        item = tests.get(qid)
        if not item:
            skipped.append({"id": qid, "campo": finding["campo"], "motivo": "no está en los bloques de test"})
            continue
        question = item["question"]
        if not key_valid(question.get("c")):
            skipped.append({"id": qid, "campo": finding["campo"], "motivo": "la pregunta no tiene clave válida"})
            continue
        if question.get("collectionAuthor"):
            skipped.append({"id": qid, "campo": finding["campo"],
                            "motivo": "texto reconstruido desde una colección"})
            continue
        field = finding["campo"]
        if field not in ("e", "x") and not field.startswith(("o", "w")):
            skipped.append({"id": qid, "campo": field, "motivo": "campo sin aplicación tipográfica"})
            continue
        current = field_value(question, field)
        if current not in (finding["texto_antes"], finding["propuesta"]):
            skipped.append({"id": qid, "campo": field, "motivo": "el texto publicado ya no coincide"})
            continue
        if not same_form(finding["texto_antes"], finding["propuesta"]):
            skipped.append({"id": qid, "campo": field, "motivo": "el cambio altera algo más que forma"})
            continue
        selected.append(finding)
    return selected, skipped


def build_changes(tests, findings):
    by_id = {}
    for finding in findings:
        by_id.setdefault(finding["id"], []).append(finding)
    applied = []
    rejected = []
    for qid, fields in by_id.items():
        question = tests[qid]["question"]
        new = dict(question)
        anterior = {}
        nuevo = {}
        used_types = set()
        for finding in fields:
            field = finding["campo"]
            current = field_value(question, field)
            if current not in (finding["texto_antes"], finding["propuesta"]) \
                    or not same_form(finding["texto_antes"], finding["propuesta"]):
                rejected.append((qid, field, "normalización del campo"))
                continue
            if current == finding["propuesta"]:
                anterior[field] = finding["texto_antes"]
                nuevo[field] = finding["propuesta"]
                used_types.update(finding.get("tipos") or [])
                continue
            if field == "e":
                new["e"] = finding["propuesta"]
            elif field == "x":
                new["x"] = finding["propuesta"]
            elif field.startswith("o"):
                index = int(field[1:])
                options = list(new.get("o") or question["o"])
                options[index] = finding["propuesta"]
                new["o"] = options
            elif field.startswith("w"):
                index = int(field[1:])
                reasons = list(new.get("w") or question.get("w") or [])
                reasons[index] = finding["propuesta"]
                new["w"] = reasons
            anterior[field] = current
            nuevo[field] = finding["propuesta"]
            used_types.update(finding.get("tipos") or [])
        if not nuevo:
            continue
        applied.append({
            "id": qid,
            "clave_antes": question.get("c"),
            "anterior": anterior,
            "nuevo": nuevo,
            "tipos": sorted(used_types),
            "pregunta": new,
        })
    return applied, rejected


def _overlay_item(corrections, qid, question):
    entries = corrections.setdefault("entries", [])
    for entry in entries:
        if entry.get("id") == qid:
            return entry
    entry = {"id": qid, "c": question.get("c")}
    entries.append(entry)
    return entry


def update_overlay_pendientes(corrections, applied, tests):
    eo_records = [record for record in applied
                  if any(field == "e" or field.startswith("o") for field in record["nuevo"])]
    base.update_overlay(corrections, eo_records, tests)
    for record in applied:
        qid = record["id"]
        question = tests[qid]["question"]
        if "x" in record["nuevo"]:
            entry = _overlay_item(corrections, qid, question)
            entry["x"] = record["nuevo"]["x"]
            entry.setdefault("source", "herramientas/aplicar_pendientes_texto.py")
            entry.setdefault("note", "Limpieza tipográfica de texto extraído de PDF u OCR; no altera la clave.")
    return len([r for r in applied if "x" in r["nuevo"]])


def update_opciones_w(opciones, applied, tests):
    changed = []
    for record in applied:
        qid = record["id"]
        entry = opciones.get(qid)
        if not entry:
            continue
        reasons = entry.get("w")
        if not isinstance(reasons, list):
            continue
        updated = False
        for field, value in record["nuevo"].items():
            if not field.startswith("w"):
                continue
            index = int(field[1:])
            if index >= len(reasons) or reasons[index] != record["anterior"][field]:
                continue
            reasons[index] = value
            updated = True
        if updated:
            changed.append(qid)
    return changed


def update_revision_banco_x(revision, applied, tests):
    entries = {entry.get("id"): entry for entry in revision.get("entries", [])}
    changed = []
    for record in applied:
        if "x" not in record["nuevo"]:
            continue
        entry = entries.get(record["id"])
        if entry and entry.get("x") == record["anterior"]["x"]:
            entry["x"] = record["nuevo"]["x"]
            changed.append(record["id"])
    return changed


def update_estudio_x(estudio, applied, tests):
    changed = []
    for record in applied:
        if "x" not in record["nuevo"]:
            continue
        entry = estudio.get(record["id"])
        if isinstance(entry, dict) and entry.get("x") == record["anterior"]["x"]:
            entry["x"] = record["nuevo"]["x"]
            changed.append(record["id"])
    return changed


def update_revision_x_text(revision_x, applied, tests):
    changed = []
    for record in applied:
        if "x" not in record["nuevo"]:
            continue
        entry = revision_x.get(record["id"])
        if isinstance(entry, dict) and entry.get("x") == record["anterior"]["x"]:
            entry["x"] = record["nuevo"]["x"]
            changed.append(record["id"])
    return changed


def make_backups_pendientes():
    BACKUP.mkdir(parents=True, exist_ok=True)
    for path in (CORRECCIONES, OPCIONES, REVISION_BANCO, ESTUDIO_CORRECCIONES, REVISION_X):
        target = BACKUP / f"{path.name}.antes-pendientes.json"
        if not target.exists() and path.exists():
            import shutil
            shutil.copy2(path, target)


def aplicar():
    pending = load(PENDIENTES)["pendientes"]
    decisions = load(DECISIONES)
    tests, cases, duplicates = published_maps()
    selected, skipped = choose_pending(pending, decisions, tests, cases, duplicates)
    applied, rejected = build_changes(tests, selected)

    corrections = load(CORRECCIONES)
    opciones = load(OPCIONES)
    revision = load(REVISION_BANCO)
    estudio = load(ESTUDIO_CORRECCIONES)
    revision_x = load(REVISION_X)

    applied = base.filter_revision_banco(revision, applied, tests, skipped)
    x_entries = update_overlay_pendientes(corrections, applied, tests)
    huellas = sum(base.update_opciones(tests[record["id"]]["question"], opciones, record["pregunta"])
                  for record in applied if any(f in record["nuevo"] for f in record["nuevo"]
                                               if f == "e" or f.startswith("o")))
    w_changed = update_opciones_w(opciones, applied, tests)
    revision_changed = base.update_revision_banco(revision, applied, tests)
    revision_x_changed = sum(base.update_revision_x(revision_x, tests[record["id"]]["question"], record["pregunta"])
                             for record in applied if any(f == "e" or f.startswith("o") for f in record["nuevo"]))
    revision_banco_x = update_revision_banco_x(revision, applied, tests)
    estudio_changed = base.update_estudio_correcciones(estudio, applied, tests)
    estudio_x = update_estudio_x(estudio, applied, tests)
    revision_x_text = update_revision_x_text(revision_x, applied, tests)

    make_backups_pendientes()
    if applied:
        dump(CORRECCIONES, corrections)
        dump(OPCIONES, opciones)
        dump(REVISION_BANCO, revision)
        dump(ESTUDIO_CORRECCIONES, estudio)
        dump(REVISION_X, revision_x)

    records = [{key: value for key, value in record.items() if key != "pregunta"} for record in applied]
    APLICADAS.write_text(json.dumps({"aplicadas": records}, ensure_ascii=False, indent=1), encoding="utf-8")

    print(json.dumps({
        "aplicadas_preguntas": len(applied),
        "aplicadas_campos": sum(len(record["nuevo"]) for record in applied),
        "por_campo": dict(Counter(field[0] for record in applied for field in record["nuevo"])),
        "overlay_x": x_entries,
        "huellas_actualizadas": huellas,
        "opciones_w_actualizadas": len(w_changed),
        "revision_banco_actualizadas": len(revision_changed),
        "revision_banco_x": len(revision_banco_x),
        "estudio_correcciones_actualizadas": len(estudio_changed),
        "estudio_x": len(estudio_x),
        "huellas_revision_x_actualizadas": revision_x_changed,
        "revision_x_texto": len(revision_x_text),
        "omitidas": len(skipped),
        "rechazadas_construccion": len(rejected),
    }, ensure_ascii=False))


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
            current = field_value(question, field)
            expected = record["nuevo"][field]
            if current != expected:
                errors.append((record["id"], f"{field}: el overlay no se reflejó"))
            if not same_form(before, current):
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
    args = parser.parse_args()
    if args.aplicar:
        aplicar()
        return 0
    return verificar()


if __name__ == "__main__":
    raise SystemExit(main())
