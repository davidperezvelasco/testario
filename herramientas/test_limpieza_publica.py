"""La pasada publica retira etiquetas y fugas sin tocar clave ni opciones.

Casos reales tomados del build publico (antes de esta pasada) y del
informe de auditoria. Cada transformacion lleva su caso que NO debe
cambiar, para que una regex demasiado amplia rompa el test.
"""

import copy

from limpieza_publica import (limpiar_banco_publico, limpiar_distractor,
                              limpiar_enunciado, limpiar_explicacion,
                              limpiar_pregunta, quitar_etiquetas,
                              quitar_fugas_visibles)


def test_etiqueta_regla_al_final():
    texto = ("Expediente igual a pliego administrativo. "
             "Regla: expediente igual a pliego administrativo, pliego técnico y memoria que lo justifica.")
    assert quitar_etiquetas(texto) == (
        "Expediente igual a pliego administrativo. "
        "Expediente igual a pliego administrativo, pliego técnico y memoria que lo justifica.")


def test_etiquetas_varias():
    assert quitar_etiquetas("Atajo: sin herederos llamados por Derecho, decide la representación.") == \
        "Sin herederos llamados por Derecho, decide la representación."
    assert quitar_etiquetas("Clave de examen: tres familias cerradas en el art. 13.2.") == \
        "Tres familias cerradas en el art. 13.2."
    assert quitar_etiquetas("Ojo a la trampa: sí existe vocal en representación.") == \
        "Sí existe vocal en representación."
    assert quitar_etiquetas("Truco de examen: la obligación recae sobre sujetos cualificados.") == \
        "La obligación recae sobre sujetos cualificados."
    assert quitar_etiquetas("Atajo LSSI: muy graves, de 150.001 a 600.000 euros.") == \
        "Muy graves, de 150.001 a 600.000 euros."
    assert quitar_etiquetas("Atajo 2014: 20 millones, 5 años, 2 millones y 50.000.") == \
        "20 millones, 5 años, 2 millones y 50.000."
    assert quitar_etiquetas("Ojo al orden: «1:N entre X e Y» significa un X con muchos Y.") == \
        "«1:N entre X e Y» significa un X con muchos Y."
    assert quitar_etiquetas("La distinción: un Gabinete puede informar, pero no resolverlo.") == \
        "Un Gabinete puede informar, pero no resolverlo."


def test_etiqueta_con_definiciones_igual():
    texto = "Regla: IaaS = te dan la máquina; PaaS = te dan la plataforma; SaaS = te dan la aplicación lista."
    assert quitar_etiquetas(texto) == \
        "IaaS: te dan la máquina; PaaS: te dan la plataforma; SaaS: te dan la aplicación lista."


def test_etiqueta_no_toca_mitad_de_frase():
    # «una regla de cantidad:» no es etiqueta: va en mitad de la oración.
    texto = "Es una regla de cantidad: no basta con que los datos sirvan."
    assert quitar_etiquetas(texto) == texto
    # «La trampa es léxica:» tampoco: la etiqueta no lleva «:» inmediata.
    texto = "La trampa es léxica: «ideal» suena a cúspide deseable."
    assert quitar_etiquetas(texto) == texto
    # «Recuerda el flujo:» es una oración, no una colectilla.
    texto = "Recuerda el flujo: precompilar, compilar, interpretar."
    assert quitar_etiquetas(texto) == texto


def test_apertura_la_correcta_punto():
    texto = ("La correcta es la A. Según la Ley de Contratos vigente en 2004, "
             "el contrato de obras es el de construcción.")
    assert limpiar_explicacion(texto) == texto.removeprefix("La correcta es la A. ")


def test_apertura_porque_capitaliza():
    texto = ("La correcta es la C, porque no es un contrato de servicios: "
             "el mantenimiento de equipos cuando se contrata es otra cosa distinta y ajena al tipo.")
    limpio = limpiar_explicacion(texto)
    assert limpio.startswith("No es un contrato de servicios:")
    assert "correcta es" not in limpio


def test_apertura_porque_sin_la():
    texto = ("La correcta es la C porque no es un contrato de servicios: "
             "el mantenimiento de equipos entra en otra categoría distinta de la prevista.")
    limpio = limpiar_explicacion(texto)
    assert limpio.startswith("No es un contrato de servicios:")
    assert "correcta es" not in limpio


