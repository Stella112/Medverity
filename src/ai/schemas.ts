import { z } from 'zod';

// Every field is nullable: a model must return null rather than guess.
const text = z.string().nullable();
const legibility = z.enum(['good', 'partial', 'poor']).nullable();

export const labBookSchema = z.object({
  rows: z.array(
    z.object({
      date: text,
      specimen: text,
      organism: text,
      antibiotic: text,
      result: z.enum(['S', 'I', 'R']).nullable(),
      facility_hint: text,
    }),
  ),
  legibility,
});

export const packSchema = z.object({
  product_name: text,
  strength: text,
  manufacturer: text,
  batch_number: text,
  mfg_date: text,
  expiry_date: text,
  registration_number: text,
  legibility,
});

export const tempChartSchema = z.object({
  site_hint: text,
  readings: z.array(z.object({ timestamp: text, temp_c: z.number().nullable() })),
  legibility,
});

export const IMAGE_KINDS = ['lab_book_photo', 'pack_photo', 'temp_chart_photo'] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

export const SCHEMAS = {
  lab_book_photo: labBookSchema,
  pack_photo: packSchema,
  temp_chart_photo: tempChartSchema,
};

export type LabBookReading = z.infer<typeof labBookSchema>;
export type PackReading = z.infer<typeof packSchema>;
export type TempChartReading = z.infer<typeof tempChartSchema>;
