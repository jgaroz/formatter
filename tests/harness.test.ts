/** Reglas del repositorio que se comprueban solas, las rompa una persona o un agente. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const IGNORED = new Set(['.git', 'node_modules', 'dist', 'coverage', 'test-results', 'playwright-report']);

function walk(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    if (IGNORED.has(name) || name.startsWith('.env')) return [];
    const path = join(folder, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const files = walk(root);
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const short = (path: string) => relative(root, path).split(sep).join('/');
const markdown = files.filter((f) => f.endsWith('.md'));

describe('arquitectura', () => {
  it('src/core no depende de la interfaz, la IA ni el almacenamiento', () => {
    const core = resolve(root, 'src/core');
    const forbidden = /^(react|react-dom|codemirror|@codemirror\/|@anthropic-ai\/)/;
    const wrong: string[] = [];
    for (const file of files.filter((f) => f.startsWith(core + sep))) {
      for (const [, target] of read(file).matchAll(/(?:from\s+|import\s*\(\s*|^import\s+)['"]([^'"]+)['"]/gm)) {
        const outside = target.startsWith('.') ? !resolve(dirname(file), target).startsWith(core) : forbidden.test(target);
        if (outside) wrong.push(`${short(file)} → ${target}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('no hay claves ni secretos en el repositorio', () => {
    const secret = /sk-ant-[\w-]{6,}|ghp_[A-Za-z0-9]{36}|github_pat_\w{40,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;
    const found = files.filter((f) => !f.endsWith('.png') && secret.test(read(f))).map(short);
    expect(found).toEqual([]);
  });
});

describe('instrucciones y documentación', () => {
  it('las instrucciones de cada agente apuntan a AGENTS.md', () => {
    for (const file of ['CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md']) {
      expect(read(file), file).toContain('AGENTS.md');
    }
  });

  it('los comandos npm que se citan existen', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const missing = markdown.flatMap((file) =>
      [...read(file).matchAll(/npm run ([\w:-]+)/g)].filter(([, name]) => !(name in scripts)).map(([, name]) => `${short(file)}: ${name}`),
    );
    expect(missing).toEqual([]);
  });

  it('los enlaces e imágenes locales existen', () => {
    const broken = markdown.flatMap((file) =>
      [...read(file).matchAll(/\]\((?![a-z]+:|#)([^)#\s]+)[^)]*\)/g)]
        .filter(([, target]) => !existsSync(resolve(dirname(file), target)))
        .map(([, target]) => `${short(file)}: ${target}`),
    );
    expect(broken).toEqual([]);
  });

  it('todas las capturas aparecen en el manual', () => {
    const manual = read('docs/manual.md');
    const unused = readdirSync(resolve(root, 'docs/img')).filter((name) => !manual.includes(`img/${name}`));
    expect(unused).toEqual([]);
  });
});
