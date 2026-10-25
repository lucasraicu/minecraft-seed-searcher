import { world } from '@minecraft/server';
import { StoragePort } from '../core/ports.js';

export class WorldStoragePort implements StoragePort {
  private static readonly PREFIX = 'bedrock_econ:shard:';
  private static readonly INDEX_KEY = 'bedrock_econ:shard_index';
  public static readonly MAX_SHARD_BYTES = 30000;

  private static getUtf8Bytes(str: string): number {
    let bytes = 0;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code <= 0x7f) {
        bytes += 1;
      } else if (code <= 0x7ff) {
        bytes += 2;
      } else if (code >= 0xd800 && code <= 0xdbff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }

  private validateKey(key: string): void {
    if (typeof key !== 'string' || key.length === 0) {
      throw new Error('Storage key must be a non-empty string');
    }
    if (key.includes('\0')) {
      throw new Error(`Storage key '${key}' contains invalid characters`);
    }
  }

  private getIndex(): string[] {
    const raw = world.getDynamicProperty(WorldStoragePort.INDEX_KEY);
    if (raw === undefined || raw === null) return [];
    if (typeof raw !== 'string') {
      throw new Error(`Corrupted index property for ${WorldStoragePort.INDEX_KEY}`);
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error('Index JSON root is not an array');
      }
      return parsed as string[];
    } catch (err) {
      throw new Error(`Corrupted shard index in world storage, failing closed: ${err}`);
    }
  }

  private saveIndex(keys: string[]): void {
    const serialized = JSON.stringify(keys);
    const bytes = WorldStoragePort.getUtf8Bytes(serialized);
    if (bytes > WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard index exceeds ${WorldStoragePort.MAX_SHARD_BYTES} byte limit (${bytes} bytes)`);
    }
    world.setDynamicProperty(WorldStoragePort.INDEX_KEY, serialized);
  }

  loadShard(key: string): string | null {
    this.validateKey(key);
    const val = world.getDynamicProperty(WorldStoragePort.PREFIX + key);
    return typeof val === 'string' ? val : null;
  }

  saveShard(key: string, data: string): void {
    this.validateKey(key);
    if (typeof data !== 'string') {
      throw new Error(`Data for shard '${key}' must be a string`);
    }
    const bytes = WorldStoragePort.getUtf8Bytes(data);
    if (bytes > WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard '${key}' exceeds ${WorldStoragePort.MAX_SHARD_BYTES} UTF-8 byte limit (${bytes} bytes)`);
    }
    world.setDynamicProperty(WorldStoragePort.PREFIX + key, data);
    const index = this.getIndex();
    if (!index.includes(key)) {
      index.push(key);
      this.saveIndex(index);
    }
  }

  deleteShard(key: string): void {
    this.validateKey(key);
    world.setDynamicProperty(WorldStoragePort.PREFIX + key, undefined);
    const index = this.getIndex();
    if (index.includes(key)) {
      const updated = index.filter(k => k !== key);
      this.saveIndex(updated);
    }
  }

  listShardKeys(prefix?: string): string[] {
    const index = this.getIndex();
    if (prefix === undefined || prefix === null || prefix === '') {
      return [...index];
    }
    if (typeof prefix !== 'string') {
      throw new Error('Storage key prefix must be a string');
    }
    return index.filter(k => k.startsWith(prefix));
  }
}
