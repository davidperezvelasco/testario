# Relevo de Testario

**Instantánea del 7 de diciembre de 2026.** Proyecto de David en `E:\Proyectos\Opofuente`. La edición descrita corresponde al corte del 7 de diciembre de 2026 a las 21:30, hora de Madrid. El 8 de diciembre se trasladó el proyecto a su carpeta actual y se regeneró allí el paquete de estudio. Este documento sirve como contexto inicial para el coordinador y los agentes que continúen el proyecto. Las rutas relativas apuntan a la raíz del proyecto.

## 1. Qué es y para quién se hace

Testario es una academia personal para preparar **Técnicos Auxiliares de Informática de la Administración del Estado (TAI, C1)** y **Técnico de Soporte Informático de Castilla y León**. Sus tres vías principales son el estudio por temas, la práctica interactiva y los supuestos. El ordenador de David aloja el fondo, la edición web y el servidor de sincronización. La tablet Android es el dispositivo habitual de estudio y debe poder utilizar la biblioteca completa fuera de casa.

David tiene formación universitaria en informática. Su método consiste en abrir un tema, hacer muchas preguntas, consultar el apartado pertinente cuando duda, contestar, entender la corrección y seguir. Quiere cubrir la mayor parte posible del banco antes del examen, con pocas repeticiones tempranas y repasos de fallos o dudas cuando correspondan. Una explicación debe ayudar a resolver también una pregunta parecida. El temario es abierto, por lo que las prioridades históricas orientan el tiempo de estudio y la cobertura debe mantenerse amplia.

Se trabaja en tres niveles de lectura. El repaso rápido muestra reglas, esquemas, ejemplos y trampas frecuentes. La lectura de estudio desarrolla lo necesario para entender y aplicar. El PDF de referencia conserva la profundidad, los anexos y el material ampliado. David quiere pasar por las dos primeras capas con rapidez y abrir la tercera desde una pregunta cuando haga falta. La longitud del PDF completo y la de la lectura recomendada son medidas distintas.

## 2. Peticiones de David que siguen vigentes

- **El flujo principal es estudiar haciendo preguntas.** Test por tema, por bloque y generales, exámenes completos, tandas nuevas, tarjetas rápidas tipo Anki, repaso y supuestos. En un tema debe haber un banco del que sacar varias tandas. Los filtros de conceptos deben seguir el programa, bloque y tema elegidos. Las preguntas equivalentes comparten progreso cuando está acreditado que son la misma práctica.
- **Una explicación cuenta el porqué.** Definir siglas y conceptos que se usan, explicar la regla o el mecanismo, aportar un ejemplo o un cálculo y distinguir la alternativa razonable que puede confundir. Usar negrita, pasos o un esquema cuando ayuden. Remitir al apartado concreto del PDF. El ejemplo de UDDI representaba un problema de todo el banco. También se puso como ejemplo GQL, para el que importa entender la relación entre el lenguaje, los grafos de propiedades y la norma ISO que cita el enunciado.
- **La tablet se usa en horizontal.** Deben caber pregunta, corrección y acceso al PDF de un vistazo. El examen queda a la izquierda y el visor PDF a la derecha cuando se abre. El visor debe mostrar la maquetación original, permitir pellizcar para ampliar, desplazamiento continuo de página en página, encajar la página y volver al apartado original. Una sola barra, que se esconde durante la lectura. El menú de tres puntos se cierra al pulsar fuera. David quiere densidad útil, tarjetas de tema más compactas por bloque y poco texto de interfaz.
- **Supuestos para aprender a razonar.** Poder leer el contexto, ver los datos relevantes, plantear una solución, consultar apuntes, responder, entender los pasos y comprobar el resultado. Poder salir y retomar sin entregar. Distinguir Desarrollo, Sistemas y Soporte CyL. En el listado de estudio importan el número, el título y el itinerario. La procedencia se conserva en sus fichas y en el desplegable de fuentes.
- **Temarios aprovechables.** Reorganizar, sintetizar y enriquecer con lo que aporten los materiales cotejados, conservando los detalles que cambian una respuesta. Ampliar esquemas, resúmenes y ejemplos propios a partir de las fuentes, con formatos consistentes. David valoró el estilo de Alfón y el material de GitHub. Este último se preparó concepto a concepto a partir de documentación de fabricantes y estándares. Al revisar una nueva fuente, incorporar novedades útiles en temarios, esquemas, tests y supuestos, con su destino documentado.
- **Android y biblioteca completa.** En la misma Wi-Fi que el PC, la APK debe descubrir el servidor y descargar las actualizaciones de la biblioteca. David prefirió tener el material completo si cabe, en lugar de gestionar paquetes a diario. El navegador conserva paquetes seleccionables. La lectura y la práctica deben funcionar después sin red, con el progreso local disponible.
- **Fuentes y actualización.** Recibir archivos arrastrados y enlaces, comprobar si ya se procesaron, clasificar por oposición, bloque, tema y tipo, y conservar la trazabilidad hasta el destino. Cotejar también las fotos, tablas, esquemas y PDFs que ya están archivados. Mantener el listado único de recapturas de ADAMS para cuando David vuelva a pedirlo.
- **Investigación de exámenes.** Buscar cuadernillo, plantilla, rectificaciones y práctico, especialmente de TAI y CyL. Aprovechar las preguntas técnicas transferibles de otros C1, ayuntamientos, universidades, diputaciones y servicios de salud. La normativa local se conserva con su examen y debe mantenerse fuera de la práctica de TAI/CyL cuando no corresponda. Dar peso a exámenes recientes y a las novedades sin perder la profundidad del programa abierto.
- **Trabajo continuo y en paralelo.** David no quiere redirigir a los agentes cada pocos minutos ni copiar sus partes. Cada agente escribe resultados y bloqueos con rutas, IDs y recuentos en Markdown. La preferencia más reciente fue usar **Hydrogen y Haiku** para seguir mejorando el contexto y las explicaciones de todas las preguntas. Ha usado también Claude Code Sonnet u Opus y Anti-Gravity Neon para revisiones de temario, interfaz y estudio. GLM quedó en espera.

Las dos últimas instrucciones de continuidad fueron «usa hydrogen y haiku para continuar mejorando contesto y explicaciones de todas las preguntas» y «Continúa con la tarea, se quedó a la mitad porque se acabaron los tokens […] continúa con todo lo que quede». El encargo actual es llevar el contexto y el estado del proyecto a otro entorno con varios agentes simultáneos.

## 3. Qué funciona en la edición actual

| Área | Estado |
| --- | --- |
| Estudio | Inicio, filtros por programa/bloque/tema/concepto, tandas nuevas, tarjetas rápidas, práctica continua, orden aleatorio o por actualidad, mezcla de temas, preguntas afines, repetición de fallos y pista antes de contestar. |
| Corrección | Enunciado, respuesta elegida y correcta, explicación principal, opciones completas, profundización, definiciones y fuentes. La clave muestra su procedencia y estado. Marcado de dudas y erratas. |
| Visor y temario | Biblioteca con repaso, lectura y referencia. Visor PDF.js con páginas continuas, zoom por gesto, índice, búsqueda, ajuste, modo de texto opcional, ampliación que conserva la posición y apertura al apartado si está cotejado. La barra se puede ocultar para dar más espacio al documento. |
| Supuestos | Con enunciado, guía y ruta de resolución cuando están disponibles. Salida con guardado, continuación, explicación por pregunta y práctica escrita con soluciones orientativas desplegables. |
| Simulacros | Banco de exámenes por organismo y año, enlaces a originales y plantillas, salida sin entregar con el reloj en marcha y corrección con las penalizaciones configuradas para el examen. |
| Prioridades y agenda | «Qué estudiar», estadísticas por series de examen y recencia, conceptos frecuentes y señales del progreso propio. Buscador de exámenes y agenda con enlaces a convocatorias. |
| Progreso | IndexedDB para intentos, correcciones y repaso con FSRS. Hay estado de sesión en almacenamiento local. Exportación e importación desde «Mi progreso». El historial pertenece al origen del navegador o a la instalación Android. |
| Descargas | 211 paquetes catalogados en el índice web. La APK sincroniza la edición completa desde el PC por Wi-Fi, comprueba la huella y aplica la versión en Inicio. Conserva la edición anterior mientras descarga. |

[Guía de la academia](ESTUDIO.md) · [Diseño de estudio y métricas](informes/diseno-de-estudio-y-metricas.md) · [Capturas y pruebas de tablet](informes/practica-tablet)

### Cifras verificadas en la edición del 7 de diciembre

| Métrica | Valor y significado |
| --- | --- |
| Registros publicados en los fragmentos de test | 21.207, incluidas filas de consulta y sin clave verificada. |
| Preguntas puntuables de test | **15.774**, de las que **15.716** pertenecen al ámbito de práctica tras excluir 58 de otros programas. **Cero puntuables sin explicación** en este corte. |
| Preguntas de supuesto interactivo | **1.698** en **100** supuestos. Todas las puntuables tienen explicación. |
| Práctica escrita | **264 ejercicios** de **40 supuestos escritos**, con solución orientativa. |
| Exámenes, figuras y glosario | 243 fichas de examen, 127 archivos de figura publicados y 647 entradas de glosario. Las fichas de examen incluyen selecciones y registros documentales. |
| Biblioteca | 66 temas oficiales, **34 TAI** y **32 Soporte CyL**. Aparte están las lecturas abreviadas y las colecciones originales. |
| Temarios de TAI | 654 páginas de lectura de estudio y 4.702 páginas de referencia según el índice de esta edición. |
| Temarios de Soporte CyL | 313 páginas de lectura de estudio y 3.067 páginas de referencia. |
| Calidad editorial pendiente | 321 explicaciones de hasta 14 palabras, 1.112 preguntas de test sin enlace a un tema PDF y candidatos a revisar por siglas tanto en test como en supuestos. Son indicadores automáticos. La calidad final requiere leer la pregunta y su explicación. |
| Publicación | ZIP de **132,8 MiB**, con los 66 PDF enlazados. APK Android **1.3.1**, código 7, paquete `es.opofuente.tablet`. |

El número de registros con campo de respuesta, el de preguntas utilizables y el de claves que proceden de una plantilla oficial tienen denominadores distintos. El índice distingue claves definitivas, provisionales, cotejadas con fuente, de autor, propuestas y prácticas. Para medir la cobertura actual, consulta el índice activo en cada ejecución. Los informes antiguos pueden mostrar la misma cifra con otra definición y en otra fecha.

[Auditoría de explicaciones](informes/auditoria-explicaciones-estudio.md) · [Cola por ID](informes/cola-explicaciones-estudio.tsv) · [Cobertura de edición](informes/cobertura-estudio.json) · [Preguntas sin tema PDF](informes/cobertura-temario-preguntas.json) · [Páginas por tema, corte del 6 de diciembre](informes/paginas-temario-tai-cyl.md)

## 4. Programas, fuentes oficiales y qué se pregunta

### TAI

El programa vigente sigue el anexo V de la convocatoria que se publicó el 26 de noviembre de 2026. El primer bloque de la prueba es de hasta 80 preguntas teóricas. La práctica es de hasta 20 preguntas sobre **uno** de los dos itinerarios, **II + III** o **II + IV**. Ambos itinerarios necesitan el bloque II. La ficha de convocatoria y la agenda deben refrescarse con el INAP y el BOE cuando haya novedades. Conviene distinguir las series de 2023, 2024 y convocatoria 2025 del temario publicado en noviembre de 2026.

| Tema | Novedad ya incorporada |
| --- | --- |
| I.7 | Reglamento europeo de inteligencia artificial, relación con protección de datos y su adaptación al marco español. |
| I.8 | Esquema Nacional de Seguridad (ENS), Esquema Nacional de Interoperabilidad y guías CCN-STIC serie 800. |
| II.2 | Elementos de videoconferencia. |
| II.6 | Tema nuevo completo de fundamentos de IA, tecnologías y aplicaciones, uso responsable y riesgos, inteligencia de negocio, cuadros de mando, procesamiento transaccional y analítico (OLTP y OLAP). |
| III.9 | Metodologías clásicas y ágiles, integración continua, herramientas y aplicaciones. |
| IV.3 | Nube, IaaS, PaaS y SaaS, nubes pública, privada e híbrida, junto a correo, contenedores y microservicios. |

El libro fotografiado de los bloques I y II terminaba en II.5. Para II.6 se trabajó con el programa nuevo, documentación primaria y aportaciones recientes de Telegram y GitHub. La lectura de ese tema se mantuvo en 17 páginas en el corte documentado. Para el ENS se toma como marco el Real Decreto 311/2022 y se identifican las versiones de las guías. El catálogo conserva referencias históricas, con su fecha.

