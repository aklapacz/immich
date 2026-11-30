import type { LoginResponseDto } from '@immich/sdk';
import type { Socket } from 'socket.io-client';
import { createUserDto } from 'src/fixtures.js';
import { app, utils } from 'src/utils.js';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('GPX albums and maps', () => {
  let owner: LoginResponseDto;
  let stranger: LoginResponseDto;
  let socket: Socket;

  beforeAll(async () => {
    await utils.resetDatabase();
    owner = await utils.adminSetup({ onboarding: false });
    stranger = await utils.userSetup(owner.accessToken, createUserDto.user1);
    socket = await utils.connectWebsocket(owner.accessToken);
  });

  afterAll(() => utils.disconnectWebsocket(socket));

  it('keeps both tracks and all segments alongside a photo and respects album membership', async () => {
    const ids: string[] = [];
    for (const longitude of [12, 14]) {
      const segment = `<trkseg><trkpt lat="47" lon="${longitude}"/><trkpt lat="48" lon="15"/></trkseg>`;
      const assetData = { bytes: Buffer.from(`<gpx><trk>${segment}${segment}</trk></gpx>`), filename: 'tour.GPX' };
      const { id } = await utils.createAsset(owner.accessToken, { assetData });
      await utils.waitForWebsocketEvent({ event: 'assetUpload', id, timeout: 30_000 });
      expect((await utils.createAsset(owner.accessToken, { assetData })).id).toBe(id);
      ids.push(id);
    }
    const photo = await utils.createAsset(owner.accessToken);
    const album = await utils.createAlbum(owner.accessToken, { albumName: 'Tour', assetIds: [...ids, photo.id] });
    const albumPath = `/albums/${album.id}/map-markers`;
    const get = (path: string, token: string) => request(app).get(path).set('Authorization', `Bearer ${token}`);
    const { body } = await get(albumPath, owner.accessToken).expect(200);
    expect(body).toHaveLength(2);
    for (const [index, id] of ids.entries()) {
      const segment = [[12 + 2 * index, 47], [15, 48]];
      expect(body).toContainEqual(expect.objectContaining({ id, trackSegments: [segment, segment] }));
    }
    expect((await get('/map/markers', stranger.accessToken).expect(200)).body).toHaveLength(0);
    expect((await get(albumPath, stranger.accessToken)).status).not.toBe(200);
    await request(app).delete(`/albums/${album.id}/assets`).set('Authorization', `Bearer ${owner.accessToken}`).send({ ids: [ids[0]] }).expect(200);
    expect((await get(albumPath, owner.accessToken).expect(200)).body).toHaveLength(1);
    expect((await get('/map/markers', owner.accessToken).expect(200)).body).toHaveLength(2);
  });
});
