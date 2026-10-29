import { createZodDto } from 'nestjs-zod';
import z from 'zod';
import { stringToBool } from 'src/validation.js';

export const LibraryFilterSchema = z.object({
  excludedLibraryIds: z
    .string()
    .max(4096)
    .refine((value) => value.split(',').every((id) => z.uuidv4().safeParse(id).success), 'Invalid library IDs')
    .optional(),
  excludeUploads: stringToBool.optional(),
});

export class LibraryFilterDto extends createZodDto(LibraryFilterSchema) {}