[Convocatoria de TAI, anexo V](https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24839) · [Cobertura de las novedades](informes/cobertura-convocatoria-tai-2026.md) · [Catálogo CCN-STIC serie 800](https://www.ccn-cert.cni.es/es/series-ccn-stic/800-guia-esquema-nacional-de-seguridad)

### Castilla y León y recurrencia

El programa de **Soporte Informático** tiene 32 temas. Contiene normativa y organización propias de CyL y materias de soporte como puesto, sistemas, redes, ofimática, directorio y gestión de servicios. Hay material del Estatuto, Ley 3/2001, Ley 7/2005, convenio colectivo, igualdad, prevención, accesibilidad, propiedad intelectual e ITIL. En el catálogo hay también un programa de Técnico Superior de 80 temas y uno anterior de 81, con sus etiquetas, que sirven como contexto y fuente de ejercicios. La meta de David en CyL es Soporte.

La recurrencia se calcula sobre enunciados diferenciados, con conteo por series y por año de examen cuando consta, tratando por separado TAI, CyL, ADAMS y otros C1. Se controla el doble conteo entre modelos, se retiran anuladas y se señalan casos revisados. Es un criterio empírico de prioridad sujeto a la muestra y al vocabulario. Combinar presencia en exámenes de la propia oposición, recencia, novedades del programa, itinerario elegido y fallos personales.

[Programas normalizados](biblioteca/programas) · [Recurrencia por concepto y ejemplos](informes/recurrencia-preguntas.md) · [Ediciones y plantillas comprobadas](informes/investigacion-examenes-c1.md)

## 5. Qué se ha ingestado, cotejado y catalogado

### Fondo local, Drive, Telegram, descargas y Anki

- **Drive y bruto local.** Se trabajó con el volcado de Drive, `E:\bruto`, materiales del Escritorio y de Descargas. El inventario inicial registró 20 archivos ZIP, cuatro exportaciones y 14.056 apariciones, con 286 grupos candidatos a repetición entre orígenes por tamaño y CRC. El inventario maestro del 1 de diciembre subió a 19.822 entradas de archivo, 4.197 dentro de ZIP, 317 registros web, 1.385 grupos idénticos por SHA-256 y 1.219 grupos candidatos por CRC32. Estos cortes conservan ubicaciones repetidas e incluyen material de distintos tipos.
- **Cuatro exportaciones de Telegram.** Se registraron páginas HTML, adjuntos, imágenes, mensajes, origen y huellas. Se revisaron muestras sin reducir toda la cola al primer cribado. Hubo esquemas y preguntas de IPv4, IPv6, OSI/TCP-IP, WSDL, UML, CCN-STIC, SQL, REST, almacenamiento y otros temas que acabaron en temario, glosario o preguntas. Hay miniaturas identificadas y muchas imágenes pendientes de cotejo de contenido. Los chats exportados son el fondo local disponible. El proyecto no contiene una conexión activa comprobada con el grupo de Telegram y sus subgrupos.
- **Escritorio, Descargas, `12-11`, `28-11` y Telegram Desktop.** Se cruzaron con el bruto y con el fondo. Al redactar este relevo, `E:\bruto` y `C:\Users\David\Downloads\28-11` están vacíos. Telegram Desktop conserva tres ficheros conocidos, el anuncio docente `Copia de DOC-20261112-WA0004.pdf` y el PDF especializado de SOROLLA2 con su pregunta suelta `Pregunta 11.docx`. Esa pregunta coincide con la página 4 del PDF. Los demás hallazgos, retiradas y documentos administrativos se localizan en el registro de cada pasada.
- **Anki.** Se extrajeron y normalizaron mazos, se cotejaron variantes y se compararon `Todos los mazos.txt` y el `.colpkg` de `12-11`. Este par tiene 3.499 notas equivalentes entre formatos. El cruce con el banco tenía 3.200 coincidencias completas, 128 variantes de enunciado, 94 opciones distintas, 70 sin coincidencia y siete claves distintas en ese informe. Claude documentó 3.157 preguntas explicadas del banco editorial de Anki, con 13 claves corregidas, 41 dudas y tres obsoletas. Su parte reportó 6.622 preguntas de cuatro bancos en la biblioteca de esa etapa. Esos recuentos pertenecen a los lotes de trabajo y se solapan con el banco actual.
- **Archivo `borrar`.** Las retiradas se registran en `borrar/INDICE.tsv`, con ruta anterior, copia de trabajo y huella cuando consta. El cotejo del 29 de noviembre verificó otra copia byte a byte para 10.373 archivos físicos. En ese informe, 8.815 entradas de imagen aún carecían de cotejo inicial y 1.377 archivos físicos tenían lectura sin publicación demostrada. El cribado posterior leyó 8.540 huellas de imágenes y señaló 151 posibles láminas para una primera lectura. Se revisaron también miles de relaciones de miniaturas y originales. En esta máquina `borrar` ocupa aproximadamente 23,3 GiB. Su nombre refleja la intención de David de revisar y poder limpiar más adelante. Es un archivo que se debe trasladar o preservar como parte del fondo.

**Estados de una fuente.** Inventariado significa que se conoce el archivo y su procedencia. Identidad comprobada significa que existe la misma copia o que se documentó la relación entre variantes. Lectura significa que hay extracción, OCR o revisión visual. Cotejo significa que se verificaron contenidos y claves. Publicación trazada exige vincular el material con un tema, página, figura, pregunta, supuesto o recurso de la aplicación. Mantener esos estados separados permite evitar reprocesar y también detectar material desaprovechado.

[Inventario maestro](informes/inventario-recursos.txt) · [Limpieza local](informes/limpieza-recursos-locales.md) · [Última tanda de Telegram Desktop](informes/telegram-desktop-30-11.tsv) · [Revisión del material archivado](informes/revision-material-archivado-29-11.md) · [Índice de originales retirados](borrar/INDICE.tsv)

### ADAMS, OCR y fotos por repetir

Los originales de los libros escaneados viven en **`E:\Armadanzas\escaneo-libros\data\books`**, fuera de la carpeta de la academia. Los lotes principales son `bloque1y2`, `bloque3`, `bloque4`, `cuestionarios` y `sup4`. También hay lados o pasadas alternativas como `4-der-bueno`, `4-izq`, `4.1`, `4-der` y fotogramas de `tema-01-03`. Una toma puede contener dos folios y los renderizados pueden incluir duplicados. Se usan el número impreso y las tomas vecinas para resolver saltos.

| Lote | Recuento del informe de visión |
| --- | --- |
| `bloque1y2` | 396 fotos y 697 páginas renderizadas con OCR orientado. |
| `bloque3` | 424 fotos y 709 páginas renderizadas. El manifiesto de ese corte marca 63 para revisión. |
| `bloque4` | 560 fotos y 560 salidas de OCR, con 18 para revisión en ese manifiesto. |
| `cuestionarios` | 297 fotos, con transcripción local y lotes de contrastes por imagen y solucionario. Hay tests por tema, parciales y simulacros. |
| `sup4` | 117 fotos y 207 páginas renderizadas, con índices separados de enunciados y soluciones. |

El programa de OCR conserva las imágenes, los recortes, el texto y sus huellas. Se segmentaron pliegos y se cotejaron formularios, opciones, plantillas y figuras. Se publicaron preguntas de cuestionarios de todos los bloques y selecciones de supuestos, recuperando folios que parecían faltar en la salida de OCR. El informe de cobertura de la última publicación registra 516 entradas de OCR cotejadas en su contador, que no equivale al número de folios fotografiados.

Los dos cuadernos cotejados de supuestos tienen **20 casos cada uno**, Desarrollo y Sistemas, con sus enunciados y soluciones localizados en el corte de recapturas. Ello no significa que estén publicados los 40 casos completos, ni que todas sus claves sean válidas. Hay casos publicados completos y otros con exclusiones documentadas. El informe de visión describe caso por caso, con pliegos, posiciones, figuras y soluciones. La última corrección directa de una foto fue el ejercicio 31 de Sistemas, caso 13, impresa 127. La fuente dice `ls -trl`, con ele minúscula, y el OCR la confundió con una i.

El listado vigente que David quiere guardar para más adelante registra **21 folios impresos en 11 tomas**.

| Tomo y tema | Páginas impresas |
| --- | --- |
| Bloques I y II, I.7 | 7-14 y 7-15, 7-26 y 7-27, 7-34 y 7-35, 7-40 y 7-41, 7-46 y 7-47. |
| Bloques I y II, I.8 | 8-4 y 8-5. |
| Bloques I y II, II.4 | 4-10 y 4-11. |
| Bloque III, III.3 | 3-46 y 3-47. |
| Bloque III, III.6 | 6-8 y 6-9. |
| Bloque IV, IV.6 | 6-23. |
| Cuestionarios, Simulacro 4 | 486 y 487, enunciados 10–19. El solucionario está localizado. |

Los avisos antiguos sobre páginas 6–8 de `sup4` y claves de ciertos casos quedaron superados por el cotejo de tomas alternativas en el listado vigente. Actualizarlo únicamente tras comparar contra los originales. David dijo que hará las fotos más adelante.

[Estado visual de ADAMS](informes/estado-vision-adams.md) · [Listado de recapturas y salto entre tomas](informes/recapturas-adams.md) · [Cobertura de Cuestionarios](informes/cobertura-cuestionarios.md)

### Simulacros de las pastillas, colecciones y repositorios

- **Pastillas y Píldoras Pony.** Hay ediciones azul, roja, arcoíris, verde, amarilla, negra y violeta, con copias de Drive, Telegram y RAR. El catálogo identifica el cuadernillo, edición y solucionario por sección. Azul v2 aportó 19 preguntas de Sistemas. Amarilla aportó 18 de Desarrollo y 18 de Sistemas. Negra aportó 19 de Desarrollo y 20 de Sistemas. Violeta aportó 48 preguntas de la selección técnica y 15 del práctico. Roja, Arcoíris y los dos prácticos de Verde tienen cotejos de plantilla o numeración pendientes según el registro. Las apariciones en simulacros y bancos conservan su numeración aunque el ejercicio sea equivalente. [Catálogo de pastillas](informes/catalogo-pastillas-estudio.md)
- **Colección de Telegram de @PERDIDO.** Son cuatro PDF de Ismail Haddouche Rhali, incorporados el 5 de diciembre. Apuntes de 1.170 páginas, resúmenes de 69, cuadernos de test de 618 y supuestos de 126. Los cuatro originales están disponibles en local, con licencia CC BY-NC-SA 4.0, índice por folio y procedencia. Se extrajeron 3.400 enunciados de test y 300 de 15 supuestos de Desarrollo con sus claves. El parte de integración registra 3.332 preguntas interactivas y 68 equivalencias de test. Se integraron lecturas y adaptaciones por tema, con folios originales desde la app. [Colección y licencia](informes/coleccion-telegram-tai-2026/LEEME.md) · [Parte por capítulo](informes/coleccion-telegram-tai-2026/estado-integracion.json)
- **GitHub de Ismail Haddouche.** La revisión local registrada es `ab7f7738477521465c2d298953714a53affc13d5`. El material de GitHub se integra por tema con su licencia MIT. El último parte cruzó 34 capítulos, 3.400 posiciones de test y 15 casos. Publica **1.106 preguntas de test de esta vía, todas explicadas**, y registró 2.294 equivalencias que evitan duplicarlas. Los 300 ejercicios de los casos enlazan a los casos existentes cuando proceden, en vez de contar dos veces las dos ediciones. El parte enumera 103 figuras asociadas. Tratar GitHub y los cuatro PDF de Telegram como fuentes con licencias y rutas distintas aunque compartan autor y contenido. [Repositorio](https://github.com/ismailhaddouche/TAI_OEP_2026/tree/main) · [Cotejo por tema](informes/aporte-haddouche.json)
- **Otros recursos de temario y bancos.** Se usaron Alfón, gabrilov, PreparadorTAI, «TAI repaso», estudiatai, eTests y el banco de AcidClaw. Hay copias de varios proyectos en `biblioteca/fuentes/github`, incluidos `acebr0n__temario-tai-age-2026`, `AlexMolina08__tai`, `AlonsoVine__tai-estudio`, `diego233l__TAI`, `MiguelJiRo__Oposinator-TAI`, `Rudedev1__Examenes-GSI-TAI` y `viersik__Temario-TAI`. Buscar el origen y el estado por recurso antes de volver a extraer. En la edición de estudio se aprovecharon láminas de IPv4, HTML/CSS, REST, SQL, redes, UML y otros ejemplos. [Fuentes por tema](biblioteca/programas/fuentes-por-tema.json) · [Copias de GitHub](biblioteca/fuentes/github)

### Exámenes, plantillas y convocatorias complementarias

- Se exploró [Baquedano, grupo C](https://www.baquedano.es/grupo_C.html) y se catalogaron 259 enlaces a PDF en el corte original, con 258 localizados y uno con 404. Hay pares de cuadernillo y solucionario, a veces mezclados en un PDF y a veces con claves atribuidas a IA. Queda cosecha parcial, comprobación de parejas y selección técnica. [Pares registrados](informes/pares-baquedano.json)
- [Astrocuestión](https://artulance.github.io/astrocuestion/) tenía 59 tests localizados. Se extrajeron 1.348 preguntas de cuatro opciones en 56 páginas y quedaron tres páginas de formato por revisar. El campo `source_key` recoge la respuesta del sitio. El banco principal usa selecciones cotejadas. [Índice local](datos/fondo/astrocuestion.json)
- Hay series de INAP, con originales, modelos, rectificaciones y prácticos de TAI. Se revisaron de forma diferenciada 2023, 2024 y convocatoria 2025 celebrada en 2026. El modelo A definitivo de 2024 se usa como referencia de recurrencia, y el modelo B se cruza por equivalencia. [Cotejo TAI 2024](informes/tai-2024-cotejo.json)
- Para **Soporte CyL** se catalogaron pruebas y plantillas de 2007, 2009, 2016, la aplazada de febrero de 2022, promoción de 2025 y pruebas de 2026, incluido material escrito. El primer ejercicio de 2026 tiene selección de 80 con plantilla definitiva. La prueba escrita de septiembre de 2026 tiene soluciones orientativas. La investigación cubre además **Sacyl**.
- Entre los C1 complementarios están Valladolid, Alcalá, Alicante C11/25, Zaragoza capital y Universidad de Zaragoza, Diputaciones de Zaragoza y León, Madrid, Cartagena, Lleida, Vitoria, Murcia, Navarra, Burriana, Granada, Guadalajara, Parlamento de Andalucía, SESCAM, SAS, Universidad de Sevilla, UC3M y CSIC de Ciencia de Datos. Hay casos con cuestionario, plantilla y selección publicada. Otros están en búsqueda o consulta documental. El informe recoge cada órgano, año, ejercicio, enlace y exclusión. Ejemplos de recuperación reciente son las 90 adaptaciones de Alcalá, las selecciones de Alicante y los prácticos de Cartagena, Navarra y CSIC. Elche, Carmona, el expediente de Universidad de Extremadura y alguna plantilla de Sacyl figuran con huecos concretos.

Para todos estos materiales, comprobar organismo, turno, año, ejercicio, modelo, número impreso, reserva, plantilla y posibles rectificaciones. Algunas claves erróneas eran desplazamientos de número, de columna o de alternativa, especialmente al extraer PDFs a dos columnas. Conservar el cuadernillo y, cuando se retenga un ejercicio, dejar el motivo. [Investigación de exámenes completa](informes/investigacion-examenes-c1.md) · [Fuentes oficiales archivadas](biblioteca/fuentes) · [Fichas incorporadas por examen](datos/fondo/aportes/examenes)

## 6. Qué se mejoró en las últimas rondas

### Estudio, biblioteca y tablet

La app pasó de explicaciones y volcados extensos a correcciones breves con profundización, glosario y acceso al folio de teoría. El banco trabaja con filtros dependientes, práctica continua, prioridad de preguntas nuevas, repaso, simulacros y supuestos que se pueden abandonar y continuar. Se reorganizó la biblioteca por programa y bloque y se separó la lectura breve de la referencia completa. Se reemplazó la lectura de PDF de página aislada por desplazamiento continuo y zoom táctil, y el visor fue perdiendo barras redundantes. Hay informes de revisión con Neon y Opus y comprobaciones de navegador, emulador y Android. La APK 1.3.1 estaba instalada en la tablet en una verificación anterior. La última edición de contenido se comprobó en navegador y ZIP. Queda confirmar en la tablet física que esa edición concreta se sincroniza y se activa.

### Última revisión con Hydrogen y Haiku

1. Se añadió un flujo por lotes que conserva ID, enunciado, opciones, clave, código, figura o contexto disponible, tema, fragmento de apuntes y huella del texto previo. Hydrogen propone y Haiku contrasta resolviendo la pregunta sin recibir el índice de clave de partida. Se conservan los resultados de ambos. La capa de publicación comprueba la identidad de la pregunta y el texto previo para evitar aplicar un resultado desactualizado. Los desacuerdos se retienen para contraste.
2. Se publicaron **1.282 explicaciones revisadas** de esa vía, **1.251** en test y **31** en supuestos. **981** de las de test cubrieron textos que faltaban. Las verificaciones con fuentes primarias se publicaron por separado. El corte empezó con 994 preguntas puntuables sin explicación y la auditoría terminó en cero. Se ampliaron definiciones en el glosario, con ejemplos como RDF, CORS, LLDP, FSMO, CVSS, IGMP, BPDU y SICRES.
3. En las seis preguntas detectadas de **UDDI** se fijó el apartado «UDDI, WSDL y SOAP con un ejemplo», página 4 de TAI III.6 en esta edición. Dos recuperaron clave y explicación por fuente. En el caso del hotel de la Xunta de 2009 se recuperó del original el esquema de tablas, claves y reglas de borrado, se añadió a nueve ejercicios y se rehabilitó la pregunta sobre borrado en cascada. Se separó el SQL largo del enunciado en las preguntas que lo necesitaban.
4. Se cotejaron claves individuales con BOE, EUR-Lex, IETF, organismos de normalización y documentación de fabricantes. Ejemplos: niveles de C1, calendario del Reglamento de IA, SICRES 4.0, notificaciones, archivo de intercambios registrales, ENI, comisiones y normas autonómicas, codecs, modos de USB, PID 2 de Linux y XSL-FO. Se comprobaron también CARLA, el primer host asignable de una subred y la lectura de `ls -trl` en la foto de ADAMS.
5. Se detectó un fallo general de extracción en el cuestionario histórico de Constitución. En una comparación de **838 registros** aparecieron 268 discrepancias respecto al solucionario, que también contiene material antiguo. Tras la revisión directa inicial, el lote quedó en **249**. Se recuperaron los enunciados y las opciones completas y se cotejaron con el BOE. **157** se corrigieron o confirmaron con el artículo correspondiente, con **155** cambios de clave. **92** quedan apartadas con su evidencia y motivo mientras se resuelven. También quedaron aparte dos preguntas del Servicio Aragonés de Salud, promoción 2020, que el cuadernillo anotaba como anuladas.
6. La edición final pasó **243 pruebas de Python**, los **13 controles de publicación** sin problemas y una prueba de navegador de descargas, visor continuo, cierre del menú, tandas nuevas, consulta guiada, supuestos y simulacros. Se abrió el ZIP y se comprobó que contenía los fragmentos actuales, los 66 PDF y ejemplos de los cambios anteriores. Las pruebas de publicación siguen mostrando dos avisos históricos sobre etiquetas que filtra la app y ausencia de fichas candidatas de temario en esa instantánea.

[Auditoría de explicaciones](informes/auditoria-explicaciones-estudio.md) · [Lotes Hydrogen y Haiku](informes/revision-explicaciones-modelos) · [Cotejo de Constitución](informes/cotejo-constitucion/resumen.md) · [Incidencias que quedan fuera de práctica](datos/fondo/cotejo-hold.json)

### Ronda del 9 de diciembre por la tarde: supuestos a 20, visor y exámenes en el temario

1. **Supuestos.** Los 100 supuestos publican al menos 20 preguntas. [completar_supuestos.py](herramientas/completar_supuestos.py) añadió 561: 36 reservas oficiales no anuladas y 525 ampliaciones originales que la app marca como «Ampliación original del supuesto (no oficial)». Cada ampliación la redactó Hydrogen y la resolvieron a ciegas Haiku y Neon. Las ampliaciones nunca cuentan como clave oficial. Los supuestos del libro ADAMS son impresiones parciales de la fuente y por eso venían cortos. [probar_publicacion.py](herramientas/probar_publicacion.py) exige ahora 20 o más por supuesto.
2. **Temario.** Las cajas no se parten entre páginas y los títulos no quedan al pie ([opo.sty](biblioteca/plantilla/opo.sty)). Se añadieron «Repaso de un vistazo», esquemas más claros, iconos y cajas nuevas. Neon verificó las fichas añadidas desde el bruto y quedaron 150.
3. **Visor PDF.** Barra de scroll propia a la derecha y panel lateral con las preguntas que cayeron en las últimas siete convocatorias de TAI en la página que se lee ([examenes_en_temario.py](herramientas/examenes_en_temario.py), emparejamiento TF-IDF). Se descarga con el paquete del tema.
4. **Pendiente de esa ronda.** La segunda pasada de huecos del bruto (806 candidatas en 45 temas) no terminó porque la cuota de Gemini se agotó unas 90 horas desde el 9 de diciembre a las 14:50. Al volver, relanzar [ampliar_temarios_modelos.py](biblioteca/herramientas/ampliar_temarios_modelos.py), después [verificar_ampliaciones_neon.py](biblioteca/herramientas/verificar_ampliaciones_neon.py) con `--aplicar` y reconstruir los PDF. Hasta entonces no se puede afirmar que no quede material de los apuntes sin colocar. Parte: `informes/seguimiento-deepseek/parte-supuestos-visor-examenes-2026-12-09.md`.

### Ronda del 10 de diciembre: supuestos ADAMS completos (40 preguntas por caso)

1. **Qué cambió.** Cada cuaderno de ADAMS trae 20 supuestos con 40 preguntas cada uno (no 20 en total). Se retranscribieron desde las fotos los 20 de Desarrollo (`sup3`, tomo «Desarrollo de sistemas», fotos en `bloque3`) y los de Sistemas 07, 08, 10, 11, 14, 16, 19 y 20 (`sup4`). Los de Sistemas 01 a 06, 09, 12, 13, 15, 17 y 18 conservan su registro anterior. [Instrucciones de transcripción](informes/adams-transcripcion/INSTRUCCIONES.md)
2. **Flujo con control de calidad.** Un transcriptor (Haiku, o Sonnet si Haiku se niega por «derechos de autor»; con contexto de uso personal Sonnet sí transcribe) escribe `informes/adams-transcripcion/<lote>/NN.json`. [validar_transcripcion_adams.py](herramientas/validar_transcripcion_adams.py) exige 40 preguntas, 4 opciones, 40 soluciones y que la letra del solucionario case con el texto de su opción. Otro modelo resuelve a ciegas ([adams_ciego.py](herramientas/adams_ciego.py) `preparar`, `comparar`, `adjudicar`) y su acuerdo con la clave del libro ronda el 88-90 %. Un redactor escribe la explicación de las que coinciden (DeepSeek Flash o Haiku) y un adjudicador (Sonnet, que puede ver las fotos) decide las discrepantes, las retenidas y las que dependen de figuras: acepta (con `corrige` o `figura_md` si la foto lo demuestra) o retiene con motivo. [integrar_adams_registros.py](herramientas/integrar_adams_registros.py) escribe `datos/fondo/aportes/examenes/sup3-supuesto-NN.json` o `sup4-supuesto-NN.json`; los registros previos quedan en `informes/adams-transcripcion/registros-previos/` (el primero que se guardó no se pisa). Una pregunta sin explicación revisada, sin adjudicar, con figura sin transcribir, con una opción que remite a otras por su letra («a) y b)», se rompe al barajar) o con clave dudosa **no se publica, queda apartada con su motivo en `evidence.hold_reason`**.
3. **Resultado.** Desarrollo: 707 de 800 preguntas jugables, entre 34 y 40 por supuesto. Sistemas retranscritos: entre 30 y 37 de 40. El resto queda apartado con su motivo. Se encontraron claves erróneas del libro (por ejemplo `chkconfig --stat`, NAT con AH, `traceroute` usando PING, campo de 3 bits en MPLS), y se retuvieron en vez de corregirlas sin fuente. `sup-foto-N` se sustituye por su supuesto completo y las ampliaciones originales no se añaden a un supuesto completo. [probar_publicacion.py](herramientas/probar_publicacion.py) exige ahora los 40 supuestos de ADAMS, con contexto y explicaciones.
4. **Pendiente de esta ronda.** Sistemas 01 (falta la pregunta 31), 03 (5 apartadas) y 06 (4 apartadas) conservan su registro anterior. Simulacro 4 de cuestionarios, preguntas 10-19 (impresas 486-487), sigue sin fotos. La revisión de temarios con DeepSeek Flash y su verificación con Haiku están en `informes/revision-temario-modelos/`. [encargo-3.md](informes/seguimiento-deepseek/encargo-3.md) contiene el inventario del temario de ADAMS contra el propio.
5. **DeepSeek Flash desde esta máquina.** La delegación de T3 hacia OpenCode falla al registrar su servidor MCP (`opencode.mcp.add`). La CLI funciona sola: `opencode run "<mensaje>" --format json --pure -m deepseek/deepseek-flash -f prompt.txt`. El prompt largo va en un fichero adjunto; con `--dir` se fija el directorio y `--auto` permite que escriba ficheros. [revisar_temario_modelos.py](biblioteca/herramientas/revisar_temario_modelos.py) tiene el proveedor `deepseek`. Los prompts y salidas quedan en `informes/seguimiento-deepseek/ejecuciones/`. No tiene visión: transcripciones y adjudicaciones con fotos siguen siendo de Haiku o Sonnet.

6. **Temarios revisados el 10 de diciembre.** DeepSeek Flash revisó las 66 lecturas (191 hallazgos: 104 errores, 54 huecos, 33 esquemas, en `informes/revision-temario-modelos/deepseek-2026-12-10/`). [verificar_hallazgos_temario.py](biblioteca/herramientas/verificar_hallazgos_temario.py) hizo que Haiku comprobara los errores con la página delante y exigiera cita literal: confirmó 60 de 94. DeepSeek los aplicó a `tema.tex` (copia previa en `informes/seguimiento-deepseek/ejecuciones/respaldo-tex/`) y al revisar el diff se revirtieron cuatro cambios erróneos del revisor (RFC 9846 de TLS 1.3, fin de soporte de .NET 9, IEEE 754-2008 y una frase borrada en `cyl-e04`). Lección: **ningún cambio automático a un dato fechado entra sin revisar su diff**. La segunda pasada de huecos del bruto quedó en 308 fichas aceptadas (antes 150; `informes/ampliaciones-bruto/decisiones.json`), con DeepSeek proponiendo y Haiku comprobando que estén apoyadas, sean pertinentes y nuevas. Los 66 PDF y las 66 lecturas se reconstruyeron sin error. Quedan los hallazgos de tipo hueco y esquema (87) sin aplicar y los 34 errores rechazados o dudosos como registro.
7. **Explicaciones de supuestos revisadas.** DeepSeek marcó 49 explicaciones nuevas con matices, datos desfasados o contradicciones (`informes/seguimiento-deepseek/encargo-3/dudosas/`) y reescribió 42 sin cambiar nunca la respuesta correcta (copia previa en `ejecuciones/respaldo-json/`). El inventario de teoría de ADAMS frente al temario está en `informes/seguimiento-deepseek/encargo-3/inventario-*.md`; es una primera aproximación y exige cotejo antes de añadir nada.

## 7. Arquitectura y archivos que deben usar los agentes

| Ruta | Función |
| --- | --- |
| [app/estudio.html](app/estudio.html), [estudio.mjs](app/estudio.mjs), [estudio.css](app/estudio.css) | Cliente de estudio actual. Usa JavaScript modular, HTML y CSS, sin servidor de cuentas. |
| [estudio-pdf.mjs](app/estudio-pdf.mjs), [estudio-descargas.mjs](app/estudio-descargas.mjs), [estudio-sw.mjs](app/estudio-sw.mjs) | Visor PDF, paquetes y soporte offline del navegador. Se incluye PDF.js en `app/vendor`. |
| [estudio-progreso.mjs](app/estudio-progreso.mjs), [estudio-orientacion.mjs](app/estudio-orientacion.mjs), [estudio-recorrido.mjs](app/estudio-recorrido.mjs) | Datos de progreso, ayuda al aprendizaje, repaso e itinerario de práctica. Se integra `ts-fsrs`. |
| [app/estudio-datos/indice.json](app/estudio-datos/indice.json) | Índice que usa la app. Enumera bancos por bloque, práctica escrita, supuestos, exámenes, figuras, temas PDF y descargas. Los fragmentos tienen un hash en el nombre. Son productos del publicador. |
| [AndroidManifest.xml](android/AndroidManifest.xml), [MainActivity.java](android/MainActivity.java) | APK nativa con WebView, assets locales y sincronización de biblioteca privada. El progreso está en la instalación. |
| [biblioteca/lector](biblioteca/lector), [servidor_biblioteca.py](biblioteca/herramientas/servidor_biblioteca.py) | Lector y bandeja local de Claude. Acepta ficheros y enlaces públicos y permite asignarlos a tema y rol y reconstruir. Funciona con su propio servidor local en el puerto 8768. La academia principal y el ZIP son otro punto de entrada. |
| [biblioteca/programas](biblioteca/programas), [biblioteca/tex](biblioteca/tex), [biblioteca/pdf](biblioteca/pdf) | Programas, mapa de fuentes y repasos, LaTeX y los PDF. Se compilan con XeLaTeX. La lectura abreviada está en `biblioteca/pdf/lecturas`. |
| [datos/fondo/aportes](datos/fondo/aportes) | Aportes cotejados de exámenes, cuestionarios, CyL, preguntas, fuentes y temario. Los test de examen llevan metadatos de ejercicio, fuente, plantilla y número. |
| [datos/fondo](datos/fondo), [entrada](entrada), [borrar](borrar) | Catálogo, originales y extracciones, material nuevo, copias archivadas y trazabilidad. El proyecto de escaneo externo también aporta archivos. |
| [publicar_estudio.py](herramientas/publicar_estudio.py), [empaquetar_estudio.py](herramientas/empaquetar_estudio.py) | Generación del índice, fragmentos y ZIP privado. El publicador deduplica práctica y conserva las apariciones de los exámenes. |
| [app/index.html](app/index.html) y bancos históricos en `datos` | Academia anterior que aporta datos de origen y compatibilidad. La experiencia objetivo se comprueba en `app/estudio.html`. |

### Capas editoriales

- Un registro de test usa campos como `id`, `e` (enunciado), `o` (opciones), `c` (índice 0–3), `x` (explicación), `b` (bloque) y `t` (tema). También hay `pdfTopic`, `pdfSection`, `pdfHint`, `context`, `code`, `examOrder`, `reference` y estado y procedencia de clave. El contexto común de un supuesto pertenece al caso. El examen de origen y su solución se mantienen al publicar equivalencias.
- Las revisiones automáticas de texto viven en [explicaciones-revisadas.json](datos/fondo/aportes/explicaciones-revisadas.json) y se aplican mediante [explicaciones_revision.py](herramientas/explicaciones_revision.py). Las verificadas directamente con fuentes primarias viven en [explicaciones-fuentes-primarias.json](datos/fondo/aportes/preguntas/explicaciones-fuentes-primarias.json). Para cambios de enunciado, clave u opciones, usar [correcciones-editoriales.json](datos/fondo/aportes/preguntas/correcciones-editoriales.json) y respetar las rectificaciones del tribunal. Las dudas y exclusiones justificadas están en [cotejo-hold.json](datos/fondo/cotejo-hold.json).
- Los anclajes explícitos de PDF están en [vinculos-pdf-revisados.json](datos/fondo/aportes/temario/vinculos-pdf-revisados.json), con título exacto del apartado. Hay sugerencias automáticas de página y candidatos de reanclaje. Señalar una sugerencia como tal hasta ver el apartado.
- [revisar_explicaciones_modelos.py](herramientas/revisar_explicaciones_modelos.py) ofrece grupos `faltantes`, `breves`, `supuestos` y `todas`, tamaños de lote, paralelismo y recuperación de lotes. Se ejecutó con `gemini-4-hydrogen-low` vía `agy` y `claude-haiku-5-5` vía Claude Code. Las respuestas y decisiones quedan en [el directorio de revisión](informes/revision-explicaciones-modelos). [cotejar_constitucion_fuente.py](herramientas/cotejar_constitucion_fuente.py) recupera la transcripción del cuestionario, cruza el solucionario y usa evidencia del BOE. Su modo `--reanudar` recupera lotes fallidos del último cotejo.
- [catalogar_fondo.py](herramientas/catalogar_fondo.py), [extraer_fondo_estudio.py](herramientas/extraer_fondo_estudio.py), [inventariar_estudio.py](herramientas/inventariar_estudio.py) y los scripts de OCR de cuestionarios recuperan el fondo por huella y páginas. El proyecto ha usado Tesseract en castellano, RapidOCR, extracción PDF y revisión visual. Los candidatos y las transcripciones son insumos para las aportaciones verificadas.

## 8. Cómo abrir, probar y trasladar

### Acceso y construcción

- En el PC, abre [Abrir academia.bat](Abrir%20academia.bat). Usa `http://127.0.0.1:8765/app/estudio.html`. El lector con bandeja se abre desde [Abrir biblioteca.bat](Abrir%20biblioteca.bat) en `http://127.0.0.1:8768/biblioteca/lector/`.
- El acceso privado por Tailscale está documentado en [ESTUDIO.md](ESTUDIO.md). La edición servida se genera en [publicacion/opofuente-estudio.zip](publicacion/opofuente-estudio.zip). Usa el ZIP y no el directorio de trabajo como raíz en el servidor. El servidor local que entrega el ZIP escucha en el puerto 8766. El lector editorial se ejecuta en el 8768.
- Para Android, la [APK firmada](publicacion/opofuente-tablet.apk) se conecta al servicio privado de Wi-Fi del PC. [servir_tablet.py](herramientas/servir_tablet.py) con `--wifi` usa el puerto 8767 y la configuración de emparejamiento existente. La configuración, el certificado y la clave de firma están en el perfil local de Windows. Si cambia el PC que sirve la APK, revisar el emparejamiento y la firma. La construcción usa Java 17 y Android SDK 35. Dejar primero que se complete la descarga y comprobar en Inicio qué edición se activó. La APK fija el puerto 8767 (TCP y UDP). Si `servir_tablet.py --wifi` falla con WinError 10013, Windows tiene ese puerto en un rango reservado de Hyper-V (`netsh int ipv4 show excludedportrange protocol=tcp`, normalmente 8679-8778). Con administrador: `net stop winnat`, arrancar el servidor y `net start winnat`. Este equipo sí tiene `adb` (`C:\Android\Sdk\platform-tools\adb.exe`) y Android SDK (`ANDROID_HOME=C:/Users/David/AppData/Local/Android/Sdk`, `JAVA_HOME=C:/Program Files/Java/jdk-17`): con la tablet por USB se instala con `adb install -r` y se comprueba en el propio dispositivo. **La cáscara web de la APK (estudio.html, estudio.css, estudio.mjs y pdfjs) va dentro de la APK, en `assets/web`**, y la genera [compilar_tablet.py](herramientas/compilar_tablet.py): solo los datos y los PDF llegan con el ZIP. Un cambio de interfaz exige recompilar y reinstalar la APK (versión vigente 1.4.0, versionCode 8). Un cambio de datos solo exige empaquetar y que la tablet descargue.
- Para trasladar el historial, exportarlo desde **Mi progreso** en cada origen o dispositivo que lo tenga. Conservar la URL habitual cuando sea posible facilita que el navegador encuentre su IndexedDB. El ZIP de la academia contiene material de estudio, no el historial de David.

Flujo ordinario de una publicación, desde la raíz y tras integrar los lotes. La construcción LaTeX se ejecuta cuando cambia un tema. La extracción e inventario se ejecutan según las fuentes que hayan cambiado.

```powershell
python -B -X utf8 herramientas/publicar_estudio.py
python -B -X utf8 herramientas/auditar_explicaciones_estudio.py
python -B -X utf8 herramientas/probar_publicacion.py
python -B -X utf8 -m pytest -q herramientas
python -B -X utf8 herramientas/empaquetar_estudio.py --con-pdf
python -B -X utf8 herramientas/probar_descargas_tablet.py
```

Empaquetar va antes que la prueba de descargas porque esa prueba sirve el ZIP de `publicacion/`, no el directorio `app/`: con el orden contrario valida la edición anterior. Así se vio el 9 de diciembre que el ZIP no incluía el índice de exámenes del temario y que el service worker rechaza los ficheros de un paquete que no empiecen por `descarga-`.

Para modificar referencias o lecturas usa [construir_temario.py](biblioteca/herramientas/construir_temario.py) y [construir_lecturas.py](biblioteca/herramientas/construir_lecturas.py). Consulta su código y las opciones del trabajo antes de recompilar. Python 3.12 es el intérprete comprobado en este PC. La prueba de navegador usa Playwright y Edge. La prueba de la APK en la tablet necesita ADB y, para inspeccionar el WebView, una compilación con depuración. Los comandos anteriores forman el flujo verificado de publicación. Varios scripts históricos con prefijo `_` o lotes numerados son utilidades puntuales de reconciliación.

### Qué debe recibir el nuevo entorno

1. **Si corre en el mismo Windows**, abre `E:\Proyectos\Opofuente` como carpeta de proyecto y dale acceso de lectura a `E:\Armadanzas\escaneo-libros\data\books` para el carril de fotos. Ese es el camino más directo para continuar con los mismos archivos.
2. **Si corre en otra máquina**, copia el proyecto con el código, `datos`, `biblioteca`, `informes`, `entrada` y el índice de `borrar`. Preserva u ofrece acceso al archivo físico `borrar` y al proyecto externo de escaneo. La copia de las carpetas principales del proyecto suma más de **53 GiB** con fondo y archivo. En el corte actual, `datos` ocupa 28,5 GiB y `borrar` 23,3 GiB. Si el traslado es por fases, empezar por código, informes y datos editoriales y montar los originales donde los puedan consultar quienes cotejan. Revisar las rutas absolutas registradas en manifiestos y scripts al cambiar de unidad.
3. **Si solo se va a estudiar**, bastan el ZIP y, para Android, la APK y el servidor configurado. El ZIP privado tiene los materiales activos. Para editar, clasificar pendientes o reconstruir temas se necesita el espacio de trabajo.
4. El directorio activo es la raíz del [repositorio público de código](https://github.com/davidperezvelasco/testario). La biblioteca completa, el fondo y los artefactos de distribución se trasladan mediante una copia privada. Los clones de fuentes conservan sus propios historiales. Mantener fuera de cualquier carpeta pública las credenciales de modelos, claves de firma, emparejamiento, chats íntegros, información personal y originales sin permiso.

La propuesta de futura academia pública está en [despliegue-academia.md](informes/despliegue-academia.md). Contempla cuentas, autenticación, permisos, progreso compartido, exportación y borrado, y publicación de materiales con licencia. Es diseño pendiente. La edición actual es privada, con progreso local y sin autenticación individual de alumnos, base de datos de cuentas ni plataforma pública de pago.

## 9. Qué queda y reparto para varios agentes

Puede empezar más de un carril a la vez. Acordar qué archivos escribe cada agente y dejar un coordinador para integrar capas compartidas y ejecutar una publicación. Los agentes deben recalcular la cola con el índice actual antes de basarse en un parte antiguo.

| Carril | Trabajo prioritario | Evidencia y salida |
| --- | --- | --- |
| Explicaciones y claves | Seguir con las 321 candidatas breves, los términos que carecen de aclaración real y el resto de revisiones por calidad. Resolver las 92 de Constitución contra el artículo, reglamento o edición aplicable. Prioridad a materias recurrentes, cuestiones técnicas con varios distractores plausibles y al material de supuestos. | Lotes por tema, ID, texto previo, decisión y fuentes. [Cola de explicaciones](informes/cola-explicaciones-estudio.tsv) · [Cotejo de Constitución](informes/cotejo-constitucion) |
| Temario y PDF | Resolver las 1.112 preguntas de test sin tema PDF según el programa. Detectar primero cuestiones técnicas transferibles, añadiendo material cuando falte. Rehacer resúmenes y esquemas fáciles de repasar y conservar el desarrollo profundo. Revisar visualmente los PDF y anclar preguntas al folio preciso. | Mapa de pregunta, tema, apartado y página. Compilar y comprobar las referencias y la legibilidad horizontal. [Cobertura PDF](informes/cobertura-temario-preguntas.json) · [Mapa de fuentes](biblioteca/programas/fuentes-por-tema.json) |
| Fondo documental y ADAMS | Seguir con originales de Telegram y Drive que todavía no tienen destino comprobado. Revisar imágenes, figuras, transcripciones, duplicados y cuadros de soluciones, a partir de las huellas ya registradas. Cerrar casos, tests o temas desde la foto original. Mantener la lista de 21 folios hasta poder cotejar nuevas tomas. | Archivos de cotejo por fuente, página y destino. [Material archivado](informes/revision-material-archivado-29-11.md) · [Informe de visión](informes/estado-vision-adams.md) · [Recapturas](informes/recapturas-adams.md) |
| Exámenes y supuestos | Continuar Baquedano y sedes oficiales, obtener plantillas definitivas y rectificaciones, y ampliar supuestos de ambos itinerarios y de Soporte. Completar la parte práctica de las pastillas que se pueda casar con su edición. Actualizar buscador y agenda conforme se publique información oficial. | Fichas por organismo y ejercicio, claves trazables y guías de planteamiento. [Investigación C1](informes/investigacion-examenes-c1.md) · [Aportes por examen](datos/fondo/aportes/examenes) |
| Interfaz, tablet y operación | Confirmar la sincronización de la edición vigente en la tablet real. Volver a probar test, revelado, PDF a la derecha, menú que se cierra, zoom, lectura continua, salida de supuestos y modo avión. Destinar espacio a la pregunta, al razonamiento y al PDF. Si se retoma la edición pública, tratarla como proyecto separado con cuentas y licencias verificadas. | Pruebas y capturas horizontales con el flujo completo. [Pruebas de tablet](informes/practica-tablet) · [Despliegue](informes/despliegue-academia.md) |

Los roles históricos ya tienen partes. **DeepSeek Encargo 1** fue fondo, OCR y temario. **Encargo 2** fue exámenes, supuestos, CyL y publicación. El **automatizado** trabajó explicaciones y ADAMS y luego candidatos de C1. **Claude** construyó la biblioteca LaTeX, la bandeja y varios bancos de explicaciones. **Codex** coordinó, contrastó fuentes, implementó la academia y la APK, integró material y realizó las últimas revisiones editoriales. El historial de esos chats documenta su trabajo, no certifica que sigan ejecutándose en el nuevo entorno.

Consultar [encargo-1.md](informes/seguimiento-deepseek/encargo-1.md), [encargo-2.md](informes/seguimiento-deepseek/encargo-2.md), [relevo-automatizado-calidad.md](informes/seguimiento-deepseek/relevo-automatizado-calidad.md) y [claude.md](informes/seguimiento-deepseek/claude.md). El [parte antiguo del automatizado](informes/seguimiento-deepseek/automatizado.md) requiere leer las correcciones editoriales posteriores. Sus propuestas de eliminación por duplicidad y su atribución masiva de cuestiones a normativa local se contrastaron y eran insuficientes para actuar. Para deduplicar, comparar enunciado, contexto, figura, conjunto de alternativas y **texto de la respuesta correcta**. Una letra diferente puede corresponder al mismo contenido con opciones reordenadas.

### Formato mínimo para un parte de agente

Guardar en un Markdown propio el periodo de trabajo, corte del índice, alcance, entradas revisadas, publicadas, conservadas o apartadas, IDs y folios afectados, fuentes, artefactos generados, prueba ejecutada y siguiente lote concreto. Si una tarea se bloquea, incluir qué original, plantilla, permiso o página falta. Guardar avances por lote y mantener una cola reanudable. Reusar las huellas que ya están comprobadas.

## 10. Texto inicial para pegar al coordinador nuevo

> Trabaja en el proyecto existente Testario. Lee primero `RELEVO-TESTARIO.md`, `ESTUDIO.md` y `app/estudio-datos/indice.json`. Usa también los informes enlazados de cada carril. Conserva como objetivo de estudio una tablet Android horizontal, preguntas continuas, corrección útil y PDF del apartado en el panel derecho. Coordina varios agentes en paralelo, con un archivo Markdown por carril y una sola integración de las capas de publicación. Verifica el alcance y las cifras en el índice real antes de actuar. Prioriza calidad de explicaciones y claves, vínculo con el temario, supuestos y revisión de fuentes que aún no tienen destino acreditado. Usa Hydrogen para proponer y Haiku para contrastar, con fuentes primarias para las claves dudosas. Conserva la trazabilidad de originales, publicaciones y exclusiones. Deja el progreso comprobable y continúa por lotes sin requerir mensajes de David para cada decisión rutinaria.

## Ronda del 10 de diciembre (tarde): interfaz vertical y huecos de temario

- Tablet en vertical: la navegación se organiza en cuadrícula (4 columnas entre 541 y 899 px, 3 por debajo), los enunciados de supuestos ya no desbordan (`.case-workspace` con columna `minmax(0, 1fr)`) y las fichas del temario pasan a 2 columnas. APK 1.4.1 (versionCode 9).
- Orden obligatorio al cambiar el shell (`estudio.css/.mjs/.html`): `empaquetar_estudio.py --con-pdf` **antes** de `compilar_tablet.py --host <IP LAN>`, porque la APK toma el shell del ZIP. Si no, la tablet sigue mostrando la interfaz anterior.
- Huecos/esquemas del temario: Haiku verificó los 87 pendientes (49 vigentes, 26 ya cubiertos, 12 descartados; salida en `informes/revision-temario-modelos/deepseek-2026-12-10/huecos-verificados.json`) y aplicó 24 de los 28 con fuente en el repositorio. Tras revisar los diffs se corrigieron a mano: DWDM sin la cifra «hasta 128» (sin unidad en la fuente), se revirtió la cita del art. 99.3 CE en el tema autonómico cyl-c02 (regla estatal en un tema de Castilla y León), se quitó la desnormalización de la lista de técnicas de copia (b4-t02) y se respetó la cita literal en b3-t07. Respaldos en `informes/seguimiento-deepseek/ejecuciones/respaldo-tex/huecos-2026-12-10/`.
- Pendientes: 21 huecos vigentes marcados `sin-fuente` (no se añaden sin fuente en el repositorio).

## Ronda del 10 de diciembre (noche): teoría ADAMS, preguntas apartadas y tablet

- La regla de retención por «opciones que remiten por su letra» se retiró de `integrar_adams_registros.py`: la app solo baraja el orden de las preguntas, nunca el de las opciones. Se liberaron 54 preguntas. Estado actual: 1468 de 1599 preguntas de los registros `sup3`/`sup4` jugables.
- Las 43 preguntas «Sin explicación revisada» se pasaron por Haiku (resuelve primero a ciegas, compara con la clave): 8 explicadas y 35 retenidas con motivo (casi todas por clave del libro errónea o contradictoria, p. ej. `y = ++x` con clave x=6, y=5).
- Teoría ADAMS: tres agentes Haiku verificaron las filas ausente/parcial/dudoso de los inventarios (`encargo-3/aplicado-bloque*.json`; 56 `falta` aplicadas en 24 temas, con respaldos en `ejecuciones/respaldo-tex/adams-teoria-2026-12-10/`). Revisados los diffs; corregido a mano: antecedentes constitucionales (el agente había escrito «Primera República, 1869» y «Estatutos»), y DaaS anotado como «Database» en el libro y «Desktop» en el uso habitual. El inventario se equivocaba en PMBOK (no estaba en el tema).
- Pendiente por OCR ilegible (no añadido): CIDF/AusCERT, FreeCooling, ECB/OFB/Feistel, COMSEC/SIGSEC/ISS, RFC de RTSP, tabla de nueves, características «consensuada», leyes de transferencia y las trece características de Atkinson.
- Tablet probada por USB (Xiaomi 1200×1920, APK 1.4.1): navegación en cuadrícula también dentro de tests/supuestos, supuestos ADAMS nuevos, temario y PDF en modo avión.

## Verificación final del 10 de diciembre (noche)

- Servidor local reiniciado y flujos recorridos en el navegador: Test rápido (responder, explicación, siguiente, resultados), Supuestos (enunciado, preguntas), Temario (visor PDF), Tests, Repaso, Simulacros, Convocatorias, Qué estudiar, Descargas y Mi progreso. Sin errores de consola ni desbordes horizontales.
- `probar_publicacion.py`: `"problems": []`.
- Tablet desconectada al terminar la ronda; la última comprobación en dispositivo es la del APK 1.4.1 (ya instalado). Si se vuelve a tocar el shell: ZIP primero, APK después.
- Lista cerrada de fotos pendientes: `informes/fotos-que-necesito.md` (local, no se publica). 11 tomas imprescindibles, 9 preguntas de supuesto desbloqueables con foto; el resto de preguntas apartadas lo están por errores del libro, no por falta de foto.

### Tablet 1.4.2 (10 dic, noche)
- Corregido: `explanationBlocks` (estudio-orientacion.mjs) cortaba la explicación tras "art." y dejaba la tarjeta a media frase. Ahora no corta tras abreviaturas, ni antes de cifra o minúscula, ni sin signo de cierre. Revisado con las 16.883 explicaciones del banco.
- Corregido: contraste del subtítulo del panel "Estudio" (`.hero .muted`).
- APK 1.4.2 (versionCode 10) instalado y comprobado en la tablet real en vertical.


## Ronda 11-12-2026 · Drive, APK de test, «Estudiar tema», APK 1.4.3

- **Fuentes nuevas**: la APK «test TAI 2026» (3.400 preguntas) ya estaba entera en el banco (0 nuevas, claves idénticas; doble control). El paquete de Drive (`datos/importados/drive-preparatai`, gitignored) es 82 % plantilla; se importaron solo las sustantivas (304 preguntas + 100 supuestos, `drive-*`, claves verificadas con DeepSeek) y 771 fichas de repaso con redacción propia (`datos/fondo/aportes/fichas-repaso.json`). Informes en `informes/importacion-drive/`.
- **Por qué no valen las incorrectas**: campo `w` por pregunta (`herramientas/opciones_incorrectas.py`, `explicaciones_nuevas.py`, overlay `opciones-incorrectas.json`). Generado con `deepseek/deepseek-flash` por `opencode run` (stdin + agente `texto`). Ember/Spark vía agentes Muse; Codex sin cuota hasta 14-12.
- **Doble control de 527 claves dudosas** (Ember + Spark 1.2): 75 claves cambiadas y 147 enunciados reescritos (`herramientas/aplicar_revision_dudas.py` → `correcciones-editoriales.json`), 23 explicaciones corregidas. Quedan sin aplicar 17 discrepantes y 20 reescrituras sin verificar (`informes/revision-dudas/`).
- **Huellas**: las filas con `context` propio no casaban con la huella de explicaciones/«por qué no»; `explicaciones_revision.py` acepta ambas formas (test añadido).
- **Estudiar tema** (Codex): `app/estudio-tema*.mjs`, `herramientas/recorrido_estudio.py`; lectura por apartados + tests de apartado/tema + fichas.
- **APK 1.4.3**: dos fallos de arranque en tablet: (1) la IP del PC cambió (192.168.1.128): recompilar con `--host` actual; (2) la lista blanca de MainActivity solo admitía un guion en `estudio-*.mjs` y `estudio-tema-vista.mjs` daba 404 → regex `(?:-[a-z0-9]+)*` + `test_apk_activos.py`.
- **Pendiente**: reetiquetar filas de tema mal asignadas (32/132 ejemplos de índice sin ancla), «Mapas mentales» casi vacíos en la lectura guiada, temario P2/P3 de legibilidad, push a GitHub (sin DNS en la sesión).

## Ronda 12-12-2026: revisión cruzada de los 66 temarios

- **Método.** Cada tema pasó por tres modelos distintos en este orden: editor, revisor y árbitro (Ember 1.1, Spark 1.3 Contributor y DeepSeek Flash, rotando papeles). Las normas están en `informes/revision-cruzada/NORMAS.md`, las listas de lotes en `listas.json` y el registro de cada fase en `informes/revision-cruzada/<tema>/{1-editor,2-revisor,3-arbitro}.json`. Los respaldos de cada fase están en `respaldo/{editor,revisor,arbitro}/` y la copia final de todos los `tema.tex` en `final/`.
- **Resultado.** Siglas y términos definidos en su primera aparición, recortes de relleno, cajas «Cómo preguntan» y «Matiz de examen», y errores corregidos con fuente primaria. Los editores introdujeron errores graves de contenido que los revisores detectaron (art. 55.1 CE y 17.3, art. 16.4 Ley 53/1984, art. 34 del Estatuto de Castilla y León, criterios inventados del RD 488/1997, GSMA como técnica de acceso, 300 ppi, PoE 100 W y otros). Lección: **todo cambio normativo de un modelo necesita contraste con la fuente primaria por otro modelo**.
- **Criterio «CPS».** Significa Comisión Permanente de Selección. Las etiquetas «Enfoque CPS» se pasaron a «Cómo preguntan» (los encabezados no se pueden renombrar) y los usos sueltos a «el tribunal».
- **Los `tema.tex` ahora son fuente de verdad editada a mano.** `construir_temario.py` los regenera desde `propio/` y fuentes, así que cada tema lleva un fichero `tema.editado` y el script lo respeta. `biblioteca/tex/` está en `.gitignore`: la copia segura es `informes/revision-cruzada/final/`. Para recompilar PDF e índice tras editar: `python biblioteca/herramientas/reconstruir_ediciones.py` y después `construir_lecturas.py`. No usar `construir_temario.py --todo`.
- **App.** `recorrido_estudio.py` ya no deja entrar preguntas ajenas en el test final (excluye grupos mal etiquetados), no cuenta «Mapas mentales» vacíos, marca los apartados «sin control» y diversifica los controles repetitivos. Pruebas: 295 de Python y 5 de Node. APK 1.4.4 (versionCode 12).
- **Pendiente.** Reservas menores anotadas en los `3-arbitro.json` (por ejemplo: anexo V de cyl-e19, Decreto 137/2001 de cyl-e01, etimología de GSMA, periodicidad de la URA). Las 17 claves discrepantes y las 20 reescrituras sin verificar de la ronda anterior siguen sin aplicar. Los encabezados con erratas («sofware», «impulsos», «5 procesos») no se renombraron por compatibilidad de anclas. La APK 1.4.4 no se ha instalado: la tablet no estaba conectada.
- **Tercer voto de claves dudosas (12-12-2026).** Spark resolvió con fuente primaria los 37 casos sin aplicar (17 claves discrepantes y 20 reescrituras) y DeepSeek los contrastó por separado: acuerdo total en 36 (aplicados con `herramientas/aplicar_tercer_voto.py`: 5 cambios de clave, 13 reescrituras, 7 retiradas por `datos/fondo/cotejo-hold.json`); `p-12d85ccd33` se mantiene (desacuerdo). Informes en `informes/revision-dudas/{tercer-voto,contraste-tercer-voto,aplicado-tercer-voto}.md`. Pruebas: 304 de Python.

## Ronda 12-12-2026 (tarde): cobertura de los 66 temarios, datos cruzados y nueva interfaz (APK 1.5.0)

**Temarios (ronda 2).** Tres modelos por tema (editor Ember → revisor DeepSeek → árbitro Spark), en 12 grupos (`informes/revision-cruzada2/grupos.json`, normas en `NORMAS2.md`). El editor parte de `informes/revision-cruzada2/entradas/<tema>-huecos.json` (preguntas del banco cuyo contenido clave no aparece en el tema, generadas con `herramientas/huecos_tema.py`) y del programa oficial; la lectura crece como máximo un 12 %. Registros por tema en `informes/revision-cruzada2/<tema>/{1-editor,2-revisor,3-arbitro}.json`; copias previas en `respaldo/{editor,revisor,arbitro}/`; copia segura final de todos los `tema.tex` en `informes/revision-cruzada2/final/`. Compilación aislada: `biblioteca/herramientas/compilar_solo.py <tema>` (no toca índices). Revisores y árbitros corrigieron, entre otros, citas normativas de b1-t03 (Ley 50/1997 arts. 4.2/12.2/12.3/9/10, Ley 3/2015 art. 1.2, arts. 26.2/26.6 Ley 39/2015), Estatuto de Aragón (LO 5/2007) en b1-t01, art. 26 RD 203/2021 en b1-t09, 2.2.c RGPD y 72 LOPDGDD en b1-t07, KiB/GiB en b2-t01, horas de parada (Uptime, no TIA-942) y cálculo del SAI en b4-t05, SNMP RFC 6353 (10162/TCP) en b4-t09. Lecturas: 1.065 páginas.

**Datos revisados cruzadamente y aplicados** (scripts idempotentes en `informes/revision-cruzada2/datos/` y `herramientas/`): glosario +407 entradas (Ember, DeepSeek corrigió 21; total 1.054); guías de resolución de 22 supuestos (sup3-01…20, sup4-19/20; DeepSeek aplicó 24 correcciones); 302 explicaciones/«por qué fallan las otras» de test (Ember redactó 318, Spark corrigió 13 campos y arbitró 14 dudas con fuente; `aplicar_explicaciones.py`); claves: 4 oficiales conservadas con nota de impugnación, 1 cambiada, 4 retiradas a `cotejo-hold.json` (`aplicar_claves_s3.py`); vínculos a tema de 1.137 preguntas que no tenían (954 vinculadas, 182 fuera de programa, 1 duda; clasificador estadístico de Ember con 71,7 % de acierto y revisión de las 1.137 por DeepSeek: `fusionar_vinculos.py`, `aplicar_vinculos.py`). Orden de aplicación documentado en `claves-s3-aplicado.md`.

**Interfaz nueva** (diseño de Astra 6.3 en `informes/ui-academia/propuesta/`, implementación de Ember): barra inferior de 5 destinos + hoja «Más», Inicio «Tu estudio de hoy», lista de temas con progreso, índice como ruta de estudio, lectura con tarjetas por tipo de caja (`herramientas/tex_a_html.py` convierte `tema.tex` en HTML estructurado: campo `html` por apartado, `text` como alternativa), glosario al tocar siglas, control, corrección con descarte de opciones y resultado con desglose. CSS: `estudio-tokens.css`, `estudio-shell.css`, `estudio-tema.css` (precacheados en `estudio-sw.mjs`, caché `shell-v7`, y en `empaquetar_estudio.py`). Tema por defecto: claro (las vistas antiguas, p. ej. Tests, aún no tienen modo oscuro). Pendiente de estilo: Tests, Repaso, Supuestos, Simulacros y Temario conservan el diseño anterior.

**Estado:** 344 pytest + 11 node en verde, `probar_publicacion.py` con `problems: []`, ZIP y APK 1.5.0 (versionCode 13) instalada en la tablet. Datos sin Git: toda la carpeta `informes/` y `datos/` están ignoradas.

**U3 (APK 1.5.1, versionCode 14).** Las vistas restantes usan ya el sistema de diseño en claro y oscuro: `app/estudio-practica.css` (Tests, pregunta/corrección, Repaso, resultados) y `app/estudio-extras.css` (Supuestos, Simulacros, Convocatorias, Qué estudiar, Mi progreso, Descargas, Temario y barra del visor). `tex_a_html.py` pulido (pie «Fuente», tablas con cabecera y desplazamiento, cajas «Ejemplo»/«Matiz de examen»). Caché del service worker `shell-v8`. Tema por defecto: claro (se puede elegir Automático u Oscuro en «Más»). Tras los vínculos, 16.611 de 16.612 preguntas de test tienen PDF del tema. Pruebas: 359 pytest + 17 node, `probar_publicacion` con `problems: []`.

## Ronda 12-12-2026 (noche): U4–U6, contenido pendiente y consenso (APK 1.5.3, versionCode 16)

**Automatización.** Un aviso programado (16:30) retomó el trabajo cuando Astra volvió; Astra se quedó sin cuota otra vez tras su primera tarea (sin límite hasta las 21:30). Su voto de consenso se programó a las 21:35 (`scheduled-task:ba7513d3…`).

**Diseño (Astra).** `informes/ui-academia/propuesta/DISENO.md` y `PLAN-IMPLEMENTACION.md` (paquetes A–E con ficheros disjuntos, P0/P1/P2, «Qué NO hacer»). Implementado por Ember en U4 (`ENCARGO-U4.md`, `u4a…u4e-informe.md`): señal `body[data-sesion]` (lectura/enfoque/practica/examen) que oculta barra y cabecera, `siguientePaso()` único (contrato en `contrato-u4.md`), modo Enfoque, respuestas de autoevaluación ocultas, Inicio mínimo, «Más» en grupos, corrección agrupada y «Repasar fallos» primero.

**Verificación sin tablet.** La tablet no estaba conectada por USB. Se recorrió la app a 800×1280 en navegador (`informes/ui-academia/verificacion-tablet.md`, 58 capturas): 3 P1 y 14 P2, todos tratados en U5 (padding de Repaso, hoja del simulacro, siglas ≥44 px, casillas 44 px, pie de lectura con «Siguiente apartado», títulos a 2 líneas, menú ⋯ en la pregunta, simulacro con un solo primario, Temario con dos acciones). Datos (U5-F4): 141 particiones de PDF eliminadas, «:» huérfano de «Cómo preguntan», 1.147 enunciados con puntuación duplicada corregidos.

**Contenido pendiente cerrado (cruce de modelos).** Guías de supuestos «con reservas»: 3.ª revisión de Spark (`guias-tercera-revision.md`). Siglas de b4-t09 y b1-t09: Ember → DeepSeek → Spark (corrección de FACe, QUIC como nombre). Fichas de repaso: 771 → 673 (218 corregidas, 98 duplicadas retiradas; Ember → DeepSeek → Spark, `aplicar_fichas.py`). 18 preguntas propias `cyl-r3-*` para cyl-e01/c02/c03, verificadas por DeepSeek (16 OK, 2 corregidas). Pregunta sin explicación p-41de512425 explicada; p-12d85ccd33 se mantiene (tercer voto: opción a, NTI de Documento Electrónico).

**Consenso (Ember, Spark, DeepSeek; Astra pendiente).** Informes en `informes/ui-academia/consenso/`. Implementado en U6 lo coincidente: purga de cachés viejas del SW (shell-v9), glosario con solo la primera aparición y panel que no mueve el scroll, corrección guiada neutra, siguiente paso coherente Inicio/Índice, hoja «Más» inert, simulacro con formato oficial por programa (TAI 120 min −1/3; CyL 97 min −1/4) y «Anterior» visible, «fallada» unificada (`needsRetry`), epígrafe «software» de cyl-e14, 16 simulacros web con `keyStatus`, `pdfSection` de 1.510 a 3.253 filas, 89 enunciados «?.» corregidos.

**Ideas futuras (no coincidentes o grandes).** CyL tiene 22 de 32 packs con <20 preguntas y 0 tarjetas de repaso (Spark 1): generar más con fuente primaria; carga de 30,9 MB de bancos al abrir Tests/Qué estudiar/Mi progreso (DeepSeek 1: usar `studyIndex`); `indice.json` con `no-cache` en cada arranque; aviso de copia de seguridad en Mi progreso; repaso de hoy con cola única; buscador y A−/A+ en la lectura; deduplicar «Con qué me quedo»; tema por defecto claro (decidido) frente a manifest/`theme-color` antiguos.

**Estado.** 49 node + 370 pytest en verde, `probar_publicacion` con `problems: []`, ZIP y APK 1.5.3 compilados (1.5.3 corrige dos contrastes P1 en claro y retira botones fantasma; SHELL_CACHE v10) con host 192.168.1.128. **No instalada en la tablet** (adb sin dispositivos): ejecutar `adb -s 603044b1 install -r publicacion/opofuente-tablet.apk` y hacer la pasada física que piden Ember (2) y Spark (10): Atrás con Enfoque y control, siglas con el dedo, PDF desde corrección, simulacro con la hoja abierta, modo avión.

**U7 (APK 1.5.4, versionCode 17, SHELL_CACHE v11).** Voto de Astra (`informes/ui-academia/consenso/astra.md`, 9 puntos). Implementados los que coinciden con otro modelo: cierre de apartado con un solo camino («Empezar control» + «Aplazar control y seguir», sin avance duplicado ni tarjeta vacía), glosario que reinicia la primera aparición por subtítulo/tabla, hoja del simulacro con la casilla 80 entera, Tests con el programa activo preseleccionado, aviso sobre la barra inferior. Ideas futuras de Astra (sin segundo voto): corrección antes del avance en el resultado del control, índice agrupado por función, jerarquía de negritas, «Tu planteamiento» antes de «Empezar» en Supuestos. Tablet sin conectar: instalar con `adb -s 603044b1 install -r publicacion/opofuente-tablet.apk`.

## Ronda 13-12-2026: plantilla v2, ronda 3 de los 66 temas, U8–U9 y APK 1.5.5 (versionCode 18, SHELL_CACHE v15)

**Plantilla v2 de apuntes (Astra, `informes/ui-academia/u8/PLANTILLA-V2.md`).** «Qué te preguntan → mapa pista→decisión → claves → contraste → trampa → con qué quedarte». Pilotos b4-t10 y cyl-e12 integrados; despliegue a los 64 temas restantes con editor (Ember) → revisor (DeepSeek) → árbitro (Spark), reglas en `informes/revision-cruzada3/NORMAS3.md`, registros por tema en `informes/revision-cruzada3/<tema>/`, respaldos en `respaldo/`. Los 66 temas aprobados (tope +12 % en la capa de apuntes, solo macros de `opo.sty`, títulos intactos, compilación OK). El árbitro restituyó contenido perdido en b1-t05/t06/t07, cyl-e13 y b4-t04 (envoltorio de longtable). Tras editar: `reconstruir_ediciones.py --hilos 6` + `construir_lecturas.py` (66 lecturas, 1.086 páginas).

**UI.** U8 (Spark): índice del tema agrupado por función (Repaso / Desarrollo / Esquema y claves), negrita larga atenuada, búsqueda plegable, tema de color #f5f6f1, manifiesto. U9 (Ember): hoja del simulacro con las 80 casillas, «Buscar exámenes» abierto, sin título repetido en Repaso, fuente como «BOE ↗», chips de glosario solo con la sigla, «Respuesta correcta» una vez, título de control visible en Enfoque. Mío: `app/estudio-atras.mjs` + `MainActivity.onBackPressed` (Atrás cierra diálogo/PDF/«Más»/glosario → Enfoque → apartado → índice → Inicio → segundo plano); verificado físicamente en la tablet. Línea de la ruta tapada por los rótulos de grupo (mask con fondo).

**Datos (DeepSeek).** `herramientas/auditar_texto_preguntas.py` + `aplicar_correcciones_texto.py`: 6.435 incidencias de forma, 2.395 campos corregidos en 1.301 preguntas (solo espacios, guiones de corte, tildes, mayúsculas, controles); 4.045 pendientes en `informes/calidad-texto/pendientes-revision.json`. `probar_publicacion.py`: el chequeo de destinos PDF de b3-t02 ya no usa páginas fijas (busca el encabezado en la página).

**Estado.** 72 node + 383 pytest en verde, `problems: []`, auditoría 16.738 puntuables / 0 sin explicación. APK 1.5.5 instalada en la tablet (603044b1): Atrás, hoja con 80 casillas, Enfoque, índice agrupado y modo avión comprobados. Pendiente: pasada física de PDF desde corrección y siglas con el dedo; aplicar a Desarrollo completo las transformaciones mecánicas propuestas por Astra (párrafos >900 caracteres, listas a)/b)/c), negritas); resúmenes heredados sin editar (cyl-e02, cyl-e04, cyl-c04); 4.045 incidencias de texto de preguntas; packs CyL con <20 preguntas; cola única de repaso. Nota: agent-device no puede instalar su helper en el Xiaomi (INSTALL_FAILED_USER_RESTRICTED), por lo que la verificación se hizo con capturas, toques por coordenadas y `adb input keyevent 4`.

