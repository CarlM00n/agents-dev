# Agent Office — Hoja de ruta

## 0.10.2 — HECHO

Estado: QA la validó. Probado solo con pruebas automáticas, no en VS Code real.

### Qué se hizo
- **Botón ▶ Demo explicado.** La app dice con palabras simples: muestra agentes de mentira para que veas cómo se ve la oficina; no toca tus datos reales.
- **Demo sin choques.** Los agentes de la demo llevan «(demo)» en el nombre. Por ejemplo, el «Reporter» falso ya no choca con el Reporter real.
- **Demo sin duplicados.** Pulsar ▶ varias veces no duplica los temporizadores.
- **🧹 Quitar demo.** Botón para limpiar la demo.
- **Comandos de chat en 1 clic.** Se instalan desde la pantalla de bienvenida (con «Voy a programar») y hay un botón visible. Ya no están escondidos solo en Ayuda → Chat de Claude.
- **CLAUDE.md del proyecto.** Agent Office pregunta 4 cosas: qué es, para quién, qué tecnología usa y qué reglas hay. Guarda la respuesta en una sección con marcas dentro del CLAUDE.md de la carpeta.
  - Solo escribe dentro de sus marcas. Lo que escribiste fuera no se toca.
  - Escritura segura, con copia de respaldo.
  - Tiene interruptor para apagarlo.
  - Es «mejor esfuerzo»: solo ve tus mensajes y la última respuesta de Claude, no toda la conversación.
- **Ayuda más corta.** Cuatro pestañas y un resumen de 1 minuto.
- **Agente Ciberseguridad.** Es el séptimo del equipo base. Revisa en paralelo a QA y deja sus reportes en `ia-reports/seguridad/`. No es una auditoría certificada.

### Correcciones de QA
- Corregido: las marcas se podían inyectar en el CLAUDE.md.
- Los mensajes de error ahora están en español.
- Corregida la ruta que muestra el error.
- Manual (README) sin negritas partidas.

### Hallazgos cerrados
- Demo (consulta-demo): 3 resueltos (choque de nombre con «Reporter», falta de limpieza y protección contra pulsaciones repetidas, riesgo de pisar el CLAUDE.md del usuario).
- 0.10.2: 4 resueltos (los de la sección de arriba).

## 0.10.3 — HECHO

Estado: QA la validó. Probado solo con pruebas automáticas, no en VS Code real.

### Qué se hizo
- **Modo ahorro activado por defecto.** Se apaga con un interruptor en el Tablero. Gasta menos porque:
  - Omite los protocolos si el agente ya tiene archivo.
  - La consulta del PO es más corta.
  - El detalle de cada tarea se corta a unos 400 caracteres.
  - /PO-Plan es más corto.
  - Las tareas del chat se crean solo si piden trabajo.
  - Reporter y Scrum Master usan el modelo haiku.
  - Muestra un contador aproximado de contexto.
- **Aviso:** el Autopiloto gasta más, aunque el Modo ahorro esté activado.
- **Guardado seguro al detener el servidor.**
- **Sin hallazgos duplicados** en los reportes.

### Hallazgos cerrados
- 0.10.3: 2 de gravedad baja resueltos.

## 0.10.4 — HECHO

Estado: QA la validó. Probado solo con pruebas automáticas, no en VS Code real.

### Qué se hizo
- **Pestaña Reuniones más clara.** Cada agente muestra lo que hizo en máximo 10 palabras. Si hay más agentes, aparece «+N más».
- **Texto completo al pasar el cursor.** Pasas el mouse sobre el resumen y ves todo el texto.
- **Acta completa.** El archivo .md de la reunión guarda el texto completo, no el resumen corto.
- **Ayuda más limpia en «Agentes».** Se quitó la nota que explicaba ▶ Demo. Esa explicación queda en la Ayuda.

## 0.10.5 — seguridad — HECHO

Estado: revisión de Ciberseguridad con pruebas reales y re-prueba de QA. Esto NO es una auditoría certificada. Probado con pruebas automáticas y servidores temporales, no en VS Code real.

### Qué se hizo
- **Tus datos privados.** La carpeta de datos solo la puede abrir tu usuario (permisos 0700). Los archivos solo los puede leer y escribir tu usuario (permisos 0600).
- **Token entre procesos locales.** El servidor, los hooks y los comandos usan una clave secreta para hablarse. Protege contra páginas web que intenten usar Agent Office.
  - Límite conocido: no protege contra otros programas que corran en tu mismo equipo.
