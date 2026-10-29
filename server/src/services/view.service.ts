import { Injectable } from '@nestjs/common';
import type { LibraryFilterDto } from 'src/dtos/library-filter.dto.js';
import { AssetResponseDto, mapAsset } from 'src/dtos/asset-response.dto.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { BaseService } from 'src/services/base.service.js';

@Injectable()
export class ViewService extends BaseService {
  getUniqueOriginalPaths(auth: AuthDto, filter?: LibraryFilterDto): Promise<string[]> {
    return this.viewRepository.getUniqueOriginalPaths(auth.user.id, filter);
  }

  async getAssetsByOriginalPath(auth: AuthDto, path: string, filter?: LibraryFilterDto): Promise<AssetResponseDto[]> {
    const assets = await this.viewRepository.getAssetsByOriginalPath(auth.user.id, path, filter);
    return assets.map((asset) => mapAsset(asset, { auth }));
  }
}
