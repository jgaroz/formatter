import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const editor = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });

/** Escribe en un editor CodeMirror sustituyendo su contenido (sin autocierre de llaves). */
async function fill(page: Page, name: string, text: string) {
  await editor(page, name).evaluate((element, value) => {
    (element as HTMLElement).focus();
    document.execCommand('selectAll');
    document.execCommand('insertText', false, value);
  }, text);
}

let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  // Sin selector nativo de ficheros: se usan los mecanismos universales (input y descarga).
  await page.addInitScript(() => {
    Object.assign(window, { showOpenFilePicker: undefined, showSaveFilePicker: undefined });
  });
  await page.goto('/');
});
test.afterEach(() => expect(errors).toEqual([]));

test('embellece, valida y convierte', async ({ page }) => {
  await fill(page, 'Origen', '7');
  await expect(page.getByText('1 línea · 1 carácter').first()).toBeVisible();

  await fill(page, 'Origen', '{"nombre":"Ana","id":12345678901234567890}');
  await expect(editor(page, 'Resultado')).toContainText('"id": 12345678901234567890');
  await expect(page.getByText('Válido', { exact: true })).toBeVisible();

  await page.getByLabel('Formato de destino').selectOption('yaml');
  await expect(editor(page, 'Resultado')).toContainText('nombre: Ana');

  await fill(page, 'Origen', '{"nombre":}');
  await expect(page.getByRole('status')).toContainText('Se esperaba un valor');
});

test('abre un fichero y guarda el resultado', async ({ page }) => {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Abrir fichero en Origen' }).click();
  await (await chooser).setFiles({ name: 'datos.csv', mimeType: 'text/csv', buffer: Buffer.from('id,nombre\n1,Ana\n2,Luis\n') });
  await expect(page.getByText('datos.csv')).toBeVisible();

  await page.getByLabel('Formato de destino').selectOption('json');
  await expect(editor(page, 'Resultado')).toContainText('"nombre": "Luis"');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar Resultado como…' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('datos.json');
  expect(JSON.parse(await readFile(await file.path(), 'utf8'))).toHaveLength(2);
});

test('aprende un formato, lo prueba, lo guarda y lo usa', async ({ page }) => {
  await page.getByRole('button', { name: 'Aprender', exact: true }).first().click();
  await page.getByLabel('Nombre del formato').fill('Frutas');
  await fill(page, 'Entrada 1', 'manzana;1.20;10\npera;0.95;3');
  await fill(page, 'Salida 1', '- producto: Manzana\n  stock: 10\n- producto: Pera\n  stock: 3');
  await page.getByRole('button', { name: 'Aprender de los ejemplos' }).click();
  await expect(page.getByText('Coincide', { exact: true })).toBeVisible();

  await fill(page, 'Caso nuevo', 'kiwi;2.5;8');
  await expect(editor(page, 'Salida obtenida')).toContainText('producto: Kiwi');
  await page.getByRole('button', { name: 'Guardar formato' }).click();

  await expect(page.getByRole('heading', { name: 'Frutas' })).toBeVisible();
  await page.getByRole('button', { name: 'Añadir caso' }).click();
  await fill(page, 'Entrada del caso', 'uva;3;no-es-numero');
  await page.getByRole('button', { name: 'Ejecutar todos' }).click();
  await expect(page.getByText('0/1 superados')).toBeVisible();
  await fill(page, 'Entrada del caso', 'uva;3;7');
  await page.getByRole('button', { name: 'Ejecutar todos' }).click();
  await expect(page.getByText('1/1 superados')).toBeVisible();

  // Persiste al recargar y aparece como formato de origen y destino.
  await page.reload();
  await fill(page, 'Origen', 'coco;9;1');
  await expect(page.getByText('encaja con tu formato')).toBeVisible();
  await page.getByRole('button', { name: 'Aplicarlo' }).click();
  await expect(editor(page, 'Resultado')).toContainText('producto: Coco');
});

test('genera ficheros desde un formato y desde JSON Schema', async ({ page }) => {
  await page.getByRole('button', { name: 'Mis formatos' }).click();
  await page.getByRole('button', { name: 'Cargar formatos de ejemplo' }).click();
  await page.getByRole('button', { name: 'Generar', exact: true }).click();
  await page.getByRole('button', { name: 'Generar ficheros' }).click();
  await expect(editor(page, 'Fichero de destino')).toContainText('"momento"');

  await page.getByRole('tab', { name: 'Desde JSON Schema' }).click();
  await page.getByRole('button', { name: 'Generar fichero', exact: true }).click();
  await expect(editor(page, 'Fichero generado')).toContainText('"email"');
  await fill(page, 'Fichero a validar', '{"id":0}');
  await page.getByRole('button', { name: 'Validar', exact: true }).click();
  await expect(page.getByText('/id: debe ser >= 1')).toBeVisible();
});

test('propone un formato con IA (API simulada)', async ({ page }) => {
  const proposal = {
    explanation: 'Cada línea es un nombre.',
    inputType: 'lines',
    inputFormat: '',
    inputPattern: '{nombre}',
    keyValueSeparator: '',
    outputType: 'template',
    outputFormat: '',
    outputIndent: '2',
    outputShapeJson: '',
    header: '',
    row: 'Hola {nombre}',
    rowSeparator: '\n',
    footer: '',
    aiInstructions: '',
  };
  const credencial = `prueba-${Date.now()}`;
  let headers: Record<string, string> = {};
  await page.route('https://api.anthropic.com/**', async (route) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    headers = await route.request().allHeaders();
    const events = [
      { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: JSON.stringify(proposal) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 10 } },
      { type: 'message_stop' },
    ];
    await route.fulfill({
      headers: { ...cors, 'content-type': 'text/event-stream' },
      body: events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''),
    });
  });

  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByLabel('Clave de API').fill(credencial);
  await page.getByRole('button', { name: 'Aprender', exact: true }).first().click();
  await page.getByLabel('Nombre del formato').fill('Saludo');
  await fill(page, 'Entrada 1', 'Ana\nLuis');
  await fill(page, 'Salida 1', 'Hola Ana\nHola Luis');
  await page.getByRole('button', { name: 'Proponer con IA' }).click();

  await expect(page.getByText('Cada línea es un nombre.')).toBeVisible();
  await expect(page.getByText('Coincide', { exact: true })).toBeVisible();
  expect(headers['authorization']).toBe(`Bearer ${credencial}`);
  // La clave no se guarda en disco si no se pide.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(credencial);
});

test('se instala como aplicación y funciona sin conexión', async ({ page, context }) => {
  const manifest = await (await page.request.get('manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Formatter', display: 'standalone' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await fill(page, 'Origen', '#  Sin conexión');
  await page.getByRole('button', { name: 'Embellecer' }).click();
  await expect(editor(page, 'Origen')).toHaveText('# Sin conexión');
  await context.setOffline(false);
});