- **Token raro no tumba el servidor.** Si el token tiene caracteres raros, el servidor sigue funcionando. Los errores internos tampoco lo apagan.
- **Enlaces simbólicos bloqueados.** Agent Office no sigue accesos directos (enlaces simbólicos) en reportes, agentes ni comandos. Tampoco en las carpetas intermedias.
- **Reportes solo en zonas seguras.** La carpeta de reportes debe estar en tu carpeta personal o dentro del proyecto.
- **CLAUDE.md solo con tus tareas.** Al CLAUDE.md del proyecto solo entran tareas que escribiste tú. Las tareas de agentes o de /tarea no entran.
- **/tarea más seguro.** Usa un separador seguro y el token ya no aparece en la línea de comandos.
- **Un solo token aunque haya dos instancias.** Si abres Agent Office dos veces, usan el mismo token.
- **Aviso de permiso.** Si llega un hook sin permiso, el panel te avisa.
- **Reuniones más seguras y legibles.**
  - El símbolo `|` se escapa, así no rompe la tabla.
  - «Sigue» y «bloqueos» se resumen.
  - Una palabra muy larga se corta a 30 caracteres.
  - Aparece una fila «Sin asignar».
- **Herramientas fijas.** Hay un archivo de bloqueo (lockfile) y la herramienta de empaquetado tiene versión fija.

### Hallazgos cerrados
- Revisión de seguridad 0.10.5: cerrados los hallazgos de QA y la re-prueba de QA.

## 0.10.6 — segundo plano — HECHO

Estado: QA la validó. Probado con pruebas automáticas y hooks simulados, no en VS Code real.

### Qué se hizo
- **Tareas en segundo plano visibles.** La tarea se queda en el tablero con sus subtareas hasta que termina el último subagente.
- **Tope de 30 minutos.** Si un subagente en segundo plano no avisa que terminó, la tarea se cierra sola a los 30 minutos.
- **Subagente en segundo plano que sigue vivo.** Ya no se cierra al instante cuando Claude responde.
- **Ideas para el PO que se limpian solas.** Las planificadas o hechas se quitan a los 2 minutos, las que están analizando a los 10 minutos. Las ideas nuevas nunca se borran solas.
- **Reportes de ideas intactos.** Los archivos .md no se borran; el índice de reportes lee lo que hay en el disco.
- **Modo ahorro:** el texto de cada idea se corta a 400 caracteres.

## 0.10.7 — HECHO

Estado: QA la validó. Probado con pruebas automáticas y hooks simulados, no en VS Code real.

### Qué se hizo
- **Filtro de agentes completo.** El filtro del Tablero muestra a todos los agentes, agrupados por equipo.
- **Conteo de tareas abiertas.** Cada agente del filtro muestra cuántas tareas abiertas tiene.

## 0.10.8 — HECHO

Estado: QA la validó. Probado con pruebas automáticas y hooks simulados, no en VS Code real.

### Qué se hizo
- **Dos sesiones con el mismo nombre de carpeta.** Ya no se cierran las tareas una de la otra.
- **Plan tardío sin mezclar ideas.** Si llega un plan tarde para una idea que ya se limpió, no se pega a otra idea.
- **Filtro sin distinguir mayúsculas.** Escribir en minúsculas o mayúsculas da el mismo resultado.
- **Nombres de reportes de ideas.** Se guardan como `idea-<título>.md`.
- **Agente nuevo: Diseñador UX/UI.** Es el octavo del equipo base, del equipo Automatización.
  - Solo hace diseño y código de front web o mobile.
  - No es un puesto único.
  - Al terminar, crea una tarea «Probar:» para QA con revisión de responsive y accesibilidad.
  - Es un agente de IA, no un diseñador humano.

## 0.10.9 — HECHO

Estado: corrige los hallazgos que QA encontró en la 0.10.8. **QA todavía no la re-probó**: la verificó el Product Owner con pruebas automáticas nuevas y un servidor temporal, no en VS Code real.

