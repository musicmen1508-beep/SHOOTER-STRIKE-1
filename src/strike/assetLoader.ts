import { Dust2Meta, LoadedStrikeAssets, NavMeta, SoldierMeta, WD } from './types';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

async function fetchBin(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch binary: ${url} (${res.status})`);
  return res.arrayBuffer();
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch JSON: ${url} (${res.status})`);
  return res.json() as Promise<T>;
}

export async function loadAllStrikeAssets(onProgress?: (pct: number, label: string) => void): Promise<LoadedStrikeAssets> {
  const base = '/assets/strike';
  const fbxNames = Array.from(new Set(WD.map((w) => w[2]).filter(Boolean)));

  onProgress?.(8, 'Загрузка карты Dust 2 и навигации...');
  const [dust2Buf, dust2Meta, navBuf, navMeta, metaR, metaSA] = await Promise.all([
    fetchBin(`${base}/map/map_dust2.bin`),
    fetchJson<Dust2Meta>(`${base}/map/map_dust2_meta.json`),
    fetchBin(`${base}/map/nav.bin`),
    fetchJson<NavMeta>(`${base}/map/nav_meta.json`),
    fetchJson<SoldierMeta>(`${base}/soldiers/metaR.json`),
    fetchJson<SoldierMeta>(`${base}/soldiers/metaSA.json`),
  ]);

  onProgress?.(35, 'Загрузка текстур локации...');
  const dtexKeys = Object.keys(dust2Meta.groups);
  const dtexEntries = await Promise.all(
    dtexKeys.map(async (mt) => {
      const key = `dtex${mt}`;
      const img = await loadImage(`${base}/dtex/${key}.jpg`);
      return [mt, img] as const;
    })
  );
  const dtexImages: Record<string, HTMLImageElement> = {};
  for (const [k, img] of dtexEntries) dtexImages[k] = img;

  onProgress?.(62, 'Загрузка 3D-моделей оружия...');
  let done = 0;
  const fbxEntries = await Promise.all(
    fbxNames.map(async (name) => {
      const buf = await fetchBin(`${base}/fbx/${name}.fbx`);
      done++;
      onProgress?.(62 + Math.round((done / fbxNames.length) * 35), `Загрузка оружия (${done}/${fbxNames.length})...`);
      return [name, buf] as const;
    })
  );
  const fbxBuffers: Record<string, ArrayBuffer> = {};
  for (const [name, buf] of fbxEntries) fbxBuffers[name] = buf;

  onProgress?.(100, 'Готово к бою');
  return { dust2Buf, dust2Meta, navBuf, navMeta, metaR, metaSA, dtexImages, fbxBuffers };
}
