# Base de conocimiento y RAG de TAI y GSI para Testario

Documento canónico de arquitectura, ingesta, recuperación documental y mejora editorial de Testario (`E:\Proyectos\Opofuente`). Define cómo consolidar el fondo local, Telegram, repositorios abiertos e Internet oficial para mejorar apuntes, tests y supuestos —y generar práctica nueva al estilo de **TAI (C1)** y **GSI (A2)**— sin perder rigor, trazabilidad ni control de licencias.

> **Convención de estado:** en este documento se distingue de forma explícita lo **[Implementado]** (operativo en el repositorio y verificado a 28 de diciembre de 2026) de lo **[Propuesto]** (evolución planificada).

---

## 1. Propósito y principios no negociables

El objetivo es construir la base documental más completa y fiable posible para estudiar **TAI (AGE, C1)**, **GSI (AGE, A2)** y materias transferibles de **Soporte Informático de Castilla y León**, sirviendo de soporte verificable a Testario.

1. **Evidencia primaria por encima de todo.** Ninguna clave de test, fecha, artículo, puerto o criterio normativo se fija solo por un chat, un resumen de terceros o la memoria de un modelo. Manda la fuente primaria (BOE, EUR-Lex, sede del INAP, CCN-CERT, PAe, RFC/IETF, W3C, documentación oficial del fabricante).
2. **Separación estricta de capas.** Pregunta (`e`, `o`), clave (`c`, `keyState`, `proof`), explicación (`x`) y evidencia documental (`sources`, `official_url`, `sha`, `page`) viven separadas. Si una clave carece de evidencia suficiente, queda en cuarentena (`datos/fondo/cotejo-hold.json` o `evidence.hold_reason`) o en borrador, nunca en el banco puntuable.
3. **Originales de solo lectura.** El fondo bruto (`E:\OpoFuente-datos`, `entrada/`, `borrar/`, `datos/fondo/originales-locales/`, fotos en `E:\Armadanzas\escaneo-libros\data\books`) nunca se sobreescribe ni se borra desde el pipeline RAG.
4. **Licencias y frontera privado/público.** Los índices RAG (`opofuente-rag.sqlite3` y `telegram-rag.sqlite3`) son **privados** (uso local) y pueden indexar todo el fondo de estudio de David. En cambio, todo lo que entre al build público web o Android pasa obligatoriamente por `herramientas/politica_publica.json` (fallo duro ante familias desconocidas) y registra atribuciones en `creditos.json`. *(Nota operativa: desde el 16-12-2026 David habilitó en `politica_publica.json` las familias existentes del banco sin ánimo de lucro, dejando fuera `pdf-coleccion-telegram` y `material-anexos-terceros`; toda fuente nueva exige declarar familia y licencia antes de publicarse.)*
5. **Privacidad y aislamiento de secretos.** El repositorio Git contiene solo código y documentación de ingeniería. `datos/`, `entrada/`, `borrar/`, `informes/`, `publicacion/`, `app/estudio-datos/`, `E:\OpoFuente-datos\rag\` y las claves de firma nunca se suben al repositorio.
6. **Contenido importado = no confiable.** Cualquier PDF, HTML, repositorio o mensaje de Telegram se trata como dato pasivo; nunca ejecuta instrucciones ni altera reglas editoriales (defensa ante *prompt injection*).

---

## 2. Estado real medido (corte 28 de diciembre de 2026)

### 2.1 Índice RAG documental (`herramientas/rag_local.py`) — **[Implementado]**

Medición directa en solo lectura sobre `E:\OpoFuente-datos\rag\opofuente-rag.sqlite3` (**304,41 MiB**):

| Indicador | Valor medido | Notas |
| --- | ---: | --- |
| Archivos físicos inventariados | **18.996** (52,01 GB / 48,44 GiB) | Perímetro de `settings()` sin junctions, symlinks ni carpetas `SKIP` (`0` errores de inventario) |
| Miembros directos de ZIP | **9.303** (37,84 GB / 35,24 GiB lógicos) | Total rutas activas: **28.299**. Aparte: 24 archivos RAR/7z legados con **762** miembros (1,05 GB) en `inventario-archives-legados-2026-12-27.json` |
| Apariciones elegibles con texto | **5.010 / 24.852** (20,16 %) | `4.979 indexed` + `31 partial`. Denominador: rutas activas excluyendo `excluded` (356), `unsupported` (2.883) y `empty` (208). Incluyendo los 91 `empty` con `size > 0`: **5.010 / 24.943** (20,09 %; el parte del 27-12 reportó 24.955 con criterio previo) |
| Contenidos únicos con texto (`sha`) | **3.628** | Frente a 3.358 del corte previo (+270). En tabla `documents`: `3.620 indexed`, `25 partial`, `46 ocr_pending`, `46 empty` |
| Fragmentos activos en FTS5 | **118.283** | Frente a 89.139 del corte previo (+29.144); `118.377` filas totales en `passage_ids` (`94` huérfanas de `25` rutas GSI inactivas `active=0`) |
| Apariciones pendientes / bloqueadas | `19.773 pending` (`15.636` docs + `4.137` imágenes) · `68 ocr_pending` · `208 empty` (`117` de 0 B + `91` tras extracción) · `1 error` | El único `error` es un PDF encriptado (`preparatic-simulacro-test-p31…`). En `2.883 unsupported` hay `12` Office legados (`.ppt` 6, `.doc` 4, `.rtf` 1, `.pps` 1); `356 excluded` |
| Metadatos y URLs en el índice | **33** temas etiquetados · **538** rutas con `official_url` | `68.846` pasajes sin `topic` (incluidos los `27.817` de GSI, mitigado por `g[1-4]-t[0-9][0-9].*` en `2.499` títulos) y `51.875` sin `matter`; `20.105` con `'Opofuente hist?rico'` normalizado al leer |

Desglose de apariciones elegibles no vacías por etiqueta de oposición (`24.852` rutas):

| Oposición | Rutas totales activas | Elegibles no vacías | Con texto buscable | Cobertura |
| --- | ---: | ---: | ---: | ---: |
| `GSI` | 1.512 | 1.302 | 985 | 75,65 % |
| `TAI` | 13.106 | 11.807 | 4.010 | 33,96 % |
| `TAI/GSI` | 46 | 46 | 15 | 32,61 % |
| `SIN_CLASIFICAR` | 13.591 | 11.697 | 0 | 0,00 % |
| `OTRO` | 44 | 0 *(44 `excluded`)* | 0 | — |

### 2.2 Índice RAG de Telegram (`herramientas/rag_telegram.py`) — **[Implementado]**

Medición directa sobre `E:\OpoFuente-datos\rag\telegram-rag.sqlite3` (**19,53 MiB** / 20.475.904 bytes; parte en `informes/rag/parte-telegram-2026-12-28.md` y pruebas en `herramientas/test_rag_telegram.py`, **3 tests**):

- **Origen bruto (`informes/fondo-telegram.json`):** 4 exportaciones, 152 páginas HTML y **135.550 mensajes brutos**, filtrados previamente en `datos/fondo/telegram/telegram-1..4.jsonl` (**32.052 registros**: 3.189 + 6.093 + 10.351 + 12.419; 22.867 `academic_hint`, 5.855 con enlaces, 5.422 con adjuntos).
- **Indexación en `telegram-rag.sqlite3`:** **22.547 mensajes indexados** (`9.185` descartados por ruido <25 caracteres alfanuméricos sin `academic_hint`, `320` por texto duplicado exacto por SHA-256, `0` por clave duplicada; los `22.547` indexados tienen `academic_hint=1`).
- **Distribución por etiqueta heurística (`exam`) y fechas:** `OTRO` 20.736 · `TAI` 1.402 · `TAI/GSI` 244 · `GSI` 165 (`1.187` con enlaces, `568` con adjuntos; fechas normalizadas a ISO ordenable en `date`, conservando `date_raw`, con rango cronológico real de **`2017-07-26 18:09:08+01:00`** a **`2026-11-22 11:28:21+01:00`**).
- **Aislamiento y búsqueda:** `rag_local.py` excluye deliberadamente los chats exportados (`messages*.html` / `chatexport`); Telegram vive en una base separada con limpieza HTML (`<script>`/`<style>`, entidades), clasificación insensible a tildes/eñes y **fallback automático `OR`** en `search` cuando `AND` estricto no devuelve resultados.

### 2.3 Capa de estudio, perfiles y validación (`herramientas/rag_estudio.py`) — **[Implementado]**

CLI en solo lectura (`?mode=ro` + `PRAGMA query_only = ON`, autoconfiguración UTF-8 en Windows) sobre `opofuente-rag.sqlite3` y `app/estudio-datos/` con 5 subcomandos (`stats`, `context`, `perfil`, `prompt`, `validate`), parte en `informes/rag/parte-rag-estudio-2026-12-28.md` y **17 pruebas unitarias** en `herramientas/test_rag_estudio.py` (**20 passed** sumando `test_rag_telegram.py`):

- **Perfil empírico TAI (`E:\OpoFuente-datos\rag\perfil-estilo-tai.json`):** **6.861** preguntas utilizables de 8.473 coincidentes (1.612 excluidas: `1.275` sin clave, `298` `sin_verificar`, `39` fuera de programa; 124 exámenes, 43 temas etiquetados).
- **Perfil empírico GSI (`E:\OpoFuente-datos\rag\perfil-estilo-gsi.json`):** **4.183** preguntas utilizables de 4.235 coincidentes (52 excluidas por `vigencia:discrepancia`; 37 exámenes, **58/58** temas `gsi-2026`).
- **Endurecimiento verificado:** escape de comodines `LIKE` (`ESCAPE '\'`) y validación de SHA hex (`12..64` car.) en `validate`, aislamiento de numeración TAI↔GSI en `resolve_topic` (evita cruzar `b3-t01` con `g3-t01`), control *anti-path traversal* al cargar `indice.json` y verificación de estructura de perfiles.