### Qué se hizo
- **El diseñador ya no toma el rendimiento.** Las tareas de rendimiento y optimización van al Developer en Jefe.
- **Migraciones y base de datos con dueño.** Tienen un agente responsable asignado.
- **Menos falsas alarmas de seguridad.** La palabra «datos» sola ya no activa la revisión de seguridad del diseñador.
- **Filtro sin dueños repetidos.** Ya no aparecen dos veces dueños que no existen por diferencias de mayúsculas.

## 0.10.10 — HECHO

Estado: la validaron QA y Ciberseguridad con pruebas automáticas, servidores temporales y hooks simulados. **NO** se probó con Claude Code ni con VS Code reales.

### Qué se hizo
- **Guía al compactar.** Al compactar, Agent Office pasa a Claude Code una instrucción fija de máximo 600 caracteres sobre qué conservar (hook PreCompact). Se apaga con el interruptor «Guía al compactar».
- **Aviso de conversación larga.** El panel avisa cuando la conversación crece. Solo mide el tamaño del archivo de la conversación; es una cifra aproximada de tokens. Avisa una vez por sesión y se limpia al compactar.
- **Botón «Compactar antes» (opcional).** Escribe `autoCompactWindow` en el settings.json de Claude Code, con copia de seguridad. Es reversible y nunca se activa solo.
- **«Hecho recientemente» en el CLAUDE.md del proyecto.** Muestra solo tus tareas, hasta 10, dentro de 3 KB.
- **Aclaración:** no existe compactar automático desde fuera. Claude Code compacta solo o con `/compact`.

## 0.10.11 — HECHO

Estado: corrige los hallazgos de la revisión de la 0.10.10. El Product Owner la verificó con pruebas automáticas nuevas. **QA y Ciberseguridad todavía no la re-probaron**. No se probó con Claude Code ni con VS Code reales.

### Qué se hizo
- **Respaldo y archivo temporal seguros.** El respaldo y el archivo temporal del settings.json no siguen enlaces simbólicos.
- **Sin pisar cambios ajenos.** Si otra herramienta edita el settings.json mientras se guarda, no se pisa su cambio.
- **Aviso solo para conversaciones reales.** El aviso de conversación larga solo mide archivos .jsonl.
- **Guía sin cortar palabras.** La guía de compactación no corta palabras a la mitad.
- **Aviso recordado.** Si ocultaste el aviso, sigue oculto al recargar.
- **Pruebas independientes del equipo.** `npm test` ya no depende del entorno de cada equipo.

## 0.11.0 — HECHO

Estado: reorganización del código sin cambiar lo que hace la herramienta. Las Fases 3 y 4 **no** pasaron por la revisión de QA ni de Ciberseguridad. **NO** se probó con VS Code, Antigravity ni Claude Code reales.

### Qué se hizo
- **Servidor en módulos.** `server/server.js` (2497 líneas) pasó a 35 módulos en `server/` y `server/routes/`, con un estado único `S`.
- **Cliente en archivos.** `public/ui-extra.js` (868 líneas) pasó a 7 archivos del cliente.
- **Pruebas en archivos por tema.** `scripts/selftest.js` (1909 líneas) pasó a `scripts/tests/NN-tema.js`: 19 archivos, más ayudas y un ejecutor. Son las mismas 633 + 30 aserciones.
- **Corrección extra.** El `.vsix` llevaba la carpeta `ia-reports/` (reportes con textos de chats). Ahora se excluye en `.vscodeignore`.

### Qué se verificó
- `npm test` en verde, con las mismas 44 rutas.
- `/api/state` idéntico al de la 0.10.11, también arrancando el servidor desde el `.vsix` desempaquetado.
- QA revisó el servidor: sin regresiones. No hay alias por valor de `S`, no hay `ReferenceError`, los hooks y las rutas respondieron sin error 500, y con la misma secuencia salieron el mismo estado y los mismos reportes que el original.
- El cliente cargó en Chrome sin cabeza, sin errores y con las mismas 11 claves de `ExtraUI`.

### Qué NO se verificó
- VS Code y Antigravity reales.
- Claude Code real.
- El token con la autenticación activa en QA.
- SSE con un cliente.
- Las Fases 3 y 4 no tuvieron revisión de QA ni de Ciberseguridad.

### Pendiente de esta versión
- El cliente comparte ámbito global: hay que vigilar los nombres repetidos.
- Un archivo de prueba nuevo debe llamarse `NN-nombre.js`.