## Ronda 14-12-2026: «Resumen exprés» por tema y APK 1.5.6 (versionCode 19, SHELL_CACHE v16)

**Petición.** Los temarios completos llegan a 200-358 páginas: hacían falta versiones esquemáticas para leer rápido lo importante.

**Resúmenes exprés (66, 235 páginas en total).** Cada tema tiene `biblioteca/tex/<programa>/<tema>/resumen.tex` (6 secciones fijas: qué te preguntan, esquema, claves, trampas, cómo lo preguntan, con qué quedarte; sin Unicode →↑↔≈≠≤≥, solo macros de `opo.sty`). Tope duro de páginas: 2 si el tema completo tiene <30 págs; si no, `clamp(round(págs/40), 3, 8)`. Normas y registros: `informes/resumenes/NORMAS-RESUMEN.md` y `informes/resumenes/<tema>/{1-editor,2-revisor,3-arbitro}.json`, respaldos en `informes/resumenes/respaldo/{revisor,arbitro}/`. Cadena: editor Ember → revisor (Neon en 13 temas; DeepSeek Flash en el resto, Neon se quedó sin cuota) → árbitro Spark (12-16 datos independientes contra `tema.tex`; DeepSeek arbitró 9 de los 13 temas revisados por Neon). Los 66 quedan `aprobado` salvo b4-t09 «con reservas» (el tema se contradice sobre si GLORIA/SIEM es del CCN-CERT; se mantuvo L391, falta contrastar con fuente CCN-CERT). Ejemplos de lo que cazó la revisión: negaciones perdidas, siglas mal desarrolladas, clasificaciones invertidas, hojas >20 palabras.

