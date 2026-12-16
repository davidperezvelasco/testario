# -*- coding: utf-8 -*-
"""Pruebas de los moldes y utilidades de las colas editoriales (tanda letras)."""

from reescribir_letras_opciones import balanceado, reescribir_texto, residual


def test_molde_letras_nombra_por_contenido_y_no_toca_c_o():
    opciones = ["Uno.", "Dos opciones.", "Tres.", "Cuatro."]
    clave = 3
    assert reescribir_texto("La opción b) es correcta.", opciones, clave) == "La opción «Dos opciones» es correcta."
    assert reescribir_texto("«Tres» (C) no es la respuesta.", opciones, clave) == "«Tres» no es la respuesta."
    # Si la opción ya está nombrada justo antes, se retira el paréntesis.
    assert reescribir_texto("Tiene tres años (opción c).", opciones, clave) == "Tiene tres años."
    assert reescribir_texto("Dato (opción d).", opciones, clave) == "Dato (opción «Cuatro»)."
    assert reescribir_texto("La opción a) agrega un dato.", opciones, clave) == "La opción «Uno» agrega un dato."
    assert opciones == ["Uno.", "Dos opciones.", "Tres.", "Cuatro."]
    assert clave == 3


def test_molde_es_idempotente_y_residual_detecta_pendientes():
    opciones = ["A.", "B.", "C.", "D."]
    salida = reescribir_texto("La opción a) es falsa; la opción b también.", opciones, 0)
    assert residual(salida) is None
    assert reescribir_texto(salida, opciones, 0) == salida
    assert residual("Queda la opción c) y también (B).") is not None
    assert residual("La b dice otra cosa.") is not None
    assert residual("La opción «texto con (A) dentro» no cuenta.") is None
    assert balanceado(salida)
    assert not balanceado("(sin cerrar")