### Próximo
- Comando único `npm run office`: arranca, instala los hooks y abre el navegador.
- Selector de IA: Claude primero y Codex después. No se ha probado con Codex real; los hooks de Codex existen según su documentación oficial.

## 0.12.0 — HECHO

Estado: se puede usar sin VS Code y hay un primer soporte EXPERIMENTAL de Codex. **No uses la 0.11.0**: tenía un fallo (ver abajo) que esta versión corrige.

### Qué se hizo
- **`npm run office` para usar sin VS Code.** Pide Node 18+ y se corre desde la carpeta del proyecto. Instala los hooks (avisa antes y hace respaldo), arranca el servidor o reutiliza el que ya corre, y abre el navegador. Opciones: `--sin-hooks`, `--no-abrir`, `--ia claude|codex|ambas`. Comprueba el puerto antes de tocar nada y no manda el token por la red.
- **Codex EXPERIMENTAL.** Selector «Tu IA» en Ajustes: Claude (por defecto), Codex o Las dos. Instala y quita los hooks en `~/.codex/hooks.json` y los agentes `.toml` en `~/.codex/agents`. El hook solo observa. Si eliges Claude, se ignoran los eventos de Codex; el texto de Codex no crea tareas, hallazgos ni planes. Los agentes llevan la marca «Codex».
- **Corrección del fallo de la 0.11.0.** Un `onState` global pisaba al de `app.js` y la lista de agentes no se redibujaba. La 0.11.0 NO debe usarse.
- **Corrección extra.** `ia-reports/` queda fuera del `.vsix` en cualquier carpeta.

### Qué se verificó
- `npm test` en verde: mismas rutas más 3 de Codex. `/api/state` igual al base, salvo `settings.provider`.
- QA con pantalla real (Chrome sin cabeza): la lista pasa de 7 a 9 agentes al llegar uno por SSE; Tablero, Reportes, Reuniones y Ajustes; Conectar y Quitar Codex en un HOME temporal; `office.js`; el hook `--codex` con entradas rotas; TOML con casos raros.
- Ciberseguridad: sin inyección TOML, sin XSS, `.vsix` sin datos privados.
- Hallazgos corregidos: 2 medios (el token se mandaba a un programa que ocupara el puerto; los eventos de Codex no estaban aislados) y 8 bajos. El Product Owner los verificó con pruebas.
- El `.vsix` 0.12.0 se desempaquetó, se arrancó el servidor desde ahí y la lista se pinta (7 a 9). Un zip limpio para compartir se probó desde cero con un HOME temporal.

### Qué NO se verificó
- Codex real: el formato de `hooks.json` solo está confirmado en su documentación; no se probó que Codex acepte los archivos ni la confianza con `/hooks`.
- VS Code y Antigravity reales.
- Windows y Linux.
- Abrir el navegador de verdad.
- QA y Ciberseguridad NO re-probaron las correcciones de la última ronda.

## 0.13.0 — HECHO

Estado: bienvenida en dos pasos, elección de IA (Claude Code o Codex experimental), interfaz más amigable y una ronda de seguridad. **NO** se probó con VS Code, Antigravity, Claude Code ni Codex reales.

### Qué se hizo
- **Bienvenida de dos pasos.** Paso 1 «¿Qué IA usas?»: Claude Code, Codex (experimental), Las dos o Aún no tengo ninguna. Cada opción muestra su estado (Conectada, Falta instalar o No encontrada) y un botón Conectar. Paso 2: «Crear mi equipo» o «Crear desde cero». El equipo se crea en la carpeta de la IA elegida: archivos .md para Claude y .toml para Codex; con «Aún no tengo ninguna» la creación queda diferida. Quien ya usaba la herramienta no ve la bienvenida. Si cierras la ventana, no se guarda nada a medias.
- **Ajustes → Tu IA.** Ahora incluye «Aún no tengo ninguna», con su panel y el botón «Conectar Claude Code».
- **Interfaz más amigable.** La bienvenida ya no se corta a 360 px. La cabecera se pliega y no deja botones fuera de pantalla entre 320 y 1280 px. El estado vacío muestra 3 pasos y «Ver demo». Los errores dicen qué hacer. El foco queda dentro de las ventanas y las pestañas se mueven con flechas y llevan aria.
- **Seguridad.** Codex no crea tareas ni subtareas. Instalar y quitar hooks es seguro con enlaces simbólicos, tanto en la extensión como en `npm run office`. `CODEX_HOME` se resuelve con realpath. Los agentes editados a mano tienen respaldos numerados. Se añadió nosniff y las rutas con `~` se resuelven bien.
- **Documentación.** `INICIO-RAPIDO.md` va dentro del zip. El README es honesto sobre los datos: no se conecta a internet, pero los títulos de tareas y el contexto se suman a lo que la IA ya envía.
- **Pruebas 24 a 27.** Las 25 y 27 usan pantalla real con Chrome sin cabeza y se saltan si no hay Chrome. Se endurecieron contra fallos intermitentes.

