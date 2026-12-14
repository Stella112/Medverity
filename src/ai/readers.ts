// Server only. Credentials and base URLs are injected by Netlify AI Gateway.
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { READER_SYSTEM, READER_TASK } from './prompts.ts';
import { SCHEMAS, type ImageKind } from './schemas.ts';

export type ImageMime = 'image/png' | 'image/jpeg';
const TIMEOUT_MS = 45_000;

export interface JsonRequest {
  model: string;
  system: string;
  prompt: string;
  schema: z.ZodType;
  maxTokens: number;
  image?: { data: string; mime: ImageMime };
}

export class RateLimited extends Error {}

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}

async function callAnthropic(r: JsonRequest): Promise<string> {
  const client = new Anthropic({ maxRetries: 0, timeout: TIMEOUT_MS });
  const content: Anthropic.ContentBlockParam[] = [];
  if (r.image) content.push({ type: 'image', source: { type: 'base64', media_type: r.image.mime, data: r.image.data } });
  content.push({ type: 'text', text: r.prompt });

  const response = await client.messages.create({
    model: r.model,
    max_tokens: r.maxTokens,
    system: r.system,
    messages: [{ role: 'user', content }],
    output_config: {
      format: { type: 'json_schema', schema: jsonSchema(r.schema) },
      // Haiku 4.5 rejects the effort setting.
      ...(r.model.includes('haiku-4') ? {} : { effort: 'low' as const }),
    },
  });
  if (response.stop_reason !== 'end_turn') throw new Error(`Model stopped early (${response.stop_reason}).`);
  return response.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
}

async function callGemini(r: JsonRequest): Promise<string> {
  const client = new GoogleGenAI({});
  const parts = [
    ...(r.image ? [{ inlineData: { mimeType: r.image.mime, data: r.image.data } }] : []),
    { text: r.prompt },
  ];
  const response = await client.models.generateContent({
    model: r.model,
    contents: [{ role: 'user', parts }],
    config: {
      systemInstruction: r.system,
      responseMimeType: 'application/json',
      responseJsonSchema: jsonSchema(r.schema),
      maxOutputTokens: r.maxTokens,
      httpOptions: { timeout: TIMEOUT_MS },
    },
  });
  const out = response.text;
  if (!out) throw new Error('Model returned no text.');
  return out;
}

const statusOf = (error: unknown) => (error as { status?: number } | null)?.status;

/** One model call returning schema-checked JSON. Retries once after a 429. */
export async function askJson<T>(r: JsonRequest): Promise<T> {
  const call = () => (r.model.startsWith('claude') ? callAnthropic(r) : callGemini(r));
  let raw: string;
  try {
    raw = await call();
  } catch (error) {
    if (statusOf(error) !== 429) throw error;
    await new Promise((resolve) => setTimeout(resolve, 2000));
    try {
      raw = await call();
    } catch (again) {
      if (statusOf(again) === 429) throw new RateLimited('The AI gateway is rate limited.');
      throw again;
    }
  }
  return r.schema.parse(JSON.parse(raw)) as T;
}

export function readImage<T>(kind: ImageKind, model: string, data: string, mime: ImageMime, maxTokens: number) {
  return askJson<T>({
    model,
    system: READER_SYSTEM,
    prompt: READER_TASK[kind],
    schema: SCHEMAS[kind],
    maxTokens,
    image: { data, mime },
  });
}
