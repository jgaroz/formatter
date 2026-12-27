# Formatter

Formatea, valida, convierte y genera ficheros, y **aprende formatos nuevos a partir de ejemplos**.
Es una aplicación web instalable (PWA): funciona en Windows, macOS, Linux, Android e iOS desde el navegador,
también sin conexión. Los ficheros se procesan en tu equipo; solo salen de él si usas el modo IA.

**Úsala:** https://jgaroz.github.io/formatter/ · **[Manual con capturas](docs/manual.md)** ·
**[Harness para desarrollo y agentes](docs/harness.md)**

## Qué hace

| Sección | Para qué |
|---|---|
| **Editor** | Embellecer, minificar, validar y convertir. Abrir y guardar los ficheros de origen y destino, comparar y previsualizar Markdown y HTML. |
| **Aprender** | Das una entrada, la salida que esperas y un nombre. Formatter deduce las reglas, las comprueba con tus ejemplos y las aplica a casos nuevos. |
| **Mis formatos** | Biblioteca de formatos aprendidos, con casos de prueba, importación y exportación. |
| **Generar** | Crea ficheros de ejemplo desde uno de tus formatos o desde un JSON Schema, y valida ficheros contra el esquema. |
| **Ajustes** | Tema, sangría y clave de API para el modo IA (opcional). |

**Formatos incluidos:** JSON, JSON Lines, XML, YAML, TOML, CSV, TSV, INI (y `.properties`), `.env`,
Markdown, HTML y texto plano. Los formatos de datos se convierten entre sí (y con los que tú enseñes como origen).

## Ponerlo en marcha

Necesita Node.js 22 o posterior.

```bash
npm ci
npm run dev        # desarrollo
npm run build      # compila en dist/
npm run preview    # sirve dist/ en http://localhost:4173
```

`dist/` es un sitio estático: sirve en cualquier servidor web. Al abrirlo por `https://` (o `localhost`),
el navegador permite **instalarlo** como aplicación.

Guardar sobre el mismo fichero usa la File System Access API (Chrome y Edge). En los demás navegadores
se abre con el selector habitual y se guarda como descarga.

## Enseñar un formato

1. En **Aprender**, ponle nombre y pega una entrada y su salida. Con dos o más registros las reglas son mucho más fiables.
2. Pulsa **Aprender de los ejemplos**. Solo se aceptan reglas que reproducen tus ejemplos.
3. Prueba casos nuevos, revisa la especificación y guarda.

El aprendizaje local reconoce estructuras repetidas: líneas, bloques, fichas `clave: valor` y datos
(JSON, CSV…), con reordenación de campos y transformaciones habituales (mayúsculas, fechas, decimales).
No inventa cálculos, búsquedas ni condiciones. Para esos casos puedes escribir la especificación o usar la IA.

### La especificación

Es YAML editable. Este ejemplo convierte líneas de log en JSON y rechaza niveles desconocidos:

```yaml
name: Log de aplicación
input:
  type: lines
  pattern: "{fecha:date} {hora:time} {nivel:enum(DEBUG|INFO|WARN|ERROR)} {modulo}: {mensaje}"
output:
  type: data
  format: json
  shape:
    $each:
      momento: "{fecha}T{hora}"
      nivel: "{nivel}"
      modulo: "{modulo}"
      mensaje: "{mensaje}"
```

**Huecos:** `{campo}`, `{campo:tipo}` y `{campo|transformación}`. `{_}` ignora un valor y `{{campo}}` escribe `{campo}` tal cual.

**Tipos:** `text`, `word`, `int`, `number`, `date`, `time`, `datetime`, `email`, `url`, `ip`, `bool`, `enum(a|b|c)`.

**Transformaciones:** `upper`, `lower`, `capitalize`, `title`, `trim`, `dmy`, `iso`, `year`, `month`, `day`,
`first`, `rest`, `user`, `domain`, `fixed2`, `comma`, `dot`.

**Entrada (`input.type`):**

| Valor | Lee | Propiedades |
|---|---|---|
| `lines` | un registro por línea | `pattern`, `comment`, `skip` |
| `blocks` | un registro por bloque separado por líneas en blanco | `pattern` |
| `document` | el texto completo | `pattern` |
| `keyvalue` | fichas `clave: valor` | `separator`, `fields` |
| `data` | un formato incluido | `format`, `fields` |

**Salida (`output.type`):**

| Valor | Escribe | Propiedades |
|---|---|---|
| `data` | un formato incluido | `format`, `shape` (`$each`, `$records`, `$source`), `indent`, `sortKeys`, `delimiter` |
| `template` | texto a medida | `header`, `row`, `separator`, `footer`, `escape` (`json`, `xml`, `none`) |
| `ai` | lo que describas; requiere el modo IA | `instructions` |

En **Mis formatos → Cargar formatos de ejemplo** tienes tres para probar.

## Modo IA (opcional)

En **Ajustes** puedes poner tu clave de la [API de Claude](https://platform.claude.com/). La IA propone la
especificación cuando las reglas locales no bastan, y la aplicación la comprueba con tus ejemplos antes de darla por buena.

- Al usarla, tus ejemplos (y, en formatos `ai`, el fichero a transformar) se envían a la API de Anthropic. El uso se factura a tu cuenta.
- La clave se guarda solo durante la sesión, salvo que marques «recordar». No la recuerdes en un equipo compartido:
  al ser una aplicación sin servidor, la clave está al alcance del navegador.
- Las peticiones piden a la API que reintente con otro modelo si el elegido las rechaza (salvo con Haiku).
- El modelo por defecto exige una retención de datos de 30 días en tu organización.

## Calidad

```bash
npm run check      # lint, tipos, tests y compilación
npm run coverage   # tests unitarios con cobertura
npm run e2e        # pruebas en navegador (antes: npm run build y npx playwright install chromium)
```

El CI (`.github/workflows/ci.yml`) ejecuta todo en cada push y guarda la web compilada como artefacto `formatter-web`.
Las pruebas del modo IA usan una API simulada.

### Publicar en GitHub Pages

1. **Settings → Pages → Source: GitHub Actions**.
2. **Actions → CI → Run workflow** sobre `main`.

Desde entonces cada cambio en `main` se publica solo. La web queda en `https://<usuario>.github.io/formatter/`
y no necesita Node: son ficheros estáticos.

En un repositorio privado, Pages requiere un plan de pago de GitHub, y el sitio publicado es accesible públicamente
salvo en GitHub Enterprise Cloud.

## Estructura

```
src/core      formatos, conversión, aprendizaje y generación (sin interfaz)
src/ai        integración con la API de Claude
src/storage   biblioteca, ajustes y ejemplos
src/files     apertura y guardado de ficheros
src/ui        interfaz React
tests, e2e    pruebas unitarias y de navegador
docs          manual y documentación del harness
scripts       generación de las capturas
```
