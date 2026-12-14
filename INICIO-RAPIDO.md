# Agent Office — guía de inicio rápido

Agent Office es una **oficina virtual** donde ves, en una página de tu navegador, qué hacen tus agentes de IA (Claude Code, y de forma experimental Codex): quién trabaja en qué, un tablero de tareas, reuniones y reportes.

> **Honesto con los límites:** Agent Office **solo observa** a tu IA. No la controla ni escribe por ti. Es una **versión de prueba**: se probó con pruebas automáticas en Mac, **no** en Windows, Linux ni con un Codex real.

## 1. Lo que necesitas
- **Node 18 o más nuevo** (gratis, <https://nodejs.org>). Para comprobarlo, abre una terminal y escribe `node -v`.
- (Opcional) **Claude Code** o **Codex** instalado. Si aún no tienes ninguno, puedes entrar igual y elegir «Aún no tengo ninguna».

## 2. Arrancarlo (3 pasos)
1. **Descomprime** el zip. Te queda una carpeta `agent-office`.
2. Abre una **terminal dentro de esa carpeta**.
   - Mac: Terminal → escribe `cd ` (con espacio), arrastra la carpeta a la ventana y pulsa Enter.
   - Windows: abre la carpeta, haz clic en la barra de direcciones, escribe `cmd` y pulsa Enter.
3. Escribe esto y pulsa Enter:
   ```
   npm run office
   ```
   Se abre tu navegador en la dirección que aparece en la terminal (normalmente `http://localhost:4747`). Si no se abre, copia esa dirección en el navegador. En el primer uso, el comando **no instala nada** todavía: la conexión con tu IA la haces tú en la página (paso siguiente).

Para cerrarlo: vuelve a la terminal y pulsa **Ctrl + C**. Tu trabajo se guarda solo.

## 3. Primera vez en la página
La ventana de bienvenida tiene **dos pasos**:
1. **Paso 1 de 2 — ¿Qué IA usas?** Elige Claude Code, Codex (experimental), las dos, o **«Aún no tengo ninguna»** (puedes seguir y conectarla después). Si la IA aparece como *Falta instalar* o *No encontrada*, pulsa **Conectar** para que Agent Office se enlace a ella, y luego **Continuar**.
2. **Paso 2 de 2** — Pulsa **«Crear mi equipo»** (8 ayudantes de ejemplo: planear, programar, probar…) o **«Crear desde cero»** (tú creas tus agentes).
3. **Reinicia tu sesión de Claude Code (o Codex)** para que empiece a avisar a la oficina. En Codex, además, ábrelo y usa `/hooks` para confiar en el hook.
4. Trabaja como siempre. Verás a tus agentes moverse y las tareas aparecer en el **Tablero**.

Si cierras la ventana sin terminar, no pasa nada: no se guarda nada a medias y al volver sigues donde estabas.

> Si algo se ve raro, ve a **Ajustes** y mira «Tu IA» (ahí puedes cambiar de IA o volver a conectar), o abre **Ayuda** (arriba) para una explicación corta de cada botón. Los comandos de chat (`/PO-Plan`, `/tarea`…) son solo de Claude Code.

## 4. Preguntas rápidas
- **¿Toca mis archivos?** Sí, solo cuando conectas tu IA o creas el equipo: añade avisos (hooks) en `~/.claude/settings.json` (o `~/.codex/hooks.json`) con una copia de respaldo `.bak-agent-office`, y crea los archivos de los agentes en `~/.claude/agents` (o `~/.codex/agents`). No toca nada más. Si no quieres que toque tus ajustes: `npm run office -- --sin-hooks`.
- **¿Manda mis datos a internet?** Agent Office **no se conecta a internet** y el servidor solo escucha en tu propio equipo (`127.0.0.1`). **Pero** añade los títulos de tus tareas y algo de contexto a lo que tu IA (Claude Code o Codex) ya envía a Anthropic u OpenAI, como parte de sus mensajes. No pongas datos secretos en las tareas.
- **¿Dónde se guarda todo?** Tus tareas y ajustes, en la carpeta `data/` dentro de la carpeta del programa. Los reportes (`ia-reports/`) y un bloque opcional en el `CLAUDE.md` van a la carpeta del **proyecto** donde trabajas con tu IA. El token y el hook, en `~/.agent-office`. **Si compartes esta carpeta con alguien, no incluyas `data/` ni `ia-reports/`.**
- **El puerto 4747 está ocupado.** Usa otro: `OFFICE_PORT=4800 npm run office` (Windows PowerShell: `$env:OFFICE_PORT=4800; npm run office`).
- **Dice que mi Node es muy viejo.** Descarga la versión «LTS» gratis en <https://nodejs.org>, instálala, **cierra y abre otra vez la terminal** y repite `npm run office`.
- **Dice «No puedo guardar en…».** El programa no puede escribir en esa carpeta (por ejemplo, está dentro de «Archivos de programa» o de una carpeta bloqueada de OneDrive). Mueve la carpeta del programa a otro sitio, como Documentos, o elige otra carpeta de datos: `OFFICE_DATA=<carpeta> npm run office` (Windows PowerShell: `$env:OFFICE_DATA='C:\datos'; npm run office`).
- **No abre el navegador.** Escribe la dirección que aparece en la terminal.
- **Quiero desinstalarlo.** 1) Cierra el programa (Ctrl+C). 2) **Codex:** en Ajustes → Tu IA pulsa «Quitar de Codex» (quita los hooks y los agentes que creó Agent Office). **Claude Code:** si usas la extensión de VS Code, el comando «Agent Office: Quitar hooks de Claude Code»; si no, abre `~/.claude/settings.json` y borra a mano las entradas que mencionan `agent-office` (tienes una copia `settings.json.bak-agent-office`). 3) Borra la carpeta del programa. **Quedan, si quieres borrarlos:** `~/.agent-office`, los agentes que creó en `~/.claude/agents` o `~/.codex/agents`, y los comandos de chat en `~/.claude/commands`.

Más detalle en `README.md`.
