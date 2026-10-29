import { type Expression, type SqlBool, sql } from 'kysely';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AuthDto } from 'src/dtos/auth.dto.js';

// A request-local identity; background workers do not inherit an HTTP identity.
export const libraryAccessContext = new AsyncLocalStorage<AuthDto>();

export function libraryAccessPolicy(auth: AuthDto | undefined, alias = 'asset') {
  if (!auth) return sql<SqlBool>`true`;
  const libraryId = sql.ref(`${alias}.libraryId`);
  if (auth.sharedLink) return sql<SqlBool>`${libraryId} is null`;
  return sql<SqlBool>`(${libraryId} is null or exists (
    select 1 from library acl_library
    where acl_library.id = ${libraryId} and acl_library."deletedAt" is null
    and (acl_library."ownerId" = ${auth.user.id}::uuid or exists (
      select 1 from library_user acl_grant inner join "user" acl_user on acl_user.id = acl_grant."userId"
      where acl_grant."libraryId" = acl_library.id and acl_grant."userId" = ${auth.user.id}::uuid
      and acl_user."deletedAt" is null and acl_user.status = 'active'
    ))
  ))`;
}

export const requestLibraryAccess = (alias = 'asset') => libraryAccessPolicy(libraryAccessContext.getStore(), alias);

export function grantedLibraryAccess(alias = 'asset') {
  const auth = libraryAccessContext.getStore();
  if (!auth || auth.sharedLink) return sql<SqlBool>`false`;
  return sql<SqlBool>`(${sql.ref(`${alias}.libraryId`)} is not null
    and ${sql.ref(`${alias}.deletedAt`)} is null
    and ${sql.ref(`${alias}.visibility`)} in ('timeline', 'archive')
    and ${libraryAccessPolicy(auth, alias)})`;
}

export function withGrantedLibraries(scope: Expression<SqlBool>, userIds?: string[]) {
  const auth = libraryAccessContext.getStore();
  if (userIds && auth && !userIds.includes(auth.user.id)) return scope;
  return sql<SqlBool>`(${scope} or ${grantedLibraryAccess()})`;
}

export function requestPersonAccess(alias = 'person') {
  if (!libraryAccessContext.getStore()) return sql<SqlBool>`true`;
  return sql<SqlBool>`exists (select 1 from asset_face acl_face inner join asset acl_photo on acl_photo.id = acl_face."assetId"
    where acl_face.id = ${sql.ref(`${alias}.faceAssetId`)} and acl_photo."deletedAt" is null and ${requestLibraryAccess('acl_photo')})`;
}

// Sync uses dynamic table names. Apply the same policy to its asset rows and relations.
export function requestTableAccess(table: string) {
  if (!libraryAccessContext.getStore()) return sql<SqlBool>`true`;
  if (table === 'asset') return assetReadPolicy(libraryAccessContext.getStore());
  if (table === 'person') return requestPersonAccess();
  const assetTables = new Set([
    'asset_exif',
    'asset_file',
    'asset_metadata',
    'asset_face',
    'asset_ocr',
    'asset_edit',
    'album_asset',
    'memory_asset',
  ]);
  const idColumn = table === 'stack' ? 'primaryAssetId' : 'assetId';
  if (!assetTables.has(table) && table !== 'stack') return sql<SqlBool>`true`;
  return sql<SqlBool>`exists (select 1 from asset acl_related where acl_related.id = ${sql.ref(`${table}.${idColumn}`)} and ${assetReadPolicy(libraryAccessContext.getStore(), 'acl_related')})`;
}

// Photo-level read rules are needed for automatically visible albums: one readable
// photo must never grant access to unrelated uploads in the same album.
export function assetReadPolicy(auth: AuthDto | undefined, alias = 'asset') {
  if (!auth || auth.sharedLink) return libraryAccessPolicy(auth, alias);
  const id = sql.ref(`${alias}.id`);
  const ownerId = sql.ref(`${alias}.ownerId`);
  return sql<SqlBool>`(${libraryAccessPolicy(auth, alias)} and (
    ${ownerId} = ${auth.user.id}::uuid
    or exists (select 1 from public.album_asset read_link
      inner join public.album_user read_member on read_member."albumId" = read_link."albumId"
      inner join public.album read_album on read_album.id = read_link."albumId"
      where read_link."assetId" = ${id} and read_member."userId" = ${auth.user.id}::uuid and read_album."deletedAt" is null)
    or exists (select 1 from partner read_partner inner join public."user" read_partner_owner on read_partner_owner.id = read_partner."sharedById" and read_partner_owner."deletedAt" is null where read_partner."sharedById" = ${ownerId}
      and read_partner."sharedWithId" = ${auth.user.id}::uuid and ${sql.ref(`${alias}.visibility`)} in ('timeline', 'hidden'))
    or (${sql.ref(`${alias}.libraryId`)} is not null and ${sql.ref(`${alias}.visibility`)} in ('timeline', 'archive'))
  ))`;
}

export const requestAlbumAssetAccess = (alias = 'asset') => assetReadPolicy(libraryAccessContext.getStore(), alias);

export function albumContentAccess(userId: string, alias = 'album') {
  const auth = { user: { id: userId } } as AuthDto;
  return sql<SqlBool>`exists (select 1 from public.album_asset auto_link
    inner join public.asset auto_photo on auto_photo.id = auto_link."assetId"
    where auto_link."albumId" = ${sql.ref(`${alias}.id`)} and auto_photo."deletedAt" is null
    and auto_photo.visibility in ('timeline', 'archive') and ${assetReadPolicy(auth, 'auto_photo')})`;
}
