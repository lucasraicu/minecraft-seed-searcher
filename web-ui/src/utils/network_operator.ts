import { requestJson } from './network';

/** Resolve the serving catalog's policy workspace without changing personal defaults. */
export async function resolvePublicCatalogRoot<T extends {catalogEnabled?: boolean; catalogRoot?: string}>(
  payload: T, options: {signal?: AbortSignal; fetchFn?: typeof fetch} = {},
): Promise<T> {
  if (!payload.catalogEnabled || payload.catalogRoot?.trim()) return payload;
  const {data} = await requestJson<{ok: boolean; configured: boolean; catalog_root?: string}>(
    '/api/catalog/automation-status', {method: 'GET', timeoutMs: 8000, ...options},
  );
  if (!data?.ok || !data.configured || typeof data.catalog_root !== 'string' ||
      !data.catalog_root.startsWith('/') || data.catalog_root.length > 4096 || data.catalog_root.includes('\0'))
    throw new Error('Choose a configured public catalog folder before enabling public harvesting.');
  return {...payload, catalogRoot: data.catalog_root};
}
