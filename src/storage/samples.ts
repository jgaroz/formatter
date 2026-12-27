import type { SavedFormat } from './library';

/** Formatos de demostración que el usuario puede añadir a su biblioteca. */
export const SAMPLES: Omit<SavedFormat, 'id' | 'updatedAt'>[] = [
  {
    spec: {
      name: 'Log de aplicación',
      description: 'Convierte líneas de log en JSON y las valida.',
      input: { type: 'lines', pattern: '{fecha:date} {hora:time} {nivel:enum(DEBUG|INFO|WARN|ERROR)} {modulo}: {mensaje}' },
      output: {
        type: 'data',
        format: 'json',
        indent: 2,
        shape: { $each: { momento: '{fecha}T{hora}', nivel: '{nivel}', modulo: '{modulo}', mensaje: '{mensaje}' } },
      },
    },
    examples: [
      {
        input: '2026-01-05 10:22:01 ERROR db: Conexión perdida\n2026-01-05 10:22:09 INFO auth: Usuario validado',
        output:
          '[\n  {\n    "momento": "2026-01-05T10:22:01",\n    "nivel": "ERROR",\n    "modulo": "db",\n    "mensaje": "Conexión perdida"\n  },\n  {\n    "momento": "2026-01-05T10:22:09",\n    "nivel": "INFO",\n    "modulo": "auth",\n    "mensaje": "Usuario validado"\n  }\n]',
      },
    ],
    tests: [
      { id: 't1', name: 'Aviso válido', input: '2026-02-01 08:00:00 WARN net: Respuesta lenta' },
      { id: 't2', name: 'Nivel desconocido (debe fallar)', input: '2026-02-01 08:00:00 TRAZA net: algo' },
    ],
  },
  {
    spec: {
      name: 'CSV a SQL',
      description: 'Genera sentencias INSERT a partir de un CSV con id, nombre y email.',
      input: { type: 'data', format: 'csv', fields: { id: 'int', nombre: 'text', email: 'email' } },
      output: {
        type: 'template',
        header: 'BEGIN;\n',
        row: "INSERT INTO clientes (id, nombre, email) VALUES ({id}, '{nombre}', '{email|lower}');",
        separator: '\n',
        footer: '\nCOMMIT;',
      },
    },
    examples: [
      {
        input: 'id,nombre,email\n1,Ana Ruiz,ANA@example.com\n2,Luis Sanz,luis@example.com',
        output:
          "BEGIN;\nINSERT INTO clientes (id, nombre, email) VALUES (1, 'Ana Ruiz', 'ana@example.com');\nINSERT INTO clientes (id, nombre, email) VALUES (2, 'Luis Sanz', 'luis@example.com');\nCOMMIT;",
      },
    ],
    tests: [{ id: 't1', name: 'Email incorrecto (debe fallar)', input: 'id,nombre,email\n3,Eva,sin-arroba' }],
  },
  {
    spec: {
      name: 'Agenda a XML',
      description: 'Fichas «Clave: valor» separadas por líneas en blanco.',
      input: { type: 'keyvalue', separator: ':', fields: { Nombre: 'text', Teléfono: 'text' } },
      output: {
        type: 'template',
        header: '<agenda>\n',
        row: '  <contacto telefono="{Teléfono}">{Nombre}</contacto>',
        separator: '\n',
        footer: '\n</agenda>',
        escape: 'xml',
      },
    },
    examples: [
      {
        input: 'Nombre: Ana Ruiz\nTeléfono: 600111222\n\nNombre: Luis Sanz\nTeléfono: 600333444',
        output:
          '<agenda>\n  <contacto telefono="600111222">Ana Ruiz</contacto>\n  <contacto telefono="600333444">Luis Sanz</contacto>\n</agenda>',
      },
    ],
    tests: [],
  },
];
