import type { Player } from '@minecraft/server';
import type { EconomyPlatform } from './types.js';

export type TellerCollectionKind = 'earnings' | 'recovery' | 'request' | 'auction' | 'cache' | 'trophy';

export type TellerCollectionContext = {
  player: Player;
  platform: EconomyPlatform;
  account: string;
  valid: () => boolean;
};

export type TellerCollectionStatus = 'collected' | 'partial' | 'waiting' | 'unavailable' | 'stale' | 'held' | 'access-lost';

export type TellerCollectionResult = {
  status: TellerCollectionStatus;
  delivered: number;
};

export type TellerCollectionTarget = {
  kind: TellerCollectionKind;
  key: string;
  label: string;
  quantity: number;
  icon?: string;
  collect: () => Promise<TellerCollectionResult>;
};