### Qué se verificó
- `npm test` en verde, 4 corridas seguidas tras endurecer las pruebas de pantalla.
- Mismas rutas que antes más las 3 de `/api/provider`. `/api/state` igual al base, salvo campos nuevos de `settings`.
- QA: pantalla real con Chrome sin cabeza a 5 anchos, foco, pestañas, primer uso completo con «Las dos» (dejó 8 agentes .md y 8 .toml), regresión de Claude y las correcciones de Codex.
- Ciberseguridad: sin hallazgos altos; 1 media y 1 media-baja, corregidas.
- Los hallazgos se corrigieron y QA los re-probó, salvo los detalles de la última tanda, que verificó el Product Owner con pruebas.

### Qué aprendimos
- La 0.11.0 salió con un `onState` global duplicado que pisaba el de `app.js` (la lista no se redibujaba), porque la revisión de nombres repetidos ignoraba líneas con sangría. Ahora hay una prueba de pantalla que cuenta elementos.

### Qué NO se verificó
- VS Code y Antigravity reales.
- Claude Code real.
- Codex real: el formato de `hooks.json` solo está confirmado en su documentación.
- Windows y Linux.
- Lector de pantalla.
- Un `settings.json` enlazado hacia fuera del HOME, probado en pantalla.
- Que la intermitencia original de la prueba 27 esté realmente resuelta (antes no se reprodujo).

## 0.13.1 — HECHO

Estado: `npm run office` más claro cuando algo falla y panel adaptado al ancho real de la pestaña de VS Code. Falta confirmar el panel dentro de VS Code de verdad.

### Qué se hizo
- **`npm run office` avisa claro, en español.** Si Node es menor que 18, o si la carpeta de datos (`data/` u `OFFICE_DATA`) no se puede escribir. La comprobación es una escritura real al arrancar. Si falla, sale con código 1 sin instalar hooks ni tocar `~/.claude`, y sugiere mover la carpeta u `OFFICE_DATA`. El servidor ahora avisa una vez por archivo cuando un guardado falla (antes se tragaba el error en silencio).
- **Panel adaptado.** A partir de una captura real de la pestaña de VS Code (~725 px): el panel debajo de la vista 3D conservaba un ancho fijo (~62vw) y dejaba media pantalla vacía; ahora ocupa el 100%. Los interruptores del Tablero quedan en una línea con la explicación debajo, sin nombres partidos, y las columnas del Tablero se adaptan. No hay nada cortado ni scroll horizontal en 320, 360, 480, 600, 725, 900, 1100 y 1440 px en las 5 pestañas.
- **`INICIO-RAPIDO.md`** con respuestas a «Node viejo» y «No puedo guardar en…».
- **Pruebas 28 y 29.** La 28 revisa que `office` sea robusto; la 29 revisa el panel adaptado en pantalla real y se salta si no hay Chrome.

### Qué se verificó
- `npm test` en verde y mismas rutas.
- El Developer en Jefe y el Diseñador probaron con Chrome sin cabeza y mediciones por ancho; el Product Owner miró la captura de 725 px.
- La 0.13.0 instalada en un VS Code real es idéntica al .vsix y su servidor responde con la IA «Claude» elegida y conectada y los hooks sin duplicados (verificación de solo lectura).
- El .vsix 0.13.1 desempaquetado arranca y la lista de agentes se pinta y crece (7 a 9).

### Qué NO se verificó
- El panel dentro de la pestaña real de VS Code: la emulación solo imita el ancho; falta confirmarlo en el editor real.
- Windows.
- Node 16 real (la versión se simuló).
- VS Code y Antigravity reales con la 0.13.1.
- Codex real y lector de pantalla.
- Agentes y Reportes con contenido real a esos anchos.
- QA y Ciberseguridad no revisaron los cambios de esta versión, salvo la prueba del zip de QA si ya consta.

