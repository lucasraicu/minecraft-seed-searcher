import { world } from '@minecraft/server';
import { StoragePort } from '../core/ports.js';

export class WorldStoragePort implements StoragePort {
  private static readonly PREFIX = 'bedrock_econ:shard:';
  private static readonly INDEX_KEY = 'bedrock_econ:shard_index';
  private static readonly INDEX_MODE_KEY='bedrock_econ:storage_index_mode';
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
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
        } else bytes += 3;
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
      if (parsed.some(k => typeof k !== 'string' || !k || k.includes('\0')) || new Set(parsed).size !== parsed.length) {
        throw new Error('Invalid or duplicate shard index keys');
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

  /** Bedrock already persists and enumerates property names. A single JSON
   * duplicate of all COW keys hits30KB long before the ledger itself is full.
   * Legacy indexes are validated before adopting native enumeration, not erased. */
  private nativeIndexAvailable():boolean {
    const mode=world.getDynamicProperty(WorldStoragePort.INDEX_MODE_KEY);
    if(mode!==undefined&&mode!=='native-v1')throw new Error('Unsupported storage index mode');
    const available=typeof world.getDynamicPropertyIds==='function';
    if(mode==='native-v1'){
      if(!available)throw new Error('Native storage enumeration is required for this world');
      return true;
    }
    this.getIndex(); // Existing corruption cannot be bypassed during adoption.
    return available;
  }
  private publishNativeIndexMode():void {
    if(world.getDynamicProperty(WorldStoragePort.INDEX_MODE_KEY)==='native-v1')return;
    world.setDynamicProperty(WorldStoragePort.INDEX_MODE_KEY,'native-v1');
    if(world.getDynamicProperty(WorldStoragePort.INDEX_MODE_KEY)!=='native-v1')throw new Error('Storage index mode publication unverified');
  }
  private nativeKeys():string[] {
    const ids=world.getDynamicPropertyIds();
    if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!id||id.includes('\0'))||new Set(ids).size!==ids.length)throw new Error('Invalid native storage property enumeration');
    return ids.filter(id=>id.startsWith(WorldStoragePort.PREFIX)).map(id=>{
      const key=id.slice(WorldStoragePort.PREFIX.length);this.validateKey(key);return key;
    });
  }

  loadShard(key: string): string | null {
    this.validateKey(key);
    this.nativeIndexAvailable();
    const val = world.getDynamicProperty(WorldStoragePort.PREFIX + key);
    if (val === undefined) return null;
    if (typeof val !== 'string') throw new Error(`Corrupted non-string shard '${key}'`);
    return val;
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
    if(this.nativeIndexAvailable()){
      this.publishNativeIndexMode();world.setDynamicProperty(WorldStoragePort.PREFIX+key,data);return;
    }
    const index = this.getIndex();
    if (!index.includes(key)) {
      index.push(key);
      if (WorldStoragePort.getUtf8Bytes(JSON.stringify(index)) > WorldStoragePort.MAX_SHARD_BYTES) {
        throw new Error('Shard index capacity exhausted before write');
      }
    }
    world.setDynamicProperty(WorldStoragePort.PREFIX + key, data);
    if (!this.getIndex().includes(key)) {
      this.saveIndex(index);
    }
  }

  deleteShard(key: string): void {
    this.validateKey(key);
    if(this.nativeIndexAvailable()){
      this.publishNativeIndexMode();world.setDynamicProperty(WorldStoragePort.PREFIX+key,undefined);return;
    }
    const index = this.getIndex();
    world.setDynamicProperty(WorldStoragePort.PREFIX + key, undefined);
    if (index.includes(key)) {
      const updated = index.filter(k => k !== key);
      this.saveIndex(updated);
    }
  }

  listShardKeys(prefix?: string): string[] {
    const index = this.nativeIndexAvailable()?this.nativeKeys():this.getIndex();
    if (prefix === undefined || prefix === null || prefix === '') {
      return [...index];
    }
    if (typeof prefix !== 'string') {
      throw new Error('Storage key prefix must be a string');
    }
    return index.filter(k => k.startsWith(prefix));
  }
}