**Pendientes detectados en los temas (no en los resúmenes).** cyl-e07: la tabla de `tema.tex` describe RAID 10 al revés (L5882; correcto: «división de espejos»). b3-t08: art. 12 frente a art. 10 en el banco. b1-t04: la clave de banco del permiso por enfermedad grave (5/4 días) es anterior al RDL 42/2026; el resumen sigue el repaso. cyl-e16/b4-t05: definiciones MONICA dobles en el tema.

**Herramientas y plumbing.** `biblioteca/herramientas/compilar_resumen.py` (un tema o `--todo --hilos N`; comprueba tope, desbordamientos y glifos ausentes; copia a `biblioteca/pdf/resumenes/` e `indice.json`). `academia_material.py` añade `summary:{pdf,pages,version}` a cada tema; `empaquetar_estudio.py` mete los PDF en el ZIP; SW y `MainActivity` aceptan `pdf/resumenes/`. UI: botón «Resumen exprés · N pág. (PDF)» en el índice del tema y «Resumen · N pág.» en la estantería de Temario (el PDF completo pasa a «Completo · N pág.»).

**Estado.** 72 node + 383 pytest en verde, `problems: []`, 66 resúmenes compilados sin avisos. ZIP (226 MB) y APK 1.5.6 compilados y APK instalada en la tablet 603044b1. La app descarga la edición completa por Wi-Fi en segundo plano (hay que esperar a que termine antes de ver el botón nuevo). Ideas: pasada de Neon como segunda lectura de los resúmenes revisados por DeepSeek cuando recupere cuota (≈4 h tras las 15:2x del 14-12); versión «solo lo más preguntado» de 1 página.