## 0.13.2 — HECHO

Estado: correcciones a raíz de que QA probó el zip como lo haría una persona que lo usa por primera vez. Falta que QA re-pruebe esta versión.

### Qué se hizo
- **Conectar Claude instala también los comandos de chat.** Al conectar Claude desde Ajustes o la bienvenida (`POST /api/provider/connect` con claude o both) se instalan `/PO-Plan`, `/tarea`, `/oficina` y `/revisar`. Antes, quien entraba por «Aún no tengo ninguna» → equipo → «Conectar Claude» se quedaba sin ellos. Con Codex o ninguna IA no se instalan.
- **«Crear mi equipo» ya no sugiere `/PO-Plan`** si la IA es Codex o ninguna.
- **Sin banner de «agentes sin archivo»** cuando la IA elegida es «ninguna».
- **El mensaje «No puedo guardar en…»** ya no sugiere `OFFICE_DATA` si esa variable ya está definida.
- **Texto del autopiloto** con «Estado: activado/apagado».
- **README y guía al día:** bienvenida de dos pasos, el primer uso sin `--ia` no instala hooks, y la dirección que imprime la terminal.
- **Prueba 30** para lo anterior.

### Qué se verificó
- `npm test` en verde.
- El Product Owner comprobó en pantalla real (Chrome sin cabeza) sobre el .vsix 0.13.2 desempaquetado: el texto del autopiloto con «Estado», el banner de agentes sin archivo presente con Claude y ausente con «ninguna» desde el inicio, y que la lista de agentes se pinta (ExtraUI con 11 claves).
- El zip 0.13.2 se probó desde cero en una carpeta con espacios y acentos y con HOME temporal: arranca, la página responde 200 y no instala hooks en el primer uso.
- QA probó el zip 0.13.1 (de ahí salieron los hallazgos de esta versión).

### Qué NO se verificó
- QA NO re-probó la 0.13.2.
- VS Code y Antigravity reales con la 0.13.2. Falta confirmar el panel adaptado de la 0.13.1 en una pestaña real.
- Windows.
- Codex real.
- Claude Code real con los comandos instalados al conectar después.
- Lector de pantalla.

### Pendiente que sale de esta versión
- El banner de «agentes sin archivo» no se redibuja al cambiar de IA en Ajustes hasta que cambia el registro (limitación que ya existía).
- La vista 3D es pequeña a ~725 px con el panel debajo.
- Un clic en ▶ Demo no arrancó una vez en la prueba de QA (no se reprodujo).

## 0.14.0 — HECHO

- Texto opcional al Aceptar, Devolver o Rechazar una decisión.
- Antigravity experimental, solo observa (`node scripts/antigravity.js conectar`).
- Proyecto preparado para repositorio público: `.gitignore`, `CONTRIBUTING.md` y pruebas automáticas en GitHub.
- Arreglo: a veces la bienvenida no salía al cargar la página.

Verificado con `npm test` y con QA y Ciberseguridad (decisiones y Antigravity simulado). QA no re-probó las últimas correcciones. **No** probado con Antigravity, Claude Code, Codex ni VS Code reales, ni en Linux o Windows.

- Pendiente: copias temporales de un subagente en paralelo (planificado) y la llave para la página (riesgo local conocido).

## 0.14.0: copias en paralelo — HECHO

- Opción apagada por defecto: sugiere a Claude un «Clon» para tareas pendientes independientes del mismo puesto (máximo original más uno).
- Cada tarea queda atada a su instancia; sin aviso de fin no pasa a Hecho.
- Arreglo: un subagente en segundo plano ya no se daba por terminado al lanzarse.

Límites conocidos (bajos): apagar la opción con dos copias trabajando puede cerrar ambas; una tarea creada después del lanzamiento puede dejar la primera en «Revísala».

Verificado con `npm test`, QA y Ciberseguridad con eventos simulados. **No** probado con Claude Code real. Pruebas automáticas en GitHub (Linux): en verde tras corregir la prueba del TOML de Codex.

## 0.15.0: Gemini y proyectos separados — HECHO