def test_apertura_respuesta_bold():
    texto = ("**La respuesta correcta es «pasarela (gateway)».** "
             "Para conectar una red coaxial con una red Ethernet se usa ese dispositivo intermedio.")
    limpio = limpiar_explicacion(texto)
    assert limpio.startswith("Para conectar una red coaxial")
    assert "**La respuesta" not in limpio


def test_apertura_respuesta_letra():
    texto = ("La respuesta correcta es b) pasarela (gateway). "
             "Para conectar una red coaxial (CCTV) con una red Ethernet (IP), ese dispositivo intermedio traduce.")
    limpio = limpiar_explicacion(texto)
    assert limpio.startswith("Para conectar una red coaxial")


def test_apertura_dos_puntos_minuscula_capitaliza():
    # Cláusula completa en minúscula tras «:»: se capitaliza si el resto es largo.
    texto = ("La correcta es la C: el teletexto televisivo no está regulado por la Ley 34/2002, "
             "de Servicios de la Sociedad de la Información.")
    limpio = limpiar_explicacion(texto)
    assert limpio.startswith("El teletexto televisivo no está regulado")


def test_apertura_dos_puntos_resto_corto_no_se_toca():
    # Resto corto tras «:»: no hay prosa autónoma detrás, se conserva.
    texto = "La correcta es la A: por concurso."
    assert limpiar_explicacion(texto) == texto


def test_apertura_coma_nombre_opcion():
    texto = "La correcta es la A, Nagios. Nagios es una herramienta de monitorización de sistemas y redes."
    assert limpiar_explicacion(texto).startswith("Nagios. Nagios es")


def test_negrita_oracion_completa():
    texto = ("**El delegado de protección de datos actúa como interlocutor.** "
             "Puede recibir una reclamación sobre el tratamiento y trasladar las actuaciones.")
    limpio = limpiar_explicacion(texto)
    assert limpio.startswith("El delegado de protección de datos actúa como interlocutor. Puede")


def test_negrita_corta_se_conserva():
    # Negrita breve de término: no es oración completa de flashcard.
    texto = "Aplica el principio de **exactitud**. Los datos deben ser exactos y estar actualizados."
    assert limpiar_explicacion(texto) == texto


def test_enlace_markdown_queda_texto():
    texto = "según el [RFC 4918](https://www.rfc-editor.org/rfc/rfc4918.html) para WebDAV."
    assert limpiar_explicacion(texto) == "según el RFC 4918 para WebDAV."


def test_imagen_markdown_no_se_toca():
    texto = "Consulta la figura ![diagrama](figuras/x.png) del tema."
    assert limpiar_enunciado(texto) == texto


def test_guion_enunciado():
    assert limpiar_enunciado("- La Constitución garantiza el principio de irretroactividad:") == \
        "La Constitución garantiza el principio de irretroactividad:"
    assert limpiar_enunciado("- en un sistema operativo el núcleo se denomina:") == \
        "en un sistema operativo el núcleo se denomina:"
    assert limpiar_enunciado("- Según el artículo 149 de la Constitución Española, el Estado tiene") == \
        "Según el artículo 149 de la Constitución Española, el Estado tiene"


def test_guion_no_inicial_se_conserva():
    texto = "Elige la correcta - la que tenga menor plazo - y entrega."
    assert limpiar_enunciado(texto) == texto


def test_fugas_propuesta_ia_y_titulo():
    assert quitar_fugas_visibles(
        "Auxiliar Técnico Informático · Diputación de Huesca · 2026 (propuesta IA)") == \
        "Auxiliar Técnico Informático · Diputación de Huesca · 2026"


def test_fugas_lote_foto_fase_drive():
    assert quitar_fugas_visibles("Temario TAI fotografiado (lote bloque1y2)") == "Temario TAI"
    assert quitar_fugas_visibles("Cuestionarios · tema 1 · foto 0010 · solución 0046") == \
        "Cuestionarios · tema 1"
    assert quitar_fugas_visibles("Drive · B1-T01 · Práctica (fase 1)") == "B1-T01 · Práctica"


