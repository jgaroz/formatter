# Manual de Formatter

Formatter formatea, valida, convierte y genera ficheros de texto, y aprende formatos propios a partir de ejemplos.
Está en **https://jgaroz.github.io/formatter/**.

1. [Abrir e instalar](#abrir-e-instalar)
2. [Formatear y validar](#formatear-y-validar)
3. [Convertir](#convertir)
4. [Abrir y guardar ficheros](#abrir-y-guardar-ficheros)
5. [Enseñar un formato](#enseñar-un-formato)
6. [Probar tus formatos](#probar-tus-formatos)
7. [Generar ficheros](#generar-ficheros)
8. [Ajustes y modo IA](#ajustes-y-modo-ia)
9. [Privacidad y límites](#privacidad-y-límites)

## Abrir e instalar

Abre la dirección en el navegador. No hay que registrarse ni instalar nada.

Para tenerla como aplicación:

- **Chrome o Edge (Windows, macOS, Linux):** icono de instalar en la barra de direcciones.
- **Android:** menú del navegador → *Instalar aplicación*.
- **iPhone y iPad:** *Compartir* → *Añadir a pantalla de inicio*.

Tras la primera visita funciona sin conexión (salvo el modo IA). En el móvil, las secciones quedan abajo:

<img src="img/14-movil.png" alt="Formatter en un móvil con tema oscuro" width="300">

## Formatear y validar

Pega o escribe en **Origen**. El formato se detecta solo y el **Resultado** aparece embellecido.
Si el editor está vacío, el botón **Ejemplo** carga un documento de prueba.

![Editor con un JSON de origen y su versión embellecida](img/01-editor.png)

- **Sangría** y **Ordenar claves** cambian cómo queda el resultado.
- **Embellecer** y **Minificar** reescriben el propio origen. Atajo para embellecer: `Ctrl/⌘ + Mayús + F`.
- Si el formato no se detecta bien, elígelo en la lista **Origen**.

Cuando hay un error se indica la línea y la columna, y se marca en el editor:

![Error de sintaxis señalado en la línea 3](img/02-errores.png)

## Convertir

Elige el formato en **Destino**. Aquí, un CSV pasa a JSON; los números y los booleanos se reconocen:

![Fichero CSV convertido a JSON](img/03-convertir.png)

Hay JSON, JSON Lines, XML, YAML, TOML, CSV, TSV, INI (y `.properties`), `.env`, Markdown, HTML y texto.
El botón de las dos flechas usa el resultado como nuevo origen.

En Markdown y HTML, **Vista previa** muestra el documento. Se pinta aislado: no ejecuta scripts ni carga recursos externos.

![Vista previa de un documento Markdown](img/04-vista-previa.png)

## Abrir y guardar ficheros

Cada editor tiene sus botones: **abrir** (carpeta), **guardar como** (flecha hacia abajo) y **copiar**.
También puedes arrastrar un fichero encima.

- En Chrome y Edge aparece además **guardar**, que sobrescribe el fichero abierto. En otros navegadores se descarga una copia.
- El límite es de 20 MB y solo se admite texto (UTF-8, UTF-16 con marca de orden o Windows-1252).

## Enseñar un formato

En **Aprender**:

1. Escribe un nombre.
2. Pega una entrada y la salida que quieres obtener. Cuantos más registros variados, mejores reglas.
3. Pulsa **Aprender de los ejemplos**.

La etiqueta **Coincide** indica que las reglas reproducen tu ejemplo. Si no, verás las diferencias.

![Ejemplo de entrada y salida con las reglas verificadas](img/05-aprender-ejemplos.png)

Debajo aparece la especificación deducida, que puedes editar, y un hueco para probar un caso nuevo.
En este ejemplo, `{_}` es el precio: no aparece en la salida y por eso se ignora.

![Especificación deducida y prueba con un caso nuevo](img/06-especificacion-y-prueba.png)

Cuando te convenza, **Guardar formato**. Si prefieres escribir las reglas tú, usa **Escribir la especificación**;
los tipos y transformaciones están en la [referencia](../README.md#la-especificación).

Desde el editor, el botón **Aprender** lleva el origen y el resultado actuales a esta pantalla como ejemplo.

## Probar tus formatos

**Mis formatos** reúne lo que has enseñado. Puedes probarlo, editarlo, duplicarlo, borrarlo, y exportarlo o importarlo como JSON.

![Biblioteca con un formato guardado](img/07-mis-formatos.png)

En **Casos de prueba**, añade entradas nuevas y pulsa **Ejecutar todos**.

- Sin salida esperada, solo se comprueba que la entrada cumple el formato. **Fijar como salida esperada** guarda la obtenida.
- Con salida esperada, se compara. Si falla, **Añadir como ejemplo y reaprender** ajusta las reglas.

Aquí el segundo caso falla porque `muchos` no es un número entero:

![Un caso de prueba superado y otro que falla](img/08-casos-de-prueba.png)

Con **Usar en el editor**, el formato queda seleccionado como origen y destino. También está siempre en las dos listas.

![Formato aprendido aplicado en el editor](img/09-usar-formato.png)

## Generar ficheros

### Desde un formato

En **Generar**, elige el formato, cuántos registros quieres y una semilla (la misma semilla repite el resultado).
Obtienes un fichero de origen y su salida. Los campos ignorados (`{_}`) repiten valores de tus ejemplos.

![Ficheros generados a partir de un formato](img/10-generar-formato.png)

### Desde un JSON Schema

En la pestaña **Desde JSON Schema**, pega un esquema (JSON o YAML), elige el formato de salida y pulsa **Generar fichero**.

![Fichero generado a partir de un esquema](img/11-generar-esquema.png)

Debajo puedes **validar** un fichero contra ese esquema, o **inferir** el esquema a partir de un fichero.
Cada error indica la ruta del dato y la regla que no cumple.

![Errores al validar un fichero contra el esquema](img/12-validar-esquema.png)

## Ajustes y modo IA

![Pantalla de ajustes](img/13-ajustes.png)

El modo IA es opcional. Sirve para formatos que las reglas locales no alcanzan (cálculos, condiciones, texto libre).

1. Pega tu clave de la [API de Claude](https://platform.claude.com/).
2. En **Aprender**, pulsa **Proponer con IA**. La propuesta se comprueba con tus ejemplos.

El uso se factura a tu cuenta y envía a Anthropic los ejemplos o el texto que estés formateando.
La clave se olvida al cerrar la pestaña, salvo que marques *Recordar*.

## Privacidad y límites

- Sin IA, nada sale de tu equipo.
- Tus formatos se guardan en el navegador. **Exporta una copia**: borrar los datos del navegador los elimina.
- No recuerdes la clave en un equipo compartido. En GitHub Pages, además, las webs del mismo `usuario.github.io`
  comparten ese almacenamiento.
- Las reglas locales reconocen patrones repetidos, reordenaciones y transformaciones habituales. No calculan ni
  aplican condiciones.
- Si la aplicación instalada no muestra un cambio reciente, ciérrala y vuelve a abrirla.

---

Las capturas se generan con `npm run docs:capturas` y usan datos inventados.
