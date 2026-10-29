import { sql } from 'kysely';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import type { TimeBucketOptions } from 'src/repositories/asset.repository.js';
import { assetReadPolicy } from 'src/utils/library-access.js';

type AlbumStackRow = { id: string; stackId: string | null; position: number; assetCount: number };

// Rank the complete visible album before filtering by month. A primary outside
// the album (or hidden by a library filter) must not make its children disappear.
export function albumStackAssets(options: TimeBucketOptions, auth: AuthDto) {
  if (!options.albumId || !options.withStacked) {
    return sql<AlbumStackRow>`(select null::uuid as id, null::uuid as "stackId", 0 as position, 0 as "assetCount" where false)`;
  }
  const { bbox } = options;
  return sql<AlbumStackRow>`
    (select member.id, member."stackId",
      row_number() over (
        partition by coalesce(member."stackId", member.id)
        order by (member.id = album_stack."primaryAssetId") desc nulls last, member.id
      ) as position,
      count(*) over (partition by coalesce(member."stackId", member.id)) as "assetCount"
    from public.asset member
    inner join public.asset_exif member_exif on member_exif."assetId" = member.id
    left join public.stack album_stack on album_stack.id = member."stackId"
    where exists (select 1 from public.album_asset membership
      where membership."assetId" = member.id and membership."albumId" = ${options.albumId ?? null}::uuid)
      and ${assetReadPolicy(auth, 'member')}
      and ${options.isTrashed ? sql`member."deletedAt" is not null and member.status != 'deleted'` : sql`member."deletedAt" is null`}
      and ${options.visibility ? sql`member.visibility = ${options.visibility}` : sql`member.visibility in ('timeline', 'archive')`}
      and (${!options.excludeUploads} or member."libraryId" is not null)
      and (member."libraryId" is null or not (member."libraryId" = any(${`{${options.excludedLibraryIds ?? ''}}`}::uuid[])))
      ${options.isFavorite === undefined ? sql`` : sql`and member."isFavorite" = ${options.isFavorite}`}
      ${options.assetType ? sql`and member.type = ${options.assetType}` : sql``}
      ${options.isDuplicate === undefined ? sql`` : sql`and ${options.isDuplicate ? sql`member."duplicateId" is not null` : sql`member."duplicateId" is null`}`}
      ${options.userIds ? sql`and (member."ownerId" = any(${`{${options.userIds.join(',')}}`}::uuid[]) or (${options.userIds.includes(auth.user.id)} and member."libraryId" is not null))` : sql``}
      ${options.personId ? sql`and exists (select 1 from public.asset_face face where face."assetId" = member.id and face."personGroupId" = ${options.personId}::uuid and face."deletedAt" is null and face."isVisible")` : sql``}
      ${options.tagId ? sql`and exists (select 1 from public.tag_closure closure inner join public.tag_asset tag on tag."tagId" = closure.id_descendant where tag."assetId" = member.id and closure.id_ancestor = ${options.tagId}::uuid)` : sql``}
      ${bbox ? sql`and member_exif.latitude between ${bbox.south} and ${bbox.north} and ${bbox.west <= bbox.east ? sql`member_exif.longitude between ${bbox.west} and ${bbox.east}` : sql`(member_exif.longitude >= ${bbox.west} or member_exif.longitude <= ${bbox.east})`}` : sql``})
  `;
}