def test_fugas_mojibake_y_agentes():
    assert quitar_fugas_visibles("Respuesta inv?lida.") == "Respuesta inválida."
    assert quitar_fugas_visibles("recorrido inv?lido.") == "recorrido inválido."
    assert quitar_fugas_visibles("criterio (consenso ember 3) aplicado") == "criterio aplicado"
    assert quitar_fugas_visibles("U8 (deepseek 1) revisado") == "revisado"


def test_fugas_no_tocan_tema_ia_ni_spark_ni_pc():
    # «IA» como tema oficial, «Spark» como tecnología y «PC» como tema TIC
    # son contenido legítimo: no se tocan.
    texto = "El Reglamento europeo de IA regula los créditos de IA y el procesamiento con Spark en el PC del agente."
    assert quitar_fugas_visibles(texto) == texto
    # «arrastra…» contiene «astra» pero no es una firma de agente.
    texto = "sin arrastrar al resto y justo lo contrario de acoplarlos fuertemente."
    assert quitar_fugas_visibles(texto) == texto


def test_letras_cita_que_es_la_opcion():
    opciones = ["Comerciales", "Culturales", "Periodísticos", "Policiales"]
    texto = "«Culturales» (B) no figuraba en el precepto citado en el enunciado de la pregunta."
    assert limpiar_explicacion(texto, opciones, 1).startswith("«Culturales» no figuraba")


def test_letras_opcion_correcta_generica():
    opciones = ["Afirmación uno", "Afirmación dos", "Afirmación tres", "Afirmación cuatro"]
    texto = "La plantilla conserva la opción C, pero las cuatro conductas citadas eran funciones del artículo."
    limpio = limpiar_explicacion(texto, opciones, 2)
    assert limpio.startswith("La plantilla conserva la respuesta correcta, pero")


def test_letras_sin_sustitucion_segura_quedan():
    # Sin opciones/clave no se sustituye ninguna letra.
    texto = "UltraEdit (B) es un editor de textos y Apache (D) es un servidor web."
    assert limpiar_explicacion(texto) == texto
    # «la letra A» hexadecimal es contenido: no se toca ni con opciones.
    opciones = ["9", "10", "11", "12"]
    texto = "la letra A hexadecimal representa diez y no nueve, así que esa parte falla."
    assert limpiar_distractor(texto, opciones, 0) == texto


def test_pregunta_nunca_cambia_clave_ni_opciones():
    pregunta = {
        "id": "gsi-2026-2004li-039", "e": "- ¿Cuál es correcta?",
        "o": ["Opción uno", "Opción dos", "Opción tres", "Opción cuatro"],
        "c": 0, "proof": "oficial", "keyState": "definitiva",
        "x": "La correcta es la A. Regla: el expediente iguala al pliego administrativo.",
        "w": ["", "Atajo: no aplica porque describe otra figura.", "Es otra cosa.", "Tampoco."],
        "f": "Examen (propuesta IA)",
    }
    copia = copy.deepcopy(pregunta)
    limpia = limpiar_pregunta(pregunta)
    assert pregunta == copia, "la entrada no debe mutar"
    for campo in ("id", "o", "c", "proof", "keyState"):
        assert limpia[campo] == copia[campo], campo
    assert limpia["e"] == "¿Cuál es correcta?"
    assert limpia["x"].startswith("El expediente iguala")
    assert limpia["w"][0] == ""
    assert len(limpia["w"]) == 4 and limpia["w"][1].startswith("No aplica")
    assert "propuesta IA" not in limpia["f"]


def test_banco_publico_limpia_en_sitio():
    filas = [{"id": "p-1", "e": "- Enunciado.", "o": ["a", "b", "c", "d"], "c": 1,
              "x": "Ejemplo: un plazo de diez días hábiles no incluye sábados."}]
    casos = [{"id": "caso-1", "title": "Drive · Supuesto (fase 1)", "context": "- Contexto del supuesto.",
              "questions": [dict(filas[0], id="p-2")]}]
    limpiar_banco_publico([filas], casos)
    assert filas[0]["e"] == "Enunciado."
    assert filas[0]["x"].startswith("Un plazo de diez días")
    assert casos[0]["title"] == "Supuesto"
    assert casos[0]["context"] == "Contexto del supuesto."
    assert casos[0]["questions"][0]["x"].startswith("Un plazo de diez días")
