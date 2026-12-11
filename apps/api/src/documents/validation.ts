import { z } from 'zod';
import { BadRequestException } from '@nestjs/common';
import { documentTypes, offices, statuses, tags } from './domain';
const text = (max: number) => z.string().max(max);
export const documentInput = z
  .object({
    fromOffice: z.enum(offices as [string, ...string[]]),
    docType: z.enum(documentTypes as [string, ...string[]]),
    details: text(16000).default(''),
    purpose: text(16000).default(''),
    toOffice: z.enum(offices as [string, ...string[]]),
    ccOffices: z
      .array(z.enum(offices as [string, ...string[]]))
      .max(8)
      .default([]),
    attnUsers: z.array(text(100)).max(100).default([]),
    tags: z.enum(tags as [string, ...string[]]).default(''),
    isPrivate: z.boolean().default(false),
    recipientType: z.enum(['', 'office', 'person']).default(''),
    specificPerson: text(100).default(''),
    privateOffice: text(255).default(''),
    docLink: text(4000)
      .refine(
        (value) => !value || /^https?:\/\//i.test(value),
        'Enter an HTTP or HTTPS document link.',
      )
      .default(''),
  })
  .strict();
export const editInput = z
  .object({
    revision: z.number().int().nonnegative(),
    docType: z.enum(documentTypes as [string, ...string[]]),
    details: text(16000),
    purpose: text(16000),
    tags: z.enum(tags as [string, ...string[]]),
  })
  .strict();
export const actionInput = z
  .object({
    revision: z.number().int().nonnegative(),
    status: z.enum(statuses as [string, ...string[]]),
    office: text(255).default(''),
    actingOffice: text(255),
    comments: text(16000).default(''),
    handling: z.enum(['paperless', 'paper_used', 'unknown']).optional(),
  })
  .strict()
  .refine((value) => !value.handling || value.status === 'Completed', {
    message: 'Handling is recorded when completing a document.',
    path: ['handling'],
  });
export const feedbackInput = z
  .object({
    revision: z.number().int().nonnegative(),
    comments: z.string().trim().min(1).max(16000),
  })
  .strict();
export const userInput = z
  .object({
    username: z
      .string()
      .min(3)
      .max(100)
      .regex(/^[a-zA-Z0-9._-]+$/),
    fullName: z.string().min(1).max(100),
    role: z.enum(['superadmin', 'document_controller', 'user']),
    office: text(100),
    allowedOffices: z.array(z.enum(offices as [string, ...string[]])).max(8),
    allowedDocTypes: z.array(z.enum(documentTypes as [string, ...string[]])).max(10),
    email: z.union([z.email().max(255), z.literal('')]).default(''),
    status: z.enum(['active', 'disabled']).default('active'),
    password: z.string().min(12).max(72).optional(),
  })
  .strict();
export function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new BadRequestException(
      result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join(' '),
    );
  return result.data;
}