## Ronda 14-15-12-2026: programa GSI (Gestión de Sistemas e Informática, AGE) y APK 1.6.0 (versionCode 20, SHELL_CACHE v17)

**Petición.** Añadir la oposición GSI (`gsi-2026`, BOE-A-2026-24839): 58 temas del programa libre (`g1-t01…g4-t16`, 44 de promoción interna mapeados con `equivale_a`), tests INAP y supuestos de desarrollo. Examen: test de 100 preguntas/100 min/penalización −1/3; supuesto práctico de 5 preguntas, 180 min, 0-50 puntos. David aportará más recursos: colocarlos en `entrada/` y catalogarlos con SHA-256.

**Temas (58).** `biblioteca/tex/gsi-2026/<tema>/tema.tex` (13-26 páginas) + `resumen.tex` (6 secciones, tope 2 páginas). Cadena tema: Ember (editor) → DeepSeek Flash (revisor) → Spark (árbitro, antes de la orden de no usar Spark); registros en `informes/gsi/<tema>/{1-editor,2-revisor,3-arbitro}.json`. Cadena resumen: Ember → DeepSeek → Ember (árbitro), registros en `informes/resumenes/<tema>/` (53 aprobados + 5 «con reservas» tras la revisión; el árbitro subió g4-t03 a aprobado). 124 resúmenes, 351 páginas, 0 fallos. Errata corregida en `g3-t08/tema.tex` L157 («puede esperar más», no «menos»).

**Preguntas.** Lotes `datos/fondo/aportes/preguntas/gsi-2026-<AAAA>-<li|pi>-1[a|b].json` (26 lotes, ids `gsi-2026-<AAAA><li|pi>-NNN`; crudo en `_gsi-crudo/`; los PI ya están deduplicados contra LI, por eso tienen menos registros que el registro de Ember). `vigencia` vigente|historica|discrepancia, `outsideProgram`, `keyState` provisional/definitiva. Verificación cruzada: DeepSeek revisó (informes `informes/gsi/preguntas/revision-*.json`) y Ember arbitró y aplicó (`arbitraje-*.json`, respaldos en `respaldo-arbitraje/`). Regla: ninguna clave oficial cambió sin evidencia oficial (ninguna cambió). Validación: `python -X utf8 herramientas/validar_programa.py preguntas <lote> gsi-2026` (0 errores en los 26).

**Supuestos (40, `abierto-gsi-01…40`).** Fuente `informes/gsi/supuestos/abierto-gsi-NN.json` (+ `.registro.json`); copia publicada en `datos/fondo/practica-abierta.json` (ahora 81 casos; sincronizar copiando cada supuesto tras editarlo; respaldo del estado previo en `informes/gsi/supuestos/respaldo-arbitraje/`). Revisados por DeepSeek (113 hallazgos) y arbitrados por Ember: altas corregidas (nota Oracle `NUMBER(2)`, trigger compuesto contra ORA-04091, RD 203/2021 modifica y no sustituye al RD 4/2010, tomas 350 en vez de 354, registro de usuarios art. 10.2.c Ley 39/2015). Validador: `validar_programa.py desarrollo <fichero> gsi-2026`.

**Plumbing.** `herramientas/{programas,recoger_examenes_gsi,recoger_programa_gsi,validar_programa,aplicar_pendientes_texto}.py`, publicación multi-programa, rúbrica visible para supuestos `tipo:"desarrollo"` (`app/estudio.mjs`).

**Estado.** 73 node + 403 pytest en verde, `probar_publicacion` con `problems: []`, 18.829 preguntas puntuables / 0 sin explicación, 117 supuestos interactivos + 77 escritos. ZIP y APK 1.6.0 compilados (host 192.168.1.128). **APK sin instalar: adb no veía dispositivos**; instalar con `adb -s 603044b1 install -r publicacion/opofuente-tablet.apk` (`C:/Android/Sdk/platform-tools/adb.exe`) y hacer la pasada física.

**Pendiente.** (1) OCR de 14 exámenes escaneados (2003LI, 2004LI, 2009LI/PI, 2010LI/PI, 2015-2018 LI/PI) y plantilla de 2013-PI; exámenes sin cuestionario (2011-PI, 2024). (2) Pendientes para humano de los arbitrajes (`pendientes_para_humano` en cada `arbitraje-*.json`), p. ej. 2014pi-144: el validador normaliza «ADSL2+» a «ADSL2»; 2014li-061/076, 2014pi-070; escaneos 25-27 de supuestos y baremo 2008 de 28-30; funciones CCN-CERT (35 8.b). (3) Segunda lectura de Neon cuando recupere cuota. (4) Reintentar 8 descargas históricas fallidas (`entrada/gsi/recursos/_tools/retry.py`); serie CCN-STIC 800 no obtenible. (5) Aviso `b3-t06` en `probar_publicacion`. (6) No usar Spark: Ember a menudo y sobre todo DeepSeek Flash (≤8 sesiones simultáneas).

## Ronda 15-12-2026 (tarde): exámenes GSI escaneados (OCR/visión) y 21 lotes nuevos

**Qué se hizo.** Los 14 exámenes GSI escaneados (2004 LI, 2009 LI/PI, 2010 LI/PI, 2015-2018 LI/PI) se transcribieron **por visión con Ember** (Ember lee imágenes; DeepSeek no): `datos/fondo/extracciones-vision/gsi/<GSI-AAAA-MOD-Ejercicio-1>.txt` + `.notas.json` (dudas anotadas), PNG de página en `.../paginas/<stem>/`. `herramientas/recoger_examenes_gsi.py` usa esas transcripciones (constante `VISION_DIR`; `_unir_bloques_i_ii`; plantilla alternativa `<stem>.plantilla.txt`; `_desentrelazar_plantilla` para las plantillas de tres columnas, p. ej. 2010-LI → 156 claves provisionales). Resultado: 34 crudos, 4.274 preguntas, 3.635 con clave. RapidOCR (`herramientas/ocr_gsi_escaneados.py`, 13-22 s/página, pierde tildes y espacios) se dejó solo como cotejo independiente y se paró por saturar la CPU (reanudable; salida en `datos/fondo/extracciones-rapidocr/gsi/`, 8 de 14 hechos). Las transcripciones de visión **no** se han contrastado con RapidOCR; sí se contrastaron las preguntas dudosas con las imágenes durante revisión y arbitraje.

**Lotes.** 21 lotes nuevos (`gsi-2026-2004-li-1`, `2009-pi-1a/b`, `2010-li-1a/b`, `2015…2018 li/pi 1a/b`, normas en `informes/gsi/preguntas/NORMAS-LOTES-NUEVOS.md`), redactados por Ember (Muse) y DeepSeek Flash, deduplicados LI/PI del mismo año (54 PI quitadas; script de la ronda en el scratchpad, resultado en `informes/gsi/preguntas/duplicados-nuevos-2004-2018.json`; originales PI en `respaldo-dedup-nuevos/`), revisados por Ember/DeepSeek (`revision-nuevos-*.json`) y arbitrados por Ember (`arbitraje-nuevos-*.json`, respaldos en `respaldo-arbitraje/nuevos/`). Ninguna clave oficial cambió. Total GSI en lotes: 47 ficheros, 3.545 preguntas; la publicación sube a 20.251 puntuables (+1.422) y 0 sin explicación.

**Validador.** `validar_programa.py` ya no normaliza las opciones quitando puntuación: dos opciones solo son repetidas si coinciden texto a texto (sin tildes/mayúsculas/espacios). Así se restauraron los literales impresos de 2015li-090 (`<php` / `<?php`) y 2016li-111 (cron) y el test `test_opciones_solo_se_repiten_si_son_iguales_texto_a_texto` lo fija. 2015pi-116 mantiene la glosa porque el examen imprimió dos opciones idénticas («Preventivo.»).

**Claves provisionales/sin clave.** 2010-LI tiene plantilla provisional (`keyState: provisional`). Sin plantilla y por tanto **sin publicar**: 2009-LI, 2010-PI, 2013-PI, 2005-LI (y 2003-LI, PDF con 0 páginas; 2011-PI y 2024 LI/PI sin cuestionario local).

