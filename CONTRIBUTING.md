# Cómo colaborar

Gracias por ayudar con Agent Office.

## Empezar
Necesitas Node 18 o más nuevo (la integración continua usa Node 22). No hay dependencias que instalar.

```bash
git clone https://github.com/CarlM00n/agents-dev.git
cd agents-dev
npm test
```

## Antes de ejecutar código ajeno
Al revisar un fork o un pull request, **lee los cambios antes de ejecutar nada**: `npm test`, `npm run office` o abrir la extensión ejecutan código en tu equipo, con tus permisos. Fíjate sobre todo en:

- `package.json` (los `scripts`) y `package-lock.json` (no debería aparecer ninguna dependencia nueva).
- `scripts/`, `hooks/`, `lib/` y `extension.js`: pueden escribir en `~/.claude`, `~/.codex`, `~/.gemini` o `~/.agent-office`.
- `.github/workflows/`: no aceptes `pull_request_target`, permisos de escritura ni uso de secretos.
- Llamadas a direcciones que no sean `127.0.0.1` / `localhost`, y código ofuscado o generado.

Si dudas, pruébalo en una máquina virtual o en un contenedor.

## Proponer un cambio
1. Crea una rama desde `main` (`git switch -c mi-cambio`).
2. Haz el cambio y añade una prueba en `scripts/tests/` por cada comportamiento nuevo.
3. Ejecuta `node --check` en los archivos tocados y `npm test` (deben quedar en verde).
4. Abre un pull request explicando qué cambia y qué probaste (y qué no).

## Reglas
- Servidor sin dependencias npm; cliente con scripts clásicos (no repitas nombres globales).
- Textos de la interfaz en español claro, sin jerga.
- Las pruebas usan un `HOME` temporal: nunca deben tocar tu configuración real.
- No subas `data/`, `ia-reports/`, `.env`, `.vsix` ni `.zip`.
- Más detalles de la estructura en `CLAUDE.md`.
