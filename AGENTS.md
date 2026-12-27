# Guía para agentes de código

Instrucciones comunes para cualquier asistente (Claude Code, Codex, Cursor, Copilot, Gemini CLI u otro)
y para quien colabore a mano. Es la única fuente: los demás ficheros de instrucciones apuntan aquí.

## Qué es

Formatter: PWA que formatea, valida, convierte y genera ficheros, y aprende formatos a partir de ejemplos.
React + TypeScript + Vite, sin servidor. Manual de usuario en [docs/manual.md](docs/manual.md).

## Comandos

```bash
npm run setup          # una vez: dependencias y Chromium para las pruebas
npm run dev            # desarrollo
npm run verify         # lint, tipos, tests con cobertura, compilación y pruebas en navegador
npx vitest run tests/learn.test.ts   # un solo fichero de tests
npm run docs:capturas  # regenera las capturas del manual
```

Un cambio está terminado cuando `npm run verify` pasa. Si ya hay un Chromium instalado, indícalo con
`CHROMIUM_PATH` en lugar de descargar otro.

## Mapa

| Ruta | Contenido |
|---|---|
| `src/core` | Lógica pura: `formats/`, `learn/` (inferencia y especificaciones), `generate/`, `pipeline.ts` |
| `src/ai` | Modo IA con la API de Claude (opcional) |
| `src/storage`, `src/files` | Biblioteca y ajustes del navegador; abrir y guardar ficheros |
| `src/ui` | Interfaz React (`views/` tiene una vista por sección) |
| `tests`, `e2e` | Pruebas unitarias (Vitest) y de navegador (Playwright) |
| `scripts`, `docs` | Capturas del manual y documentación |

## Reglas del proyecto

- `src/core` solo importa de `src/core` y de bibliotecas sin interfaz. Lo comprueba `tests/harness.test.ts`.
- Ninguna clave en el repositorio, ni inventada con forma de real. En los tests se generan al vuelo.
- Los ficheros del usuario no salen de su equipo. La única excepción es el modo IA, activado con su propia clave.
- El aprendizaje solo da por buenas las reglas que reproducen los ejemplos. Lo que proponga la IA se verifica igual, en local.
- Los formatos guardados por los usuarios deben seguir cargando: un cambio incompatible en la especificación
  o en `formatter.library.v1` necesita migración.
- Textos de la interfaz, comentarios y documentación en español.
- Un test que falla se arregla; no se desactiva ni se salta.
- Un cambio visible en la interfaz actualiza el manual y sus capturas.

## Recetas

**Formato integrado nuevo:** define un `FormatDef` (`src/core/formats/types.ts`), regístralo en `FORMATS`
(`formats/index.ts`), añade su detección en `formats/detect.ts`, tests en `tests/formats.test.ts` y menciónalo
en el README y el manual.

**Transformación nueva:** añádela a `TRANSFORMS` (`learn/transforms.ts`). La inferencia prueba todas, así que
comprueba con `tests/learn.test.ts` que no cambia reglas que antes eran correctas.

**Tipo de campo nuevo:** `TYPE_PATTERNS` y `TYPE_LABELS` (`learn/pattern.ts`), la lista de tipos que se deducen
(`learn/readers.ts`), su generador (`generate/random.ts`) y las tablas del README y el manual.

## Publicación

Un push a `main` despliega la web en GitHub Pages si pasan las pruebas. No subas a `main` sin permiso
de quien mantiene el repositorio.
