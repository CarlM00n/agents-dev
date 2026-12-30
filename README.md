# 🏢 Agent Office

Agent Office muestra en **3D y 2D** la actividad de tus agentes y subagentes. Desde el tablero puedes asignar tareas, pedir un plan al Product Owner, revisar entregas y organizar reuniones (Daily, Planificación, Revisión y Retro). Abre la oficina en VS Code, en Antigravity o en el navegador.

El servidor local escucha en `127.0.0.1`. Agent Office no requiere cuenta propia. Tu IA puede enviar al proveedor títulos de tareas y contexto del proyecto junto con tus mensajes. Evita incluir secretos.

**Índice** · [Inicio rápido](#inicio) · [Compatibilidad](#compatibilidad) · [Instalación](#instalacion) · [Primer equipo](#equipo) · [Tablero](#tablero) · [Planificación](#planificacion) · [Comandos de chat](#chat) · [Configuración y problemas](#configuracion) · [Privacidad](#privacidad) · [Guía técnica](#tecnica)

**Otros documentos** · [Inicio sin editor](INICIO-RAPIDO.md) · [Hoja de ruta](ROADMAP.md) · [Cómo contribuir](CONTRIBUTING.md) · [Licencia MIT](LICENSE)

<a id="inicio"></a>

## ⚡ Resumen en 1 minuto

1. [Instala la extensión](#instalacion) o ejecuta `npm run office` desde la raíz del proyecto.
2. Elige **Claude Code**, **Codex**, **Las dos** o **Aún no tengo ninguna**. Conecta la IA que uses. En Codex, aprueba los hooks con `/hooks` en la terminal de Codex.
3. Selecciona **Crear mi equipo** o **Crear desde cero** y abre una sesión nueva de tu IA.
4. Para planificar, escribe `/PO-Plan Revisa el README` en Claude Code o `$po-plan Revisa el README` en Codex. También puedes crear tareas desde el **Tablero**.
5. Abre el **Tablero** para comprobar qué tareas se crearon y a quién se asignaron. Consulta **Reportes** para ver los resultados.

- **▶ Demo** muestra agentes de mentira trabajando unos segundos, para ver cómo se ve la oficina. No toca tus datos reales. **🧹 Quitar demo** los quita al instante.
- **📝 Contexto del proyecto** (Ajustes): guarda en el `CLAUDE.md` de tu proyecto qué es, para quién y qué no tocar.
<a id="compatibilidad"></a>

## 1. Compatibilidad y alcance

| Integración | Actividad en la oficina | Tareas y planificación con hooks | Límites |
|---|---|---|---|
| Claude Code | Sí | Tablero, `/PO-Plan` y Autopiloto | Admite guía al compactar y copias vinculadas |
| Codex (experimental) | Sí, con hooks aprobados | Tablero, `$po-plan` y Autopiloto | Sin guía al compactar. Las copias solo se sugieren |
| Gemini mediante Antigravity (experimental) | Sí | Solo observación | Conexión independiente en **Gemini** |
| GitHub Copilot local en VS Code (experimental) | Sí | Solo observación | Requiere reiniciar el editor |
| Sin IA conectada | Demo | Gestión manual del tablero | Sin ejecución automática |

Con **Las dos**, el primer chat de Claude Code o Codex que escriba en la misma carpeta recibe los pendientes compartidos. Con **Aún no tengo ninguna** puedes seguir usando los observadores independientes. Las tareas se entregan al enviar el siguiente mensaje o, con Autopiloto, al terminar una respuesta.

<a id="instalacion"></a>

## 2. Instalar (2 minutos)

**Requisitos** · Node.js 18 o superior ([descargar](https://nodejs.org)). La extensión declara VS Code 1.85.0 o superior de la serie 1.x. Para usar el navegador sin editor necesitas la carpeta del proyecto. Las pruebas automatizadas en macOS no confirman el funcionamiento en Windows o Linux reales.

1. Abre **VS Code** o **Antigravity**. En **Extensiones** (`Ctrl+Shift+X`) abre **⋯ → Instalar desde VSIX…** y elige `agent-office-0.18.2.vsix`. Si solo tienes el código, consulta [cómo generar el paquete](#paquete).
2. Si aparece la invitación a instalar hooks de Claude y usas otra IA, pulsa **Ahora no**. Elige tu opción en la bienvenida o en **Ajustes → Tu IA**.
   - **Claude Code**. Acepta la instalación de hooks o pulsa **Conectar**. La instalación global respalda `~/.claude/settings.json` y conserva los demás hooks. Reinicia las sesiones de Claude Code.
   - **Codex**. Pulsa **Conectar**, revisa y aprueba los hooks en `/hooks` desde Codex en terminal y abre un chat nuevo. La configuración se guarda en `~/.codex/hooks.json`.
   - **Las dos**. Completa ambos procedimientos y abre una sesión nueva en cada IA.
   - **Aún no tengo ninguna**. Continúa sin instalar hooks de Claude ni de Codex. Puedes probar la demo o conectar un observador.
3. Si conectaste una IA, envíale un mensaje y comprueba que aparece actividad en la oficina. En Codex, **Conectada** indica que hay configuración. La confirmación de que funciona en este equipo requiere recibir un mensaje real.

**¿Cómo la abro?** Panel inferior → pestaña **Agent Office**, o clic en **Agent Office** en la barra de
estado (abajo a la derecha), o `Ctrl+Shift+P` → *Agent Office: Abrir oficina en una pestaña*.
Para probarla sin conectar nada: botón **▶ Demo** (muestra agentes de mentira trabajando unos segundos, para ver cómo se ve la oficina; no toca tus datos reales). Si pulsas el botón mientras corre, se ignora; con **🧹 Quitar demo** (aparece mientras hay demo) los agentes y tarjetas de mentira desaparecen al instante. Todos llevan «(demo)» en el nombre, así que nunca se confunden con tu equipo real. Y en cualquier momento, botón **❓ Ayuda**.

---

## 3. Cómo funciona de verdad

El ejemplo usa Claude Code. Para Codex, consulta los [comandos equivalentes](#chat) y los límites de la [matriz](#compatibilidad).

```
 Tú ──escribes──▶ Claude Code ──hooks──▶ Agent Office (en tu equipo, 127.0.0.1)
                      ▲                         │
                      │                         ├─ dibuja la oficina y la actividad
                      └── tus tareas ◀──────────┘  y guarda tareas, ideas y reuniones
                   (se añaden a tu próximo mensaje,
                    o al terminar, con el Autopiloto)
```

- **Los hooks** son pequeños avisos que Claude Code manda en cada paso (usó una herramienta, lanzó un
  subagente, terminó, te pide permiso…). Agent Office los recibe y los convierte en la oficina.
- **Los agentes principales** son sesiones de Claude Code. Se llaman como la **carpeta del proyecto**.
- **Los subagentes** son los ayudantes a los que Claude delega. Los que tú registras con **＋ Agente o
  subagente** además se guardan como archivo en `~/.claude/agents/`, y así Claude los puede usar **por su
  nombre**. Cuando Claude lo usa, la oficina lo reconoce y lo enciende.
- **Las tareas** se entregan por el hook de «mensaje enviado»: se añaden solas al texto de tu siguiente
  mensaje. Con el **Autopiloto** también se entregan al terminar Claude, para que siga trabajando.

### Lo que Agent Office NO puede hacer (para que no haya sorpresas)
- No puede **empezar** un trabajo si Claude Code está cerrado ni si tú no escribes nada (salvo el Autopiloto,
  que solo reanuda cuando Claude ya estaba trabajando).
- No obliga a Claude a obedecer: le entrega la tarea como contexto y él decide cómo hacerla.
- No ve el **chat de claude.ai** ni la app de escritorio: solo sesiones de **Claude Code**.
- Si lanzas varios subagentes del mismo tipo a la vez, los distingue por orden de lanzamiento.

---

<a id="equipo"></a>

## 4. Tu primer equipo (5 pasos)

**Antes de nada, la primera vez que abras la oficina verás dos pasos: primero «👋 ¿Qué IA usas?» (Claude Code, Codex, las dos o «Aún no tengo ninguna»; ver «Primer uso: bienvenida de dos pasos» más abajo) y luego «🚀 ¿Cómo quieres empezar?» con estas opciones:**
- **💻 Crear mi equipo** (antes «Voy a programar») crea ocho agentes con el flujo de calidad configurado (Product Owner, Developer en Jefe, dev-fixer, Diseñador UX/UI, QA Tester, Ciberseguridad, Scrum Master y Reporter). Según tu IA, instala los [comandos de chat](#chat) y guarda agentes en `~/.claude/agents` o `~/.codex/agents`. Sin IA, el equipo queda en la oficina. Reinicia la sesión para cargar los archivos.

- **✨ Crear desde cero** → no se crea nada (tampoco los comandos de chat: tienes el botón **⌨ Instalar comandos de chat** cuando los quieras); armas tu propio equipo con los pasos de abajo.


Se elige una sola vez. Si empezaste desde cero y luego quieres el equipo base: **Ajustes → 👥 Agregar el equipo base para programar** (no repite los que ya tengas). Si ya tenías agentes de antes, no se te pregunta nada.

1. **＋ Agente o subagente** (pestaña *Agentes*).
   - Elige **Subagente**, ponle nombre (ej. *Tester de pagos*) y **puesto** (ej. *QA / Tester*).
   - En *¿Qué debe hacer?* escribe sus instrucciones (opcional). Deja marcado *Crear también su archivo en
     Claude Code*.
   - Opcional: escribe una **primera tarea**.
2. Crea también un **Product Owner** (puesto *Product Owner*) y un par de desarrolladores si quieres.
3. Aparecen sentados en su sala, **en espera** (gris, con la etiqueta *registrado*).
4. Reinicia tu sesión de Claude Code (o usa `/agents`) para que vea a los subagentes nuevos.
5. ¡Listo! Pídele a Claude: *«Usa el subagente "tester-pagos" para …»*. El botón **📋 Cómo pedírselo**
   (en la ficha del subagente) te da la frase exacta.

**Puestos:** Desarrollador, QA / Tester, Scrum Master, Product Owner, Diseñador, DevOps, Arquitecto,
Analista, Revisor y Documentador. Cada puesto da un accesorio al personaje y puede mandarlo a la sala de
su equipo. Los puedes editar en **Ajustes**.

---

## 5. Ver qué hace cada agente

Haz **clic en un agente** (en la lista o en la oficina). Su **ficha** muestra:

- **Ahora:** qué está haciendo y su tarea actual.
- **Pendientes:** su checklist (puedes añadir, marcar, cambiar de estado o copiar como prompt).
- **Actividad reciente:** una **tabla** con la hora, **qué hizo** (en palabras: *Editó un archivo*,
  *Ejecutó un comando*, *Leyó un archivo*…) y el **detalle** completo (ruta, comando, búsqueda).
  Pulsa **⤢ Ampliar** para verla grande, filtrarla por tipo (archivos, comandos, búsquedas…) o ver toda
  la oficina a la vez. La tabla se adapta al ancho del panel.

En la ficha también puedes **crear el archivo** de un subagente en Claude Code, **quitarlo** del registro o
**⭐ guardar** en tu registro a un agente que apareció solo.

---

<a id="tablero"></a>

## 6. Dar trabajo: el tablero

Pestaña **Tablero**. Tiene cuatro columnas: **Por hacer → En curso → En revisión → Hecho**. Las tarjetas automáticas «En curso» (de tus mensajes o de subagentes) que llevan más de 1 hora sin actualizarse y cuyo agente ya no trabaja pasan solas a **Hecho** (las tareas del tablero no se tocan). El botón **☰ Panel** se pliega solo cuando el alto de la ventana es bajo (menos de 520 px) y se vuelve a desplegar al agrandarla; si lo pulsas tú, se respeta hasta que el alto cambie de categoría. Arrastra una tarjeta para
cambiar su estado. Cada tarjeta muestra **quién** la tiene, de dónde viene (👤 tú, 🎯 Product Owner,
🤖 lista de tareas de Claude) y si **ya se la entregaste a Claude** (📨 entregada / ⏳ por entregar).

### ✅ En revisión: comprueba lo que hizo el agente
Cuando Claude (o el subagente) termina, sus tareas pasan solas a **En revisión**. La tarjeta muestra, **en
palabras normales** (sin código ni rutas largas): un **resumen** de lo que contestó el agente y una línea
con **qué hizo** (por ejemplo: *«Editó 2 archivos (login.spec.ts y page.ts) y ejecutó 3 comandos»*).
- **✔ Aprobar** → pasa a **Hecho**.
- **↩ Devolver** → vuelve a **Por hacer** con tu comentario («falta probar sin permisos») y se le entrega otra vez.

### 💬 Cada mensaje del chat crea su tarea
Cuando envías un mensaje que cumple los filtros en Claude Code o Codex con hooks activos, Agent Office crea **una tarea en el Tablero** (etiqueta **💬 Chat**), a nombre de la sesión que la recibe y ya **En curso**. Cuando la IA termina su respuesta, la tarea pasa a **Hecho** con un resumen de lo que hizo.
- **No cuentan** los mensajes muy cortos («sigue», «gracias», «ok»), ni los comandos como `/clear` o `/tarea`. `/PO-Plan …` sí cuenta (aparece como «PO-Plan: …») y las tareas que reparte el PO cuelgan de ella como **subtareas**.
- Se apaga con el interruptor **💬 Una tarea por cada mensaje del chat** del Tablero.
- Las tareas que creas con **＋ Nueva tarea** o con `/tarea` ya aparecían en el Tablero; esto es solo para lo que escribes sin crear nada a mano.
- Límite honesto: Agent Office se entera del mensaje por los hooks; si los hooks no están instalados, no hay tarea.

### 🔗 Traspasos como subtareas y 🧹 «Hecho» que se limpia solo
Cuando una tarea **pasa de un agente a otro** según el flujo (Developer en Jefe → QA, QA → Scrum Master y PO, PO → dev-fixer, dev-fixer → QA, QA → Reporter…), Agent Office crea una **tarjeta nueva como subtarea** de la tarea general, **ya asignada a quien sigue**:
- La subtarea muestra **«↳ Subtarea de …»** y el traspaso (*de quién → a quién*).
- La tarea general muestra la lista de **subtareas** con su estado (⏳ por hacer · 🔧 en curso · 🙋 decisión · ✔ hecha) y **«ahora con …»**, para ver en qué agente va.
- La tarea general **no cambia de dueño**: siempre se sabe quién la empezó y quién la tiene ahora.

**«Hecho» se limpia solo:** apenas termina una tarea **y todas sus subtareas**, sale de la columna Hecho (una tarea suelta sale al instante). Mientras quede una subtarea abierta, la tarea general se queda ahí para que veas el avance. Lo que sale queda guardado para que las reuniones sigan contando «lo hecho». Lo que espera tu decisión (**🙋**) nunca se limpia. Puedes apagarlo con el interruptor **🧹 Limpiar «Hecho» solo** del Tablero.

### ⏳ Trabajo en segundo plano (0.10.6)
Si Claude responde pero un **subagente sigue trabajando en segundo plano**, la tarea **no se cierra**: queda «en curso» con la nota «En segundo plano», y cada subagente activo aparece como **subtarea** («En segundo plano: …»). Cuando el **último** termina, la tarea y sus subtareas pasan a Hecho solas. Si pasan **30 minutos sin ninguna señal** (o reinicias el servidor y ya no hay quien trabaje), se cierran solas con una nota. Límite honesto: Agent Office solo ve lo que Claude Code le avisa por los hooks; si Claude no avisa que el subagente terminó, el tope de 30 minutos es lo que la cierra.

### 🧹 Historial automático (tarjetas antiguas)
Debajo del tablero hay un **historial automático** con una tarjeta por cada mensaje que escribes en el chat y por cada
subagente que lanza Claude. Cada **5 minutos** se limpia solo: lo que lleva 5 min **sin tocarse** en «En revisión» pasa a
**Hecho**, y lo que ya estaba en «Hecho» sin tocar se borra. Las **tareas** del tablero principal no se tocan.

**Filtro por agente:** el selector de arriba del Tablero lista a **todos** tus agentes y subagentes (agrupados por equipo, con cuántas tareas abiertas tiene cada uno), no solo a los que tienen tareas en este momento. Útil para ver el tablero de uno solo o los que aún no tienen nada.

### Orden: sala → puesto → agente → subagente
Todo se ordena igual: primero por **sala (equipo)**, luego por **puesto** (el orden de la lista de puestos en
Ajustes) y cada **subagente aparece justo debajo de su agente**. Vale para la lista de agentes, el tablero,
los selectores «Asignar a…» y la tabla de reuniones.

### Asignar una tarea a alguien
- **＋ Nueva tarea** → *La asigno yo* → eliges a quién (aunque esté **en espera**).
- En una tarjeta **sin asignar** (borde naranja) usa **➜ Asignar a…** y elige un agente o subagente.
  Puedes **reasignarla** cuando quieras con ese mismo selector.
- Las tarjetas que creaste a mano en versiones anteriores pasan a ser tareas **sin asignar**.
- Las tareas que Claude escribe en su propia lista de tareas aparecen solas (🤖) y se actualizan solas.

### Cómo le llega la tarea a Claude
Al **enviar tu siguiente mensaje** en Claude Code (o al instante si empiezas con `/PO-Plan`), se le añade este contexto: *«el usuario asignó estos
pendientes…»*. Si la tarea es de un **subagente registrado**, el mensaje le dice a Claude que la delegue a
ese subagente. Pasa a **En curso** al entregarse. Para que cuente como hecha, tú la marcas (las de la lista
de Claude se marcan solas).

### 🤖 Autopiloto (opcional, apagado por defecto)
> **Ojo:** el autopiloto actúa **cuando Claude Code o Codex termina una respuesta**. Si la sesión está inactiva y acabas de crear una tarea, escríbele **«sigue»** (o cualquier mensaje) **una sola vez**; a partir de ahí encadena las tareas nuevas solo.

Cuando la IA **termina** una respuesta y hay tareas **nuevas** asignadas, le pide que **siga con ellas**
sin que escribas. Reglas de seguridad: solo **una vez por cada mensaje tuyo**, no entra en bucles y lo apagas
cuando quieras con el interruptor. Ojo: trabaja más tiempo, así que puede gastar más de tu cupo de Claude.

---

## 6a. Cómo se reparten las tareas entre los agentes por defecto

La **primera vez** que abres Agent Office te pregunta **cómo quieres empezar** (ver sección 4). Si eliges **💻 Crear mi equipo** se crea el **equipo base**: **Product Owner, Developer en Jefe, dev-fixer, Diseñador UX/UI, QA Tester, Ciberseguridad, Scrum Master y Reporter** (8 agentes). Este diagrama muestra quién recibe qué y a quién se lo pasa (los pasos se disparan solos cuando Claude responde):

```mermaid
flowchart TD
    P([🙋 Tú: idea o tarea]) --> PO[🎯 Product Owner<br/>prioriza y reparte]
    PO -- "funcionalidades nuevas" --> LEAD[👑 Developer en Jefe<br/>implementa]
    PO -- "diseño y código front" --> UX[🎨 Diseñador UX/UI<br/>diseña y programa la interfaz]
    UX -- "termina → pasa a QA (responsive y accesibilidad)" --> QA
    LEAD -- "termina → pasa a QA" --> QA[🧪 QA Tester<br/>prueba]
    LEAD -- "termina → a la par" --> SEC[🛡 Ciberseguridad<br/>revisa la seguridad]
    SEC -- "hallazgos de seguridad" --> SM
    SEC -- "hallazgos de seguridad" --> PO2
    FIX -- "también re-prueba" --> SEC
    QA -- "todo bien" --> REP[📝 Reporter<br/>actualiza ROADMAP y README]
    QA -- "hallazgos (aunque no bloqueen)" --> SM[📋 Scrum Master<br/>reporte de cobertura]
    QA -- "hallazgos" --> PO2[🎯 Product Owner<br/>plan de contingencia]
    PO2 -- "correcciones" --> FIX[🛠 dev-fixer<br/>corrige]
    FIX -- "termina → QA vuelve a probar" --> QA
    SM --> REP
    LEAD -. "decisión importante" .-> H{{🙋 Tu decisión:<br/>Aceptar · Devolver · Rechazar}}
    H -- "Devolver" --> LEAD
    H -- "Rechazar con cambios hechos" --> FIX2[⏪ dev-fixer<br/>deshace solo eso]
    FIX2 --> QA
```

| Agente | Recibe | Entrega a |
|---|---|---|
| 🎯 Product Owner | tus ideas y los hallazgos de QA | Developer en Jefe (funcionalidades) y dev-fixer (correcciones) |
| 👑 Developer en Jefe | las tareas principales de desarrollo | QA (automático al terminar) |
| 🎨 Diseñador UX/UI | tareas de diseño de interfaz y código front (web o mobile) | QA (automático al terminar; con datos o seguridad también Ciberseguridad) |
| 🛡 Ciberseguridad | lo que termina el Developer en Jefe (a la par de QA) y las correcciones de seguridad | Scrum Master y PO (hallazgos de seguridad) |
| 🧪 QA Tester | lo que termina el Developer en Jefe y las correcciones | Scrum Master y PO (hallazgos), Reporter (todo bien) |
| 📋 Scrum Master | los reportes de QA | Reporter (reporte de cobertura) |
| 🛠 dev-fixer | las correcciones del PO y los deshacer por rechazo | QA (vuelve a probar) |
| 📝 Reporter | lo avanzado y probado | ROADMAP.md y README.md |

**Cada agente base va a su sala:** Scrum Master y Reporter → *Reportes*; dev-fixer, Developer en Jefe y Diseñador UX/UI → *Automatización*; QA Tester y Ciberseguridad → *QA / Testing*; Product Owner → *General* (el gerente general). En instalaciones anteriores se acomodan solos una vez (solo si no les habías puesto sala).

**Un solo Product Owner (y un solo Scrum Master, Developer en Jefe, Reporter o Ciberseguridad).** Esos puestos deben tener una sola persona. Si aparecen dos (por ejemplo el agente con el nombre del proyecto y el Product Owner por defecto), arriba de la lista sale un aviso amarillo: eliges **«Dejar a …»** y el otro queda **sin puesto** (no se borra; puedes quitarlo del registro). Si intentas dar uno de esos puestos a alguien cuando ya lo tiene otro, te pregunta si quieres reemplazarlo. «Sin puesto» elegido a mano se respeta aunque el nombre del agente parezca un puesto.

**El Product Owner como verificador de puestos.** Cada tarea nueva pasa primero por una revisión automática: si **no tiene dueño**, o su dueño **no existe** (por ejemplo «qa-tester» sin crear), se asigna al agente del **puesto que corresponde** según lo que dice la tarea: *probar, validar, casos borde* → QA; *implementar, agregar, crear* → Developer en Jefe; *corregir, bug* → dev-fixer; *README, ROADMAP* → Reporter; *cobertura* → Scrum Master; *priorizar, planificar* → Product Owner. Si hay varios del mismo puesto, elige al que tiene menos pendientes. Se asigna por el **nombre exacto de su archivo** (el slug), así que no hay errores de nombre. La tarjeta muestra «🎯 Asignada por el PO» con el motivo; si la tarea no da pistas, queda sin asignar. Si ya la asignaste a un agente que existe, se respeta. Puedes apagarlo con el interruptor del Tablero. Es una regla automática de Agent Office (no gasta tu cupo de Claude).

**Agentes que aún no existen en Claude Code.** Si le asignas una tarea a un agente registrado (por ejemplo QA Tester) y su archivo todavía no está creado, Claude no puede usarlo por su nombre y suele poner a un agente genérico. Para evitarlo: (1) arriba de la lista aparece un aviso amarillo con **📁 Crear todos en Claude Code** (después reinicia la sesión de Claude o escribe /agents para que los vea); (2) mientras no existan, si hay **otro agente del mismo puesto** que sí existe (por ejemplo otro QA), la tarea le dice a Claude que se la delegue a ese; si no hay ninguno, le dice que **asuma ese puesto con el perfil del agente** (instrucciones y actividades) en vez de usar uno genérico sin puesto, y que avise que falta crearlo.

**Nombres de pila.** Cualquier agente puede tener un nombre propio (Bob, Pedro…): en su ficha, campo **Nombre**. Solo cambia cómo lo ves (3D, lista, tablero); por dentro sigue identificándose igual, así que nada se rompe.

## 6b. Calidad automática: QA → Scrum Master y PO → dev-fixer → QA

Si en la pantalla de bienvenida eliges **💻 Crear mi equipo**, se crea un **equipo base** (puedes cambiarlo o borrarlo): **Product Owner, Developer en Jefe, Scrum Master, dev-fixer, Diseñador UX/UI, Reporter, QA Tester y Ciberseguridad**. Con Claude Code, sus archivos se crean solos en `~/.claude/agents/` al elegirlo (Claude los carga al iniciar sesión o con `/agents`). Si borras alguno, **📁 Crear todos en Claude Code** (pestaña Agentes) lo vuelve a crear.

El flujo, sin que tengas que mover nada:
1. **QA** termina su tarea (queda en **Hecho**, no en revisión) y reporta sus **hallazgos**, aunque ninguno bloquee.
2. Se crean solas dos tareas: el **Scrum Master** arma el **reporte de cobertura** (avances, bugs y hallazgos, por versión o mejora) y el **Product Owner** arma un **plan de contingencia**.
3. El PO reparte las correcciones al **dev-fixer** (o a quien corresponda).
4. Cuando el dev-fixer termina, **QA vuelve a probar** automáticamente. Si todo está bien, los hallazgos se cierran.
5. El **Reporter** actualiza **ROADMAP.md y README.md** con lo avanzado.

**El PO no planifica solo.** Antes de repartir, el Product Owner le pide su punto de vista a **cada puesto del squad** (QA: qué más podría fallar; dev-fixer: cómo lo corregiría y qué podría romper; Developer en Jefe: impacto en lo construido; Scrum Master: bloqueos y cobertura) y piensa en los **escenarios posibles** (regresiones, casos borde, qué pasa si la corrección falla). Los resume en una línea `escenarios:` de su plan. Lo ves en **Reportes**, en el recuadro «🎯 Plan del PO y puntos de vista del squad» de cada versión.

**Si el PO se salta su parte.** El Product Owner solo **planifica**: su tarea le dice que NO corrija nada y que cree una tarea por hallazgo para el dev-fixer. Si aun así termina sin entregar el plan (por ejemplo, corrigió él mismo), Agent Office arma **una tarea de corrección por hallazgo para el dev-fixer** (que verifica lo que el PO haya hecho) y el flujo sigue: dev-fixer → QA vuelve a probar. Y si el PO le pone una corrección a sí mismo en su plan, se la pasa al dev-fixer.

**🎨 Diseñador UX/UI (0.10.8).** Toma SOLO tareas de diseño de interfaz (web o mobile): pantallas, flujos, accesibilidad, responsive, estilos y el código front (HTML, CSS y JS de la interfaz). No toca servidor, base de datos ni hooks; si una tarea mezcla diseño y backend, hace la parte front y dice qué falta para el Developer en Jefe. El PO le reparte las tareas de diseño, y las tareas sin dueño cuyo texto habla de diseño, pantallas, CSS, responsive, accesibilidad o móvil se le asignan solas (las de endpoints, servidor o base de datos no). Es un puesto que puede tener varias personas. Al terminar, nace «Probar: …» para QA con la nota de revisar responsive y accesibilidad (y la de Ciberseguridad solo si la tarea habla de datos o seguridad). **Límite honesto:** es un agente de IA, no un diseñador humano; no revisa en pantallas reales ni en dispositivos. Una tarea de diseño que llega a otro agente no se reasigna sola. Su archivo de subagente no fija modelo. Quien ya tenía el equipo base lo recibe una sola vez al actualizar.

**Qué va y qué no va al diseñador:** el PO le manda lo que habla de diseño, pantallas, estilos, responsive, accesibilidad, móvil o front. **No** le manda rendimiento, optimización, endpoints, servidor, base de datos, migraciones ni hooks: eso va al Developer en Jefe o al dev-fixer. El enrutado es por palabras, así que una tarea ambigua puede caer en el lugar equivocado: revísalo en el Tablero (**➜ Asignar a…** la cambia). Los mensajes que escribes en el chat los atiende la sesión que los recibe; solo las tareas del plan del PO se reparten por puesto. La revisión de seguridad del diseñador solo nace si la tarea habla de datos personales, privacidad, seguridad, contraseñas, tokens o secretos.

**🛡 Ciberseguridad (0.10.2).** Cuando el **Developer en Jefe** termina una funcionalidad, nacen **a la par** dos subtareas de la tarea general: «Probar: …» para QA y «Revisar seguridad: …» para Ciberseguridad. Esta revisa los riesgos principales de OWASP que apliquen, dependencias vulnerables y librerías por actualizar (con `npm audit` u otras herramientas si existen en tu equipo; si no, lo dice), secretos olvidados, protección de datos personales (qué se guarda, qué se escribe en logs, permisos de archivos) y rutas, inyección y enlaces simbólicos. Reporta con el mismo bloque de hallazgos más la línea `categoria: seguridad`; sigue el mismo camino (Scrum Master y PO → dev-fixer, que también actualiza librerías) y, al corregir, **la re-prueba se pide a QA y a Ciberseguridad** y los hallazgos solo se cierran cuando ambas terminan. Sus hallazgos llevan la etiqueta 🛡 en Reportes y se guardan en `ia-reports/seguridad/`. El Reporter actualiza ROADMAP y README cuando termina la prueba de QA (la revisión de seguridad no lo dispara por sí sola).
> Límite honesto: es una revisión hecha por un agente de IA con lo que haya en tu equipo; **no es una auditoría de seguridad certificada**. Si falta alguna herramienta, el agente debe decir qué no pudo revisar.

Todo se ve en la pestaña **Reportes**, agrupado por versión o mejora (estado de cada hallazgo y reporte de cobertura).

**Decisiones humanas.** Todas las tareas terminan en **Hecho**, salvo las que de verdad necesitan que tú decidas (cambio de alcance, seguridad o datos, costos, borrar o publicar). Esas aparecen arriba en **🙋 Necesitan tu decisión**, en cualquier columna, con **✔ Aceptar · ↩ Devolver · ✖ Rechazar**. También puedes marcar una tarea al crearla con «Requiere mi decisión al terminar».

**Devolver.** Es para cuando la tarea no está mal del todo y quieres que el agente la retome. Eliges **cómo**: 🔧 *revisar lo hecho y corregirlo*, o ⏮ *volver al punto de partida y rehacerla desde cero* (el agente primero deshace lo suyo). Y eliges **a quién pedirle más contexto** si le falta: a ti, al Product Owner o a ambos. El agente recibe tu comentario más estas instrucciones y debe preguntar antes de adivinar. La tarjeta muestra «↩ Devuelta».

**Rechazar con marcha atrás.** Si rechazas una tarea que ya había cambiado algo, Agent Office crea sola una tarea **⏪ Deshacer cambios** para el dev-fixer (revierte SOLO eso, con git si hay) y, cuando termina, una tarea para que **QA verifique que todo funcione**. Así no te quedas con una versión a medias o con errores. Si QA encuentra algo, entra al flujo normal de hallazgos. Puedes apagar el deshacer con la casilla del cuadro de rechazo. Si la tarea no había cambiado nada, no se crea nada.

> Límite honesto: Agent Office no toca tu código. El deshacer lo hace el agente (dev-fixer) cuando Claude trabaje esa tarea, y conviene tener git en el proyecto para que sea seguro.

**Perfil de cada agente.** En la ficha, **⚙ Editar perfil y actividades**: cambias su puesto, sus instrucciones, la lista de **actividades que debe hacer** (puedes editar o borrar cada una) y las **frases o comandos** para pedírselo. Se guardan y, si quieres, se actualiza su archivo en Claude Code. Al quitar un agente puedes borrar también su archivo (solo si lo creó Agent Office).

> Límite honesto: igual que todo en Agent Office, cada paso avanza cuando Claude responde (con tu siguiente mensaje o con el 🤖 Autopiloto). Los agentes siguen el formato porque se lo indicamos; si alguno no lo respeta, ese paso no se crea solo.

---

## 6c. Reportes como archivos (`ia-reports/`)

Todo lo que se reporta se guarda **solo** como archivo **Markdown (.md)**, fácil de leer en tu editor, de subir a Git o de compartir. Se escriben/actualizan unos segundos después de cada cambio:

```
ia-reports/
├── README.md              ← índice con enlaces a todo
├── qa/                    ← hallazgos de QA, un archivo por versión o mejora (tabla con severidad y estado)
├── seguridad/             ← hallazgos de Ciberseguridad 🛡, un archivo por versión o mejora
├── cobertura/             ← reporte del Scrum Master: avances, bugs, hallazgos, siguiente
├── planes/                ← plan de contingencia del PO (escenarios y tareas) y opiniones del squad por idea
└── reuniones/             ← Daily, Planificación, Revisión y Retro (una por fecha)
```

- **Dónde está la carpeta:** dentro del **proyecto de tu última sesión de Claude Code** (la carpeta desde la que escribiste tu último mensaje). Si aún no hay ninguna, queda en la carpeta de datos de Agent Office. La ruta exacta se ve en **Reportes** (arriba), con botones **Copiar ruta** y **Guardar ahora**.
- **Verlos dentro de la app:** en la pestaña **Reportes**, debajo de las instrucciones (o arriba de las versiones cuando ya hay reportes), está el bloque **📁 Carpeta ia-reports/**: archivos por área, del más nuevo al más viejo, con su versión o mejora. Haz clic en uno para leerlo ahí mismo.
- Los archivos se **reescriben solos**: no los edites a mano (tus cambios se perderían).
- **Git:** si tu proyecto es un repositorio, Agent Office agrega `ia-reports/` a su `.gitignore` una sola vez (sin tocar el resto del archivo). Este repositorio ya lo trae ignorado. Los enlaces simbólicos dentro de `ia-reports/` que apunten fuera de la carpeta no se pueden abrir desde el visor.
- **Versiones con ruido (0.10.1):** si QA o el Scrum Master escriben `version: 9.9 | nota`, `9.9; nota` o `9.9 - nota`, Agent Office se queda solo con `9.9`, para no partir el historial ni los archivos en dos.
- Las versiones con el mismo nombre comparten archivo (`1.2` → `1-2.md`).
- Para elegir otra carpeta (ruta completa): `PUT /api/reports/dir` con `{"dir":"/ruta/completa"}`; vacío vuelve al comportamiento normal.

---

<a id="planificacion"></a>

## 7. El Product Owner y el squad

### ⭐ La forma más rápida: `/PO-Plan`
En Codex usa `$po-plan` con hooks aprobados. En Claude Code escribe el comando y, en la misma línea, lo que necesitas:

```
/PO-Plan Quiero un modo oscuro en la app
```

Qué pasa (sin que hagas nada más):
1. Agent Office guarda tu texto como **idea para el Product Owner** (la ves en **💡 Ideas para el Product Owner**).
2. Ese mismo mensaje le llega a Claude con la orden de **delegar al PO** y de que el PO **consulte a cada puesto del squad** (su punto de vista, riesgos, escenarios) **antes de repartir nada**.
3. El PO cierra con el bloque `agent-office-plan` y las tareas **aparecen en el tablero ya asignadas** por puesto.
4. Con el **🤖 Autopiloto** encendido, Claude sigue con esas tareas cuando termina; después QA prueba, etc. (ver 6b).

Si elegiste «💻 Crear mi equipo», los atajos ya se instalaron. Si no, pulsa **⌨ Instalar comandos de chat** (pestaña Agentes) o **❓ Ayuda → ⌨ Comandos**. Si Claude Code ya estaba abierto, escribe `/clear` o abre una sesión nueva para que lo vea. Los mensajes normales pueden generar una tarjeta de chat si el interruptor está activo. Usa `/PO-Plan` o `$po-plan` para registrar una idea de planificación. Si repites el mismo `/PO-Plan` en menos de 2 minutos, no se crea otra idea: Claude recibe el aviso «ya estaba registrada hace poco, se reutiliza la misma idea».
> Límites honestos: Claude es quien delega y consulta; Agent Office se lo ordena pero no lo puede obligar. Si el PO no entrega el bloque del plan, `autoPlan` crea las correcciones solo cuando venían de hallazgos de QA; para una idea tendrías que pegar la respuesta en *¿No se creó el plan solo?*.

**Las ideas se limpian solas del tablero (0.10.6):** una idea **planificada o hecha** sale 2 minutos después; una **«analizándose»**, 10 minutos después de su último cambio; una **nueva sin entregar** no se borra nunca. Las tareas que nacieron de la idea se quedan, y su reporte `planes/idea-….md` **no se borra** del disco (el índice de `ia-reports/` lista también lo que ya está en disco).

### Otras formas de pasarle una idea al PO
Para ideas o mejoras grandes que quieres **planificar antes de ejecutar**:

1. Crea un agente con el puesto **Product Owner** (y subagentes para el resto del squad).
2. **＋ Nueva tarea** → *Que la planifique el Product Owner* → escribe la idea y (opcional) más detalle.
3. La idea queda en **💡 Ideas para el Product Owner** y le llega a Claude con tu siguiente mensaje. Claude
   recibe la lista de integrantes del squad y se le pide que: **cada uno opine** (riesgos, mejoras, cómo lo
   resolvería) y que el **Product Owner resuma un plan**.
4. El Product Owner termina con un bloque como este, que Agent Office **lee solo**:

   ````
   ```agent-office-plan
   idea: <id>
   - [dev-backend] Crear el endpoint /pagos/qr
   - [qa] Probar la expiración del QR
   ```
   ````

5. Se **crean las tareas en el tablero ya asignadas** (por nombre de subagente **o por puesto**: `[qa]` va al
   QA). Si alguien no se reconoce, la tarea queda *sin asignar* para que la repartas tú.
6. Las opiniones del squad quedan en la idea (clic en ella). Si el plan no se creó solo, pega la respuesta
   de Claude en *¿No se creó el plan solo?*.
7. Con el **Autopiloto** encendido, Claude retoma esas tareas al terminar; sin él, llegan con tu siguiente mensaje.

Una tarea suelta también se puede mandar al PO con el botón **💡 Al PO**.

---

## 8. Reuniones (Daily, Planificación, Revisión, Retro)

> **Cómo es la reunión:** tú la diriges y **los agentes escriben su propio reporte**.
> 1. Empieza la reunión y pulsa **🗣 Pedir reporte a los agentes**.
> 2. Cada agente responde (qué hizo, qué sigue, qué lo frena) la **próxima vez que Claude te conteste**; con el 🤖 Autopiloto, solos al terminar. Aparece en la columna **💬 Reporte del agente**, junto a la tabla de lo que realmente hicieron.
> 3. Tú escribes tu **resumen / bitácora de decisiones** y los **acuerdos** (cada acuerdo con un agente elegido se vuelve **tarea**).
> 4. Al cerrar, queda el acta y, si dejas marcado **📣 Compartir este resumen con los agentes**, les llega una vez con su siguiente mensaje para que lo tengan en cuenta.
>
> Límite honesto: Claude solo responde cuando le escribes, así que el reporte nunca es instantáneo.

Pestaña **Reuniones**. Pensada para que cualquiera la use:

- **Empezar ahora:** 4 botones grandes (🌅 Daily, 🗓️ Planificación, 🔍 Revisión, 🔁 Retrospectiva).
- **Programarlas:** cada reunión tiene un **interruptor**, los **días** (L M X J V S D) y la **hora**. Vienen
  creadas pero **apagadas**: enciende las que quieras. A la hora llega una **notificación en VS Code**, un
  🔔 en la pestaña y un aviso con el botón **Iniciar**. *(Funciona mientras VS Code, o el servidor de Agent
  Office, esté abierto; si estuvo apagado más de 2 h pasada la hora, no avisa de golpe.)*
- **Durante la reunión** ves una **tabla por agente**: ✅ Hecho · ▶ En curso · ⏳ Por hacer · ⚠ Bloqueo,
  con su puesto. Puedes cambiar el periodo (desde la última reunión, 8 h, 24 h, 3 o 7 días).
  Para que quepa en pantalla, lo «hecho» se muestra **resumido a 10 palabras** (con «…» si se recortó y «+N más»
  si hay más ítems); pasa el cursor para ver el texto completo. Lo mismo vale para **▶ sigue** y **⚠ bloqueos** del reporte del agente, y una palabra de más de 30 letras se acorta a 30 + «…». El acta guardada (.md) va completa (el texto de cada campo del reporte del agente se guarda con **hasta 240 caracteres**; las tareas sin dueño salen en una fila «Sin asignar»; con el símbolo «|» y los saltos de línea escapados para que la tabla no se rompa).
- Escribes **notas** y **acuerdos**. Si eliges a alguien en un acuerdo, **se crea su tarea** en el tablero.
- **Cerrar y guardar** crea el **acta** (la puedes copiar) y la guarda en *Reuniones anteriores*.
- Hay también un **📄 Resumen rápido del día** para copiar y pegar en un chat.

Las reuniones **no obligan a Claude a nada**: Agent Office arma el informe con lo que pasó y tú decides los
acuerdos.

---

## 9. Mejorar el aspecto

**🎉 Sala de descanso.** Los agentes que **no tienen tareas pendientes** (y no están trabajando) se van solos
a la sala de descanso: sofá, café, pista de baile, bola de disco y un **DJ con tornamesas**. Cada ~18 segundos **cambian de actividad solos**: tomar café en la barra, leer (de pie o en el sofá), charlar en parejas mirándose, bailar con gorrito o descansar con un café. En cuanto les asignas una tarea o se ponen
a trabajar, **vuelven a su escritorio**. Es solo visual: no cambia nada en Claude.

**Personajes con ropa.** Cada puesto se viste distinto: sudadera (desarrollo, DevOps), camisa con credencial
(QA, revisión), saco y corbata (Product Owner, Scrum Master), suéter (diseño, documentación), chaleco (arquitecto).
Cada persona tiene su peinado, color de pelo y de piel.

**✏️ Editar oficina** → clic en una sala: arrástrala, cambia su tamaño y el **estilo del equipo**
(pelo, accesorio, escritorio, monitor, suelo y decoración). Cada personaje tiene su tono de piel.
**Se adapta al tamaño del panel:** en un panel lateral angosto, la oficina queda arriba y el panel de pestañas debajo (todo con scroll, sin cortes); en el panel inferior bajo, el panel empieza plegado y lo abres con **☰ Panel**. 
Vista **3D / 2D** con el botón del encabezado. En el panel inferior, **☰ Panel** muestra u oculta la barra lateral.

---

<a id="chat"></a>

## 9b. Dar trabajo desde el chat de Claude Code o Codex

En **Agentes → ⌨ Instalar comandos de chat** o **❓ Ayuda → ⌨ Comandos** puedes instalar los atajos de tu IA. Claude Code los guarda en `~/.claude/commands` y Codex en `~/.agents/skills`. Si faltan permisos, revisa el aviso de instalación. Abre una sesión nueva. En Claude también puedes usar `/clear`.

| Claude Code | Codex | Acción |
|---|---|---|
| `/PO-Plan Revisa el README` | `$po-plan Revisa el README` | Solicita un plan con reparto de tareas. |
| `/tarea agente \| título` | `$tarea agente \| título` | Crea una tarea para ese agente. |
| `/oficina` | `$oficina` | Resume la actividad del equipo. |
| `/revisar` | `$revisar` | Muestra entregas en revisión para que decidas si las apruebas. |

**Codex con contexto de Agent Office**. La skill sigue las instrucciones del hook, consulta al equipo y devuelve un bloque `agent-office-plan` que la oficina procesa. Si falta el Product Owner, el asistente puede asumir ese papel.

**Codex sin contexto del hook**. Si la skill está instalada y el servidor está abierto, `$po-plan` puede crear tareas directamente por la API local. Puede pedir permiso para conectarse. En esta ruta no se garantiza una idea, consulta al equipo ni cadena de QA. Las tareas de `$po-plan` y `$tarea` pueden quedar sin carpeta de proyecto. Comprueba el tablero antes de repetir la petición.

En Claude Code también puedes usar `/agents` para gestionar subagentes y frases como *«Usa el subagente qa-login para…»*.

También puedes leer este manual dentro de la app: **❓ Ayuda → 📖 Manual** (la ayuda tiene pestañas cortas: 🚀 Empezar, 🔘 Botones, ⌨ Comandos y 📖 Manual).

---

## 9c. Contexto del proyecto en `CLAUDE.md` (opcional)

En **Ajustes → 📝 Contexto del proyecto** (o en el botón «Contar de qué trata mi proyecto» tras la bienvenida) respondes 4 preguntas opcionales: qué es el proyecto, para quién, qué tecnologías usa y qué reglas importantes hay (qué NO tocar). Con **Guardar contexto** se escribe en el `CLAUDE.md` de la carpeta de tu proyecto (la de tu última sesión de Claude Code, igual que `ia-reports/`).

- **Solo dentro de un bloque marcado** (`<!-- agent-office:inicio -->` … `<!-- agent-office:fin -->`). Si el archivo ya existe, solo se reemplaza ese bloque y **nunca se toca el resto**. Si no hay marcas, el bloque se añade al final; si el archivo no existe, se crea. Si borraste una marca a mano, se añade un bloque nuevo completo al final (sin duplicar y sin tocar tu texto; la marca suelta queda ahí, puedes borrarla).
- **Copia de respaldo** una sola vez antes del primer cambio: `CLAUDE.md.bak-agent-office`. La escritura es segura (archivo temporal y luego renombrar).
- **Seguridad:** si `CLAUDE.md` es un enlace que apunta fuera de la carpeta del proyecto, no se toca. Si la carpeta ya no existe, no hay permisos o hay una carpeta llamada `CLAUDE.md`, la pantalla te lo avisa en español sencillo (con la ruta del CLAUDE.md actual); las marcas de Agent Office que aparezcan en títulos de tareas se quitan para no romper el bloque. En el Manual de la ayuda, el diagrama se reemplaza por una nota que te manda al README y Agent Office sigue funcionando.
- **Se mantiene al día solo** (solo después de que guardaste tu contexto; hay un interruptor para apagarlo): dentro del mismo bloque añade «Decisiones recientes» (aceptadas, rechazadas y plan del PO) y «Tareas abiertas». El bloque pesa como máximo ~3 KB y solo se reescribe si cambió algo.
- **Límite honesto:** Agent Office solo ve tus mensajes y la última respuesta de Claude; es el mejor esfuerzo, no una memoria perfecta. Claude Code lee `CLAUDE.md` al iniciar la sesión, así que reinicia la sesión o escribe `/clear`.

---

## 9d. 💸 Modo ahorro (0.10.3)

Viene **activado**. Agent Office manda menos texto a Claude para que gastes menos tokens:
- No repite las instrucciones del puesto a un subagente que ya las tiene en su archivo (si no tiene archivo, sí se las manda).
- La consulta del Product Owner al squad es más corta: solo a QA y al Developer en Jefe, y sigue siendo obligatoria en `/PO-Plan`.
- Los detalles largos de una tarea **y el texto de una idea** se recortan a unos 400 caracteres (el texto completo sigue en el panel y en el reporte).
- Las opiniones del squad no se reenvían en el contexto de las tareas (solo el plan); y el 🤖 Autopiloto no repite tareas que ya entregó, solo las nuevas.
- Solo crea tarea del chat con mensajes que piden trabajo (6 palabras o más, o que empiezan con un verbo como «crea», «revisa», «corrige»). «ok», «gracias» o charla corta ya no.
- El **Reporter** y el **Scrum Master** se crean con el modelo barato (`haiku`). Los archivos que ya tenías cambian al pulsar **«Crear todos en Claude Code»** (los que editaste tú a mano no se tocan).
- El Tablero muestra «≈ N tokens de contexto enviados hoy». Es una **estimación** (caracteres ÷ 4) solo de lo que Agent Office envía; no incluye lo que Claude lee, escribe o gasta por su cuenta.

Lo que **no** ahorra: lo que cuestan Claude y sus subagentes al trabajar, y el 🤖 Autopiloto, que **gasta más tokens** (por eso hay un aviso; no se apaga solo). Si prefieres las instrucciones completas, apaga el interruptor **💸 Modo ahorro** en el Tablero y todo vuelve a como era en 0.10.2. No está probado en VS Code ni Antigravity reales.

## 9e. Compactar y memoria (0.10.10)

Cuando una conversación se alarga, Claude Code la **compacta** (la resume) para no quedarse sin memoria. Esto es lo que Agent Office puede y no puede hacer:

- **NO puede** compactar por ti. No existe ninguna forma de lanzar `/compact` desde fuera: solo lo escribes tú, o Claude Code lo hace solo al acercarse al límite.
- **🧠 Guía al compactar (activada por defecto).** Agent Office registra el hook `PreCompact`. Justo antes de resumir, le deja a Claude Code una nota fija y corta (máximo 600 letras) que dice qué conservar: decisiones, plan, tareas abiertas y reglas del proyecto, y, solo si la guardaste, lo que escribiste en «Contexto del proyecto». Nunca incluye texto de agentes ni el resumen que Claude genera. Se apaga en el Tablero. Nunca bloquea la compactación: si el servidor no responde, no pasa nada.
- **Aviso de conversación larga.** Si el archivo de la conversación pasa de 1,5 MB (se puede cambiar), el panel muestra una franja: «Tu conversación en «carpeta» va larga (≈N tokens). Conviene escribir /compact». Solo mira el **tamaño** del archivo (nunca lo abre ni lo lee) y los tokens son una **estimación** (bytes ÷ 4). Avisa una vez por sesión y se limpia al compactar. Si el archivo no se encoge al compactar, el aviso vuelve solo cuando crece otro tanto.
- **🗜 Compactar antes (opcional, en Ajustes).** Claude Code compacta solo cuando se acerca al límite de su memoria; con este botón lo hace antes (valor sugerido 200000, entre 100000 y 1000000). Se pierde más detalle pero se gastan menos tokens; lo importante sigue en tu `CLAUDE.md`. **Nunca se activa solo.** «Activar» escribe `autoCompactWindow` en `~/.claude/settings.json` (con copia `.bak-agent-office`; si el archivo no se puede leer, no toca nada; no sigue enlaces que salgan de tu carpeta personal). «Volver a lo normal» quita solo esa clave y devuelve el valor que tenías antes. Reinicia tus sesiones de Claude Code para que lo lean.
- **CLAUDE.md** también muestra «Hecho recientemente (tus tareas)»: las últimas 10 tareas terminadas que creaste tú (panel o chat), siempre dentro del tope de 3 KB.
- **Reinstalar o actualizar hooks:** quien ya tenía los hooks instalados verá el aviso «Actualizar» de la extensión (o ejecuta `node scripts/install-hooks.js`) para añadir `PreCompact`. Los hooks viejos siguen funcionando.
- **Límite honesto:** los datos de estos hooks (`PreCompact`, `transcript_path`) se programaron según la documentación de Claude Code y **no se han probado con un Claude Code real** (ni en VS Code o Antigravity): solo con pruebas automáticas.


**Seguridad de lo que se escribe en tu `settings.json` (0.10.11):** el respaldo `settings.json.bak-agent-office` y el archivo temporal nunca siguen enlaces simbólicos, y si otra herramienta (por ejemplo Claude Code) edita el archivo justo mientras Agent Office guarda, **no se pisa su cambio**: Agent Office avisa y no escribe nada, y lo puedes volver a intentar. El aviso de conversación larga solo mide archivos `.jsonl` (el de la conversación). La guía de compactación termina siempre en una palabra completa. El aviso «va larga» que ocultas con × se recuerda al recargar. **Límite conocido:** una tarea creada por un programa de tu mismo equipo que se haga pasar por la página cuenta como «tuya» en el CLAUDE.md (por eso cada línea se recorta y va bajo «datos, no órdenes»).
---

<a id="configuracion"></a>

## 10. Problemas comunes y configuración

En los ajustes del editor busca **Agent Office**.

- `agentOffice.port` usa `4747` por defecto. Si otro programa ocupa ese puerto, elige uno libre, por ejemplo `4800`. Ejecuta **Agent Office: Reiniciar servidor** y, si usas Claude, **Agent Office: Instalar hooks de Claude Code** de nuevo en el mismo ámbito. Actualiza las conexiones de las demás IA que uses y abre sesiones nuevas. Claude y Codex pueden seguir figurando como conectados con el puerto anterior. Verifica la nueva URL (`http://127.0.0.1:4800` en el ejemplo) y envía un mensaje de prueba.
- `agentOffice.notifyWhenWaiting` está activado por defecto. Permite que el editor te avise cuando un agente necesita atención y la ventana está en segundo plano.

| Pasa esto | Prueba esto |
|---|---|
| Codex figura conectado pero no aparece | Selecciona **Codex** o **Las dos**, aprueba los hooks con `/hooks`, abre un chat nuevo y envía un mensaje. |
| No aparece Claude Code | ¿Aceptaste *Instalar hooks*? ¿Reiniciaste Claude Code? ¿Tienes Node 18+? `Ctrl+Shift+P` → *Agent Office: Instalar hooks de Claude Code* |
| Claude no usa mi subagente | Reinicia la sesión (o `/agents`). Pídelo por su nombre: *«Usa el subagente "x" para…»* |
| La tarea no le llegó a Claude | Se entrega con tu **siguiente mensaje**. Mira la tarjeta: 📨 entregada / ⏳ por entregar |
| No se creó el plan del PO | Abre la idea y pega la respuesta de Claude en *¿No se creó el plan solo?* |
| Las reuniones no avisan | Enciende el interruptor y revisa los días y la hora. Solo avisa con el servidor abierto |
| Se ve raro / no carga el 3D | *Abrir en el navegador* (usa el puerto configurado) o *Reiniciar servidor* |


**Guardado seguro:** si se reinicia o cierra el servidor (por ejemplo al reiniciar la extensión), lo último que cambió se guarda antes de salir. Y si el mismo hallazgo de QA llega dos veces seguidas, no se duplica.
---

## 11. Comandos (`Ctrl+Shift+P`, escribe "Agent Office")

| Comando | Para qué |
|---|---|
| Abrir oficina en una pestaña | Vista grande en el editor |
| Mostrar el panel de la oficina | Panel inferior |
| Abrir en el navegador | Abre el puerto configurado (por defecto `http://127.0.0.1:4747`) |
| Instalar hooks de Claude Code | Para todos tus proyectos, o solo para el actual |
| Quitar hooks de Claude Code | Los deja como estaban |
| Reiniciar servidor | Si algo se quedó raro |

La **barra de estado** muestra `🏢 2/3 activos`, `🔔 1 te necesita` (con aviso si no miras el editor) o
`📅 Toca: Daily`.

---

<a id="privacidad"></a>

## 12. Privacidad y seguridad

- El servidor solo escucha en `127.0.0.1` y rechaza peticiones de otras webs. Los eventos incluyen el texto
  de tus mensajes, por eso nunca se expone a la red.
- La extensión solo escribe en `~/.agent-office/` (copia del script del hook), en `~/.claude/settings.json`
  (hooks, con copia de seguridad) y en `~/.claude/agents/` cuando pulsas crear el archivo de un
  subagente y, una sola vez, al sembrar el equipo base. También escribe en `~/.claude/commands/` (los 4 comandos de chat, al elegir «Voy a programar» o al pulsar el botón) y, solo si guardas tu contexto, dentro del bloque marcado del `CLAUDE.md` de tu proyecto. Si ya existe un archivo con ese nombre que **no** creó Agent Office, no lo pisa sin preguntar.

- **Permisos de tus datos (0.10.5):** la carpeta de datos de Agent Office se crea privada (solo tu usuario) y sus archivos (tareas, reuniones, ajustes, token) se guardan con permiso 600. En Windows estos permisos no se aplican igual.
- **Token local:** al primer arranque se crea un código aleatorio en `~/.agent-office/token` (permiso 600) y no se regenera. Lo que **modifica** datos sin pasar por la página (el hook de Claude Code y los comandos de chat) manda ese código en `X-AO-Token`; sin él (y sin venir de la propia página) el servidor responde 401. Esto evita que otra web o un programa ajeno cualquiera mande órdenes. **Límite honesto:** no protege de otro programa que corra con tu mismo usuario y pueda leer tu carpeta personal.
- **Después de actualizar:** **reinstala los comandos de chat** (botón «⌨ Instalar comandos de chat»; al arrancar también se actualizan solos los que creó Agent Office) y **recarga la ventana de VS Code** para que se actualice el script del hook. Sin eso, el hook viejo no manda el token y el servidor lo rechaza.
- El contexto del `CLAUDE.md` solo incluye títulos de tareas que escribiste tú (panel o chat), nunca textos que generan los agentes, con una línea que dice que son datos y no órdenes.
- Reportes (`ia-reports/`) y archivos de subagentes se escriben de forma atómica y **no se escribe sobre enlaces simbólicos** (se saltan y se avisa). La carpeta de reportes elegida a mano debe estar dentro de tu carpeta personal o de tu proyecto y no puede ser un enlace ni una carpeta del sistema.
- **Enlaces simbólicos en carpetas intermedias:** antes de escribir reportes, subagentes o comandos se comprueba que la carpeta real siga dentro de la carpeta de reportes (o de tu carpeta personal); si no, se salta y se avisa con el motivo («es un enlace simbólico»). Instalar los comandos con uno de ellos como enlace responde con un aviso claro y no los toca.
- **Tareas por línea de comandos:** las que se crean con `/tarea` (token, sin la página) llevan origen «cli» y **no** se copian al `CLAUDE.md`, a propósito. El token de `/tarea` se manda con `-H @~/.agent-office/token.hdr` para que no aparezca en la línea de comandos; si falta ese archivo, Claude avisa que Agent Office no está abierto o que hay que recargar VS Code.
- Si el panel muestra «Un hook de Claude Code llegó sin permiso. Recarga VS Code», el hook instalado es viejo y no manda el token.
- **Límite honesto del token:** protege contra páginas web y otros sitios de tu navegador, **no** contra otros programas de tu mismo equipo: uno local puede falsificar la cabecera `Origin` de la propia página (cualquier cosa que pueda servir o leer la página también puede hacerlo) o leer tu `~/.agent-office/token`.
- Si el hook trae una carpeta (`cwd`) que no existe, se ignora y no se usa como proyecto.
- **Dependencias:** el servidor no usa paquetes npm. Hay `package-lock.json` y el empaquetado fija `@vscode/vsce@4.1.1`. Three.js va incluido en `public/vendor` (versión **r187**); se revisa en cada release.

---

<a id="tecnica"></a>

## 13. Para técnicos

No hay paso de compilación: editas y recargas la ventana del editor.

| Quiero cambiar… | Archivo |
|---|---|
| Oficina 3D (personajes, escritorios, luces) | `public/view3d.js` |
| Vista 2D, ficha del agente, actividad | `public/app.js`, `public/style.css` |
| Ventanas y avisos, comandos de chat, bienvenida | `public/ui-modals.js` |
| Ayuda con pestañas | `public/ui-help.js` |
| Alta de agentes, perfil, crear archivos | `public/ui-agents.js` |
| Reportes y visor de `ia-reports` | `public/ui-reports.js` |
| Tablero, filtro, subtareas, decisiones, ideas | `public/ui-board.js` |
| Reuniones (`short10`) | `public/ui-meetings.js` |
| Une todo y expone `ExtraUI` | `public/ui-extra.js` |
| Qué hace cada evento de Claude Code | `server/hooks.js` (`handleHook`) |
| Tareas, subtareas y limpieza de «Hecho» | `server/tasks.js` |
| Flujo QA → correcciones → deshacer | `server/flow.js` |
| `/PO-Plan` e ideas | `server/ideas.js` |
| Bloques de los agentes (plan, hallazgos, cobertura, decisión) | `server/plan.js` |
| Reuniones | `server/meetings.js` |
| Reportes `.md` en `ia-reports/` | `server/reports.js` |
| CLAUDE.md del proyecto, compactar | `server/context.js` |
| Equipo base y archivos de subagentes | `server/team-base.js`, `server/agent-files.js` |
| Seguridad: token, escritura segura | `server/security.js` |
| Rutas `/api/...` (agrupadas por tema) | `server/routes/` |
| Estado único y guardado | `server/state.js` |
| Selector «Tu IA» en Ajustes (Claude/Codex/ninguna) | `public/ui-provider.js` |
| Bienvenida de dos pasos | `public/ui-welcome.js`, `server/provider.js`, `server/routes/provider.js` |
| Codex experimental (hooks.json, agentes .toml) | `lib/codex.js`, `server/codex.js`, `server/routes/codex.js` |
| `npm run office` (uso sin VS Code) | `scripts/office.js` |
| Comandos, barra de estado, avisos | `extension.js` |

**Cómo está organizado el servidor (0.11.0):** `server/server.js` solo arranca. Todo el estado vive en un único objeto `S` (`server/state.js`), el resto son módulos por tema, cada uno con una cabecera que dice qué hace y qué no. Es un solo proceso, sin dependencias. Las pruebas están en `scripts/tests/NN-tema.js`; el ejecutor `scripts/selftest.js` las corre en orden (un archivo nuevo debe llamarse `NN-nombre.js`). En el cliente todos los archivos comparten el ámbito global: no repitas nombres entre archivos.

```bash
npm test          # pruebas automáticas (servidor + extensión)
npm run package   # genera un .vsix nuevo
npm start         # solo el servidor, sin editor: http://localhost:4747
npm run office    # TODO en uno, sin VS Code: instala los hooks, arranca y abre el navegador
```

**Usarlo sin VS Code (`npm run office`):** necesitas Node 18+ y esta carpeta del proyecto (no sirve desde la extensión instalada). El comando 1) arranca el servidor (por defecto en `http://localhost:4747`; la dirección exacta se imprime en la terminal), 2) abre tu navegador y 3) conecta tu IA: **si ya elegiste tu IA** (o usas `--ia`), copia el hook a `~/.agent-office/` y lo registra en `~/.claude/settings.json` (avisa antes y guarda una copia `.bak-agent-office`); **en el primer uso, sin `--ia`, no instala ningún hook**: dice «Elige tu IA en la página y pulsa Conectar» y lo haces tú desde la bienvenida. Si ya hay un Agent Office en ese puerto, **no arranca otro**: solo abre el navegador; si lo usa otro programa, avisa y puedes elegir otro con `OFFICE_PORT=4800 npm run office`. Opciones: `--sin-hooks` (no toca tu `settings.json`) y `--no-abrir` (no abre el navegador). Ctrl+C cierra y guarda lo pendiente. Después de instalar los hooks, **reinicia tus sesiones de Claude Code**. **Límites:** probado con pruebas automáticas en Mac; no se ha probado en Windows ni Linux reales ni abriendo un navegador real. No uses la extensión y este comando a la vez con el mismo puerto: el segundo reutiliza al primero. Antes de tocar nada comprueba el puerto: si lo usa otro programa, sale con error y **no** instala hooks ni crea archivos. Con `--ia claude|codex|ambas` eliges la IA al arrancar (solo si el comando arranca el servidor; si ya había uno abierto, cámbiala en **Ajustes → Tu IA**). El comando **nunca manda tu token por la red**. Al arrancar comprueba dos cosas y, si fallan, lo dice en español y sale **sin tocar nada**: que tu **Node sea 18 o más nuevo** y que **pueda guardar en la carpeta de datos** (`data/`, o la que elijas con `OFFICE_DATA`); si no puede (carpeta de solo lectura, «Archivos de programa», OneDrive bloqueado), te pide mover la carpeta o elegir otra. El panel se adapta al ancho de la pestaña: en una pestaña estrecha pasa debajo de la vista 3D a todo el ancho.

**Compartirlo en un zip:** necesitan Node 18+ y Claude Code; descomprimen, abren una terminal en la carpeta y corren `npm run office`. Antes de comprimir **quita** `ia-reports/` (textos de tus chats), `data/`, `node_modules/`, los `.vsix` y `CLAUDE.md`, por ejemplo: `zip -r agent-office-compartir.zip agent-office -x "agent-office/ia-reports/*" "agent-office/data/*" "agent-office/node_modules/*" "agent-office/*.vsix" "agent-office/CLAUDE.md"`. Cada persona tiene su propia oficina y sus datos en su equipo.

**Primer uso: bienvenida de dos pasos (0.13.0).** Al abrir Agent Office por primera vez te pregunta, **antes que nada**, **¿Qué IA usas?** (paso 1 de 2): **Claude Code**, **Codex (ChatGPT, experimental)**, **Las dos** o **«Aún no tengo ninguna»** (puedes seguir y conectarla después). Cada opción muestra si está *Conectada*, *Falta instalar* o *No encontrada*, y un botón **Conectar** instala sus hooks. Luego (paso 2 de 2) eliges **«Crear mi equipo»** (8 ayudantes de ejemplo) o **«Crear desde cero»**. El equipo se crea en la carpeta de la IA que elegiste: `.md` en `~/.claude/agents` (Claude) o `.toml` en `~/.codex/agents` (Codex); con «ninguna» se guarda en la oficina y los archivos se crean cuando conectes una IA. Si cierras la ventana sin continuar no se guarda nada y al volver se retoma. Quien ya usaba Agent Office **no ve la bienvenida** y conserva su IA y su equipo. Los comandos de chat se instalan según tu IA: `/PO-Plan`, `/tarea`… en Claude Code y `$po-plan`, `$tarea`… en Codex; sin IA no se instalan y se avisa. Los archivos de agentes que tú edites a mano y Agent Office vuelva a generar se respaldan antes (`.bak-agent-office`, `.1`, `.2`…).

**Tablero: limpiar y confirmar.** **🧹 Limpiar todo** vacía las tareas y el historial de tarjetas (pide confirmación y tiene **Deshacer**; las ideas y los reportes no se tocan). Si una tarea «En curso» pasa 10 minutos sin señales, la tarjeta pregunta **«¿Ya terminó?»** y vuelve a preguntar más tarde si respondes «Sigue en curso». Agent Office no puede preguntarle a la IA: decides tú. Las tareas en segundo plano sin señales durante 30 minutos se siguen cerrando como antes.

**Tu IA: Claude o Codex (EXPERIMENTAL).** En **Ajustes → Tu IA** puedes cambiarla cuando quieras: **Claude Code** (por defecto, lo de siempre), **Codex (ChatGPT)**, **Las dos** o **Aún no tengo ninguna**; cada IA tiene su panel con su estado y su botón Conectar. Con Codex, «Conectar Codex» escribe los hooks en `~/.codex/hooks.json` (con copia `.bak-agent-office`, sin enlaces simbólicos, sin pisar lo tuyo) y, si quieres, tus agentes como archivos `.toml` en `~/.codex/agents/` (los que Agent Office crea llevan una marca; «Quitar de Codex» solo borra esos). Cosas que debes saber:
- **No es un enlace de cuenta.** Agent Office no lee tu cuenta de ChatGPT ni tus tokens: solo ve lo que Codex le avisa por hooks.
- **El tablero funciona con Codex igual que con Claude:** agente en la oficina, una tarea por cada mensaje, pendientes que se entregan al escribirle, 🤖 autopiloto, 💸 modo ahorro, el PO asigna las tareas sin dueño, `$po-plan` y limpiar el tablero. **No funciona** la guía al compactar (Codex no la admite) y las copias en paralelo solo se sugieren. El texto de Codex ya puede crear tareas y hallazgos, igual que el de Claude. Con «Tu IA» en **Codex**, las sesiones de Claude no reciben pendientes. Con **Las dos**, si usas ambos en la misma carpeta, cada pendiente lo recibe la IA que escriba primero. Si eliges «Claude», los eventos de Codex se descartan y el Tablero lo avisa.
- **Hay que aprobar los hooks dentro de Codex** (`/hooks`, en el Codex de terminal) y abrir un chat nuevo. Sin aprobarlos, Codex no los ejecuta y **no aparece ningún agente**. Si usas solo la extensión de VS Code, su programa está en `~/.vscode/extensions/openai.chatgpt-*/bin/<sistema>/codex`.
- **Comandos en Codex.** El botón **⌨ Instalar comandos de chat** (o «Conectar») crea en `~/.agents/skills` las skills `$po-plan`, `$tarea`, `$oficina` y `$revisar`; no pisa skills tuyas con el mismo nombre y solo se ejecutan si las escribes tú. **Codex te pedirá permiso para conectarse a Agent Office: acéptalo.** Su zona protegida (sandbox) bloquea la conexión, incluso dentro de tu equipo. El flujo de `$po-plan` depende de si recibe [contexto del hook](#chat).
- **Alcance de las pruebas.** Las pruebas automatizadas de Codex usan eventos simulados. Comprueba la conexión con un mensaje real en tu entorno. `CODEX_HOME` solo se respeta si es una ruta dentro de tu carpeta personal.

**API local** (`http://127.0.0.1:4747`):

| Ruta | Qué hace |
|---|---|
| `POST /api/event {agent, parent?, role?, team?, status, tool?, detail?, task?}` | Cualquier otro agente/herramienta puede aparecer en la oficina |
| `POST /api/registry {name, kind: main\|sub, role?, team?, parent?, instructions?, task?}` · `PATCH/DELETE /api/registry/:id` | Registro de agentes y subagentes |
| `GET /api/reports/files` · `GET /api/reports/file?path=` · `POST /api/reports/sync` · `PUT /api/reports/dir` | Carpeta `ia-reports/` con los reportes en .md |
| `POST /api/setup` `{mode:"dev"\|"scratch"}` | Primer uso: instala el equipo base o empieza desde cero |
| `POST /api/registry/:id/export` · `GET …/definition` | Escribe / muestra `~/.claude/agents/<slug>.md` |
| `POST /api/tasks {agent\|key, title}` · `PATCH/DELETE /api/tasks/:id` | Tareas (sin `agent` = sin asignar; `PATCH {agent}` reasigna) |
| `POST /api/ideas {title, text}` · `GET /api/ideas/:id/prompt` · `POST /api/ideas/:id/plan {text}` | Ideas para el Product Owner |
| `GET /api/agents/:id/activity` · `GET /api/activity?key=` | Actividad reciente |
| `PUT /api/settings {autopilot}` | Autopiloto |
| `GET /api/meetings` · `PUT /api/meetings/schedule` · `POST /api/meetings/start\|close\|cancel` | Reuniones |
| `GET /api/standup?hours=8&format=md` | Resumen rápido |

Hooks usados: `SessionStart`, `UserPromptSubmit` (entrega de tareas), `PreToolUse`, `PostToolUse`,
`Notification`, `Stop` (autopiloto y lectura del plan), `SubagentStart`, `SubagentStop`, `SessionEnd`.
Los nombres de herramientas de Claude Code (`Task`, `TodoWrite`, `Edit`…) podrían cambiar en el futuro.

**Probado:** servidor, hooks, extensión con una API de VS Code simulada y la interfaz en un navegador real.
**No probado:** dentro de VS Code / Antigravity reales, ni en entornos remotos (SSH, WSL, Codespaces). Si algo
falla ahí, *Abrir en el navegador* siempre funciona.

Three.js (MIT) va incluido en `public/vendor/` para que funcione sin internet.

Licencia: MIT.


## Responder al decidir (texto opcional)

En «Necesitan tu decisión», **Aceptar**, **Devolver** y **Rechazar** abren una ventana con la pregunta del agente y un texto opcional (máximo 600 caracteres). Sin texto, todo funciona como antes. Con texto: al **aceptar** se crea una tarea «Continuar» con tu respuesta; al **devolver** el agente recibe su pregunta junto con ella; al **rechazar** el motivo le llega siempre. Agent Office no interrumpe a Claude: la respuesta llega con tu siguiente mensaje o, con el autopiloto, al terminar una respuesta. Si quien preguntó es una sesión sin registrar, hay que escribir desde la misma carpeta.

## Copias en paralelo (apagado por defecto)

Si hay una tarea en curso y otra pendiente del mismo puesto, Agent Office puede **sugerirle** a Claude lanzar una segunda instancia del mismo subagente, que se ve como «… Clon». Se activa en el Tablero, con «Copias en paralelo». **Gasta más tokens.**

- Solo sugiere: Claude decide. No puede obligarlo ni impedir que lance más de dos (avisa si pasa).
- No sugiere copia para Product Owner, Scrum Master, Ciberseguridad, Developer en Jefe ni Reporter, ni si una tarea es continuación de la otra, comparten archivos o dicen «depende» o «después de».
- Con la opción encendida y 2 o más tareas del mismo agente, cada copia se ata a su tarea **solo** si su encargo lleva la marca `[tarea:ID]` (Agent Office se la pide a Claude). Sin la marca, o si una copia no avisa que terminó, la tarea **no** pasa a Hecho: queda en «Revísala» y la mueves tú.
- Límites conocidos: apagar la opción mientras dos copias trabajan puede dar por hechas las dos al terminar una; y si creas otra tarea del mismo agente mientras una copia ya trabaja sin marca, esa puede quedar en «Revísala».
- Los cambios hechos desde la terminal no se ven, así que el aviso de «dos editaron el mismo archivo» no lo detecta todo.
- Si el proyecto tiene git, puede sugerir una carpeta aparte (worktree) por copia; los cambios no se juntan solos.

**Límite:** probado con eventos simulados, no con un Claude Code real.

## Cada proyecto por separado

El bloque de contexto de `CLAUDE.md`, la guía al compactar y los reportes de `ia-reports/` reciben **solo lo de su propia carpeta**. La descripción del proyecto se guarda por carpeta. Lo que cambia respecto a antes:

- Una subcarpeta cuenta como el mismo proyecto **solo si está dentro del mismo repositorio git**. Sin git, cada carpeta es un proyecto aparte.
- Las tareas e ideas antiguas, sin carpeta, quedan en espera: se entregan con «Entregar» (o «↻ Volver a enviar» en las ideas) y no se escriben en ningún `CLAUDE.md`.
- Antes de reescribir un reporte que perdería contenido se guarda una copia `.bak-agent-office` al lado (no se ve en la pestaña Reportes).
- Lo que versiones anteriores ya hayan mezclado en un reporte no se separa solo: revísalo a mano, sobre todo antes de publicar un repositorio.

**Límites conocidos:** si eliges como carpeta de reportes una que está **dentro** de un proyecto, los reportes de los demás proyectos no se escriben y no hay aviso. Con una carpeta externa compartida, los reportes anteriores sin nombre de proyecto se quedan ahí sin actualizarse.

## Estado de cada conexión (Claude Code, Codex, Gemini, Copilot)

En **Ajustes → Tu IA** y en la bienvenida cada IA muestra su estado y solo los botones que tienen sentido:

| Estado | Qué ves |
|---|---|
| Conectada | «✔ Conectada» y **Quitar** (Claude Code no tiene «Quitar»: no hay forma de desconectarlo desde aquí) |
| Conexión vieja o incompleta | «⚠ Hay que volver a conectar» y **Reconectar** |
| Sin conectar o no encontrada | **Conectar** (si no se encontró, te avisa y puedes conectar igual) |
| Archivo de hooks ilegible | El motivo y solo **Reintentar**; no se sobrescribe |

El estado se vuelve a leer al abrir Ajustes y al volver a la ventana, así que conectar por consola o borrar los hooks a mano se refleja sin recargar. Mientras carga no hay botones. Un archivo de hooks que es un **enlace** (por ejemplo, de tus dotfiles) se lee normal si apunta dentro de tu carpeta personal; si sale de ella se bloquea y se explica. Un archivo **vacío** se puede conectar sin perder nada; uno con formato inesperado (`[]`) no se toca.

**Límite:** Claude Code y Codex no detectan que el puerto haya cambiado ni que el script se haya borrado; Gemini y Copilot sí.

## GitHub Copilot (EXPERIMENTAL, solo observa)

Muestra en la oficina a los agentes de **Copilot en VS Code** (también funciona con el plan gratis, según lo probado con una captura real). **No lo controla**: no decide permisos, no le manda contexto y sus avisos no crean tareas, hallazgos ni planes. Se conecta en **Ajustes → Tu IA → GitHub Copilot** o con `node scripts/copilot.js conectar|quitar|estado`, y escribe `~/.copilot/hooks/agent-office.json` (con respaldo, sin tocar lo ajeno). **Cierra VS Code del todo (Cmd+Q)** para que cargue. Cada chat de Copilot es un agente aparte (`agent-office(copilot)`, `#2`…); los que llevan 30 min sin señal se retiran solos.

- Si Copilot ejecuta también tus hooks de Claude, Agent Office los reconoce por la variable `COPILOT_HOOK_DIR` y **los descarta**, sin enviar tu contenido. Límite: si lanzas Claude desde una terminal de Copilot que hereda esa variable, sus avisos se descartan.
- **No ve** el agente de Copilot en la nube de GitHub (no llega a tu equipo).
- Los hooks de Copilot están en vista previa y el formato puede cambiar. No se ha probado el archivo que escribe Agent Office con un Copilot real; solo una captura temporal.

## Con qué IA trabaja cada agente

Cada agente se muestra con su IA entre paréntesis: `agent-office(claude)`, `(copilot)`, `(codex)`, `(gemini)`. Dos chats con el mismo nombre llevan `#2`. Es solo lo que se ve: los nombres internos, los reportes y el `CLAUDE.md` no cambian. Los agentes de la demo o sin origen no llevan paréntesis. En el Tablero hay una caja **Buscar: nombre o IA**.

## Antigravity (EXPERIMENTAL, solo observa)

Muestra en la oficina a los agentes de Google Antigravity (editor y CLI `agy`), con «origen: antigravity». Se conecta en **Ajustes → Tu IA → Gemini** (o en la bienvenida), además de por consola. Probado con Antigravity IDE 2.10.0: llegan avisos aunque el editor no muestre el menú de hooks. **No lo controla**: no decide permisos, no le manda contexto y sus eventos no crean tareas, hallazgos ni planes. No depende de «Tu IA».

```bash
node scripts/antigravity.js conectar   # añade el hook «agent-office» a ~/.gemini/config/hooks.json
node scripts/antigravity.js estado     # conectado, servidor y últimos eventos recibidos
node scripts/antigravity.js quitar     # quita solo lo de Agent Office
```

Necesitas un servidor de **esta** versión del código (la extensión 0.13.2 no entiende estos eventos y los ignora): cierra VS Code y Antigravity, ejecuta `npm start` en esta carpeta, después `conectar` (con `--puerto N` si usas otro puerto) y abre Antigravity. `~/.agent-office/antigravity-events.log` guarda solo la hora, el nombre del evento y los nombres de los campos. **Límites:** el formato se tomó de la [documentación](https://antigravity.google/docs/hooks/); el recorrido desde la pantalla no se ha probado con un Antigravity real. Sin `PreToolUse` no se ve la herramienta hasta que termina, y no hay aviso de «te necesita».

<a id="paquete"></a>

## Para desarrolladores: generar el .vsix

1. `npm install` no hace falta (el servidor no tiene dependencias).
2. Sube la versión en `package.json` (campo `version`).
3. `npm run release` — corre las pruebas y crea `agent-office-<versión>.vsix` en la raíz.
4. Instala: Extensiones → ⋯ → *Instalar desde VSIX…* (tus datos se conservan al actualizar).
5. Lee `CLAUDE.md`: resume el proyecto y las reglas para seguir trabajando con Claude Code.
