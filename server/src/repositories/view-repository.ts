import { InjectKysely } from 'nestjs-kysely';
import type { Kysely } from 'kysely';
import type { LibraryFilterDto } from 'src/dtos/library-filter.dto.js';
import { DummyValue, GenerateSql } from 'src/decorators.js';
import { AssetVisibility } from 'src/enum.js';
import { DB } from 'src/schema/index.js';
import { asUuid, withExif } from 'src/utils/database.js';
import { requestLibraryAccess, withGrantedLibraries } from 'src/utils/library-access.js';
import { hasLibraryFilter, libraryFilterExpression } from 'src/utils/library-filter.js';

export class ViewRepository {
  constructor(@InjectKysely() private db: Kysely<DB>) {}

  @GenerateSql({ params: [DummyValue.UUID] })
  async getUniqueOriginalPaths(userId: string, filter: LibraryFilterDto = {}) {
    const results = await this.db
      .selectFrom('asset')
      .where(requestLibraryAccess('asset'))
      .$if(hasLibraryFilter(filter), (qb) => qb.where(libraryFilterExpression(filter)))
      .select((eb) => eb.fn<string>('substring', ['asset.originalPath', eb.val('^(.*/)[^/]*$')]).as('directoryPath'))
      .distinct()
      .where((eb) => withGrantedLibraries(eb('asset.ownerId', '=', asUuid(userId))))
      .where('visibility', '=', AssetVisibility.Timeline)
      .where('deletedAt', 'is', null)
      .where('fileCreatedAt', 'is not', null)
      .where('fileModifiedAt', 'is not', null)
      .where('localDateTime', 'is not', null)
      .orderBy('directoryPath', 'asc')
      .execute();

    return results.map((row) => row.directoryPath.replaceAll(/\/$/g, ''));
  }

  @GenerateSql({ params: [DummyValue.UUID, DummyValue.STRING] })
  async getAssetsByOriginalPath(userId: string, partialPath: string, filter: LibraryFilterDto = {}) {
    const normalizedPath = partialPath.replaceAll(/\/$/g, '');

    return this.db
      .selectFrom('asset')
      .where(requestLibraryAccess('asset'))
      .$if(hasLibraryFilter(filter), (qb) => qb.where(libraryFilterExpression(filter)))
      .selectAll('asset')
      .$call(withExif)
      .where((eb) => withGrantedLibraries(eb('asset.ownerId', '=', asUuid(userId))))
      .where('visibility', '=', AssetVisibility.Timeline)
      .where('deletedAt', 'is', null)
      .where('fileCreatedAt', 'is not', null)
      .where('fileModifiedAt', 'is not', null)
      .where('localDateTime', 'is not', null)
      .where('originalPath', 'like', `%${normalizedPath}/%`)
      .where('originalPath', 'not like', `%${normalizedPath}/%/%`)
      .orderBy(
        (eb) => eb.fn('regexp_replace', ['asset.originalPath', eb.val('.*/(.+)'), eb.val(String.raw`\1`)]),
        'asc',
      )
      .execute();
  }
}