- Gemini (Antigravity, experimental, solo observa) en Ajustes «Tu IA» y en la bienvenida.
- Arreglo: contexto, reportes y entregas de tareas ya no mezclan proyectos; los reportes no pierden contenido antiguo.
- Arreglo: el hook de Antigravity usa un Node real (antes no lo encontraba con nvm).

Real: un Antigravity IDE 2.10.0 envió avisos con la conexión por consola. **No** probado desde la pantalla con Antigravity real, ni en VS Code o Windows.

Límites conocidos: carpeta de reportes dentro de un proyecto deja fuera a los demás sin aviso; tras actualizar, los hallazgos antiguos pueden quedar solo en la copia `.bak`; el foco se pierde al pulsar «Entregar»; reportes viejos sueltos en carpetas compartidas.

## 0.16.0: Copilot y etiqueta de IA — HECHO

- GitHub Copilot (VS Code), experimental, solo observa, en «Tu IA» y por comando; el hook de Claude descarta lo que viene de Copilot sin enviar contenido.
- Etiqueta `nombre(IA)` en lista, ficha, 2D/3D, dueño de tareas, reuniones; caja de búsqueda en el Tablero.

Real: una captura con Copilot gratis de VS Code mostró cinco tipos de aviso y sus campos. **No** probado: el archivo de hooks que escribe Agent Office con un Copilot real, el 3D con etiquetas largas, VS Code ni Windows. Límite: Claude lanzado desde una terminal de Copilot que hereda `COPILOT_HOOK_DIR` se descarta.

## 0.17.0: estado de las conexiones — HECHO

- Los botones «Conectar» ya no se muestran siempre: conectada → «✔ Conectada» + «Quitar»; vieja → «Reconectar»; ilegible → «Reintentar» (campo `reason` en el servidor para las 4 IAs).
- Un archivo de hooks que es un enlace dentro de tu carpeta personal se trata como un archivo normal; archivo vacío conectable; el servidor nunca sobrescribe un archivo ilegible.

Verificado con `npm test` y con QA y Ciberseguridad (Chrome sin pantalla, archivos de prueba). **No** probado con Claude Code, Codex, Gemini ni Copilot reales, ni en VS Code o Windows. Límite: Claude y Codex no detectan puerto cambiado ni script borrado.

## 0.17.1: correcciones (sin publicar)

- Corregido (QA y Ciberseguridad lo re-probaron): un archivo vacío ya no pisa el respaldo; se relee a los 150 ms y el enlace se revisa antes de escribir.
- Corregido y re-probado por QA: con `ia-reports/README.md` vacío, el índice ya se escribe (antes avisaba «demasiadas copias»).
- Corregido y re-probado por QA: `scripts/install-hooks.js` ya usa `installSafe`/`removeSafe` (no sigue enlaces fuera de la carpeta) y acepta `settings.json` vacío.
- Corregido y re-probado por QA: las opciones desconocidas (como `--remove`) se rechazan sin instalar; `.claude` o `settings.json` como enlace roto no toca nada y lo avisa; `--print` falla con formatos inválidos; se acepta `settings.json` con BOM.
- Abierto [baja]: `--port abc` o sin número instala con 4747 sin avisar, y `--port 99999` se acepta. Contingencia: revisar el puerto antes de instalar.
- Abierto [baja]: `"hooks":[null]` dentro de una entrada da un error en inglés (no toca nada).
- Abierto [baja]: `--uninstall` con `Stop:{}` dice «Hooks quitados» sin quitar nada.
- Sin confirmar: un reporte de prueba en Windows con la extensión de OpenAI (Codex) no pudo conectar y pedía Claude. Causa no confirmada y no reproducida.
- Nuevo: comandos de chat para Codex en 1 clic: skills `$po-plan`, `$tarea`, `$oficina` y `$revisar` en `~/.agents/skills` (`server/codex-commands.js`, prueba 50). `npm test` en verde; **sin probar con un Codex real**. `$po-plan` crea las tareas directamente, sin consultar al equipo ni pasar por la cadena de QA.
- Comprobado en una Mac: Codex marca los hooks como «untrusted» hasta que se aprueban con `/hooks`; por eso el agente no aparecía. **Pendiente** confirmar que aparece tras aprobarlos.
- Ciberseguridad re-probó `scripts/install-hooks.js` sin hallazgos medios o mayores. Notas bajas (vistas solo en el código): con `--project`, un enlace que queda dentro del repo se sigue; el `settings.json` del repo guarda la ruta absoluta del equipo (con el usuario); `safeWrite` crea el temporal sin `wx`; el añadido a `.gitignore` sigue enlaces.

