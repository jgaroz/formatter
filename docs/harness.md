# Harness de desarrollo

Lo que hace que cualquier persona o agente de código trabaje en el repositorio con las mismas
instrucciones y la misma vara de medir.

## Piezas

| Pieza | Para qué |
|---|---|
| [AGENTS.md](../AGENTS.md) | Guía única: comandos, mapa, reglas y recetas |
| [CLAUDE.md](../CLAUDE.md), [GEMINI.md](../GEMINI.md), [copilot-instructions.md](../.github/copilot-instructions.md) | Punteros a la guía para las herramientas que buscan su propio fichero |
| `npm run setup` | Prepara un clon recién hecho |
| `npm run verify` | La comprobación completa, igual en Windows, macOS y Linux |
| [tests/harness.test.ts](../tests/harness.test.ts) | Reglas que se hacen cumplir solas |
| [ci.yml](../.github/workflows/ci.yml) | Repite las comprobaciones en cada push y publica desde `main` |
| [screenshots.mjs](../scripts/screenshots.mjs) | Regenera las capturas del manual |
| `.nvmrc`, `.editorconfig`, `.gitattributes` | Misma versión de Node y mismo formato de ficheros |

## Uso

```bash
git clone https://github.com/jgaroz/formatter.git
cd formatter
npm run setup
npm run verify
```

Después abre el repositorio con tu herramienta. Codex y Cursor leen `AGENTS.md` directamente; Claude Code
entra por `CLAUDE.md`, Gemini CLI por `GEMINI.md` y Copilot por `.github/copilot-instructions.md`.
Con otra herramienta, pídele que lea `AGENTS.md`.

Un encargo típico: *«Añade la transformación `reverse` y déjalo con `npm run verify` en verde»*.

Si `npm run verify` falla con *Found another Vite preview process*, cierra el `npm run preview` que tengas abierto.

## Qué se comprueba solo

- `src/core` no depende de la interfaz, la IA ni el almacenamiento.
- No hay cadenas con forma de clave o secreto.
- Los ficheros de instrucciones apuntan a `AGENTS.md`.
- Los comandos `npm run` citados en la documentación existen.
- Los enlaces locales y las capturas del manual están al día.

Si una regla nueva se puede comprobar con código, va a `tests/harness.test.ts`; si no, a `AGENTS.md`.
La búsqueda de secretos es una red básica, no sustituye al análisis de secretos de GitHub.
