import { world } from '@minecraft/server';
import { StoragePort } from '../core/ports.js';

export class WorldStoragePort implements StoragePort {
  private static readonly PREFIX = 'bedrock_econ:shard:';
  private static readonly INDEX_KEY = 'bedrock_econ:shard_index';
  public static readonly MAX_SHARD_BYTES = 30000;

  private getIndex(): string[] {
    const raw = world.getDynamicProperty(WorldStoragePort.INDEX_KEY) as string | undefined;
    if (!raw) return [];
    try {
      return JSON.parse(raw) as string[];
    } catch {
      return [];
    }
  }

  private saveIndex(keys: string[]): void {
    world.setDynamicProperty(WorldStoragePort.INDEX_KEY, JSON.stringify(keys));
  }

  loadShard(key: string): string | null {
    const val = world.getDynamicProperty(WorldStoragePort.PREFIX + key);
    return typeof val === 'string' ? val : null;
  }

  saveShard(key: string, data: string): void {
    if (data.length > WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard '${key}' exceeds 30000 byte limit (${data.length} bytes)`);
    }
    world.setDynamicProperty(WorldStoragePort.PREFIX + key, data);
    const index = this.getIndex();
    if (!index.includes(key)) {
      index.push(key);
      this.saveIndex(index);
    }
  }

  deleteShard(key: string): void {
    world.setDynamicProperty(WorldStoragePort.PREFIX + key, undefined);
    const index = this.getIndex().filter(k => k !== key);
    this.saveIndex(index);
  }

  listShardKeys(prefix?: string): string[] {
    const index = this.getIndex();
    if (!prefix) return [...index];
    return index.filter(k => k.startsWith(prefix));
  }
}
