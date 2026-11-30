import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function readGpx(path: string): Promise<{ segments: [number, number][][]; lastPointTime: string | null }> {
  const python = process.platform === 'win32' ? 'python' : 'python3';
  const { stdout } = await run(python, [fileURLToPath(new URL('./gpx.py', import.meta.url)), path], {
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

export function trackPreview(lines: [number, number][][]): Buffer {
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
  for (const line of lines) {
    for (const [lon, lat] of line) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  }
  const aspect = Math.max(0.01, Math.cos(((north + south) * Math.PI) / 360));
  const scale = 200 / Math.max((east - west) * aspect, north - south, 0.000001);
  const paths = lines.map((line) => {
    const points = line.map(([lon, lat]) => [
      (128 + (lon - (west + east) / 2) * aspect * scale).toFixed(1),
      (128 - (lat - (south + north) / 2) * scale).toFixed(1),
    ].join(',')).join(' ');
    return `<polyline points="${points}"/>`;
  }).join('');
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#16293b"/><g fill="none" stroke="#74dcc9" stroke-width="3" stroke-linejoin="round">${paths}</g></svg>`);
}
