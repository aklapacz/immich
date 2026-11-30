import { Injectable } from '@nestjs/common';
import handlebar from 'handlebars';
import { DateTime } from 'luxon';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { access, lstat, mkdir, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import picomatch from 'picomatch';
import type { AuthDto } from 'src/dtos/auth.dto.js';
import type { MigrateLibraryAssetsDto } from 'src/dtos/library.dto.js';
import { migrationFolder } from 'src/utils/migration-folder.js';
import { stageGeneratedSidecar, stageMigrationFile } from 'src/utils/migration-file.js';
import sanitize from 'sanitize-filename';
import type { ArgOf } from 'src/repositories/event.repository.js';
import type { JobOf, StorageAsset } from 'src/types.js';
import { StorageCore } from 'src/cores/storage.core.js';
import { OnEvent, OnJob } from 'src/decorators.js';
import { ConfigTemplateStorageOptionDto } from 'src/dtos/config.dto.js';
import {
  AssetFileType,
  AssetPathType,
  AssetType,
  DatabaseLock,
  ChecksumAlgorithm,
  Permission,
  JobName,
  JobStatus,
  QueueName,
  StorageFolder,
} from 'src/enum.js';
import { BaseService } from 'src/services/base.service.js';
import { getAssetFile } from 'src/utils/asset.util.js';
import { getFilenameExtension, getLivePhotoMotionFilename } from 'src/utils/file.js';

const storageTokens = {
  secondOptions: ['s', 'ss', 'SSS'],
  minuteOptions: ['m', 'mm'],
  dayOptions: ['d', 'dd'],
  weekOptions: ['W', 'WW'],
  hourOptions: ['h', 'hh', 'H', 'HH'],
  yearOptions: ['y', 'yy'],
  monthOptions: ['M', 'MM', 'MMM', 'MMMM'],
};

const storagePresets = [
  '{{y}}/{{y}}-{{MM}}-{{dd}}/{{filename}}',
  '{{y}}/{{MM}}-{{dd}}/{{filename}}',
  '{{y}}/{{MMMM}}-{{dd}}/{{filename}}',
  '{{y}}/{{MM}}/{{filename}}',
  '{{y}}/{{#if album}}{{album}}{{else}}Other/{{MM}}{{/if}}/{{filename}}',
  '{{#if album}}{{album-startDate-y}}/{{album}}{{else}}{{y}}/Other/{{MM}}{{/if}}/{{filename}}',
  '{{y}}/{{MMM}}/{{filename}}',
  '{{y}}/{{MMMM}}/{{filename}}',
  '{{y}}/{{MM}}/{{dd}}/{{filename}}',
  '{{y}}/{{MMMM}}/{{dd}}/{{filename}}',
  '{{y}}/{{y}}-{{MM}}/{{y}}-{{MM}}-{{dd}}/{{filename}}',
  '{{y}}-{{MM}}-{{dd}}/{{filename}}',
  '{{y}}-{{MMM}}-{{dd}}/{{filename}}',
  '{{y}}-{{MMMM}}-{{dd}}/{{filename}}',
  '{{y}}/{{y}}-{{MM}}/{{filename}}',
  '{{y}}/{{y}}-{{WW}}/{{filename}}',
  '{{y}}/{{y}}-{{MM}}-{{dd}}/{{assetId}}',
  '{{y}}/{{y}}-{{MM}}/{{assetId}}',
  '{{y}}/{{y}}-{{WW}}/{{assetId}}',
  '{{album}}/{{filename}}',
  '{{make}}/{{model}}/{{lensModel}}/{{filename}}',
];

export interface MoveAssetMetadata {
  storageLabel: string | null;
  filename: string;
}

interface RenderMetadata {
  asset: StorageAsset;
  filename: string;
  extension: string;
  albumName: string | null;
  albumStartDate: Date | null;
  albumEndDate: Date | null;
  make: string | null;
  model: string | null;
  lensModel: string | null;
}

@Injectable()
export class StorageTemplateService extends BaseService {
  private _template: {
    compiled: HandlebarsTemplateDelegate<any>;
    raw: string;
    needsAlbum: boolean;
    needsAlbumMetadata: boolean;
  } | null = null;

  private get template() {
    if (!this._template) {
      throw new Error('Template not initialized');
    }
    return this._template;
  }

  @OnEvent({ name: 'ConfigInit' })
  onConfigInit({ newConfig }: ArgOf<'ConfigInit'>) {
    const template = newConfig.storageTemplate.template;
    if (this._template && template === this.template.raw) {
      return;
    }

    this.logger.debug(`Compiling new storage template: ${template}`);
    this._template = this.compile(template);
  }

  @OnEvent({ name: 'ConfigUpdate', server: true })
  onConfigUpdate({ newConfig }: ArgOf<'ConfigUpdate'>) {
    this.onConfigInit({ newConfig });
  }

  @OnEvent({ name: 'ConfigValidate' })
  onConfigValidate({ newConfig }: ArgOf<'ConfigValidate'>) {
    try {
      const { compiled } = this.compile(newConfig.storageTemplate.template);
      this.render(compiled, {
        asset: {
          fileCreatedAt: new Date(),
          originalPath: '/upload/test/IMG_123.jpg',
          type: AssetType.Image,
          id: 'd587e44b-f8c0-4832-9ba3-43268bbf5d4e',
        } as StorageAsset,
        filename: 'IMG_123',
        extension: 'jpg',
        albumName: 'album',
        albumStartDate: new Date(),
        albumEndDate: new Date(),
        make: 'FUJIFILM',
        model: 'X-T50',
        lensModel: 'XF27mm F2.8 R WR',
      });
    } catch (error) {
      this.logger.warn(`Storage template validation failed: ${JSON.stringify(error)}`);
      throw new Error('Invalid storage template', { cause: error });
    }
  }

  getStorageTemplateOptions(): ConfigTemplateStorageOptionDto {
    return { ...storageTokens, presetOptions: storagePresets };
  }

  @OnEvent({ name: 'AssetMetadataExtracted' })
  async onAssetMetadataExtracted({ source, assetId }: ArgOf<'AssetMetadataExtracted'>) {
    await this.jobRepository.queue({ name: JobName.StorageTemplateMigrationSingle, data: { source, id: assetId } });
  }

  @OnJob({ name: JobName.StorageTemplateMigrationSingle, queue: QueueName.StorageTemplateMigration })
  async handleMigrationSingle({ id }: JobOf<JobName.StorageTemplateMigrationSingle>): Promise<JobStatus> {
    const config = await this.getConfig({ withCache: true });
    const isStorageTemplateEnabled = config.storageTemplate.enabled;
    if (!isStorageTemplateEnabled) {
      return JobStatus.Skipped;
    }

    const asset = await this.assetJobRepository.getForStorageTemplateJob(id);
    if (!asset) {
      return JobStatus.Failed;
    }

    const user = await this.userRepository.get(asset.ownerId, {});
    const storageLabel = user?.storageLabel || null;
    const filename = asset.originalFileName || asset.id;
    await this.moveAsset(asset, { storageLabel, filename });

    // move motion part of live photo
    if (asset.livePhotoVideoId) {
      const livePhotoVideo = await this.assetJobRepository.getForStorageTemplateJob(asset.livePhotoVideoId, {
        includeHidden: true,
      });
      if (!livePhotoVideo) {
        return JobStatus.Failed;
      }
      const motionFilename = getLivePhotoMotionFilename(filename, livePhotoVideo.originalPath);
      await this.moveAsset(livePhotoVideo, { storageLabel, filename: motionFilename }, asset);
    }
    return JobStatus.Success;
  }

  @OnJob({ name: JobName.StorageTemplateMigration, queue: QueueName.StorageTemplateMigration })
  async handleMigration(): Promise<JobStatus> {
    this.logger.log('Starting storage template migration');
    const { storageTemplate } = await this.getConfig({ withCache: true });
    const { enabled } = storageTemplate;
    if (!enabled) {
      this.logger.log('Storage template migration disabled, skipping');
      return JobStatus.Skipped;
    }

    await this.moveRepository.cleanMoveHistory();

    const assets = this.assetJobRepository.streamForStorageTemplateJob();
    const users = await this.userRepository.getList();

    for await (const asset of assets) {
      const user = users.find((user) => user.id === asset.ownerId);
      const storageLabel = user?.storageLabel || null;
      const filename = asset.originalFileName || asset.id;
      await this.moveAsset(asset, { storageLabel, filename });

      if (!asset.livePhotoVideoId) {
        continue;
      }

      // move motion part of live photo
      const livePhotoVideo = await this.assetJobRepository.getForStorageTemplateJob(asset.livePhotoVideoId, {
        includeHidden: true,
      });
      if (!livePhotoVideo) {
        continue;
      }

      const motionFilename = getLivePhotoMotionFilename(filename, livePhotoVideo.originalPath);
      await this.moveAsset(livePhotoVideo, { storageLabel, filename: motionFilename }, asset);
    }

    this.logger.debug('Cleaning up empty directories...');
    const libraryFolder = StorageCore.getBaseFolder(StorageFolder.Library);
    await this.storageRepository.removeEmptyDirs(libraryFolder);

    this.logger.log('Finished storage template migration');

    return JobStatus.Success;
  }

  @OnEvent({ name: 'AssetDelete' })
  async handleMoveHistoryCleanup({ assetId }: ArgOf<'AssetDelete'>) {
    this.logger.debug(`Cleaning up move history for asset ${assetId}`);
    await this.moveRepository.cleanMoveHistorySingle(assetId);
  }

  async moveAsset(asset: StorageAsset, metadata: MoveAssetMetadata, stillPhoto?: StorageAsset) {
    if (asset.isExternal || StorageCore.isAndroidMotionPath(asset.originalPath)) {
      // External assets are not affected by storage template
      // TODO: shouldn't this only apply to external assets?
      return;
    }

    return this.databaseRepository.withLock(DatabaseLock.StorageTemplateMigration, async () => {
      const { id, originalPath, checksum, fileSizeInByte } = asset;
      const oldPath = originalPath;
      const newPath = await this.getTemplatePath(asset, metadata, stillPhoto);

      if (!fileSizeInByte) {
        this.logger.error(`Asset ${id} missing exif info, skipping storage template migration`);
        return;
      }

      try {
        await this.storageCore.moveFile({
          entityId: id,
          pathType: AssetPathType.Original,
          oldPath,
          newPath,
          assetInfo: { sizeInBytes: fileSizeInByte, checksum },
        });

        const sidecarPath = getAssetFile(asset.files, AssetFileType.Sidecar, { isEdited: false })?.path;
        if (sidecarPath) {
          await this.storageCore.moveFile({
            entityId: id,
            pathType: AssetFileType.Sidecar,
            oldPath: sidecarPath,
            newPath: `${newPath}.xmp`,
          });
        }
      } catch (error: any) {
        this.logger.error(`Problem applying storage template`, error?.stack, { id, oldPath, newPath });
      }
    });
  }

  async migrateLibraryAssets(auth: AuthDto, dto: MigrateLibraryAssetsDto) {
    const ownerId = auth.user.id;
    const user = await this.userRepository.get(ownerId, {});
    const storageLabel = user?.storageLabel ?? null;
    const done = new Set<string>();
    const results: { ids: string[]; moved: boolean; skipped?: boolean; message?: string }[] = [];
    for (const id of new Set(dto.assetIds)) {
      if (done.has(id)) {
        continue;
      }
      let ids = [id];
      let pendingIds = ids;
      let skippedIds: string[] = [];
      const staged: Awaited<ReturnType<typeof stageMigrationFile>>[] = [];
      let committed = false;
      let awaitingCommit = false;
      try {
        await this.libraryRepository.migrationTransaction(async (tx) => {
          const target = dto.libraryId
            ? await tx
                .selectFrom('library')
                .selectAll()
                .where('id', '=', dto.libraryId)
                .where('ownerId', '=', ownerId)
                .where('deletedAt', 'is', null)
                .forShare()
                .executeTakeFirstOrThrow()
            : null;
          if (
            target ? !dto.importPath || !target.importPaths.includes(dto.importPath) : dto.importPath || dto.customName
          ) {
            throw new Error('Invalid migration destination');
          }
          const seed = await tx
            .selectFrom('asset')
            .selectAll()
            .where('id', '=', id)
            .where('ownerId', '=', ownerId)
            .where('deletedAt', 'is', null)
            .executeTakeFirstOrThrow();
          const members = await tx
            .selectFrom('asset')
            .selectAll()
            .where(seed.stackId ? 'stackId' : 'id', '=', seed.stackId ?? id)
            .orderBy('id')
            .forUpdate()
            .execute();
          if (!members.some((member) => member.id === id)) {
            throw new Error('Stack membership changed');
          }
          const motionParents = new Map(members.filter((a) => a.livePhotoVideoId).map((a) => [a.livePhotoVideoId!, a]));
          const motionIds = [...motionParents.keys()].filter((key) => !members.some((a) => a.id === key));
          const motion = motionIds.length
            ? await tx.selectFrom('asset').selectAll().where('id', 'in', motionIds).orderBy('id').forUpdate().execute()
            : [];
          if (motion.length !== motionIds.length) {
            throw new Error('Missing Live Photo companion');
          }
          const assets = [...members, ...motion];
          if (assets.some((a) => a.ownerId !== ownerId || a.deletedAt || a.isOffline)) {
            throw new Error('Group contains an unavailable asset');
          }
          ids = assets.map((a) => a.id);
          pendingIds = ids;
          await this.requireAccess({ auth, permission: Permission.AssetDelete, ids });
          const pending = assets.filter((asset) => asset.libraryId !== dto.libraryId);
          pendingIds = pending.map((asset) => asset.id);
          skippedIds = assets.filter((asset) => asset.libraryId === dto.libraryId).map((asset) => asset.id);
          for (const asset of pending) {
            const parent = motionParents.get(asset.id) ?? asset;
            const filename = asset.originalFileName;
            if (!filename || /[/\\\\]/u.test(filename) || ['.', '..'].includes(filename)) {
              throw new Error('Invalid original filename');
            }
            let root: string;
            let destination: string;
            if (target && dto.importPath) {
              root = dto.importPath;
              const metadata = await tx
                .selectFrom('asset_exif')
                .select(['dateTimeOriginal', 'timeZone'])
                .where('assetId', '=', parent.id)
                .executeTakeFirst();
              // Match DetailPanelDate, including metadata extracted from XMP sidecars.
              const date =
                metadata?.timeZone && metadata.dateTimeOriginal
                  ? DateTime.fromJSDate(metadata.dateTimeOriginal, { zone: metadata.timeZone })
                  : DateTime.fromJSDate(parent.localDateTime, { zone: 'UTC' });
              destination = path.join(migrationFolder(root, date.year, date.month, dto.customName), path.basename(asset.originalPath));
              if (
                target.exclusionPatterns.some((pattern) => picomatch.isMatch(destination, pattern, { nocase: true }))
              ) {
                throw new Error('Destination is excluded by the library');
              }
            } else {
              const record = await this.assetJobRepository.getForStorageTemplateJob(asset.id, { includeHidden: true });
              if (!record) {
                throw new Error('Asset metadata is unavailable');
              }
              const still =
                parent.id === asset.id ? undefined : await this.assetJobRepository.getForStorageTemplateJob(parent.id);
              destination = await this.getInternalMigrationPath(record, { storageLabel, filename }, still);
              const config = await this.getConfig({ withCache: true });
              root = config.storageTemplate.enabled
                ? StorageCore.getLibraryFolder({ id: ownerId, storageLabel })
                : StorageCore.getFolderLocation(StorageFolder.Upload, ownerId);
            }
            const relative = path.relative(root, path.dirname(destination));
            if (
              relative.split(path.sep).includes('..') ||
              path.isAbsolute(relative) ||
              destination === asset.originalPath
            ) {
              throw new Error('Invalid destination path');
            }
            if (!target) {
              await mkdir(root, { recursive: true });
            }
            let directory = root;
            for (const segment of relative.split(path.sep).filter(Boolean)) {
              directory = path.join(directory, segment);
              await mkdir(directory).catch((error) => {
                if (error.code !== 'EEXIST') throw error;
              });
              if (!(await lstat(directory)).isDirectory()) throw new Error('Invalid destination directory');
            }
            const files = await tx
              .selectFrom('asset_file')
              .selectAll()
              .where('assetId', '=', asset.id)
              .where('type', '=', AssetFileType.Sidecar)
              .forUpdate()
              .execute();
            const sidecarCandidates = new Set([
              asset.originalPath + '.xmp',
              path.join(
                path.dirname(asset.originalPath),
                path.basename(asset.originalPath, path.extname(asset.originalPath)) + '.xmp',
              ),
            ]);
            for (const candidate of sidecarCandidates) {
              if (
                !files.some((f) => f.path === candidate) &&
                (await this.storageRepository.checkFileExists(candidate))
              ) {
                if (files.some((file) => !file.isEdited)) throw new Error('Multiple XMP sidecars match this asset');
                const discovered = await tx.insertInto('asset_file')
                  .values({ assetId: asset.id, type: AssetFileType.Sidecar, path: candidate, isEdited: false })
                  .returningAll().executeTakeFirstOrThrow();
                files.push(discovered);
              }
            }
            const moves = [
              { source: asset.originalPath, target: destination },
              ...files.map((file) => {
                const original = path.basename(asset.originalPath);
                const sidecar = path.basename(file.path);
                const suffix = sidecar.startsWith(original + '.') ? sidecar.slice(original.length) : '.xmp';
                return {
                  source: file.path,
                  target:
                    target && !sidecar.startsWith(original + '.')
                      ? path.join(directory, sidecar)
                      : destination + suffix,
                };
              }),
            ];
            let mediaBirth: bigint | undefined;
            for (const [index, move] of moves.entries()) {
              const otherOriginal = await tx
                .selectFrom('asset')
                .select('id')
                .where('originalPath', '=', move.source)
                .where('id', '!=', asset.id)
                .executeTakeFirst();
              const otherFile = await tx
                .selectFrom('asset_file')
                .select('id')
                .where('path', '=', move.source)
                .where('assetId', '!=', asset.id)
                .executeTakeFirst();
              if (otherOriginal || otherFile) throw new Error('Another asset uses the source file');
              await access(path.dirname(move.source), constants.W_OK | constants.X_OK);
              const sidecarBirth = index > 0 && !files[index - 1].isEdited ? mediaBirth : undefined;
              const stagedFile = await stageMigrationFile(move.source, move.target, sidecarBirth);
              staged.push(stagedFile);
              if (index === 0) mediaBirth = stagedFile.fallbackBirth;
            }
            if (mediaBirth !== undefined && !files.some((file) => !file.isEdited)) {
              const sidecarPath = destination + '.xmp';
              staged.push(await stageGeneratedSidecar(sidecarPath, mediaBirth));
              await tx.insertInto('asset_file')
                .values({ assetId: asset.id, type: AssetFileType.Sidecar, path: sidecarPath, isEdited: false })
                .execute();
            }
            for (const [index, file] of files.entries()) {
              await tx
                .updateTable('asset_file')
                .set({ path: moves[index + 1].target })
                .where('id', '=', file.id)
                .execute();
            }
            let checksum = asset.checksum;
            const checksumAlgorithm = target ? ChecksumAlgorithm.sha1Path : ChecksumAlgorithm.sha1File;
            if (target) {
              checksum = this.cryptoRepository.hashSha1('path:' + destination);
            } else if (asset.checksumAlgorithm !== ChecksumAlgorithm.sha1File) {
              const handle = await open(destination, constants.O_RDONLY | constants.O_NOATIME);
              try {
                const hash = createHash('sha1');
                for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
                checksum = hash.digest();
              } finally {
                await handle.close();
              }
            }
            await tx
              .updateTable('asset')
              .set({
                checksum,
                checksumAlgorithm,
                libraryId: dto.libraryId,
                originalPath: destination,
                isExternal: !!target,
              })
              .where('id', '=', asset.id)
              .execute();
          }
          for (const move of staged) await move.verify();
          awaitingCommit = true;
        });
        committed = true;
        for (const move of staged) {
          await move.finish();
        }
        if (pendingIds.length) results.push({ ids: pendingIds, moved: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const cleanupErrors: string[] = [];
        if (!committed && !awaitingCommit) {
          for (const move of staged.reverse()) {
            try {
              await move.rollback();
            } catch (cleanupError) {
              cleanupErrors.push(String(cleanupError));
            }
          }
        }
        if (awaitingCommit && !committed)
          cleanupErrors.push('Commit outcome requires verification. Both file locations were retained.');
        if (committed) cleanupErrors.push('Destination recorded. Source cleanup is incomplete.');
        results.push({ ids: pendingIds, moved: committed, message: [message, ...cleanupErrors].join('; ') });
      }
      if (skippedIds.length) results.push({ ids: skippedIds, moved: false, skipped: true });
      for (const member of ids) done.add(member);
    }
    return results;
  }

  async getInternalMigrationPath(asset: StorageAsset, metadata: MoveAssetMetadata, stillPhoto?: StorageAsset) {
    const { storageTemplate } = await this.getConfig({ withCache: true });
    if (storageTemplate.enabled) {
      return this.getTemplatePath(asset, metadata, stillPhoto);
    }

    const filename = asset.id + getFilenameExtension(asset.originalPath);
    return StorageCore.getNestedPath(StorageFolder.Upload, asset.ownerId, filename);
  }
  private async getTemplatePath(
    asset: StorageAsset,
    metadata: MoveAssetMetadata,
    stillPhoto?: StorageAsset,
  ): Promise<string> {
    const { storageLabel, filename } = metadata;

    try {
      const filenameWithoutExtension = path.basename(filename, getFilenameExtension(filename));

      const source = asset.originalPath;
      let extension = getFilenameExtension(source).split('.').pop() as string;
      const sanitized = sanitize(path.basename(filenameWithoutExtension, `.${extension}`));
      extension = extension?.toLowerCase();
      const rootPath = StorageCore.getLibraryFolder({ id: asset.ownerId, storageLabel });

      switch (extension) {
        case 'jpeg':
        case 'jpe': {
          extension = 'jpg';
          break;
        }
        case 'tif': {
          extension = 'tiff';
          break;
        }
        case '3gpp': {
          extension = '3gp';
          break;
        }
        case 'mpeg':
        case 'mpe': {
          extension = 'mpg';
          break;
        }
        case 'm2ts':
        case 'm2t': {
          extension = 'mts';
          break;
        }
      }

      let albumName = null;
      let albumStartDate = null;
      let albumEndDate = null;
      const assetForMetadata = stillPhoto || asset;

      if (this.template.needsAlbum) {
        // For motion videos, use the still photo's album information since motion videos
        // don't have album metadata attached directly
        const albums = await this.albumRepository.getByAssetId(assetForMetadata.ownerId, assetForMetadata.id);
        const album = albums?.[0];
        if (album) {
          albumName = album.albumName || null;

          if (this.template.needsAlbumMetadata) {
            const [metadata] = await this.albumRepository.getMetadataForIds([album.id]);
            albumStartDate = metadata?.startDate || null;
            albumEndDate = metadata?.endDate || null;
          }
        }
      }

      // For motion videos that are part of live photos, use the still photo's date
      // to ensure both parts end up in the same folder
      const storagePath = this.render(this.template.compiled, {
        asset: assetForMetadata,
        filename: sanitized,
        extension,
        albumName,
        albumStartDate,
        albumEndDate,
        make: assetForMetadata.make,
        model: assetForMetadata.model,
        lensModel: assetForMetadata.lensModel,
      });
      const fullPath = path.normalize(path.join(rootPath, storagePath));
      let destination = `${fullPath}.${extension}`;

      if (!fullPath.startsWith(rootPath)) {
        this.logger.warn(`Skipped attempt to access an invalid path: ${fullPath}. Path should start with ${rootPath}`);
        return source;
      }

      if (source === destination) {
        return source;
      }

      /**
       * In case of migrating duplicate filename to a new path, we need to check if it is already migrated
       * Due to the mechanism of appending +1, +2, +3, etc to the filename
       *
       * Example:
       * Source = upload/abc/def/FullSizeRender+7.heic
       * Expected Destination = upload/abc/def/FullSizeRender.heic
       *
       * The file is already at the correct location, but since there are other FullSizeRender.heic files in the
       * destination, it was renamed to FullSizeRender+7.heic.
       *
       * The lines below will be used to check if the differences between the source and destination is only the
       * +7 suffix, and if so, it will be considered as already migrated.
       */
      if (source.startsWith(fullPath) && source.endsWith(`.${extension}`)) {
        const diff = source.replace(fullPath, '').replace(`.${extension}`, '');
        const hasDuplicationAnnotation = /^\+\d+$/.test(diff);
        if (hasDuplicationAnnotation) {
          return source;
        }
      }

      let duplicateCount = 0;

      while (true) {
        const isExists = await this.storageRepository.checkFileExists(destination);
        if (!isExists) {
          break;
        }

        duplicateCount++;
        destination = `${fullPath}+${duplicateCount}.${extension}`;
      }

      return destination;
    } catch (error: any) {
      this.logger.error(`Unable to get template path for ${filename}: ${error}`);
      return asset.originalPath;
    }
  }

  private compile(template: string) {
    return {
      raw: template,
      compiled: handlebar.compile(template, { knownHelpers: undefined, strict: true }),
      needsAlbum: template.includes('album'),
      needsAlbumMetadata: template.includes('album-startDate') || template.includes('album-endDate'),
    };
  }

  private render(template: HandlebarsTemplateDelegate<any>, options: RenderMetadata) {
    const { filename, extension, asset, albumName, albumStartDate, albumEndDate, make, model, lensModel } = options;
    const substitutions: Record<string, string> = {
      filename,
      ext: extension,
      filetype: asset.type === AssetType.Track ? 'GPX' : asset.type === AssetType.Image ? 'IMG' : 'VID',
      filetypefull: asset.type === AssetType.Track ? 'TRACK' : asset.type === AssetType.Image ? 'IMAGE' : 'VIDEO',
      assetId: asset.id,
      assetIdShort: asset.id.slice(-12),
      //just throw into the root if it doesn't belong to an album
      album: (albumName && sanitize(albumName.replaceAll(/\.+/g, ''))) || '',
      make: make ?? '',
      model: model ?? '',
      lensModel: lensModel ?? '',
    };

    const dt = DateTime.fromJSDate(asset.fileCreatedAt);

    for (const token of Object.values(storageTokens).flat()) {
      substitutions[token] = dt.toFormat(token);
      if (!albumName) {
        continue;
      }

      // Album date tokens are rendered in the server time zone to match storage template datetime behavior.
      substitutions['album-startDate-' + token] = albumStartDate
        ? DateTime.fromJSDate(albumStartDate).toFormat(token)
        : '';
      substitutions['album-endDate-' + token] = albumEndDate ? DateTime.fromJSDate(albumEndDate).toFormat(token) : '';
    }

    return template(substitutions).replaceAll(/\/{2,}/gm, '/');
  }
}