## 0.18.2 (sin publicar)

- Las tareas creadas con los comandos de chat guardan la carpeta del proyecto (si la IA la envía).
- INICIO-RAPIDO explica los comandos de Codex y la aprobación de hooks; README reorganizado.

## 0.18.1 (sin publicar)

- Con «Tu IA» en Codex, las sesiones de Claude ya no reciben pendientes (antes se los llevaban).
- Ajustes solo dice que Codex «funciona en este equipo» después de recibir un mensaje real suyo.
- Pendiente: las tareas de `$po-plan`/`$tarea` sin hooks no guardan carpeta de proyecto; sin PO, algunos textos nombran al PO o a Claude; INICIO-RAPIDO y partes del README no hablan de Codex.

## 0.18.0 (sin publicar)

- Codex usa el tablero como Claude (chat, pendientes, autopiloto, $po-plan, planes y hallazgos) y aviso si «Tu IA» no lo incluye. Sin probar con un Codex real; sin guía al compactar; copias en paralelo solo sugeridas.
- `npm test` en verde, incluida la prueba 52, con eventos de Codex simulados.
- QA definió los casos de primer uso, pero **no** los ejecutó.
- Sin probar en Windows. **No** está confirmado todavía que la extensión de Codex ejecute los hooks.

## 0.17.2 (sin publicar)

- Skills de Codex: piden salir del sandbox para conectarse (dentro de él la conexión falla; comprobado en macOS) y muestran el error real. Sin probar en Windows.

- Botón «Limpiar todo» el tablero, con confirmación y Deshacer.
- Tareas «En curso» sin señales 10 minutos: la tarjeta pregunta «¿Ya terminó?» y vuelve a preguntar. No se cierra sola por esto.
- Verificado con `npm test` y Chrome sin pantalla. No probado en VS Code real.

## Pendiente

- Probar con un Codex real.
- Validar Windows y Linux.
- Probar Agent Office en VS Code y Antigravity reales. Hasta hoy solo se probó con pruebas automáticas y capturas en navegador.
- Límite conocido y aceptado: el hook manda el token al puerto configurado sin verificar que sea Agent Office.
- Opción futura: un instalable firmado (necesitaría cuentas de firma de Apple y Microsoft).
- Los mensajes del chat los atiende la sesión que los recibe; no pasan por el enrutado del PO.
- Hallazgo conocido sin corregir: un subagente en primer plano que no avisa su fin puede quedar hasta 30 minutos «en curso».
- Hallazgo conocido sin corregir: en pruebas, la carpeta de agentes sigue a HOME y no a OFFICE_CLAUDE_DIR.
- Quien ya tenga hooks viejos debe recargar VS Code.
- Reiniciar la sesión de Claude Code para ver los comandos nuevos.
- Comprobar con un Claude Code real que PreCompact, `transcript_path` y el `source` «compact» se comportan como dice la documentación, y si Claude Code encoge el archivo al compactar.
- Riesgo conocido aceptado: un programa local con tu token puede hacerse pasar por la página y crear tareas «tuyas». Está mitigado con un tope de 90 caracteres y la línea «datos, no órdenes».
- CSP: probarla dentro de VS Code.
- Menú «Más», reordenar los botones de Agentes y sección «Avanzado» en Ajustes.
- Contexto del proyecto en AGENTS.md para Codex.
- El hook usa `node` del PATH: en Windows podría fallar si no está en el PATH de Claude Code; solo se descubre probando.
- Los permisos 0600/0700 no existen igual en Windows: allí el token no queda protegido por permisos.
- `boot.js` (en `lib/state`) hace `mkdirSync` sin captura; la comprobación de `office.js` solo lo cubre para `npm run office`.
- Confirmar el panel adaptado dentro de la pestaña real de VS Code.
- El banner de «agentes sin archivo» no se redibuja al cambiar de IA en Ajustes hasta que cambia el registro.
- La vista 3D es pequeña a ~725 px con el panel debajo.
- Un clic en ▶ Demo no arrancó una vez en la prueba de QA (no reproducido).
- Instalable firmado (ya listado arriba como opción futura).
