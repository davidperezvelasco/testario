#!/usr/bin/env python3
"""Ampliación del banco de evaluación RAG (``rag_eval``) con consultas nuevas.

No modifica ``rag_eval.py``: importa el módulo, añade las consultas de ``EXTRA`` al
final de ``rag_eval.CONSULTAS`` (misma lista, in situ) y delega en ``rag_eval.main``.

Uso::

    python -B -X utf8 herramientas/rag_eval_extra.py listar
    python -B -X utf8 herramientas/rag_eval_extra.py eval --json
    python -B -X utf8 herramientas/rag_eval_extra.py eval --out ruta.json

Expectativas: hechos del temario oficial (biblioteca/programas/*-2026.json) o de la
norma citada en la nota. Nunca se ajustan a lo que devuelve el índice.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import rag_eval  # noqa: E402
from rag_eval import _q  # noqa: E402

EXTRA: list[dict] = [
    # ---- TAI (16) ----------------------------------------------------------
    _q("tai-024", "TAI", "TAI", "b1-t02", "natural", "¿Qué órgano supervisa la actuación de la Administración y recibe quejas de los ciudadanos?",
       ["defensor del pueblo"], nota="Epígrafe b1-t02; CE art. 54"),
    _q("tai-025", "TAI", "TAI", "b1-t03", "natural", "¿Cómo se elige al presidente del Gobierno tras unas elecciones generales?",
       ["investidura"], nota="Epígrafe b1-t03; CE arts. 99 y 101"),
    _q("tai-026", "TAI", "TAI", "b1-t01", "parafrasis", "situación en la que el Gobierno limita derechos ante una emergencia grave, con autorización posterior del Congreso",
       ["excepcion", "congreso"], nota="Epígrafe b1-t01; CE art. 116"),
    _q("tai-027", "TAI", "TAI", "b1-t04", "natural", "¿En qué consiste la promoción interna de los empleados públicos?",
       ["promocion interna"], nota="Epígrafe b1-t04; TREBEP arts. 16 y 22"),
    _q("tai-028", "TAI", "TAI", "b1-t05", "natural", "¿Qué ley orgánica establece medidas de protección integral contra la violencia de género?",
       ["1/2004"], nota="Epígrafe b1-t05; LO 1/2004"),
    _q("tai-029", "TAI", "TAI", "b1-t06", "parafrasis", "documento de identidad con chip que sirve para autenticarse y firmar en línea",
       ["dni electronico"], nota="Epígrafe b1-t06; Real Decreto 1553/2005 (DNI electrónico)"),
    _q("tai-030", "TAI", "TAI", "b1-t07", "natural", "¿En cuánto tiempo debe notificarse a la autoridad de control una brecha de datos personales?",
       ["72 horas"], nota="Epígrafe b1-t07; RGPD art. 33"),
    _q("tai-031", "TAI", "TAI", "b1-t08", "natural", "¿Qué obliga a relacionarse electrónicamente con la Administración según el procedimiento administrativo común?",
       ["39/2015"], nota="Epígrafe b1-t08; Ley 39/2015 art. 14"),
    _q("tai-032", "TAI", "TAI", "b1-t09", "parafrasis", "sistema común con el que un ciudadano se identifica ante distintas administraciones mediante usuario y contraseña",
       ["cl@ve"], nota="Epígrafe b1-t09 (identificación y autenticación); sistema Cl@ve"),
    _q("tai-033", "TAI", "TAI", "b2-t04", "natural", "¿Qué es el núcleo de un sistema operativo?",
       ["nucleo|kernel"], nota="Epígrafe b2-t04 (características y elementos de los SO)"),
    _q("tai-034", "TAI", "TAI", "b2-t05", "natural", "¿Qué diferencia hay entre una base de datos NoSQL y una relacional?",
       ["nosql", "relacional"], nota="Epígrafe b2-t05 (gestores relacionales, orientados a objetos y NoSQL)"),
    _q("tai-036", "TAI", "TAI", "b2-t06", "natural", "¿Qué es el aprendizaje automático dentro de la inteligencia artificial?",
       ["aprendizaje automatico|machine learning"], nota="Epígrafe b2-t06 (fundamentos de IA)"),
    _q("tai-037", "TAI", "TAI", "b3-t02", "natural", "¿Qué es la recursividad en programación?",
       ["recursiv"], nota="Epígrafe b3-t02 (bucles y recursividad)"),
    _q("tai-038", "TAI", "TAI", "b3-t01", "parafrasis", "proceso para eliminar redundancias y dependencias indeseables en las tablas de una base de datos",
       ["normaliz"], nota="Epígrafe b3-t01 (normalización)"),
    _q("tai-046", "TAI", "TAI", "b4-t05", "natural", "¿Qué diferencia hay entre el cifrado simétrico y el asimétrico?",
       ["simetric", "asimetric"], nota="Epígrafe b4-t05 (técnicas criptográficas)"),
    _q("tai-048", "TAI", "TAI", "b4-t02", "natural", "¿Qué es una copia de seguridad incremental?",
       ["incremental"], nota="Epígrafe b4-t02 (políticas de backup)"),
    # ---- GSI (16) ----------------------------------------------------------
    _q("gsi-021", "GSI", "GSI", "g1-t02", "natural", "¿Cuántos diputados tiene el Congreso de los Diputados?",
       ["350 diputados"], nota="Epígrafe g1-t02; CE art. 68.1"),
    _q("gsi-022", "GSI", "GSI", "g1-t03", "parafrasis", "procedimiento para destituir al Gobierno mediante una votación de la Cámara a iniciativa de la oposición",
       ["censura"], nota="Epígrafe g1-t03; CE art. 113"),
    _q("gsi-023", "GSI", "GSI", "g1-t04", "natural", "¿Qué plazo tiene un órgano para resolver una solicitud de acceso a la información pública?",
       ["un mes"], nota="Epígrafe g1-t04; Ley 19/2013 art. 20"),
    _q("gsi-024", "GSI", "GSI", "g1-t05", "natural", "¿Qué ley orgánica regula la igualdad efectiva de mujeres y hombres?",
       ["3/2007"], nota="Epígrafe g1-t05; LO 3/2007"),
    _q("gsi-025", "GSI", "GSI", "g1-t06", "parafrasis", "normativa europea sobre identificación electrónica y servicios de confianza para las transacciones",
       ["eidas"], nota="Epígrafe g1-t06; Reglamento (UE) 910/2014 (eIDAS)"),
    _q("gsi-026", "GSI", "GSI", "g1-t07", "natural", "¿Qué derechos reconoce el RGPD a la persona interesada para corregir o borrar sus datos?",
       ["rectificacion", "supresion"], nota="Epígrafe g1-t07; RGPD arts. 16 y 17"),
    _q("gsi-027", "GSI", "GSI", "g1-t08", "natural", "¿Qué es el silencio administrativo?",
       ["silencio administrativo"], nota="Epígrafe g1-t08; Ley 39/2015 art. 24"),
    _q("gsi-028", "GSI", "GSI", "g2-t05", "natural", "¿Qué lenguaje se usa para consultar y manipular bases de datos relacionales?",
       ["sql"], nota="Epígrafe g2-t05 (lenguaje SQL)"),
    _q("gsi-029", "GSI", "GSI", "g2-t10", "parafrasis", "proceso para identificar activos y amenazas, estimar su impacto y decidir qué salvaguardas aplicar",
       ["riesgo"], nota="Epígrafe g2-t10; MAGERIT v3 (PAe)"),
    _q("gsi-030", "GSI", "GSI", "g2-t12", "natural", "¿Qué es un sistema de respuesta de voz interactiva?",
       ["ivr"], nota="Epígrafe g2-t12 (IVR y Voice XML)"),
    _q("gsi-031", "GSI", "GSI", "g2-t13", "natural", "¿Qué es la informática forense?",
       ["forense"], nota="Epígrafe g2-t13"),
    _q("gsi-032", "GSI", "GSI", "g2-t14", "natural", "¿Qué diferencia hay entre software libre y software propietario?",
       ["libre", "propietario"], nota="Epígrafe g2-t14 (tipos de licencias)"),
    _q("gsi-034", "GSI", "GSI", "g3-t06", "natural", "¿Qué es DevOps?",
       ["devops|dev-ops"], nota="Epígrafe g3-t06 (despliegue, integración continua y Dev-Ops)"),
    _q("gsi-035", "GSI", "GSI", "g3-t07", "natural", "¿Qué son las pruebas de regresión?",
       ["regresion"], nota="Epígrafe g3-t07 (pruebas de software)"),
    _q("gsi-036", "GSI", "GSI", "g4-t05", "parafrasis", "tecnología que presenta varios discos físicos como una única unidad lógica con redundancia",
       ["raid"], nota="Epígrafe g4-t05 (almacenamiento y virtualización)"),
    _q("gsi-037", "GSI", "GSI", "g4-t09", "natural", "¿Qué es SNMP y para qué se usa en la administración de redes?",
       ["snmp", "gestion"], nota="Epígrafe g4-t09 (gestión SNMP)"),
    # ---- Castilla y León (12) ---------------------------------------------
    _q("cyl-006", "CyL", "TAI/GSI", "cyl-c01", "natural", "¿Qué forma política define la Constitución Española para el Estado?",
       ["monarquia parlamentaria"], nota="Epígrafe cyl-c01; CE art. 1.3"),
    _q("cyl-007", "CyL", "TAI/GSI", "cyl-c02", "natural", "¿Qué instituciones legislativas de Castilla y León prevé su Estatuto de Autonomía?",
       ["cortes de castilla y leon"], nota="Epígrafe cyl-c02; Ley Orgánica 14/2007 (Estatuto)"),
    _q("cyl-008", "CyL", "TAI/GSI", "cyl-c03", "parafrasis", "entidades con personalidad propia que dependen de la Comunidad para gestionar servicios concretos",
       ["administracion institucional"], nota="Epígrafe cyl-c03"),
    _q("cyl-009", "CyL", "TAI/GSI", "cyl-c04", "natural", "¿Qué tipos de empleados públicos reconoce el Estatuto Básico del Empleado Público?",
       ["funcionarios de carrera"], nota="Epígrafe cyl-c04; TREBEP art. 8"),
    _q("cyl-010", "CyL", "TAI/GSI", "cyl-c06", "parafrasis", "obligaciones del empleador para evitar accidentes y enfermedades en el lugar de trabajo",
       ["riesgos laborales|seguridad y salud"], nota="Epígrafe cyl-c06; Ley 31/1995 de prevención de riesgos laborales"),
    _q("cyl-011", "CyL", "TAI/GSI", "cyl-e02", "natural", "¿Qué diferencia hay entre un incidente y un problema en ITIL?",
       ["incidente", "problema"], nota="Epígrafe cyl-e02 (gestión de incidencias; ITIL v4)"),
    _q("cyl-012", "CyL", "TAI/GSI", "cyl-e07", "natural", "¿Qué diferencia hay entre una arquitectura NAS y una SAN?",
       ["nas", "area de almacenamiento|san"], nota="Epígrafe cyl-e07 (NAS y SAN)"),
    _q("cyl-013", "CyL", "TAI/GSI", "cyl-e12", "natural", "¿Qué es el punto de restauración en Windows?",
       ["restauracion"], nota="Epígrafe cyl-e12 (recuperación de Windows)"),
    _q("cyl-014", "CyL", "TAI/GSI", "cyl-e14", "parafrasis", "herramienta de Windows Server que recoge los sucesos del sistema para revisarlos",
       ["visor de eventos"], nota="Epígrafe cyl-e14 (supervisión del visor de eventos)"),
    _q("cyl-015", "CyL", "TAI/GSI", "cyl-e15", "natural", "¿Qué protocolos se usan para descargar o sincronizar el correo desde un cliente?",
       ["pop3|imap"], nota="Epígrafe cyl-e15 (clientes de correo)"),
    _q("cyl-016", "CyL", "TAI/GSI", "cyl-e22", "parafrasis", "programa dañino que se disfraza de software legítimo para infectar el equipo",
       ["malware|troyano|virus"], nota="Epígrafe cyl-e22 (amenazas y antimalware)"),
    _q("cyl-017", "CyL", "TAI/GSI", "cyl-e25", "natural", "¿Qué norma europea de cableado estructurado se cita en el temario de redes?",
       ["en 50173"], nota="Epígrafe cyl-e25 (CENELEC, EN 50173)"),
]

rag_eval.CONSULTAS.extend(EXTRA)


if __name__ == "__main__":
    raise SystemExit(rag_eval.main(sys.argv[1:]))
