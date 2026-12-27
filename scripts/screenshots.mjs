/**
 * Genera las capturas del manual en docs/img a partir de la aplicación compilada.
 * Uso: npm run docs:capturas   (CHROMIUM_PATH permite usar un Chromium ya instalado)
 */
import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../docs/img/', import.meta.url));

const server = await preview({ root, preview: { port: 4199, strictPort: false } });
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  // Sin esto, la vista previa (marco aislado) sale recortada en capturas a escala 2.
  args: ['--disable-features=IsolateSandboxedIframes'],
});

async function open(options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    locale: 'es-ES',
    colorScheme: 'light',
    serviceWorkers: 'block',
    ...options,
  });
  const page = await context.newPage();
  // Sin selector nativo de ficheros, para poder cargarlos desde el script.
  await page.addInitScript(() => Object.assign(window, { showOpenFilePicker: undefined, showSaveFilePicker: undefined }));
  await page.goto(url);
  // Los avisos emergentes taparían parte de las capturas.
  await page.addStyleTag({ content: '.toast { display: none !important; }' });
  return page;
}

const editor = (page, name) => page.getByRole('textbox', { name, exact: true });

/** Sustituye el contenido de un editor sin que se autocompleten llaves ni sangrías. */
const fill = (page, name, text, index = 0) =>
  editor(page, name)
    .nth(index)
    .evaluate((element, value) => {
      element.focus();
      document.execCommand('selectAll');
      document.execCommand('insertText', false, value);
      element.blur();
    }, text);

const nav = (page, name) => page.getByRole('navigation').getByRole('button', { name }).click();
const button = (page, name) => page.getByRole('button', { name, exact: true }).click();
const toTop = (locator) => locator.evaluate((element) => element.scrollIntoView({ block: 'start' }));

async function shot(page, name) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}${name}.png`, animations: 'disabled' });
  console.log(`docs/img/${name}.png`);
}

try {
  const page = await open();

  // Editor
  await button(page, 'Ejemplo');
  await editor(page, 'Resultado').filter({ hasText: 'proyecto' }).waitFor();
  await shot(page, '01-editor');

  await fill(page, 'Origen', '{\n  "nombre": "Ana",\n  "edad": ,\n  "activo": true\n}');
  await page.getByRole('status').first().waitFor();
  await shot(page, '02-errores');

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Abrir fichero en Origen' }).click();
  await (await chooser).setFiles({
    name: 'clientes.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('id,nombre,ciudad,activo\n1,Ana Ruiz,Madrid,true\n2,Luis Sanz,Sevilla,false\n3,Eva Gil,Bilbao,true\n'),
  });
  await page.getByLabel('Formato de destino').selectOption('json');
  await editor(page, 'Resultado').filter({ hasText: 'Sevilla' }).waitFor();
  await shot(page, '03-convertir');

  await button(page, 'Vaciar el origen');
  await page.getByLabel('Formato de destino').selectOption('same');
  await fill(
    page,
    'Origen',
    '# Informe semanal\n\nResumen de **tareas** completadas.\n\n| Tarea | Estado |\n| --- | --- |\n| Exportar datos | Hecho |\n| Revisar errores | En curso |\n\n- Próxima revisión: lunes\n',
  );
  await button(page, 'Vista previa');
  await page.frameLocator('iframe[title="Vista previa"]').getByRole('heading', { name: 'Informe semanal' }).waitFor();
  await shot(page, '04-vista-previa');
  await button(page, 'Código');

  // Aprender
  await nav(page, 'Aprender');
  await page.getByLabel('Nombre del formato').fill('Inventario de fruta');
  await fill(page, 'Entrada 1', 'manzana;1.20;10\npera;0.95;3\nnaranja;0.80;25');
  await fill(page, 'Salida 1', '- producto: Manzana\n  stock: 10\n- producto: Pera\n  stock: 3\n- producto: Naranja\n  stock: 25');
  await button(page, 'Aprender de los ejemplos');
  await page.getByText('Coincide', { exact: true }).waitFor();
  await shot(page, '05-aprender-ejemplos');

  await fill(page, 'Caso nuevo', 'kiwi;2.50;8\nuva;1.75;14');
  await toTop(page.getByRole('heading', { name: '2. Especificación deducida' }));
  await shot(page, '06-especificacion-y-prueba');

  // Mis formatos
  await button(page, 'Guardar formato');
  await button(page, 'Añadir caso');
  await fill(page, 'Entrada del caso', 'mango;3.10;5');
  await button(page, 'Añadir caso');
  await fill(page, 'Entrada del caso', 'melón;2.00;muchos', 1);
  await button(page, 'Ejecutar todos');
  await page.getByText('1/2 superados').waitFor();
  // Encuadra el final del caso que falla, con su explicación.
  await page
    .getByText('debe ser un entero')
    .last()
    .evaluate((element) => element.closest('.card').scrollIntoView({ block: 'end' }));
  await shot(page, '08-casos-de-prueba');
  await toTop(page.getByRole('heading', { name: 'Mis formatos' }));
  await shot(page, '07-mis-formatos');

  // Usar un formato aprendido
  await button(page, 'Usar en el editor');
  await fill(page, 'Origen', 'cereza;4.20;40\nlimón;0.60;12');
  await editor(page, 'Resultado').filter({ hasText: 'Cereza' }).waitFor();
  await shot(page, '09-usar-formato');

  // Generar
  await nav(page, 'Generar');
  await button(page, 'Generar ficheros');
  await editor(page, 'Fichero de destino').filter({ hasText: 'producto' }).waitFor();
  await shot(page, '10-generar-formato');

  await page.getByRole('tab', { name: 'Desde JSON Schema' }).click();
  await button(page, 'Generar fichero');
  await editor(page, 'Fichero generado').filter({ hasText: 'email' }).waitFor();
  await shot(page, '11-generar-esquema');
  await fill(page, 'Fichero a validar', '{"id": 0, "nombre": "Ana", "email": "sin-arroba", "rol": "jefa"}');
  await button(page, 'Validar');
  await toTop(page.getByRole('heading', { name: 'Validar un fichero contra el esquema' }));
  await shot(page, '12-validar-esquema');

  // Ajustes
  await nav(page, 'Ajustes');
  await shot(page, '13-ajustes');

  // Móvil y tema oscuro
  const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await button(phone, 'Ejemplo');
  await phone.getByLabel('Formato de destino').selectOption('yaml');
  await editor(phone, 'Resultado').filter({ hasText: 'proyecto' }).waitFor();
  await shot(phone, '14-movil');
} finally {
  await browser.close();
  await server.close();
}
