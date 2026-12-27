import { beforeEach, describe, expect, it, vi } from 'vitest';

const stream = vi.fn();

vi.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error {
    status = 500;
  }
  class Client {
    static APIError = APIError;
    static AuthenticationError = class extends APIError {};
    static PermissionDeniedError = class extends APIError {};
    static NotFoundError = class extends APIError {};
    static RateLimitError = class extends APIError {};
    static APIConnectionError = class extends APIError {};
    beta = { messages: { stream } };
  }
  return { default: Client };
});

import Anthropic from '@anthropic-ai/sdk';
import { describeAiError, formatWithAi, proposalToSpec, proposeSpec } from '../src/ai/claude';

const settings = { apiKey: `prueba-${Date.now()}`, model: 'claude-opus-5-6' };
const reply = (text: string, stop_reason = 'end_turn') => ({
  finalMessage: async () => ({ stop_reason, content: [{ type: 'text', text }] }),
});
const proposal = (patch: Record<string, string> = {}) => ({
  explanation: 'ok',
  inputType: 'lines',
  inputFormat: '',
  inputPattern: '{n}',
  keyValueSeparator: '',
  outputType: 'template',
  outputFormat: '',
  outputIndent: '2',
  outputShapeJson: '',
  header: '',
  row: '<{n}>',
  rowSeparator: '\n',
  footer: '',
  aiInstructions: '',
  ...patch,
});
const request = { name: 'f', description: 'd', examples: [{ input: 'a\nb', output: '<a>\n<b>' }] };

beforeEach(() => stream.mockReset());

describe('asistente de IA', () => {
  it('verifica la propuesta contra los ejemplos', async () => {
    stream.mockReturnValue(reply(JSON.stringify(proposal())));
    const result = await proposeSpec(settings, request);
    expect(result).toMatchObject({ status: 'exact', explanation: 'ok' });
    expect(result.spec?.output).toMatchObject({ type: 'template', row: '<{n}>' });
    const params = stream.mock.calls[0][0];
    expect(params).toMatchObject({ model: 'claude-opus-5-6', fallbacks: 'default', output_config: { effort: 'medium' } });
    expect(params.output_config.format.schema.additionalProperties).toBe(false);
  });

  it('pide una corrección y se rinde al segundo fallo', async () => {
    stream.mockReturnValue(reply(JSON.stringify(proposal({ row: '[{n}]' }))));
    const result = await proposeSpec(settings, request);
    expect(result.spec).toBeUndefined();
    expect(result.status).toBe('fail');
    expect(stream).toHaveBeenCalledTimes(2);
    expect(stream.mock.calls[1][0].messages.at(-1).content).toContain('Corrígela');
  });

  it('corrige una propuesta inválida', async () => {
    stream.mockReturnValueOnce(reply(JSON.stringify(proposal({ outputType: 'data', outputShapeJson: '{' }))));
    stream.mockReturnValueOnce(reply(JSON.stringify(proposal())));
    expect((await proposeSpec(settings, request)).status).toBe('exact');
  });

  it('no usa reintento en servidor con Haiku', async () => {
    stream.mockReturnValue(reply('salida'));
    await expect(formatWithAi({ ...settings, model: 'claude-haiku-5-5' }, 'reglas', [], 'x')).resolves.toBe('salida');
    expect(stream.mock.calls[0][0].fallbacks).toBeUndefined();
  });

  it('trata las paradas anómalas y la falta de clave', async () => {
    for (const stop of ['refusal', 'max_tokens', 'schema_enforcement_failed']) {
      stream.mockReturnValue(reply('', stop));
      await expect(formatWithAi(settings, 'r', [], 'x')).rejects.toThrow();
    }
    await expect(formatWithAi({ ...settings, apiKey: '' }, 'r', [], 'x')).rejects.toThrow(/Ajustes/);
  });

  it('construye especificaciones de cada tipo', () => {
    expect(proposalToSpec('a', proposal({ inputType: 'keyvalue', outputType: 'ai', aiInstructions: 'z' })).input).toEqual({ type: 'keyvalue', separator: ':' });
    const data = proposalToSpec('a', proposal({ inputType: 'data', inputFormat: 'csv', outputType: 'data', outputFormat: 'json', outputShapeJson: '"$source"' }));
    expect(data.output).toMatchObject({ format: 'json', indent: 2, shape: '$source' });
  });

  it('traduce los errores de la API', async () => {
    const Errors = Anthropic as unknown as Record<string, new (m: string) => Error>;
    for (const name of ['AuthenticationError', 'PermissionDeniedError', 'NotFoundError', 'RateLimitError', 'APIConnectionError', 'APIError']) {
      expect(await describeAiError(new Errors[name]('m'))).toMatch(/[a-z]/i);
    }
    expect(await describeAiError(new Error('otro'))).toBe('otro');
    expect(await describeAiError('texto')).toBe('texto');
  });
});