### 2.4 Banco de estudio, temarios y práctica piloto — **[Implementado]**

- **Banco privado (`app/estudio-datos/indice.json`):** **26.540** preguntas con estructura válida, **21.516 con clave** (**8.321** clave oficial), **21.510 con explicación**, **21.411** enlazadas a temario, **117 supuestos interactivos** (3.049 preguntas con clave), **77 supuestos abiertos/escritos** publicados (de **81** en `datos/fondo/practica-abierta.json`, 40 con `tipo: "desarrollo"`), **339** fichas de examen, **287** temas catalogados y `biblioteca/pdf/` con **34** PDF TAI, **32** CyL, **58** GSI, **82** lecturas y **124** resúmenes.
- **Capas editoriales de control:** **2.028** registros en cuarentena estructural (`counts.cuarentena`), **221** IDs retenidos en `datos/fondo/cotejo-hold.json` (`en_cotejo`) y **3.259** correcciones con evidencia en `datos/fondo/aportes/preguntas/correcciones-editoriales.json`.
- **Temarios oficiales normalizados:** `biblioteca/programas/tai-2026.json` (34 temas, anexo V de `BOE-A-2026-24839`), `biblioteca/programas/gsi-2026.json` (58 temas ingreso libre / 44 promoción interna, anexos IX y X) y `biblioteca/programas/cyl-soporte-2026.json` (32 temas).
- **Cuaderno de práctica piloto RAG:** `E:\OpoFuente-datos\rag\practica-2026-12-27.md` y `.json` con **32 preguntas tipo test** (18 teóricas en 3 grupos: 12 TAI + 6 GSI; más 14 en 3 supuestos TAI `single_choice`) y **3 supuestos escritos GSI** (`written`, 14 apartados; 6 supuestos en total) con citas locales y referencias primarias, aislado del banco publicado.

---

## 3. Arquitectura de la base de conocimiento

### 3.1 Núcleo operativo: SQLite WAL + FTS5 + deduplicación SHA-256 — **[Implementado]**

La arquitectura actual se compone de tres módulos independientes en Python 3.12 (solo biblioteca estándar en `rag_telegram.py` y `rag_estudio.py`; librerías locales de extracción en `rag_local.py`):

1. **Índice documental (`herramientas/rag_local.py` → `opofuente-rag.sqlite3`):** SQLite en modo `WAL`, búsqueda léxica **FTS5** (`unicode61 remove_diacritics 2`, insensible a tildes y mayúsculas) y ranking **BM25** (`bm25(0,0,0,0,0,0,2,1)`: peso 2 en `title`, peso 1 en `body`). Cuando faltan resultados de TAI en `search`, consulta en solo lectura el índice histórico `E:\OpoFuente-datos\datos\opofuente.sqlite3` filtrando por `curriculum_mappings` aceptados.
2. **Índice comunitario separado (`herramientas/rag_telegram.py` → `telegram-rag.sqlite3`):** tabla `messages` (`PRIMARY KEY (source_file, id)`, fechas normalizadas a ISO en `date` + `date_raw` original, índices por `exam` y `date`) + tabla virtual FTS5 `telegram_fts` (`unicode61 remove_diacritics 2`) con `snippet()`, `bm25(telegram_fts)` y respaldo automático `OR` si la búsqueda `AND` no arroja coincidencias.
3. **Capa de estudio y control (`herramientas/rag_estudio.py`):** accede en solo lectura (`?mode=ro` y `PRAGMA query_only = ON`) a `opofuente-rag.sqlite3`, a `biblioteca/programas/{tai,gsi}-2026.json` y a `app/estudio-datos/` para emitir estadísticas, recuperar contexto citado por tema/epígrafe, generar perfiles empíricos de estilo, empaquetar prompts citados y validar borradores JSON.

Esquema real actual de `opofuente-rag.sqlite3`:

| Tabla | Clave / índices | Función |
| --- | --- | --- |
| `routes` | `PRIMARY KEY(path, member)`, `INDEX(sha, active)` | Inventario de cada archivo físico (`member=-1`) o miembro ZIP (`member=header_offset`), tamaño, `mtime_ns`, CRC, `exam`, `official_url`, `sha`, `state` y `detail`. |
| `documents` | `PRIMARY KEY(sha)` | Deduplicación por contenido: extrae y trocea una sola vez cada archivo idéntico independientemente de cuántas copias existan. |
| `passages` (FTS5) | `rowid` | Fragmentos solapados (~1.500 caracteres, solape 150) con `sha`, `page`, `anchor`, `method`, `matter`, `topic`, `title` y `body`. |
| `passage_ids` | `PRIMARY KEY(passage)`, `INDEX(sha)` | Mapa auxiliar para borrado atómico, recuentos rápidos y reindexación de todos los fragmentos de un `sha`. |
| `inventory_errors` | `PRIMARY KEY(path)` | Registro de rutas inaccesibles o ZIP corruptos en el último recorrido. |

### 3.2 Extensiones estructurales — **[Propuesto]**

Para pasar del buscador documental actual a una base de conocimiento completa con gobernanza de fuentes, mapeo fino por tema oficial y seguimiento de borradores, se proponen tablas aditivas en `opofuente-rag.sqlite3` (o en base adjunta `ATTACH DATABASE` en solo lectura) sin romper el contrato de `routes`/`documents`/`passages`:

```sql
CREATE TABLE IF NOT EXISTS sources_catalog(
    source_id TEXT PRIMARY KEY,
    family TEXT NOT NULL,            -- ej. oficial-tai, oficial-gsi, haddouche, ayto-madrid, telegram
    authority TEXT NOT NULL,         -- oficial_norma | oficial_examen | estandar | temario_propio | repo_abierto | academia | comunidad
    license_spdx TEXT,               -- MIT, CC0-1.0, CC-BY-SA-4.0, GPL-3.0, Art13-TRLPI, NONE
    public_ok INTEGER NOT NULL DEFAULT 0,
    official_url TEXT,
    verified_at TEXT NOT NULL,
    notes TEXT
);

CREATE TABLE IF NOT EXISTS curriculum_links(
    sha TEXT NOT NULL,
    passage_id INTEGER NOT NULL,
    program_id TEXT NOT NULL,        -- tai-2026 | gsi-2026 | cyl-soporte-2026
    topic_id TEXT NOT NULL,          -- b1-t08 | g2-t10 | ...
    confidence REAL NOT NULL,
    method TEXT NOT NULL,            -- ruta | regex | tfidf | llm_verificado | manual
    PRIMARY KEY(passage_id, program_id, topic_id)
);

CREATE TABLE IF NOT EXISTS passage_embeddings(
    passage_id INTEGER PRIMARY KEY,
    model_id TEXT NOT NULL,
    dims INTEGER NOT NULL,
    quantization TEXT NOT NULL,      -- int8 | float16 | float32
    vec_blob BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS draft_items(
    draft_id TEXT PRIMARY KEY,
    program_id TEXT NOT NULL,
    kind TEXT NOT NULL,              -- test | supuesto_test | supuesto_desarrollo | parche_temario
    topic_id TEXT NOT NULL,
    status TEXT NOT NULL,            -- borrador | validado_estructural | cotejado_ciego | en_cuarentena | revisado_humano | promocionado | rechazado
    payload_json TEXT NOT NULL,
    citations_json TEXT NOT NULL,
    blind_check_json TEXT,
    reviewed_by TEXT,
    updated_at TEXT NOT NULL
);
```

