import { type SqlBool, sql } from 'kysely';
import type { LibraryFilterDto } from 'src/dtos/library-filter.dto.js';

export const hasLibraryFilter = (options: LibraryFilterDto) => !!options.excludedLibraryIds || !!options.excludeUploads;

// All consumers use the existing asset table/alias. Values are bound parameters.
export const libraryFilterExpression = (options: LibraryFilterDto) => sql<SqlBool>`
  (${!options.excludeUploads} or asset."libraryId" is not null)
  and (asset."libraryId" is null or not (asset."libraryId" = any(${`{${options.excludedLibraryIds ?? ''}}`}::uuid[])))
`;