**Pendientes para humano nuevos** (en `pendientes_para_humano` de cada `arbitraje-nuevos-*.json`): discrepancias de clave conservadas (2009pi-041/073/154, 2010li-007/134, 2015li-033, 2015pi-089 Visual J++ vs J# .NET, 2016li-125 ASN.1 XER, 2016pi-064, 2018li-094 RDF Schema), CCN-CERT en 2017-038 y participantes CSI-7.1 en 2017-048.

**Estado.** 404 pytest + 73 node en verde, `probar_publicacion` con `problems: []` (avisos: `b3-t06`, sin fichas candidatas). **Pendiente**: reintentar la caza de documentos (plantillas 2009-LI, 2010-PI, 2013-PI; cuestionarios 2011-PI y 2024) cuando DeepSeek tenga DNS (`getaddrinfo ENOTFOUND api.deepseek.com` varias veces); terminar el OCR de cotejo; instalar el APK en la tablet de David (`adb -s 603044b1 install -r publicacion/opofuente-tablet.apk`).

**Ampliación de la misma tarde: documentos hallados y 12 lotes más.** Una búsqueda de Ember (`informes/gsi/busqueda-documentos-2026-12-15.json`, descargas en `entrada/gsi/recursos/_nuevos-2026-12-15/` con SHA-256) trajo: cuestionarios oficiales 2024 LI/PI (sede INAP, con plantillas DEFINITIVAS ya catalogadas) y 2011-PI (espejo de academia con cabecera INAP; plantilla definitiva del INAP ya existía), y plantillas de espejo de academia para 2009-LI (provisional), 2010-PI (se titula definitiva) y 2013-PI (provisional). `recoger_examenes_gsi.py` las integra con `FUENTES_EXTRA` (no están en el catálogo); las plantillas en tres columnas de 2009-LI y 2010-PI se ordenaron a `datos/fondo/extracciones-vision/gsi/<stem>.plantilla.txt` (cabecera «PROVISIONAL»). Las plantillas de espejo se tratan siempre como `keyState: provisional`; cotejo con preguntas idénticas de exámenes oficiales: 2010-PI 20/20 (y 17/17 con 2010-LI), 2013-PI 56/57 (56/56 con 2013-LI). Crudos nuevos: `2009-LI`, `2010-PI`, `2011-PI`, `2013-PI`, `2021-2024-LI/PI` (año 2024). Lotes: `gsi-2026-2009-li-1a/b`, `2010-pi-1a/b`, `2011-pi-1a/b`, `2013-pi-1a/b`, `2024-li-1a/b`, `2024-pi-1a/b` (PI deduplicadas contra la LI: 17+65+56+26 quitadas; respaldos en `respaldo-dedup-nuevos2/`), con revisión y arbitraje de Ember (`revision-nuevos-*.json`, `arbitraje-nuevos-*.json`). DeepSeek falló por DNS (`api.deepseek.com`) buena parte de la tarde: casi todo el trabajo de esta ronda lo hizo Ember (Muse), que a ratos no estaba disponible por saturación de CPU (el OCR de RapidOCR la provocó). Estado final: 407 pytest + 73 node en verde, `problems: []`, **20.941 preguntas puntuables** (0 sin explicación), 339 exámenes, ZIP 250 MB y APK 1.6.0 recompilados. Todavía sin clave y por tanto sin publicar: 2003-LI (PDF escaneado de 88 págs.), 2005-LI ya publicada pero con claves leídas de la página escaneada. Pendientes para humano nuevos: discrepancias conservadas en 2009-LI (040, 045, 071, 114, 118, 137), 2010-PI (038, 054), 2010-LI, 2013-PI, 2024-LI-087 (Nessus) y las de los `arbitraje-nuevos-*.json`.

## 15-12-2026 noche: preparación para publicación pública (web + Android)

Nada se ha publicado ni desplegado. Está todo preparado y a la espera de decisiones de David.

- **Build público** (`publicar_estudio.py --publica` + `empaquetar_web.py`, salida en `publicacion/web/`, gitignored): política de fuentes en `herramientas/politica_publica.json`. Publica 13.243 preguntas (fuera: Telegram, Drive, ADAMS, OpoTAI/GPLv3, Pastilla, etc.; prefijo desconocido = error). Limpieza de rastros internos y pasada cosmética (`limpieza_publica.py`: etiquetas «Regla:/Atajo:», negritas, viñetas, fugas) solo en modo público; claves intactas.
- **Web**: textos sin jerga («Clave por confirmar», «Contenido revisado»), páginas legales (`legal.html`: aviso, privacidad, créditos desde `estudio-datos/creditos.json`), `config-publica.json` (contacto vacío), manifest PWA con iconos maskable, service worker v18.
- **Android público** (`compilar_tablet.py --publico`): paquete `es.testario.app`, biblioteca empotrada (25,3 MB), sin LAN ni permisos si no hay URL de actualizaciones, targetSdk 36. `.aab` no generado (falta bundletool; pasos en ESTUDIO.md). La APK privada de la tablet sigue siendo la de antes (1.6.0).
- Auditoría externa (Gemini 4 Neon): `informes/publicacion/auditoria-neon.md`. Conclusión sobre Neon (Postgres): no compensa en v1; app 100 % local-first.

Pendiente de decisión de David: licencias de las fuentes de terceros (¿pedir permiso a Telegram/Drive/ADAMS o dejarlas fuera?), CC BY-NC-SA de Haddouche (válida si la app es gratuita), hosting (recomendado Cloudflare Pages), dominio, correo de contacto, URL de actualizaciones, cuenta de Play y firma. Quedan ~1.287 referencias a letras (A)/(B) en explicaciones GSI que requieren reescritura.

## GSI: plantillas oficiales 2009-LI / 2010-PI / 2013-PI (15-12-2026)

**Fuentes.** En `entrada/gsi/recursos/inap-historico/gsi/` (solo lectura): `GSI-2009-LI-soluci-n.pdf` («Soluciones Primer Ejercicio GSI L 1», 1 pág., sin marca de provisional/definitiva; metadatos de creación 29-09-2009), `GSI-2010-PI-soluci-n.pdf` («PLANTILLA DEFINITIVA DE RESPUESTAS – PRIMER EJERCICIO», OEP 2010 promoción interna), `GSI-2013-PI-soluci-n.pdf` («PLANTILLA PROVISIONAL…», OEP 2013) y, para cotejo, `GSI-2011-PI-soluci-n.pdf` (definitiva, ya usada como fuente). Extracción con `pymupdf` por coordenadas (`get_text("words")`, columnas por `x`), verificada por segunda ruta de texto plano por filas y, en 2009-LI, por imagen renderizada. Conteos: 2009-LI 50 (I-II) + 53 (III, con 3 de reserva) + 53 (IV, con 3) = 156; 2010-PI, 2013-PI y 2011-PI 40 + 63 + 63 = 166. Alineación bloque/número/reserva contra los crudos `_gsi-crudo/`: 100 % en los cuatro exámenes.

**Cruce espejo vs oficial: 0 discrepancias de clave.** 2009-LI 156/156 coincidentes, sin anuladas. 2010-PI 162/162 no anuladas coincidentes; las 4 anuladas oficiales (bloque III preguntas 8, 18 y 35; bloque IV pregunta 52) ya estaban excluidas del lote. 2013-PI 166/166, incluidas las 56 preguntas deduplicadas contra 2013-LI (gemela LI con la misma clave en 56/56). 2011-PI 165/165 no anuladas (anulada III-52 ya excluida); las 65 deduplicadas cotejan con su gemela LI (62 exactas y 3 con diferencia solo de puntuación, misma letra). Ninguna `c` cambió, ninguna explicación `x` necesitó ajuste y no procede entrada en `correcciones-editoriales.json`.

**Aplicado (con respaldo).** Respaldos `.pre-oficial` de los 6 lotes tocados en `datos/fondo/aportes/preguntas/respaldo-arbitraje/nuevos/`. 2010-PI: `keyState` provisional → definitiva y `proof` «Plantilla definitiva INAP GSI 2010 PI: entrada/gsi/recursos/inap-historico/gsi/GSI-2010-PI-soluci-n.pdf» (71+74 registros). 2009-LI (78+78): se mantiene `provisional` por ausencia de marca en el documento, con `proof` nuevo que cita el PDF oficial y lo advierte. 2013-PI (55+55): se mantiene `provisional` (el documento se titula provisional), con `proof` nuevo. 2011-PI: sin cambios (ya era definitiva con la misma ruta). Los registros `2009-LI-1a/b`, `2010-PI-1a/b`, `2013-PI-1a/b` y `2011-PI-1a/b` anotan el cotejo en `dudas`; los motivos de excluidas de 2010-PI se actualizan a «plantilla definitiva».

**2009-LI Ejercicio 3** (`GSI-2009-LI-Ejercicio-3.pdf`, cuestionario 09/SUGSIL 3, 5 págs.): no es tipo test ni tiene plantilla hallable en `entrada/` (solo este PDF). Son dos supuestos prácticos escritos a elegir en 3 horas: bloque III, plataforma de información web para la Presidencia española del Consejo de la UE (diagramas de casos de uso, paquetes, componentes y despliegue, diagrama de secuencia de acreditaciones y planificación Gantt); bloque IV, pliego de prescripciones técnicas de una red multiservicio para un centro hospitalario. No se construye lote ni se inventan claves. Recomendación: aprovecharlo solo si se catalogan los enunciados como supuestos abiertos de referencia con rúbrica propia redactada por el equipo, nunca como preguntas con clave oficial.

**Validación.** `validar_programa.py preguntas <lote> gsi-2026`: 0 errores en los 6 lotes tocados. `publicar_estudio.py` (privado, exit 0; 21.516 con clave, 8.321 con clave oficial), `publicar_estudio.py --publica` (13.243 con estructura válida; familias `oficial-gsi` 4.235 preguntas) y `empaquetar_web.py` OK. `probar_publicacion.py`: `"problems": []` (26.540 preguntas, 339 exámenes). `auditar_explicaciones_estudio.py`: 20.941 puntuables, 0 sin explicación. `pytest herramientas`: 459 passed, 1 skipped. `node --test herramientas/test_estudio_*.mjs`: 73 pass. No se ejecutaron `compilar_tablet.py` ni `empaquetar_estudio.py` (otro agente trabaja en `compilar_tablet.py`). Sin commit ni push.

## 15/16-12-2026: ronda Neon+Astra cruzada (Ember/DeepSeek) + integración

Cuatro pasos encadenados con revisión cruzada (cada agente revisa al anterior
antes de implementar): A (Ember: 24 puntos de textos UI + entradillas +
`distractora` + `c1-05622`), B (DeepSeek: revisa A + a11y/SEO/legal/Android),
C (Ember: revisa B + rendimiento/build), D (DeepSeek: revisa C + inventario
Astra + tandas de reescritura). Informes en
`informes/publicacion/neon-A-textos-datos.md`, `neon-B-*.md`,
`neon-C-rendimiento-build.md`, `astra-D.md`. El coordinador añadió la limpieza
de entradillas resto (`informes/publicacion/neon-coma-resto.md`: 572 coma,
sin-letra, porque-con-coma y paréntesis; respaldo en
`%TEMP%\neon-coma-respaldo`), el dedup del ZIP y esta integración. Sin commit
ni push; nada publicado ni desplegado.

- **Textos:** mojibake, PC/Wi-Fi, `Personalizar test`→`Más opciones`,
  `Resumen exprés`→`Resumen breve`, 10 estados de clave→3
  (`Plantilla oficial/provisional`, `Respuesta orientativa`, también en
  `keyTag()` de Simulacros), fuera insignias y bloques editoriales de la
  ficha de tema, fuera `LEGACY_CACHE`, `testario-progreso-AAAA-MM-DD.json`.
- **Datos:** entradillas `La correcta es…` en pública 529→77 (privada
  1280→708); `distractora/tienta` reformuladas (39 artefactos corregidos en
  revisión); `c1-05622` restaurado desde `p-82d8b19117`; tanda D de letras
  (200) y `w` vacíos (123 retirados); colas en
  `cola-letras-opciones.json` (2.301) y `cola-distractores-w.json` (626).
  `c`/`o` intactos en todas las pasadas (verificado contra respaldos).
- **Web:** `.skip` legible, contraste oscuro, `<dialog>` de entrega,
  `document.title` por vista, `denom` 0/2, canonical/robots/sitemap/JSON-LD/
  `og-image.png`/`_redirects` (relativos hasta que haya `urlWeb`), cláusulas
  6.1.f + cookies en privacidad, pie legal oculto en móvil (vive en Más),
  filas de Temas a ancho completo en móvil.
- **Rendimiento:** sin `descarga-bloque-*` (−34,6 MB), teoría por referencia
  (−10,6 MB), `questions()` acotado, índice partido (−55 % gzip en arranque),
  strip de comentarios de agentes en build público (0 marcadores),
  `navigator.share`. Web pública: 461 ficheros, 66,9 MB.
- **Android público:** `mailto:`, SafeBrowsing, `OnBackInvokedCallback`,
  Adaptive Icons con monocromo. APK+AAB 18,4 MB (`es.testario.app` 1.0.0/21).
  ZIP privado 228,8 MB con biblioteca; APK privada recompilada
  (`--host 192.168.1.133`, sin instalar: adb sin dispositivos).
- **Astra:** inventario completo en `astra-D.md`; nuevo: ruta sin «Por leer»
  visible y «Sin control» en excepciones. Resto ya hecho o diferido con
  motivo (CyL propia, `pdfSection` restante, tablet física, etc.).

Estado: 468 pytest + 78 node en verde, `probar_publicacion.py` 14 checks /
0 problems, navegador (móvil+escritorio) verificado sin errores de consola.
OJO: `JAVA_HOME` de la sesión apuntaba a una ruta inexistente; compilar con
`$env:JAVA_HOME='C:\Program Files\Java\jdk-17'`.

Pendiente de David (sin cambios): `urlWeb`, `contactoEmail`, identificación
LSSI del aviso legal, hosting/dominio, cuenta de Play. Colas editoriales
pendientes: letras (2.301), `w` (626), entradillas resto (~708 en privada),
enunciados OCR (diferido), WebP (medido, no convertido).

## 16-12-2026 (madrugada): colas Neon — letras tanda 2, W FIX, entradillas resto

Trabajo del coordinador sobre las colas que dejó la ronda cruzada. Sin
commit ni push; nada publicado ni desplegado; APK sin instalar.

- **Letras tanda 2** (`tanda-letras-opciones-1/2.json`): la tanda 1 de D se
  reconstruyó desde el diff de bytes (el informe decía «b1 182+b2 18, todo
  GSI»; los bytes dicen b1:132 b2:19 b3:33 b4:16 en 11 familias).
  Tanda 2: 300 planificadas/aplicadas con moldes 2d/2e (coma y duplicados).
  Cola de letras: 2.300→2.000. `c`/`o` intactos (2.216 ids).
- **W FIX** (`tanda-w-fix-1.json`): triage manual de 335 filas de
  `cola-distractores-w.json` (193 públicas + b1/b2 no públicos); 191
  motivos reescritos con el dato correcto en
  `datos/fondo/aportes/opciones-incorrectas.json` (un solo fichero; la
  `huella` cubre la pregunta, no el `w`). 0 retiradas: fila a fila casi
  todas aportaban; se reforzaron con el dato en vez de vaciarse.
  Cola W: 626→435 (alta 0);
  las 191 entran en `INFORMATIVAS` de `limpiar_distractores_w.py` para que
  `recuento` no las re-activen por coincidencia sintáctica.
- **Entradillas resto** (`tanda-entradillas-resto-1.json`, 845 registros):
  colon `La correcta es la X:` (633), `bold` heredados sup3-10 (37) y sin
  comillas sup3-01 (34+1 manual), `Correcta la x)` (18), `Es falsa/`/
  `afirmación/incorrecta` (25), variantes `La correcta…` (88) y eco de
  respuesta 2020pi (56). Revisión tabular completa antes de aplicar;
  respaldo en `%TEMP%\neon-respaldo2`; `c`/`o`/`e` idénticos contra
  respaldo. Quedan 41 en `cola-entradillas-resto.json` (18 con aviso de
  discrepancia de clave, 23 para reescritura manual).
- **Republicación:** privada (26.540 válidas, 21.510 con explicación) y
  pública (13.243) + `empaquetar_web.py` (aviso esperado: `urlWeb` vacío).
  Instantánea nueva: moldes de entradilla a 0 salvo los 36 publicados de
  la cola resto; `c1-05622` completo; 0 `LEGACY_CACHE`. APK privada
  recompilada (`--host 192.168.1.133`) y pública APK+AAB 19,3 MB
  (`es.testario.app` 1.0.0/21) desde `publicacion/web/`.
- **Pruebas:** 468 pytest + 1 skipped, node 2/11/12/23/30, `probar_publicacion.py`
  14 checks / 0 problems.

Pendiente de David (sin cambios): `urlWeb`, `contactoEmail`, identificación
LSSI, hosting/dominio, cuenta de Play. Colas editoriales: letras (2.000),
`w` media (435: b3/b4/caso sin triar + resto b1/b2), entradillas (41),
enunciados OCR (diferido), WebP (medido, no convertido). OJO: tras
republicar, los usuarios recurrentes pueden necesitar recarga limpia por
`indice.json` cacheado; `JAVA_HOME` debe ser el JDK 17 del sistema.

## 16-12-2026 (mañana): publicable — Astra RAG + DeepSeek + ronda 2

Astra (GPT-6 Astra) peinó el RAG de `F:\Inforepositorios` (8 necesidades,
18 fichas): [rag-astra-opofuente.md](informes/publicacion/rag-astra-opofuente.md).
Aprovechable: StudyAI (MIT) como referencia, botón «copiar incidencia» sin
telemetría, inventario con hashes previo al despliegue y prueba de ida y
vuelta del exportar/importar (el exportar/importar ya existía). Nada útil
sobre límites de Pages ni visor más ligero que pdf.js.

DeepSeek dejó la app publicable ([deepseek-publicable.md](informes/publicacion/deepseek-publicable.md)):
41/41 entradillas a mano (cola a 0, manifiesto `tanda-entradillas-resto-2.json`,
respaldo en `%TEMP%\deepseek-entradillas-resto-2-respaldo`); `--publica`
filtra los 159 temas CyL vacíos (público 287→128, privado intacto);
`app/404.html` + `app/.nojekyll` via `empaquetar_web.py`; sección GitHub
Pages en `ESTUDIO.md`; QA estático verde.

Ronda 2 del coordinador: botón «Copiar incidencia» en la corrección
(diálogo con vista previa + comentario, solo portapapeles, sello `built`
nuevo en el índice); `herramientas/verificar_web.py` + `test_verificar_web.py`
(valida el paquete público y escribe `publicacion/web-inventario.json`);
importar avisa en claro si el archivo está dañado. Tests: 471 pytest +
1 skipped, node 2/11/12/24/30, `probar_publicacion` 14/0, `verificar_web`
463 ficheros / 0 problemas. APK privada y pública (APK+AAB 19,3 MB)
recompiladas, sin instalar. Navegador (móvil iPhone + flujos): inicio,
temario TAI/CyL filtrado, test final guiado, test con corrección inmediata,
diálogo de incidencia completo (copia + aviso), 404 y legal con contacto
neutro; consola limpia y todo 200/304. Sin commit ni push.

GitHub: versionado 164 ficheros / 3,9 MB; `publicacion/web` 63,8 MB en
463 ficheros (máx. ~4 MB) cabe en Pages. NO subir todo (57 GB con fondo
de terceros con copyright ni cabe ni debe). Estrategia en `ESTUDIO.md`:
rama huérfana `gh-pages` (o `docs/`) solo con el contenido de
`publicacion/web/`.

Pendiente de David (sin cambios): `urlWeb`, `contactoEmail`, identificación
LSSI, hosting/dominio, cuenta de Play (y ahora: aprobar rama `gh-pages` o
`docs/`). Colas editoriales: letras (2.000), `w` media (435), entradillas
(0), enunciados OCR (diferido), WebP (medido, no convertido). Teoría: TAI
completa; CyL/GSI sin texto (solo test + «Borrador de estudio»).

## 16-12-2026 (mediodía): UX final de Neon + despliegue en GitHub Pages

Neon entregó dos revisiones: v1 por código (35 hallazgos UX-01…UX-35,
[restaurada](informes/publicacion/neon-ux-final-v1.md) tras ser
sobrescrita) y v2 verificada en navegador real
([neon-ux-final.md](informes/publicacion/neon-ux-final.md): 4
bloqueantes B1–B4, D1–D9, N1–N4). Ember implementó los 5 bloqueantes
v1 (UX-06 SW descargas, UX-07 botón PDF muerto, UX-08 bucle PDF,
UX-09 menús PDF, UX-27 oscuro ilegible) + lote 2
(UX-01/02/03/04/10/13/18/19/20/21/32/35) + extras v2 sin solape
(B2 rejilla opciones iPhone, B3 padding lectura/legal, D3 KPIs,
D4 correcta en verde, D5 «i» residual + títulos de supuestos, D6
señal de control, D8 vacíos Repaso/guardado/textarea):
[neon-ux-fix.md](informes/publicacion/neon-ux-fix.md). `c`/`o`
intactos (verificado en git: `datos/`, `app/estudio-datos/` sin
cambios). `urlWeb` fijada a
`https://davidperezvelasco.github.io/testario/`; `cobertura-publica.json`
movido a `informes/publicacion/`; `contactoEmail` sigue vacío.

Republicación `--publica` + `empaquetar_web`: 462 ficheros, 66,9 MB,
0 problemas/avisos; títulos GSI sin «· pregunta N», sin «Temario de
la academia», sin `<p>i `, 404 con URLs absolutas. Tests: 471 pytest
+ 1 skipped, node 2/11/12/25/30 (nueva prueba UX-06),
`probar_publicacion` 14/0. Navegador (escritorio + iPhone, claro y
oscuro): inicio, test con corrección, Más/oscuro, supuestos con
corrección oscura legible, temas/índice sin botón PDF muerto.

Despliegue: rama huérfana `gh-pages` solo con `publicacion/web/`
(vía worktree temporal, ya eliminado), Pages activado por API como
sitio de proyecto en `https://davidperezvelasco.github.io/testario/`
(repo renombrado de `ErDeivih/opofuente-estudio` a
`davidperezvelasco/testario`; `origin` actualizado a la URL canónica).
Verificado en vivo: `/` → `estudio.html`, `legal.html`, 404 propia.

Pendiente de David: `contactoEmail` (legal muestra aviso neutro),
identificación LSSI, dominio propio, cuenta de Play. Post-lanzamiento
Neon: UX-11 (hash SPA, único trabajo mayor), UX-12/14/15/28/29/30/31,
pulido UX-05/16/17/22-26/33/34 y N1-N4. Colas editoriales sin cambios:
letras (2.000), `w` media (435).

## 16-12-2026 (tarde): PDF LaTeX en la edición pública

**Petición de David.** En la web pública no se podían ver los PDF de temas,
resúmenes ni esquemas: solo la ruta de estudio HTML, que además se veía mal.
Quería los PDF en LaTeX.

**Cambios.**
- `publicar_estudio.py --publica`: el índice público lleva `pdfBase: "./"` y
  copia a `publicacion/web/pdf/` los 330 PDF propios referenciados por
  `pdfTopics` y por los `pdfs` de los packs: temario completo (124),
  lecturas (82) y resúmenes (124), ~196,8 MB. Solo se admiten las carpetas
  `tai-2026`, `cyl-soporte-2026`, `gsi-2026`, `lecturas` y `resumenes`;
  `telegram-tai-2026` y `colecciones` (terceros) siguen fuera. Se borran
  copias obsoletas bajo `publicacion/web/pdf/`. Los packs de descarga
  conservan sus `pdfs` (256 de 262) para el modo sin conexión.
- `empaquetar_web.py` acepta `pdfBase "./"` (sigue rechazando `pdfCollection`).
  `verificar_web.py` valida todos los PDF referenciados (existencia, tamaño,
  cabecera `%PDF-`), los tamaños de los packs y que no haya carpetas de PDF no
  permitidas.
- `app/estudio-sw.mjs`: `SHELL_CACHE` a `opofuente-estudio-shell-v19` para que
  los clientes con la edición anterior renueven el índice y sus PDF.
- `app/estudio-tema-vista.mjs`: la vista de un tema muestra ahora **Temario
  completo · N pág. (PDF)** junto a **Resumen breve (PDF)** en la cabecera del
  tema, sin tener que entrar en un apartado ni buscar el PDF en Temario;
  `dispatch("pdf")` con valor vacío abre el PDF en su ficha inicial.
- `politica_publica.json`: documentada la familia `pdf-temario-programa`
  (propio, publicable). `ESTUDIO.md` actualizado.
- Pruebas: `test_publica.py` y `test_verificar_web.py` actualizados al nuevo
  contrato; `test_estudio_shell.mjs` a v19.

**Verificación.** Build público: 792 ficheros, 273,3 MB, `verificar_web` 0
problemas/0 avisos. `pytest -q herramientas`: 472 passed, 1 skipped. Node:
80/0. `probar_publicacion.py`: 14 checks, `problems: []`. Navegador (Edge,
subruta `/web/` como Pages): abierto el PDF completo de B1·T1 (126 pág.) y su
Resumen breve (3 pág.) en el visor PDF.js, peticiones 200, sin errores de
consola. Publicado en `gh-pages` y verificado en vivo.

**Pendiente.** El APK/AAB público
sigue sin empotrar los PDF (25,3 MB); si se quiere PDF dentro de la app
Android, decidir si se descargan o se incrustan vigilando el límite de 200 MB.
Colas editoriales pendientes: letras (1.707), `w` media (435),
Constitución (92 apartadas), temas sin PDF (1.112), pasada física de tablet,
UX-11 y pulido Neon.

**Publicación.** `main` en `b652576`; `gh-pages` con 792 ficheros (330 PDF,
~273 MB). En vivo verificado: `indice.json` con `pdfBase: "./"`, PDF completo
de B1·T1 (200, 1,3 MB), resumen de B1·T1 (200, 96 KB) y `estudio-sw.mjs` v19.
El push grande se hizo en lotes de ~15 MB por cortes intermitentes de red/DNS.

## 16-12-2026 (tarde, 2): tanda 2 de letras de opción y RAG

- **Letras de opción, tanda 2:** `herramientas/reescribir_letras_opciones.py
  planificar --n 300 --tanda 2` + `aplicar` + `verificar`: 300 explicaciones GSI
  (b2 237, b3 63; 37 ficheros `gsi-2026-*`), `c`/`o` intactos en 2.538 ids
  (`errores: []`). Cola recalculada: 2.000 → **1.707** (b1 99, b2 131, b3 663,
  b4 729, c1 67, cyl 10, sin 2, caso 6). Manifiesto
  `informes/publicacion/tanda-letras-opciones-2.json`. Quedan referencias
  residuales del tipo «La B, /22» que el molde no reescribe; la próxima tanda
  debe añadir ese patrón al molde.
- **RAG de Inforepositorios (segunda pasada):** 10 consultas locales; sin
  candidato nuevo adoptable. Informe `informes/publicacion/rag-opofuente-2.md`.
- **Republicación:** privada y pública regeneradas; `verificar_web` 0/0;
  pytest 472+1 skipped, node 80/0, `probar_publicacion` 14/0.

## 16-12-2026 (tarde, 3): descarga de PDF y caché de ediciones

- **Descargar PDF:** el menú de opciones del visor incorpora el enlace
  **Descargar PDF** (`download`, sin `#page`) apuntando al PDF servido en la
  web; estilo en `estudio-extras.css`. Cada tema tiene además «Descargar tema»
  en Temario → Más (empaqueta preguntas, teoría y PDFs para sin conexión) y
  «Biblioteca sin conexión» en Más.
- **Caché y temas:** `SHELL_CACHE` a `opofuente-estudio-shell-v20` (purga las
  cachés v18/v19 y renueva el índice) y `loadLazy` reintenta una vez
  refrescando `indice.json` sin caché si el índice cacheado apunta a un
  fichero perezoso retirado en una edición posterior.
- **Verificación:** `verificar_web` 0/0; en navegador local el enlace de
  descarga aparece dentro del visor con la URL del PDF sin hash; tests node
  55/55 en shell+tema.

## 16-12-2026 (tarde, 4): preguntas públicas completas, PDF clicable, Repaso y hoja de Tests

**Petición de David.** Publicar todas las preguntas (veía 4.105), revisar la app
(UI, espacios, PDFs, plantillas TeX), que el índice del PDF lleve al apartado,
rehacer «Repaso de un vistazo», mejorar Tests (hoja completa y sitio para
responder) y revisar Supuestos. En este entorno no hay herramientas de Neon,
Astra ni Ember; revisión y cambios hechos directamente y documentados en
`informes/publicacion/auditoria-ui-test-supuestos-2026-12-16.md`.

- **Todas las preguntas:** `politica_publica.json` marca `publicar_en_build_publico:
  true` para todas las familias de preguntas y supuestos (autorización del
  titular; quedan fuera `pdf-coleccion-telegram` y `material-anexos-terceros`).
  Build público: **26.540 válidas, 21.516 con clave, 21.510 con explicación,
  117 supuestos test, 77 abiertos; 864 ficheros, 319,4 MB**. `drive-preparatai`
  se muestra como «Preparación Drive» (`preparacion-drive` en créditos).
  Tests con TAI pasa de 4.105 a ~13.500 nuevas.
- **Enlaces del PDF:** `estudio-pdf.mjs` añade capa de enlaces sobre cada página
  (`addLinkLayer`, `goToDestination`): los enlaces internos del Índice del PDF
  saltan al destino y los externos abren en otra pestaña; verificado en
  navegador (B1·T1 pág. 2 → 3). El desplegable «Índice» del menú `?` ya
  navegaba (pág. 4 → 6). `opo.sty` ya usaba hyperref+bookmark; no se recompilan
  los 124 PDF.
- **Repaso de un vistazo:** `essentials()` y `.guided-essentials` pasan a
  tarjetas numeradas con etiqueta y título; tablas del repaso con cabecera,
  bordes y cebreado; «Ideas clave» agrupadas como tarjetas numeradas.
- **Tests y Supuestos:** nueva **hoja de respuestas** también en Tests y
  Supuestos interactivos (`studyNavigation`, `#study-sheet`): casillas con
  estado en blanco/respondida y ✓/✗ tras corregir, clic para saltar (mismo
  `fitExamSheet`). Subtítulos en Tests y Supuestos; propuestas de mejora en el
  informe de auditoría.
- **Estilos/JS:** `estudio-extras.css`, `estudio-tema.css`, `estudio.mjs`,
  `estudio-tema-vista.mjs`, `estudio-pdf.mjs`; `SHELL_CACHE` v21.
- **Verificación:** `verificar_web` 864/319,4 MB 0/0; `probar_publicacion` 14/0;
  pytest 472+1 skipped; node 80/0; navegador local sin errores de consola
  (PDF interno, hoja de Tests, contador TAI 13.492 nuevas). Pendiente: subir
  `gh-pages` (lote grande por cortes de red) y pasada física en tablet.

## 16-12-2026 (noche): auditoría de Neon y cierre de mejoras con Ember

Neon (`gemini-4-neon-medium`, vía Antigravity `agy`) revisó la app tras la
publicación completa: `informes/publicacion/neon-revision-app-2026-12-16.md`.
Ember (`muse-ember-1.1`, vía Muse) implementó el grueso y el coordinador
terminó y verificó: `informes/publicacion/ember-neon-implementacion-2026-12-16.md`.

- **PDF:** `.pdf-link` con min-height 0 (sin solapes en el índice), historial
  «‹ p. X», panel lateral de Índice en escritorio/tablet, búsqueda con ‹/› y
  contador, «Lectura nocturna» persistente; `opo.sty` con bookmarks abiertos,
  ancla de índice y enlace de vuelta (sin recompilar PDF).
- **Repaso de un vistazo:** tablas de 2-3 columnas sin scroll horizontal
  (`data-cols`), Ideas/Essentials unificados sin rótulo IDEA redundante,
  interruptor «Modo repaso activo», meta breve, «Qué te preguntan» en
  pastillas y botón «Practicar 10 preguntas de este tema».
- **Tests:** hoja con resumen ✓/✗/en blanco, filtros Todas/Falladas/En blanco,
  indicador de duda, casillas más anchas, barra sticky compacta con Anterior y
  menú «?», presets (Tanda rápida, Oficiales recientes, Repasar fallos/dudas),
  atajos ←/→/H/Intro, Resultados con desglose por tema, hoja clicable y
  **vista imprimible** (preguntas + hoja de respuestas + claves).
- **Supuestos:** salto manual de la hoja sin saltar respondidas, borrador con
  debounce de 600 ms y estado Guardando/Guardado, aside solo si hay guía/PDF,
  meta y cronómetro opcional, filtros de programa/año y agrupación con
  pendientes/resueltos y «En curso», rúbrica plegada con checkboxes y progreso.
- **Rendimiento/UI:** no recargar el banco al cambiar cantidad/orden/
  presentación; cargar el pack del tema si hay tema seleccionado; guardar
  `blocks` de la sesión para «Continuar»; SW v22 con SHELL en
  stale-while-revalidate y créditos precacheados; menús de sesión cierran con
  Escape/clic fuera; sidebar de escritorio con Supuestos/Simulacros/Mi progreso;
  accesos rápidos siempre en Inicio; tarjetas de Temario PDF equilibradas;
  tema automático por `prefers-color-scheme` en primera visita; microcopy y
  estados vacíos/errores; diálogos con cierre por fondo y foco restaurado;
  motivo de la opción fallada visible en la corrección; descargas con filtros
  compactos y singular; FAQ del índice para GSI.
- **Verificación:** `verificar_web` 864/319,5 MB 0/0; pytest 472 + 1 skipped;
  node 80/0; navegador local (Edge): PDF con enlaces/índice/historial/nocturno,
  hoja de Tests con filtros y acierto/fallo, Resultados con desglose y hoja,
  imprimible, práctica de 10 desde Temas, supuesto con cronómetro (39:59) y
  salto manual 1/20, sin errores de consola ni respuestas 404.

## 17-12-2026: segunda revisión de Neon y mitigación de riesgos

Neon releyó el código tras la ronda anterior (`informes/publicacion/neon-revision-2-2026-12-16.md`)
y el coordinador aplicó todo lo que señaló:

- **Pack del tema en Tests:** `topicPackRows()` carga `downloadsFile` perezoso con
  `ensureLazy(["downloads"])` (y `#study-pack` aparece al cargar); ya no descarga
  el bloque entero al elegir tema. Los presets sin filtro eligen un solo bloque
  (no b1-b4 ~30 MB) y muestran «Cargando preguntas…».
- **Cronómetro en Supuestos:** las reglas CSS de examen dejan de depender de
  `.question-workspace:has(#clock)` y se acotan a `body[data-sesion="examen"]`;
  en móvil la explicación ya no sube por encima de la pregunta.
- **Acciones de corrección/resultados:** menús con `⋯`; la barra de Resultados
  queda en 4 controles (Anterior, menú con Resultado/Enunciado/Copiar, PDF,
  Siguiente/Resultado).
- **Repaso activo:** la cabecera `th.decision` sigue visible y la celda oculta
  muestra un velo/borrón con «Tocar para ver» que se aclara al revelar.
- **Vista imprimible:** incluye contexto/figuras (Markdown) y `code`; tope de
  100 preguntas con aviso.
- **Rúbrica escrita:** los checkboxes se guardan en `localStorage`
  (`opofuente-rubrica-<id>`) y se restauran al volver.
- **PWA/Descargas/OTA:** SW v24 mapea `/` → `estudio.html` y `/legal` →
  `legal.html`; Descargas muestra espacio libre con `navigator.storage.estimate()`;
  `MAX_LIBRARY` de la APK pública sube de 320 a 640 MiB.
- **Tráfico/memoria:** abrir un supuesto test o escrito usa su pack pequeño
  (`descarga-caso-*`/`descarga-escrito-*`, ~25-45 KB) en vez de `casos-*.json`
  (4,3 MB) o `practica-abierta-*.json`; verificado en navegador.
- **Verificación:** `verificar_web` 864/319,5 MB 0/0; pytest 472 + 1 skipped;
  node 80/0; navegador local sin errores (pack de tema, presets, caso/escrito
  por pack, cronómetro móvil con `order` 0).

## 18-12-2026: ronda visual propia (capturas escritorio/móvil)

- **Cabecera duplicada en escritorio**: se oculta `.shell-bar` con `≥1060px`; la
  barra lateral ya lleva la marca. Tests, Supuestos, Simulacros, Repaso,
  Progreso, Temario, Descargas y Convocatorias quedan sin la barra superior
  repetida.
- **Tests móvil**: presets en 3 columnas compactas sin descripción; el
  formulario queda visible antes del primer scroll. En preguntas con contexto,
  el bloque «Contexto» nace plegado en móvil y abierto en escritorio; la
  pregunta y las opciones quedan a la vista. La barra de corrección compacta
  cabe en una fila (PDF corto: «PDF · p. 9», sin saltos de palabra) y en
  preguntas cortas el pie de sesión se ancla al fondo.
- **Supuestos**: etiquetas de grupo legibles («Sistemas (II + IV)»,
  «Desarrollo (II + III)», «Soporte CyL», «GSI 2026») en vez de códigos
  crudos; filtros de programa con etiqueta legible; separación del título de
  programa en Mi progreso; hoja «Más» más compacta.
- **Verificación**: `verificar_web` 864/319,5 MB 0/0; Node 80/0; capturas
  revisadas en Edge 1440×900 y 390×844.

## 18-12-2026: tercera pasada Neon + PDFs legibles + escritorio y lectura

- **Neon 3** (`informes/publicacion/neon-revision-3-2026-12-18.md`): diagnóstico
  «app móvil estirada en monitor»; P0 mapas mentales ilegibles, todo en 800 px,
  lectura con demasiados desplegables; P1 catálogo en acordeones, corrección a
  una columna, visor PDF hostil en escritorio.
- **PDFs / mapas mentales**: 49 mapas de 33 temas TAI (33 TAI + 3 Cyl
  recompilados) pasan de JPG oscuro diminuto a 3 láminas por mapa, fondo claro
  (inversión de luminancia) y página apaisada con `pdflscape`; `esquema` y
  cabecera siguen en la primera lámina. Se quitan cierres conversacionales
  («¿Deseas que profundicemos…?») de `b1-t01`, `b3-t07`, `cyl-c01`, `cyl-e17`.
  Total público: 322,5 MB (+3,0 MB). Script reproducible:
  `biblioteca/herramientas/mapas_legibles.py --todo --limpiar`.
- **Más espacio en PC**: `--of-stage: min(100%, 1180px)` para Inicio, Tests,
  Supuestos, Simulacros, Repaso, Progreso, catálogo de Temas, Descargas y
  legales; Inicio en rejilla 2 columnas (tarjeta principal + accesos);
  corrección de Tests a 2 columnas (pregunta + explicación) cuando no hay PDF;
  catálogo de Temas con todos los bloques abiertos en rejilla de 3 columnas.
- **Lectura más limpia**: índice lateral fijo de apartados en escritorio
  (`>=1060px`), tarjeta de control compacta, sin «Con qué me quedo» duplicado
  al pie ni «Practicar 10» repetido en cada apartado; el índice del tema ya no
  apila «Con qué me quedo», ejemplos, ficha e historial; se omite la sección
  «Mapas mentales» del lector web (los mapas se leen en PDF).
- **Visor PDF en escritorio**: barra fija (no se oculta con la rueda), zoom
  `− / % / +` visible, `Ctrl+rueda`, e índice acoplado a la izquierda en vez de
  flotar sobre la página; en móvil sigue auto-ocultándose.
- **Búsqueda de páginas**: `sugerir_paginas.py` paraleliza por tema (la
  publicación privada/pública pasa de >15 min a ~3,5 min).
- **Verificación**: `verificar_web` 864/322,5 MB 0/0; Node 80/0; pytest 472 + 1
  skipped; capturas 1440×900 y 390×844 revisadas (Inicio, catálogo, índice del
  tema, Repaso con TOC, PDF con índice acoplado, corrección de Tests).

## 22-12-2026: cuarta pasada (Neon 4 + Opus 5.6), arranque perezoso, visor y Rust

- **Neon 4 y Opus 5.6**: informes en
  `informes/publicacion/neon-revision-4-2026-12-22.md`,
  `informes/publicacion/opus-5.6-estudio-rust-2026-12-22.md` y estudio conjunto
  en `informes/publicacion/estudio-rendimiento-rust-2026-12-22.md`.
- **SW v27**: fuera PDF.js/legal/iconos grandes de la instalación inicial;
  `RUNTIME_CACHE` los guarda al primer uso; armazón versionado cache-first;
  descargas reanudables (registro parcial), 3 descargadores en paralelo y sin
  `no-store` en URLs con hash.
- **Arranque**: `estudio-tema-vista.mjs` y `estudio-pdf.mjs` se cargan al abrir
  su vista (PDF con precarga en pointerover/focusin); glosario fuera de
  `init()`; Inicio ya no descarga un pack de tema para «Apartado X de Y».
  Medido en local: Inicio 2,03→0,42 s, catálogo 2,05→0,14 s, tema 1,14→0,30 s,
  lectura 0,70→0,13 s, primer canvas PDF 2,56→0,88 s; Inicio 3G 7,20→5,48 s.
- **Visor PDF**: `disableAutoFetch` + `rangeChunkSize` 64 KB, render de la
  página visible primero, liberación de canvas (`width=height=0`) y
  `page.cleanup()`, debounce de zoom 120 ms y búsqueda en 4 workers.
- **Rust**: prototipo `herramientas_rust/pdf_opt` (pdfdiet): 200 MB→174,2 MB
  (-12,9 %) en 22,3 s sobre los 330 PDFs, 0 fallos, texto/TOC/páginas
  idénticos. `flpdf` (Rust) linealiza de verdad (+0,4 % en un PDF de 8 MB);
  `lopdf` 0.48 no escribe `/Linearized` pese a la opción. Veredicto: mantener
  PDF.js en cliente y usar Rust en el build; no reescribir el visor a WASM.
- **Verificación**: `verificar_web` 864/322,5 MB 0/0; Node 80/0; pytest 472 + 1
  skipped; red de Inicio comprobada (16 peticiones, sin PDF.js ni pack de tema).

## 22-12-2026 (tarde): Fase 2/3 completa (Neon + Sonnet + Rust en el build)

- **Índice partido**: `pdfTopics` a `pdf-catalogo-*.json`; raíz 359 KB→139 KB;
  `guidedSummary` para Inicio; catálogo perezoso precargado por el SW para
  offline (Temas con 34 tarjetas sin red desde la primera instalación).
- **Build minificado** (esbuild fijado 0.28.2, SW excluido): JS 412→261 KB,
  CSS 190→149 KB; `modulepreload`; SW v29 con armazón perezoso (Temas/PDF) y
  metadatos en RUNTIME_CACHE.
- **LRU** en `cached` (8 entradas, fijando índice/glosario/catálogos) y caché
  del último `PDFDocumentProxy` (120 s, refs para dos visores,
  `disableStream: true`).
- **Rust en build** (`optimizar_pdfs.py` + `herramientas_rust/pdf_opt` +
  flpdf): 330 PDFs → 321 optimizados, 19 linealizados, 9 conservados;
  200,02→174,51 MB (-12,8 %), 0 fallos de validación; versiones, catálogo de
  descargas y `pdfTopicsFile` actualizados; originales intactos.
- **Búsqueda PDF**: 51 índices de texto (50 PDFs de 60+ págs., 19,9 MB);
  `b1-t01` «amparo» 1,54 s→0,12 s; respaldo a workers si falta.
- **Build final**: 916 ficheros, 316,5 MB; Inicio 3G 3,89 s (antes 7,20 s),
  canvas PDF 0,87 s (antes 1,39 s); offline Inicio+Temas comprobado. Node 80/0,
  pytest 472 + 1 skip, `verificar_web` 0/0.

## 22-12-2026 (cierre de pendientes)

- **Búsqueda PDF completa**: índice de texto para los 124 temas principales
  (125 ficheros, 22,8 MB; los resúmenes/lecturas cortos siguen con respaldo
  paralelo). Al elegir un resultado se calcula el offset del párrafo con
  `paragraphs()` y se muestra una marca visual `.pdf-hit`; probado «amparo» en
  `b1-t01`: 0,12 s, offset 21,56 % en la página 2. Las rutas internas
  `entrada/...` se eliminan del texto indexado.
- **Práctica normal por IDs** en `localStorage` (sin guardar las preguntas
  completas; la reanudación las carga desde los bloques), y `decoding="async"`
  en figuras.
- **`flpdf` local**: copiado a `herramientas_rust/bin/flpdf.exe` (ignorado por
  git) y documentado `cargo install flpdf-cli --version 0.10.0 --root
  herramientas_rust`; `optimizar_pdfs.py` lo detecta sin variable de entorno.
- **ZIP/APK regenerados**: `empaquetar_estudio.py --con-pdf` usa `ZIP_STORED`
  para PDFs; `opofuente-estudio.zip` (258 MB), APK privada (host 192.168.1.133)
  y APK/AAB públicos 1.0.1 (22) reconstruidos. Aviso: el APK/AAB público con
  toda la biblioteca PDF+índices pesa 217/210 MB (supera el módulo base de
  200 MB de Play; para Play harían falta asset packs; el APK directo funciona).
- **Build público final**: 990 ficheros, 319,5 MB; `verificar_web` 0/0; Node
  80/0; pytest 472 + 1 skip; SW v30.

## 22-12-2026 (noche): auditoría Opus 5.6 + actuación Sonnet

- Informe auditor: `informes/publicacion/opus-auditoria-2026-12-22-noche.md`;
  actuación: `informes/publicacion/sonnet-actuacion-2026-12-22-noche.md`.
- **Offline real**: `save()` guarda PDF.js en `RUNTIME_CACHE` antes de marcar
  una descarga con PDF como completa; instalaciones antiguas lo completan al
  activar. `probar_descargas_tablet.py` pasa completo (incluye descarga
  reanudable, práctica sin red y recorrido móvil sin conexión).
- **Práctica sin red**: no se borra la tanda si el pack no cubre todas las
  preguntas; se conserva y avisa. `home()` usa `guidedSummary` para «Continúa».
- **Búsqueda PDF unificada**: un solo `goToMatch()` para desplegable, `< >` y
  Enter; primer salto a la coincidencia 1, reelección estable, control de
  `searchVersion` tras cada `await`, offset exacto + `.pdf-hit`.
- **Índices**: unión de palabras cortadas a final de línea (`admi- nistracion`
  → `administracion`), versión del normalizador en el nombre, ficheros
  perezosos renombrados por hash del contenido final (sin huérfanos), rastros
  comprobados también en `pdf-texto-*`.
- **Teclado/recuperación**: Enter/Espacio solo sobre el papel; páginas fallidas
  con botón Reintentar; `pagehide` respeta bfcache; PDF guardado de edición
  anterior sigue abriendo sin red y avisa «Actualizar».
- **Verificación**: SW v31; Node 83/0; pytest 483 + 1 skip; `probar_descargas_tablet.py`
  OK; `verificar_web` 990 ficheros / 319,4 MB, 0/0. ZIP/APK privada y
  APK/AAB públicos 1.0.1 (22) regenerados.

## 22-12-2026: automatización de rondas Opus auditor / Sonnet actuador

- `herramientas/ronda_claude_auto.py`: comprueba cuota de Claude con una llamada mínima; si no hay cuota termina sin tocar nada. Si hay cuota y el árbol `main` está limpio: Opus 5.6 audita, Sonnet 5.6 implementa el top 3, se ejecutan Node + pytest + `empaquetar_web` + `verificar_web`; solo si todo pasa hace commit/push a `main` y despliega en `gh-pages` con `herramientas/desplegar_gh_pages.py`. Si algo falla deja los cambios sin commitear y escribe el parte en `informes/publicacion/ronda-auto-*.md`.
- Tarea programada en T3 Code: cada 4 horas; si la cuota sigue agotada el script sale en segundos. Los ZIP/APK móviles no se reconstruyen automáticamente.

## 23-12-2026: segunda ronda automática y continuación manual Opus/Sonnet

- Tarea de las 02:33: Opus auditó y Sonnet implementó conservación de la
  edición anterior al actualizar descargas, índice atómico con perezosos,
  PDF.js como requisito de «Listo sin conexión» y pruebas offline; SW v32;
  commit `f0b8867`; gh-pages actualizado; ronda correcta.
- Continuación: Sonnet añadió borradores de supuestos (`drafts`) a la copia de
  seguridad, tema `auto` real por defecto, filtrado de protocolos en enlaces
  PDF (`http/https/mailto`), aria-label con texto de anotación, SW v33 y
  puertas completas en `ronda_claude_auto.py` (empaquetar/verificar, auditoría,
  probar_publicacion, ZIP privado y prueba Edge offline).
- `probar_publicacion.py` se arregló para el índice partido y la auditoría
  `auditar_explicaciones_estudio.py` para el glosario perezoso. GSI (58 temas)
  aún no publica fichas de repaso ni recurrencia: queda como aviso explícito,
  no como fallo bloqueante; el resto de programas sí las tienen.
- Verificación: Node 95/0; pytest 483 + 1 skip; `auditar` 20.941/0;
  `probar_publicacion` 0 problemas con aviso GSI; `probar_descargas_tablet`
  OK; `empaquetar_web`/`verificar_web` 990/319,4 MB 0/0; SW v33 en vivo.

## 23-12-2026: tercera ronda (Opus auditor; implementación al agotarse Sonnet)

- Opus auditó el estado 93c3b04 y propuso: búsqueda/Examen offline, textFile heredado en resúmenes/lecturas, vigencia GSI y Qué estudiar GSI. Sonnet agotó su límite de 5 h antes de actuar; la implementación y verificación se hicieron desde el hilo principal.
- **Offline**: el SW acepta índices `pdf-texto-vN-*`, `runtime()` consulta también `CONTENT_CACHE`, los packs incluyen su índice de texto con bytes exactos y el visor toma `textFile` del catálogo. Búsqueda rápida y panel Examen funcionan sin red tras descargar el tema.
- **Resúmenes/lecturas**: `pdfVariant()` evita heredar el `textFile` del temario completo; el visor ignora índices con un número de páginas distinto al documento. Sin índice se busca página a página.
- **GSI**: `merge_program_batches` valida y publica `vigencia` solo si no es `vigente`; los 361 históricos y 52 discrepancias ya están en bloques/packs. Aviso visible tras responder; las históricas van al final en tandas por tema; simulacros intactos.
- **Verificación**: Node 95/0; pytest 483 + 1 skip; auditar 20.941/0; `probar_publicacion` 0 problemas (aviso GSI de fichas); `verificar_web` 990/319,5 MB 0/0; SW v34 en vivo.

## 24-12-2026: rondas automáticas Opus/Sonnet (hasta agotar Claude)

- `06:29`: `16ce0a3` — repaso de fallos/dudas, red caída con cobertura, simulacros sin banco parcial, actualizaciones sin caché HTTP; SW v36.
- `06:47`: `b92477c` — realign por ID, preguntas retiradas sin borrar la tanda, red colgada con límite de 10 s, SW v37.
- `07:07`: `55c2457` — Repaso con supuestos, gestor único de Atrás web, racha en IndexedDB; SW v38.
- `07:25`: `234b1ee` — avance único de supuestos descargados, descarga colgada con corte, cronómetro al reanudar; SW v39.
- `07:41`: cambios de tests por bloque, arranque sin red de `/`, corrección guardada de simulacros; SW v40 (tablet gate pasó al repetir).

## 24-12-2026 (mediodía): continuación automática

- `12:15`: `87d80c4` — nueva ronda Opus/Sonnet; commit y despliegue OK (solo la prueba de tablet falló una vez por la intermitencia conocida del recorrido `run`; pasó al repetirla).
- `12:34`: cambios de Sonnet v42 (actualización de shell en espera, avisos de carga en Temas/PDF, Saltar/Terminar y Practicar): tablet gate pasó al repetir; commit posterior.
- Claude agotado hasta las 17:10; GPT sigue disponible para la siguiente ronda.

## 24-12-2026 (tarde): ronda GPT y continuación

- `ronda_auto` 11:53: Claude agotado; `12:15` y `12:34` completaron dos rondas Opus/Sonnet (`87d80c4`, `3d9245c`, SW v42).
- GPT/Codex `13:05`: auditoría e implementación (`realignCase` para supuestos, instalación SW atómica con catálogo perezoso obligatorio, cronómetro suspendido al ocultar pantalla); SW v43. La prueba de tablet pasó tras corregir esperas de activación del SW y la expectativa de `.session-position` con cronómetro; commit posterior.
- Claude agotado hasta 17:10 y GPT hasta 17:13; se mantiene la automatización en este hilo.

## 24-12-2026 (cierre con DeepSeek/Helium/Hydrogen/Ember)

- Helium auditó los pendientes; DeepSeek implementó: `legal.html` en SHELL y poda de catálogos perezosos en `RUNTIME_CACHE` (SW v46), entrega local segura de `PDFDocumentProxy` en aperturas concurrentes, y prioridades GSI para los 58 temas con su UI desacoplada de la ficha de repaso.
- Hydrogen revisó el diff sin bloqueantes; Ember revisó la captura de «Qué estudiar» GSI y se ajustaron textos/evidencia (sin «0 exámenes de referencia», sin repetir el título, nota de muestra GSI).
- `contactoEmail` sigue vacío: no hay email de Testario en el repo y no se debe inventar; decisión de David. `sol` no está en el catálogo de modelos disponible.

## 29-12-2026: MVP funcional (navegación, plan, diagnóstico, backup, SEO)

- Landing comercial indexable y páginas `/tai/`, `/gsi/`, `/cyl/`; programa por URL (`?programa=`); SW v77 sin secuestrar la portada.
- Plan personal: fecha de examen opcional por oposición, objetivo diario 10/15/25/40, panel «Tu plan de estudio», onboarding y resumen semanal (`d058df1`).
- Navegación por hash/URLs compartibles y Atrás (`#inicio`, `#tests`, `#progreso`, `#tema/<id>`), backup incluye ajustes del plan y módulo de diagnóstico de 20 preguntas (`23e5ad1`).
- Diagnóstico inicial TAI integrado en Inicio/Tests: 5 preguntas por bloque, resultado, prioridades y aviso `planFailed` (`4042549`).
- RAG: reranking léxico opcional, etiquetado temático sidecar, evaluación de 100 consultas, auditoría de calidad/derechos y QA de UI pública (`7f9c439`, `d107dba`).
- Informes de producto: `informes/producto/{mvp-funcional,plan-comercial,seo-ui,calidad-banco,compra-astra,compra-neon,diagnostico,ui-publica}-2026-12-29.md`.
- Pendiente para el siguiente bloque: simulacros TAI A/B comparables, build comercial limpio de derechos, sync/exportación Android y decisiones legales/cobro.