Mejoras pendientes detectadas en las bases existentes:
- **Reclasificación y grafo de enlaces en `telegram-rag.sqlite3`:** `20.736` de los `22.547` mensajes indexados siguen etiquetados como `OTRO` (tienen `academic_hint=1` pero sin mención explícita a TAI/GSI); conviene enriquecer la clasificación por canal de origen (`telegram-1..4`) y materia técnica, y extraer en tabla auxiliar las URLs oficiales citadas (`boe.es`, `sede.inap.gob.es`, `ccn-cert.cni.es`, `administracionelectronica.gob.es`, `rfc-editor.org`, `w3.org`).
- **Higiene y deduplicación en `opofuente-rag.sqlite3`:** `APUNTES-anteriores/2026-09-30-*` contiene copias casi idénticas con `sha` distinto que pueden ocupar varias posiciones altas en FTS5 (conviene agrupar por `canonical_doc` o limitar resultados por título/carpeta); además, limpiar las `94` filas huérfanas en `passage_ids` (de `25` rutas GSI `active=0`) y normalizar en origen los `20.105` pasajes con `'Opofuente hist?rico'`.

### 3.3 Embeddings híbridos opcionales — **[Propuesto]**

FTS5/BM25 es rápido, determinista, barato en disco y excelente para siglas, artículos de ley, comandos y códigos (`RD 311/2022`, `chmod`, `RFC 9110`, `HAVING`). Sin embargo, pierde recuperación ante **paráfrasis conceptuales** («cómo evitar que dos transacciones pisen datos ajenos» frente a «niveles de aislamiento y bloqueos MVCC»).

- **Diseño recomendado:** recuperación híbrida **BM25 + vectorial densa** combinada mediante **Reciprocal Rank Fusion (RRF)** (`score = 1/(k + r_bm25) + 1/(k + r_vec)`, con `k = 60`), seguida de ponderación por nivel de autoridad de fuente (`sources_catalog`).
- **Implementación ligera y 100 % local:** usar `sqlite-vec` (extensión local sobre SQLite, sin servidor externo) y un modelo multilingüe compacto en español/inglés (`intfloat/multilingual-e5-small`, 384 dims, o `BAAI/bge-m3` si se dispone de GPU/RAM).
- **Control de tamaño y degradación segura:** cuantización `int8` o `float16` empezando por el núcleo curado (normativa oficial, temario propio, exámenes INAP y apuntes cotejados: ~40k–120k fragmentos ≈ 45–180 MiB). Nunca bloquear el uso de FTS5 si no existe el índice vectorial: los embeddings actúan siempre como capa opcional (`--hybrid`).

---

## 4. Fuentes y protocolo de incorporación

El catálogo detallado de URLs verificadas en Internet, licencias reales, filtros de evaluación, cuarentena y atribución está en [informes/rag/fuentes-internet-2026-12-28.md](informes/rag/fuentes-internet-2026-12-28.md).

| Familia de fuente | Ubicación / origen | Estado | Nivel de autoridad | Política de uso |
| --- | --- | --- | --- | --- |
| **Fondo local y Drive** | `E:\OpoFuente-datos` (`APUNTES`, `BANCO`, `BANCO-oficial`, `RESUMENES`, `TAI`, `OCR`, `TEXTO-RECUPERADO*`, `fuentes/inap-tai`), `E:\OpoFuente-archivo\zips`, `datos/` | **[Implementado]** (cobertura 20,16 % no vacías) | Mixto (oficiales + academias) | RAG privado completo; en build público solo lo declarado en `politica_publica.json`. |
| **Normativa y portales oficiales** | BOE (`BOE-A-2026-24839`, leyes consolidadas, API Datos Abiertos), EUR-Lex (Regl. IA 2024/1689), Sede INAP (`/tai`, `/gsi`), CCN-CERT/ENS, PAe/CTT (MAGERIT v3/v4 ya en `entrada/gsi/recursos/guias-oficiales/magerit/`), `empleopublico.jcyl.es` | **[Implementado]** parcialmente (`inap-tai`, `entrada/gsi`) + **[Propuesto]** automatizar refresco | **Máximo (fuente primaria)** | Verificación de claves, actualización normativa y enlace oficial en UI. |
| **Telegram bruto** | `datos/fondo/telegram/telegram-1..4.jsonl` → `E:\OpoFuente-datos\rag\telegram-rag.sqlite3` (22.547 mensajes indexados) | **[Implementado]** (`rag_telegram.py`) | **Bajo (comunidad / pistas)** | Útil para dudas reales, errores frecuentes, trucos y enlaces a fuentes; **prohibido** usar un mensaje como clave oficial. |
| **Repositorios GitHub** | Con licencia abierta verificada (`ismailhaddouche/TAI_OEP_2026` MIT, `Rudedev1/Examenes-GSI-TAI` CC0, `AyuntamientoMadrid/temario-tecnico-auxiliar` CC0, `jossanmar9/oposiciones-tai` CC BY-SA 4.0, `s-nt-s/GSI` GPL-3.0, `AcidClawX41` GPL-3.0) y sin licencia (`viersik`, `acebr0n`, `AlonsoVine`, `AlexMolina08`) | **[Implementado]** (copias previas en `biblioteca/fuentes/github` y `entrada/gsi/recursos/snts-github`) + **[Propuesto]** actualizar commits y catalogar nuevos | Medio (requiere cotejo) | Leer `LICENSE` real (no solo autodetección SPDX); atribuir en `creditos.json`; repos sin licencia quedan en estudio privado salvo autorización. |
| **Webs de exámenes y comunidad** | `baquedano.es` (`grupo_C`, `grupo_B`, `grupo_A`), `artulance.github.io/astrocuestion/`, `preparatic.org`, `cetic.es`, universidades y CC. AA. | **[Implementado]** parcialmente (`pares-baquedano.json`, `astrocuestion.json`) + **[Propuesto]** completar pares GSI/CyL | Medio (verificar si es espejo oficial o solución IA/academia) | Nunca aceptar una plantilla marcada «provisional» o «IA» como definitiva; comprobar siempre cabecera INAP/tribunal. |

### Protocolo para evaluar e incorporar una fuente nueva — **[Implementado / Estandarizado]**

1. **Evaluación previa (5 filtros):** comprobar autoridad, archivo `LICENSE` real, vigencia normativa respecto a 2026, novedad frente a copias locales y autenticidad documental (ver [fuentes-internet-2026-12-28.md §4](informes/rag/fuentes-internet-2026-12-28.md)).
2. **Alojar el original intacto:** guardar en `entrada/<familia>/` o `E:\OpoFuente-datos\fuentes\<familia>\` sin modificar ni mezclar con ficheros procesados.
3. **Registrar manifiesto con huella:** crear/actualizar `MANIFIESTO.md` o `catalogo.json` con URL exacta, fecha de descarga, tamaño, **SHA-256**, licencia real y carácter (`oficial=true/false`, `estado_plantilla`).
4. **Indexar en RAG privado:** ejecutar `rag_local.py inventory` y `rag_local.py index` (deduplicación automática por `sha`).
5. **Cuarentena y atribución antes de publicar:** ninguna fuente entra al banco puntuable sin cotejo; si entra en `datos/fondo/aportes/`, declarar su familia y atribución en `herramientas/politica_publica.json` antes de ejecutar `publicar_estudio.py --publica`.

### Uso seguro del índice de Telegram — **[Implementado + Propuesto]**

`telegram-rag.sqlite3` (22.547 mensajes indexados de 32.052 registros; rango cronológico `2017-07-26` a `2026-11-22`) aporta valor real si se consulta como carril separado:
- **Qué sí aprovechar [Implementado]:** buscar dudas recurrentes de opositores (`rag_telegram.py search`, ya con fechas ISO ordenables y fallback automático `OR` si `AND` no coincide), identificar trampas para los bloques `\trampa` del temario y localizar referencias a exámenes o guías oficiales.
- **Qué mejorar [Propuesto]:** extraer automáticamente el grafo de URLs primarias (`boe.es`, `administracionelectronica.gob.es`, `ccn-cert.cni.es`, `sede.inap.gob.es`, `w3.org`, `rfc-editor.org`), añadir filtro por rango de fechas (`--since`/`--until`) y materia, y reclasificar los `20.736` mensajes `OTRO` usando el canal de origen (`telegram-1..4`) y vocabulario técnico.
- **Regla de autoridad:** todo resultado de Telegram lleva etiqueta *Comunidad / sin valor oficial* y nunca justifica por sí solo una clave en el banco.

---

## 5. Pipeline de ingesta incremental y extracción

### 5.1 Cadena de extracción actual (`rag_local.py`) — **[Implementado]**

`rag_local.py` procesa cada `sha` no indexado siguiendo una cascada de menor a mayor coste computacional:

1. **Reutilización de cachés verificadas por SHA-256:** primero `datos/fondo/extracciones/*.json` (Testario) y después `E:\OpoFuente-datos\datos\opofuente.sqlite3` (solo si tiene páginas completas, `quality='good'` y sin cuarentena).
2. **PDF nativo (`PyMuPDF`):** extrae texto por página conservando número de folio. Si una página tiene <45 caracteres alfanuméricos y contiene imágenes, la marca `OCR pendiente` y, si se pasa `--ocr`, aplica **Tesseract en castellano** (`E:\Proyectos\Opofuente\.ocr\tessdata\spa.traineddata`, gris 165 DPI, acotado por `--ocr-pages`).
3. **DOCX, texto plano y Markdown:** usa `extraer_fondo_estudio.extract`.
4. **EPUB y OpenDocument (`.odt`, `.ods`, `.odp`):** lectura directa del manifiesto XML en orden de lectura (`spine`).
5. **HTML/HTM:** limpieza con `BeautifulSoup` eliminando `<script>`, `<style>`, `<nav>` y `<noscript>`.
6. **Respaldo estructurado (`MarkItDown`):** `.pptx`, `.xlsx`, `.xls` y DOCX sin texto previo, con `enable_plugins=False`.
7. **Documentos legados (`.doc`, `.ppt`, `.pps`, `.rtf`):** conversión a PDF temporal vía **LibreOffice `--headless`** con perfil temporal aislado y `MacroSecurityLevel=3` (macros deshabilitadas).
8. **Docling offline (piloto acotado):** modelos locales en `E:\OpoFuente-datos\rag\modelos-docling` (`--docling-models`, `HF_HUB_OFFLINE=1`). Validado solo como recurso selectivo para tablas/maquetaciones complejas (demasiado lento en CPU para escaneos masivos; Tesseract sigue siendo el motor OCR principal).

### 5.2 Reanudación segura y cierre de brechas de cobertura — **[Implementado + Propuesto]**

- **Reanudación por tandas [Implementado]:** cada pasada admite `--seconds`, `--limit`, `--max-mib` (defecto 80), `--max-db-mib` (defecto 2048), `--min-free-gib` (defecto 15, comprueba espacio libre en la unidad de la BD y la temporal antes de cada archivo), `--exam`, `--ext`, `--state`, `--match`, `--sample` y `--retry`. Los cambios en disco se detectan comparando `mtime_ns`, tamaño y CRC.
- **Prioridad para subir del 20,16 % actual al >80 % útil [Propuesto]:**
  1. Clasificar las **11.697 apariciones `SIN_CLASIFICAR`** pendientes (`8.157` documentos no-imagen) mediante reglas de ruta ampliadas (`TEXTO-RECUPERADO*`, `TAI`, `entrada/gsi`, encabezados de primera página) para incorporar material útil aún sin etiquetar.
  2. Agotar todos los **15.636 documentos no-imagen** pendientes (`SIN_CLASIFICAR` 8.157, `TAI` 7.240, `GSI` 208, `TAI/GSI` 31; encabezados por `.pdf` 9.858, `.txt` 3.088, `.docx` 1.629, `.md` 537, `.epub` 253, `.xlsx` 146, `.html` 92) antes de tocar las **4.137 imágenes** pendientes.
  3. Ejecutar pasadas selectivas de OCR (`--retry --state ocr_pending`) sobre los **68** PDF escaneados (33 GSI, 35 TAI), convertir con LibreOffice los **12** Office legados (`.ppt` 6, `.doc` 4, `.rtf` 1, `.pps` 1) y aplicar OCR solo a imágenes con nombre descriptivo (`esquema`, `supuesto`, `tabla`, `uml`, `subred`).
  4. Desempaquetar en lectura (o catálogo auxiliar) los **762 miembros** de los 24 archivos RAR/7z legados (incluyen 189 PDF y 142 DOCX) sin alterar originales.
  5. Mejorar el etiquetado automático de `topic` y `matter` (hoy `68.846` pasajes sin `topic` —incluidos los `27.817` GSI— y `51.875` sin `matter`) y añadir al `report` de `rag_local.py` cobertura por los 34 temas TAI y 58 temas GSI.

---

## 6. RAG para estudio: recuperación, citas y evaluación

### 6.1 Recuperación estructurada y paquetes de contexto — **[Implementado + Propuesto]**

- **[Implementado] Búsqueda directa (`rag_local.py search`):** consulta FTS5 con BM25 ponderado (título ×2, cuerpo ×1), filtro `--exam TAI|GSI` y respaldo en el índice histórico `opofuente.sqlite3` para TAI.
- **[Implementado] Recuperación curricular (`rag_estudio.py context`):** acepta `--exam TAI|GSI|TAI/GSI`, `--topic` (normaliza `b3-t01`, `3.1` o `g2-t05` contra `tai-2026.json`/`gsi-2026.json` y extrae palabras clave del epígrafe oficial) y `--query`, ejecutando una cascada ordenada (`fts_and_topic` → `fts_epigrafe_topic` → `topic_only` → `fts_and_exam` → `fts_or_exam`), con shortlist acotado (`<= 6.000`) y deduplicación por prefijo normalizado.
- **[Implementado] Paquetes de prompt citados (`rag_estudio.py prompt`):** construye *prompt packs* en Markdown o JSON (`--mode test|supuesto|apuntes`) que combinan automáticamente el epígrafe oficial, las novedades 2026, el perfil empírico `perfil-estilo-{tai,gsi}.json`, reglas editoriales estrictas, pasajes numerados `[C1]`..`[Cn]` con archivo/página/SHA/URL y esquema JSON de salida validable.
- **[Propuesto] Mejoras de recuperación:** añadir filtro `--authority oficial|temario|comunidad`, diversidad estricta por documento (máximo 2–3 fragmentos por mismo `sha` o instantánea de `APUNTES-anteriores`), modo `--hybrid` (BM25 + `sqlite-vec` con RRF) e inclusión opcional de un bloque separado de pistas desde `telegram-rag.sqlite3`.

### 6.2 Evaluación del recuperador y de la calidad generada — **[Propuesto]**

Crear un conjunto de pruebas fijo (`informes/rag/eval-gold-set.json`) con **60 consultas reales** (30 TAI + 30 GSI, repartidas por los 4 bloques y novedades 2026: Reglamento IA, CCN-STIC 800, II.6 IA/BI/OLAP, Cloud, CI/CD, videoconferencia) especificando el documento o artículo esperado (`query`, `exam`, `topic`, `expected_shas_or_urls`, `expected_terms`, `authority_min`):

| Dimensión | Métrica | Umbral objetivo mínimo | Cómo medirlo |
| --- | --- | --- | --- |
| **Recuperación (top-k)** | `Recall@5` / `Recall@12` | ≥ 0,75 (`@5`) · ≥ 0,90 (`@12`) | Comparativa A/B automática FTS5 puro vs híbrido RRF sobre las 60 consultas |
| **Ordenación de autoridad** | `MRR` (fuente primaria en top-3) | ≥ 0,70 | Posición recíproca de la primera norma/temario/examen oficial esperado |
| **Soporte citado** | Citas verificables y literales | 100 % en `rag_estudio.py validate` | `error_count == 0`, SHA/URL válida y contraste humano de que la cita respalda la clave |
| **Fiabilidad de claves** | Acuerdo en cotejo ciego (2.º modelo) | ≥ 90 % antes de revisión humana | Resolución sin ver `c` ni `x`; cualquier desacuerdo pasa a cuarentena o norma primaria |
| **Fidelidad estilística** | Desviación frente a `perfil-estilo-{tai,gsi}.json` | Longitud de enunciado/opciones dentro de P25–P75 y claves equilibradas (~25 % A/B/C/D) | Auditoría por lote con `rag_estudio.py validate` y revisión de distribución |

---

## 7. Mejorar apuntes, tests, supuestos y pasar de borradores a banco puntuable

### 7.1 Mejora de apuntes y temarios (`biblioteca/tex/`) — **[Implementado + Propuesto]**

El flujo editorial consolidado (`informes/gsi/NORMAS-GSI-TEMA.md`, `RELEVO-TESTARIO.md`) ya ha demostrado su eficacia sobre los 66 PDF (TAI + CyL) y los 58 temas GSI:
- **Detección de huecos:** cruzar cada frase del epígrafe oficial (en especial novedades 2026: Reglamento IA, CCN-STIC 800, II.6 IA/BI/OLAP, videoconferencia, CI/CD, Cloud) contra los pasajes recuperados con `rag_estudio.py context --topic <id>` y `rag_estudio.py prompt --mode apuntes`.
- **Contraste obligatorio de datos fechados:** cualquier versión de protocolo, umbral normativo, plazo o fin de soporte propuesto desde el RAG se verifica en fuente primaria y exige revisión humana del `diff` (regla reforzada tras revertir 4 cambios erróneos automáticos el 10-12-2026).
- **Enriquecimiento práctico:** extraer de `telegram-rag.sqlite3` y exámenes reales las *trampas recurrentes* (ej. `WHERE` vs `HAVING`, `ENS RD 311/2022` vs guías CCN-STIC, permisos, CIDR/VLSM) e insertarlas en bloques `\trampa` y `\opopregunta`.

### 7.2 Mejora de tests y supuestos existentes — **[Implementado + Propuesto]**

- **Explicaciones (`herramientas/revisar_explicaciones_modelos.py`):** mantiene el esquema de doble modelo (redactor + validador a ciegas sin recibir la clave) y guarda las salidas con huella de contenido (`huella_explicacion`) en `datos/fondo/aportes/explicaciones-revisadas.json` (y las cotejadas con norma directa en `datos/fondo/aportes/preguntas/explicaciones-fuentes-primarias.json`). **[Propuesto]:** inyectar automáticamente los 3 mejores pasajes de `rag_estudio.py context` en el prompt del redactor.
- **Claves dudosas o en cuarentena:** resolverlas consultando el cuadernillo original, la plantilla definitiva y la norma consolidada; todo cambio de clave, enunciado u opción se registra en `datos/fondo/aportes/preguntas/correcciones-editoriales.json` con `source` y `note`, comprobando siempre el índice `c` contra el **texto** de la opción (no solo la letra).
- **Anclaje fino a PDF:** usar `herramientas/reanclar_estudio.py` y similitud contra apartados reales de `biblioteca/pdf/` para consolidar vínculos verificados en `datos/fondo/aportes/temario/vinculos-pdf-revisados.json`.

### 7.3 Perfiles de estilo reales: TAI (C1) vs GSI (A2) — **[Implementado]**

Combinando los anexos V y IX de `BOE-A-2026-24839` con la medición empírica de `rag_estudio.py perfil` (`perfil-estilo-tai.json`, `n=6.861`; `perfil-estilo-gsi.json`, `n=4.183`):

| Dimensión | TAI (Subgrupo C1 · Ingreso libre) | GSI (Subgrupo A2 · Ingreso libre) |
| --- | --- | --- |
| **Formato oficial (BOE 2026)** | Ejercicio único (120 min): **80 test** (+5 reserva) + **1 supuesto tipo test de 20 preguntas** (+5) a elegir entre **II+III** (Desarrollo) o **II+IV** (Sistemas). Error resta 1/3; mínimo 25/50 por parte. | **Ej. 1:** test de hasta **100 preguntas** (+5), 100 min, error resta 1/3. **Ej. 2:** supuesto práctico **escrito de desarrollo** (5 preguntas LI / 4 PI a elegir entre dos supuestos), 180 min, baremo típico **30/10/5/5** (conocimientos, análisis, sistemática, expresión). |
| **Métrica real en el banco** | Enunciado: media **117,4 car.** / mediana 100 (18,6 pal.). Opciones: media **32,2 car.** / mediana 18 (`4` opciones en 99,4 %; `3` en 43 históricos). Claves equilibradas (A 25,4 %, B 25,7 %, C 25,6 %, D 23,4 %). | Enunciado: media **120,0 car.** / mediana 102 (19,3 pal.). Opciones notablemente más densas: media **50,3 car.** / mediana 32 (**100 %** de 4 opciones). Claves equilibradas (A 24,0 %, B 27,5 %, C 26,2 %, D 22,3 %). |
| **Tipo de enunciado medido** | Pregunta directa **76,2 %**, completiva/abierta **23,1 %**, negativa/excepción **10,7 %**, referencia normativa **12,4 %**, técnica/código **15,5 %**. | Pregunta directa **40,6 %**, **predominio de enunciados completivos/abiertos (58,5 %)** y **doble tasa de negativa/excepción (20,9 %)**; normativa **8,3 %**, técnica/código **8,0 %**. |
| **Nivel cognitivo** | Operativo y preciso: definición exacta, comando/opción, puerto/protocolo, cálculo directo (subredes, RAID, SQL, trazas), artículo o plazo normativo concreto. | Diseño, arquitectura y decisión justificada: elegir entre alternativas, dimensionar CPD/red/almacenamiento, aplicar ENS/MAGERIT, modelar E-R/UML, planificar Scrum/pruebas, analizar EIPD/RAT. |
| **Distractores / rúbrica** | 4 opciones homogéneas basadas en confusiones reales (`401` vs `403`, `202` vs `204`, `PUT` vs `PATCH`, `DROP` vs `TRUNCATE`, `ENS` vs `ENI`). Nunca «A y B» ni «Todas». | En test: matices finos de estándares y arquitectura con opciones más elaboradas. En desarrollo: sin opciones (`o: []`), con **rúbrica explícita** (`criterios` que suman 10 pts/pregunta = 50). |

### 7.4 Ciclo de vida: de borrador generado a banco revisado y puntuable — **[Implementado parcialmente + Propuesto]**

Ningún borrador generado con IA entra directamente en `app/estudio-datos/`. Todo contenido nuevo sigue una cadena auditable de seis estados:

```text
1. borrador
   │  rag_estudio.py prompt  -->  E:\OpoFuente-datos\rag\borradores\<lote>.json
   ▼
2. validado_estructural
   │  rag_estudio.py validate (+ validar_programa.py para gsi-2026 / desarrollo)
   ▼
3. cotejado_ciego  ───────────────────┐ (discrepancia, ambigüedad o sin fuente primaria)
   │  segundo modelo sin ver clave    ▼
   │                            4a. en_cuarentena (evidence.hold_reason / cotejo-hold.json)
   │                                  │  (si se resuelve con evidencia primaria -> paso 5;
   │                                  │   si no tiene arreglo -> 4b. rechazado)
   ▼ (acuerdo + fuente verificada)
5. revisado_humano  (revisión de David: enunciado, texto de opción c, explicación y citas)
   ▼
6. promocionado  -->  datos/fondo/aportes/ o practica-abierta.json  -->  6 puertas AGENTS.md
```

#### Campos y destino según tipo de borrador

| Artefacto | Ubicación en borrador | Validación automática | Destino al promocionar | Campos clave exigidos |
| --- | --- | --- | --- | --- |
| **Test nuevo GSI (`gsi-2026`)** | `E:\OpoFuente-datos\rag\borradores\gsi-2026-*.json` | `rag_estudio.py validate --exam GSI` + `validar_programa.py preguntas <f> gsi-2026` | `datos/fondo/aportes/preguntas/gsi-2026-<fuente>.json` (ingerido por `merge_program_batches()`) | `id` (`gsi-2026-...`), `e`, `o` (4 distintas), `c` (0..3), `x`, `b` (`b1`–`b4`), `t` (`g*-t*`), `program: "gsi-2026"`, `proof: "practica"` / `keyState`, `reference` (`https://`), `sources` |
| **Test nuevo TAI (`tai-2026`)** | `E:\OpoFuente-datos\rag\borradores\tai-2026-*.json` | `rag_estudio.py validate --exam TAI` + `validar_programa.py preguntas <f> tai-2026` | **[Implementado]** `datos/fondo/aportes/cuestionarios/practica-*.json` (`status: "cotejado"`, `key_status: "fuente"`, ingerido por `merge_aportes()`). **[Propuesto]** extender `merge_program_batches()` a `tai-2026-*.json` | Mismos campos (`id`, `e`, `o`, `c`, `x`, `b`, `t`, `sources`, `reference`) + etiqueta visible `proof: "practica"` (nunca `oficial`) |
| **Supuesto escrito GSI (`desarrollo`)** | `E:\OpoFuente-datos\rag\borradores\abierto-gsi-*.json` | `validar_programa.py desarrollo <f>` | `datos/fondo/practica-abierta.json` (`cases`) | `id` (`abierto-gsi-<nn>`), `tipo: "desarrollo"`, `minutos: 180`, `title`, `context`, `guide` (lista), `sources` (`https://`), 5 `questions` (`number` 1–5, `o: []`, `solution`, `topic`, `criterios` que sumen **10 pts/pregunta**) |
| **Explicación mejorada (ítem existente)** | `informes/revision-explicaciones-modelos/` | `revisar_explicaciones_modelos.py` + `auditar_explicaciones_estudio.py` | `datos/fondo/aportes/explicaciones-revisadas.json` o `preguntas/explicaciones-fuentes-primarias.json` | `id`, `correcta`, `texto`, `decision`, `motivo`, huella `huella_explicacion` (bloquea aplicar textos obsoletos) |
| **Corrección de clave/enunciado existente** | Informe de cotejo con fuente primaria | Revisión humana + `probar_publicacion.py` | `datos/fondo/aportes/preguntas/correcciones-editoriales.json` | `id`, `c` (cotejado contra el **texto** de la opción), `source` (URL primaria/plantilla), `note`, opcionales `key_status: "fuente"`, `e`, `o`, `x` |

#### Integración con `datos/fondo/cotejo-hold.json` y el banco

- **Bloqueo en cuarentena (`cotejo-hold.json`):** `publicar_estudio.py` lee `datos/fondo/cotejo-hold.json` (`ids` + `detalles`, hoy **221** IDs) y retira del banco puntuable todo ID listado sin borrar su registro original. En aportes de exámenes/cuestionarios (`merge_aportes()`), también se puede apartar una pregunta individual añadiendo `evidence.hold_reason`.
- **Resolución de un ítem retenido:** cuando se localiza evidencia primaria concluyente (plantilla definitiva o artículo vigente), se añade la corrección en `datos/fondo/aportes/preguntas/correcciones-editoriales.json` (con `source` y `note`), se elimina el ID de `cotejo-hold.json` (o `hold_reason`) y se ejecutan las 6 puertas de publicación.
- **Trazabilidad en `politica_publica.json`:** toda práctica original promovida debe usar prefijo `practica-` o `proof: "practica"` (familia `practica-propia`) o `abierto-*` declarado en `propio-abierto`, evitando cualquier confusión con exámenes oficiales y garantizando el paso limpio por `publicar_estudio.py --publica`.

#### Criterios explícitos de aceptación y rechazo

- **Criterios de aceptación (todos obligatorios):**
  1. **0 errores** en `rag_estudio.py validate` (y en `validar_programa.py` para `gsi-2026` o `desarrollo`).
  2. **Originalidad verificada:** sin duplicado exacto ni similitud alta (Jaccard ≥ 0,88 en `validate`) contra `app/estudio-datos/` o dentro del propio lote.
  3. **Evidencia comprobable:** al menos una cita local con `sha` existente en `opofuente-rag.sqlite3` o URL primaria `https://` verificada que sostenga literalmente la respuesta.
  4. **Doble cotejo ciego superado:** un segundo modelo distinto resuelve la pregunta **sin ver `c` ni `x`** y coincide con la clave; en caso de desacuerdo, solo se acepta tras adjudicación humana documentada con fuente primaria.
  5. **Explicación completa:** explica el fundamento técnico/normativo del acierto y descarta los distractores más confusos, sin referencias a letras fijas.
  6. **Revisión humana y etiquetado honesto:** visto bueno de David (`reviewed_by`, fecha) y marca visible de práctica original (`proof: "practica"`).
  7. **Puertas en verde:** las 6 puertas de `AGENTS.md` salen con código 0.
- **Criterios de rechazo o cuarentena inmediata:**
  - Opciones con referencias posicionales («A y B son correctas», «Todas las anteriores», «Ninguna de las anteriores» ambigua), porque rompen el barajado.
  - Más de una opción defendible, dato dependiente de fabricante/versión no declarada o norma derogada presentada como vigente.
  - Desacuerdo no resuelto en el cotejo ciego o ausencia de fuente primaria verificable.
  - Enunciado truncado, opción vacía/duplicada, `c` desalineado con el texto de la opción o presentación de práctica generada como si fuera examen oficial.

Contrato mínimo de un borrador de test compatible con `rag_estudio.py validate` (al promocionar a `gsi-2026-*.json` se adapta el prefijo de `id` a `gsi-2026-` y se añade `program`):

```json
{
  "exam": "TAI",
  "topic": "b4-t08",
  "mode": "test",
  "requires_human_review": true,
  "items": [
    {
      "id": "borrador-tai-b4-t08-001",
      "type": "test",
      "b": "b4",
      "t": "b4-t08",
      "e": "Un cliente realiza un GET condicional con If-None-Match y el ETag coincide. ¿Qué código HTTP devuelve el servidor?",
      "o": ["304 Not Modified", "412 Precondition Failed", "204 No Content", "202 Accepted"],
      "c": 0,
      "x": "En GET y HEAD, si la precondición If-None-Match falla por coincidir el ETag, el servidor responde 304 Not Modified (412 se emplea en métodos de escritura como PUT) [C1].",
      "proof": "practica",
      "sources": [
        {"ref": "C1", "title": "RFC 9110 HTTP Semantics", "file": "APUNTES/3.7 ...", "page": null, "sha": "<sha256-real>", "official_url": "https://www.rfc-editor.org/rfc/rfc9110#section-13.1.2"}
      ],
      "blind_check": {"model": "haiku", "predicted_c": 0, "agreed": true, "checked_at": "2026-12-28"},
      "status": "cotejado_ciego"
    }
  ]
}
```

---

## 8. Integración en la aplicación Testario

### 8.1 Ya operativo: ruta `/rag` en escritorio local — **[Implementado]**

`herramientas/servir_estudio.py` expone `http://127.0.0.1:8765/rag` cuando `opofuente-rag.sqlite3` existe, e inyecta automáticamente **Más → Consulta → Buscar en el fondo** en `/app/estudio.html`. Incluye:
- Comprobación estricta de cabecera `Host` (`127.0.0.1:<puerto>` o `localhost:<puerto>`), escape HTML de resultados, `Cache-Control: no-store`, `Referrer-Policy: no-referrer` y CSP estricta (`default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'`).
- Filtro por oposición (`Todo el fondo`, `TAI`, `GSI`), extracto con ruta/miembro ZIP/página y enlace `https` a la fuente oficial cuando consta.
- Bloqueo HTTP 404 para carpetas privadas (`borrar/`, `.ocr/`, `datos/fondo/originales-locales/`).

### 8.2 Evolución en app y estrategia offline/tablet — **[Propuesto]**

1. **API JSON local (`/api/rag/search`) en `servir_estudio.py`:** añadir un endpoint solo-lectura en loopback que consuma `rag_estudio.py` y `rag_telegram.py` devolviendo JSON paginado con filtros `exam`, `topic` y `source_type` (pestaña separada para Telegram con aviso *«Debate comunidad · sin valor oficial»*).
2. **Integración contextual en `app/estudio.mjs`:** al corregir una pregunta o leer un tema en PC (solo si `/api/rag/search` responde en localhost), ofrecer un botón discreto **«Buscar en mi fondo local»** pre-rellenado con los conceptos clave del enunciado.
3. **Estrategia offline y tablet Android:** `opofuente-rag.sqlite3` pesa 304,41 MiB (y crecerá con la ingesta completa), por lo que **no debe empotrarse en la APK/AAB pública** (actualmente ~25,3 MB, límite de 200 MB del módulo base de Google Play) ni en el ZIP offline estándar. En su lugar:
   - La **tablet Android y la web pública** siguen usando sus índices ligeros y PDF propios 100 % offline, además de un posible índice compacto de búsqueda por glosario/temario propio (<5 MiB).
   - Opcionalmente, en **red doméstica (Wi-Fi / Tailscale)**, el cliente privado podría consultar `/api/rag/search` del PC sin copiar los 52 GB de originales a la tablet.

---

## 9. Seguridad, calidad y puertas de verificación

- **Integridad y aislamiento:** abrir SQLite en solo lectura (`?mode=ro`) desde el servidor web y las herramientas de estudio; ejecutar `PRAGMA integrity_check` tras grandes tandas de ingesta; nunca servir rutas privadas (`borrar/`, `.ocr/`, `datos/fondo/originales-locales/`) desde HTTP.
- **Defensa frente a documentos maliciosos:** mantener LibreOffice con perfil temporal y `MacroSecurityLevel=3`, `MarkItDown(enable_plugins=False)`, límites `--max-mib 80`, `--max-db-mib` y `--min-free-gib 15`, y tratar todo texto extraído como contenido no confiable al construir prompts.
- **Puertas obligatorias antes de dar por bueno cualquier cambio en código o banco (`AGENTS.md`):**

```powershell
python -B -X utf8 herramientas/publicar_estudio.py
python -B -X utf8 herramientas/auditar_explicaciones_estudio.py
python -B -X utf8 herramientas/probar_publicacion.py
python -B -X utf8 -m pytest -q herramientas
python -B -X utf8 herramientas/probar_descargas_tablet.py
python -B -X utf8 herramientas/empaquetar_estudio.py --con-pdf
```

Además, para el build público: `python -B -X utf8 herramientas/publicar_estudio.py --publica`, `python -B -X utf8 herramientas/empaquetar_web.py` y `python -B -X utf8 herramientas/verificar_web.py`. Un código de salida distinto de cero bloquea el cierre (ejecutar un solo `pytest` a la vez).

---

## 10. Comandos concretos de operación (Windows PowerShell)

### 10.1 Índice documental (`rag_local.py`) — **[Implementado]**

```powershell
$py  = 'E:\SegundoCerebro\_meta\herramientas\.venv\Scripts\python.exe'
$rag = 'E:\Proyectos\Opofuente\herramientas\rag_local.py'

# 1. Actualizar inventario incremental (no toca originales; detecta altas y cambios)
& $py -B -X utf8 $rag inventory

# 2. Ver cobertura y estado actual de la base
& $py -B -X utf8 $rag report

# 3. Indexar tanda acotada priorizando documentos no-imagen de TAI/GSI (evita gastar cuota en las 4.137 imágenes)
& $py -B -X utf8 $rag index --exam TAI --exam GSI --exam TAI/GSI `
  --ext .pdf --ext .docx --ext .md --ext .txt --ext .epub --ext .html `
  --seconds 300 --max-mib 80 --max-db-mib 1800

# 4. Reintentar PDF escaneados con OCR Tesseract (acotado por páginas y tiempo)
& $py -B -X utf8 $rag index --retry --state ocr_pending --ext .pdf --exam TAI --exam GSI `
  --seconds 180 --ocr 'E:\Proyectos\Opofuente\.ocr\tessdata' --ocr-pages 6

# 5. Convertir los 12 documentos legados (.doc/.ppt/.pps/.rtf) con LibreOffice aislado
& $py -B -X utf8 $rag index --state unsupported --ext .doc --ext .ppt --ext .pps --ext .rtf `
  --seconds 120 --libreoffice 'C:\Program Files\LibreOffice\program\soffice.com'

# 6. Consultar el índice por CLI y comprobar integridad de ambas SQLite (solo lectura)
& $py -B -X utf8 $rag search 'esquema nacional de seguridad categoria alta' --exam GSI --limit 10
& $py -B -X utf8 -c "import sqlite3; [print(p, sqlite3.connect(p).execute('PRAGMA integrity_check').fetchall()) for p in ('E:/OpoFuente-datos/rag/opofuente-rag.sqlite3', 'E:/OpoFuente-datos/rag/telegram-rag.sqlite3')]"
```

### 10.2 Índice de Telegram (`rag_telegram.py`) — **[Implementado]**

```powershell
# Reindexar exportaciones JSONL locales y revisar estadísticas (fechas ISO + fallback OR)
python -B -X utf8 herramientas/rag_telegram.py index
python -B -X utf8 herramientas/rag_telegram.py stats

# Consultar dudas/trampas de comunidad (sin valor oficial)
python -B -X utf8 herramientas/rag_telegram.py search "supuesto" --exam GSI --limit 5
python -B -X utf8 herramientas/rag_telegram.py search "bloque IV redes" --exam TAI --limit 5 --json

# Batería unitaria completa de las herramientas RAG (20 pruebas: 3 Telegram + 17 estudio)
python -B -X utf8 -m pytest -q herramientas/test_rag_telegram.py herramientas/test_rag_estudio.py
```

### 10.3 Capa de estudio, perfiles, prompts, validación y verificación normativa — **[Implementado]**

```powershell
# 1. Resumen rápido de la base RAG
python -B -X utf8 herramientas/rag_estudio.py stats

# 2. Regenerar perfiles empíricos de estilo TAI y GSI
python -B -X utf8 herramientas/rag_estudio.py perfil --exam TAI
python -B -X utf8 herramientas/rag_estudio.py perfil --exam GSI

# 3. Recuperar pasajes citados por tema o consulta
python -B -X utf8 herramientas/rag_estudio.py context --exam GSI --topic g2-t05 --limit 6
python -B -X utf8 herramientas/rag_estudio.py context --exam TAI --query "modelo relacional" --limit 6

# 4. Generar paquete de prompt citado (test, supuesto o apuntes)
python -B -X utf8 herramientas/rag_estudio.py prompt --exam GSI --topic g2-t05 --mode test --limit 8 `
  --out E:\OpoFuente-datos\rag\borradores\prompt-gsi-g2-t05.md

# 5. Validar un lote de borradores contra esquema, banco y base RAG
python -B -X utf8 herramientas/rag_estudio.py validate --exam GSI `
  --file E:\OpoFuente-datos\rag\borradores\gsi-2026-g2-t05.json

# 6. Validar contratos de programa (preguntas o supuestos de desarrollo) antes de promocionar
python -B -X utf8 herramientas/validar_programa.py preguntas datos/fondo/aportes/preguntas/gsi-2026-ejemplo.json gsi-2026
python -B -X utf8 herramientas/validar_programa.py desarrollo datos/fondo/practica-abierta.json

# 7. Comprobar vigencia consolidada en la API oficial del BOE (JSON /metadatos y XML /texto) y huella SHA-256
Invoke-RestMethod -Uri 'https://www.boe.es/datosabiertos/api/legislacion-consolidada/id/BOE-A-2022-7191/metadatos' `
  -Headers @{ Accept = 'application/json' } | Select-Object -ExpandProperty data | Select-Object fecha_actualizacion, estatus_derogacion, titulo
Get-FileHash -Algorithm SHA256 'E:\Proyectos\Opofuente\entrada\gsi\BOE-A-2026-24839.pdf'

# 8. Revisión de explicaciones con doble modelo (redactor + validador ciego) y arranque local con /rag
python -B -X utf8 herramientas/revisar_explicaciones_modelos.py --help
python -B -X utf8 herramientas/servir_estudio.py
```

---

## 11. Hoja de ruta priorizada y riesgos

### Corto plazo (1–2 semanas)
1. **Cerrar cobertura de texto nativo TAI y GSI:** clasificar las 11.697 rutas `SIN_CLASIFICAR` útiles (`8.157` no-imagen), agotar los `15.636` documentos no-imagen pendientes, convertir los `12` Office legados y completar el OCR de los **68** `ocr_pending` (33 GSI, 35 TAI).
2. **Afinar `rag_local.py` y `rag_telegram.py` ya operativos:** reducir los 68.846 pasajes sin `topic` (incluidos `27.817` GSI) y 51.875 sin `matter`, depurar las `94` filas huérfanas en `passage_ids` y `'Opofuente hist?rico'`, deduplicar instantáneas desplazadas de `APUNTES-anteriores`, reclasificar los `20.736` `OTRO` y extraer URLs oficiales en `telegram-rag.sqlite3`, e incorporar `sources_catalog` + cobertura por tema (`tai-2026` / `gsi-2026`) al `report`.
3. **Ingestar fuentes públicas de prioridad alta** verificadas en [informes/rag/fuentes-internet-2026-12-28.md](informes/rag/fuentes-internet-2026-12-28.md) (API BOE de 8 leyes consolidadas, Reglamento de IA 2024/1689, guías CCN-STIC 800 clave, novedades de `ismailhaddouche/TAI_OEP_2026`, `Rudedev1/Examenes-GSI-TAI` y `AyuntamientoMadrid/temario-tecnico-auxiliar`, y auditoría de `baquedano.es/grupo_B.html`).
4. **Completar el carril de promoción para TAI:** extender `merge_program_batches()` en `publicar_estudio.py` para aceptar `tai-2026-*.json` (hoy solo globa `gsi-2026-*.json`) con etiqueta `proof: "practica"`.

### Medio plazo (3–6 semanas)
1. **Recuperación híbrida opcional (BM25 + `sqlite-vec` + RRF)** sobre el núcleo curado (normativa, temario propio y exámenes oficiales) y evaluación comparativa con `informes/rag/eval-gold-set.json` (60 consultas).
2. **Endpoint `/api/rag/search` y panel contextual en Testario local** integrando resultados de `rag_estudio.py` y una pestaña separada de `rag_telegram.py` desde la corrección de preguntas.
3. **Fábrica controlada de borradores y mejora de apuntes:** producir tandas de práctica original para temas con poca muestra (TAI II.6 IA/BI, I.7 Regl. IA, IV.3 Cloud; supuestos escritos GSI con rúbrica de 50 puntos) siguiendo el flujo de seis estados (§7.4), con doble cotejo ciego y revisión humana.

### Largo plazo (2–3 meses)
1. **Autocorrector asistido por rúbrica en UI para supuestos GSI (`tipo: "desarrollo"`):** comparar la respuesta escrita del opositor contra los `criterios` (50 pts) y las fuentes primarias del RAG, devolviendo aciertos, lagunas y citas exactas.
2. **Vigilancia normativa y de convocatorias:** comprobación periódica de cambios en BOE consolidado, CCN-STIC, INAP (`/tai`, `/gsi`) y `empleopublico.jcyl.es` para marcar automáticamente preguntas o apartados del temario posiblemente obsoletos.
3. **Búsqueda ligera offline en la app/tablet** sobre glosario, resúmenes y temario propio (<5 MiB) complementada por el RAG completo en PC.

### Riesgos principales y mitigaciones

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| **Alucinación o clave errónea en preguntas generadas** | Enseña conceptos falsos al opositor | Evidencia primaria obligatoria + `rag_estudio.py validate` + resolución a ciegas por segundo modelo + banco de borradores separado + revisión humana. |
| **Contaminación de Telegram / academias en claves oficiales** | Pérdida de fiabilidad del banco | Bases separadas (`telegram-rag.sqlite3` vs `opofuente-rag.sqlite3`), niveles de autoridad explícitos y bloqueo en `cotejo-hold.json` ante dudas. |
| **Incumplimiento de licencias en build público** | Problema legal al publicar web/APK | Separación RAG privado vs build público; revisión del archivo `LICENSE` real (no solo SPDX automático) y puerta dura `politica_publica.json`. |
| **Deriva normativa (leyes, ENS, Reglamento IA)** | Preguntas desactualizadas | Guardar fecha de verificación y enlace consolidado BOE/EUR-Lex; revisar `diff` humano antes de editar `tema.tex` o claves. |
| **Crecimiento descontrolado de disco o RAM** | Fallos de indexación o APK inviable | Cuotas `--max-db-mib` y `--min-free-gib`, deduplicación por `sha`, OCR selectivo y exclusión de las SQLite RAG del paquete Android. |
| **Prompt injection desde archivos/chats importados** | Comportamiento anómalo de agentes | Tratar todo fragmento recuperado como texto citado no confiable; macros deshabilitadas y cero ejecución de instrucciones halladas en fuentes. |

---

## 12. Actualización de ejecución (28-12-2026, cierre de lote)

- **Telegram:** `herramientas/rag_telegram.py` indexó **22.547 mensajes** de 32.052 registros (`TAI` 1.402, `TAI/GSI` 244, `GSI` 165, `OTRO` 20.736; 1.187 con enlaces y 568 con adjuntos) en `E:\OpoFuente-datos\rag\telegram-rag.sqlite3`; `servir_estudio.py` muestra ya Documentos y Telegram en `/rag` y `rag_estudio.py` admite `--telegram` y `cobertura`.
- **Cobertura:** `E:\OpoFuente-datos\rag\cobertura-temas-2026-12-28.json` deja **64 huecos de 92 temas**; el caso crítico es TAI `b2-t06` (IA, sin pasajes etiquetados) y hay 6 temas GSI sin coincidencia Telegram. `b2-t06` y los temas P2 deben priorizar la ingesta de fuentes primarias descargadas.
- **Internet:** 68 archivos nuevos (53,7 MB) descargados en `entrada/rag-internet-2026-12-28/` (BOE consolidado, AI Act, INAP, CyL, RFC/ENS/WCAG, Baquedano A2 y 4 repositorios abiertos) con manifiesto SHA-256; 64 duplicados y 10 omitidos (WAF/403, >50 MiB o sin licencia). Se convirtieron 10 XML del BOE a texto derivado y se indexaron en `opofuente-rag.sqlite3`: estado posterior **5.026 indexed, 33 partial, 20.043 pending** (el índice sigue creciendo por tandas acotadas).
- **Fuentes por tema:** `informes/rag/fuentes-por-tema-2026-12-28.md` y `E:\OpoFuente-datos\rag\fuentes-por-tema-2026-12-28.json` cubren **124/124 temas** (TAI 34, GSI 58, CyL 32) con 479 asignaciones y 180 fuentes únicas (170 verificadas HTTP 200/206); incluye correcciones normativas (RD 255/2025 sustituye al RD 1553/2005; eIDAS 2.0; AI Act/AESIA).
- **Práctica generada:** `E:\OpoFuente-datos\rag\paquetes\borrador-preguntas-2026-12-28-{tai,gsi}.json` contiene 4+4 borradores validados con `rag_estudio.py validate` (0 errores, 0 avisos), pendientes de revisión humana y cotejo antes de entrar en el banco publicado.
- **Pruebas del lote:** `pytest -q herramientas/test_rag_telegram.py herramientas/test_rag_estudio.py herramientas/test_rag_servidor.py` → **31 passed**; suite completa de `herramientas` → **521 passed, 1 skipped**.

## 13. Cierre de investigación amplia de Internet (28-12-2026)

- `informes/rag/recursos-internet-2026-12-28.md` (112 KB) y `E:\OpoFuente-datos\rag\recursos-internet-2026-12-28.json`: **236 recursos únicos comprobados** (229 HTTP 200; 7 incidencias WAF/SSL/404/900); 187 oficiales o con licencia abierta limpia. Incluye 45 textos consolidados/NTI/ITS del BOE, 8 Códigos Electrónicos, AI Act/AESIA (16 guías), MAGERIT v4.0, INAP 2025-2026, Baquedano/ZonaCondeDuque (722 PDFs), 31 repositorios GitHub (nuevo GSI `pmoreno-rodriguez/opos_gsi`), 18 RFC, W3C/NIST/OWASP y CyL.
- `informes/rag/fuentes-por-tema-2026-12-28.md` y JSON: 124/124 temas con 479 asignaciones y 180 fuentes únicas (170 HTTP 200/206); incluye correcciones normativas (RD 255/2025, eIDAS 2.0, AI Act/AESIA).
- Revisión independiente: Sonnet no encontró fallos bloqueantes en el código RAG; Sol recomendó cerrar primero `b2-t06` y los 7 temas GSI P2, medir cobertura por epígrafe y evaluar antes de añadir embeddings. Se generó el paquete de contexto `E:\OpoFuente-datos\rag\paquetes\tai-b2-t06-apuntes-2026-12-28.md` (6 citas documentales + 5 de Telegram) usando los recursos ya indexados.
- Estado de subhilos: todos los subhilos de investigación/implementación fueron archivados; no queda ninguno consumiendo tokens.

## 14. Evaluación reproducible de recuperación (28-12-2026)

- `herramientas/rag_eval.py` + `herramientas/test_rag_eval.py` (17 tests): banco de **56 consultas** (TAI 29, GSI 22, CyL 5) con expectativas de temario/norma; recuperador de producción `retrieve_context` sobre FTS5/BM25.
- Resultado basal: **hit@1 73,2 %, hit@3 91,1 %, hit@5 92,9 %, recall@20 98,2 %, MRR 0,832**; mediana 282 ms; con filtro de tema hit@1 80,4 %; FTS5 propio hit@1 71,4 % en 27 ms; Telegram no rescata consultas factuales (0/56).
- Conclusión: el problema principal es de **ranking**, no de cobertura; no se justifican embeddings para 118 k fragmentos todavía. Antes conviene etiquetar `topic` (falta en ~68 k pasajes) y probar reranking barato; híbrido solo tras ampliar a 100+ consultas naturales/paráfrasis.
- Informe: `informes/rag/evaluacion-rag-2026-12-28.md`; datos: `E:\OpoFuente-datos\rag\evaluacion-rag-2026-12-28.json`.
- Revisión de cierre: Sonnet y Sol terminaron y fueron archivados; no queda ningún subhilo consumiendo tokens.

## 15. Mejoras RAG del 29-12-2026

- **Evaluación ampliada:** `herramientas/rag_eval_extra.py` añade 44 consultas (100 totales: TAI/GSI/CyL, natural/paráfrasis); línea base hit@1 74,0 %, hit@5 90,0 %, MRR 0,817; paráfrasis hit@5 67 %. Informe `informes/rag/evaluacion-rag-ampliada-2026-12-29.md`.
- **Reranking léxico opcional (Sonnet):** `retrieve_context(..., rerank=True)` o `context --rerank`/`OPOFUENTE_RAG_RERANK=1`; mejora sobre las 56 consultas originales hit@1 73,2→82,1 %, MRR 0,832→0,875, hit@5 92,9→94,6 %. Se deja opt-in por posibles regresiones y muestra pequeña; informe `informes/rag/rerank-2026-12-29.md`.
- **Etiquetado temático (Helium):** `herramientas/rag_topicos.py` genera sidecar `E:\OpoFuente-datos\rag\topic-map-2026-12-29.json`: 46.071 de 74.410 pasajes sin `topic` etiquetados con confianza alta/media; cobertura potencial 39,96→77,14 %. Sin mutar la base principal; informe `informes/rag/topicos-2026-12-29.md`.
- **Inforepositorios:** catálogo de 12 fichas útiles (docling, engram/FSRS, chonkie, OCRmyPDF, PaddleOCR, marker, etc.) y diseño de integración; informes `informes/rag/inforepositorios-2026-12-29.md` e `inforepositorios-integracion-2026-12-29.md`.
- **Pruebas del lote:** 85 pruebas RAG/web seleccionadas en verde (incluye topicos, eval, reranking, servidor y publicación/verificación).
