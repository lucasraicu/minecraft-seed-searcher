// Canonical pilot contract vocabulary; no unsupported Nether/spawn filters.
import type { CatalogPreset, CatalogProfile, BorderSide, NearRadius, AnchorMode, Dimension, RareProductDefinition } from './types';
export const FAVORITES_STORAGE_KEY='seed-search.catalog.favorites.v1';
export const MAX_FILTER_ROWS=12, MAX_COMPARE_SEEDS=4, DEFAULT_PAGE_SIZE=20;
export const MAX_FILTER_ROW_ALTERNATIVES = 16;
export const BORDER_SIDES:BorderSide[]=[2048,4096,8192];
export const NEAR_RADII:NearRadius[]=[256,512,1024];
export const OVERWORLD_NEAR_RADII:NearRadius[]=[256,512,1024];
export const NETHER_NEAR_RADII:NearRadius[]=[64,128,256];
export const ALL_NEAR_RADII:NearRadius[]=[64,128,256,512,1024];
export const NETHER_FIXED_SIDE = 1024;
export const DEFAULT_OVERWORLD_NEAR_RADIUS:NearRadius = 512;
export const DEFAULT_NETHER_NEAR_RADIUS:NearRadius = 128;
export const ANCHOR_MODES:AnchorMode[]=['recommended','origin'];

export interface FeatureOption {
  id: string;
  label: string;
  kind: 'structure' | 'biome';
  category: string;
  dimension?: Dimension;
  available?: boolean;
  unavailable_reason?: string | null;
  canonical_members?: string[];
  eligible_y?: number[];
}

export const KNOWN_STRUCTURES:FeatureOption[]=[
  {"id": "structure.village", "label": "Village", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.trial_chamber", "label": "Trial chamber", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.ancient_city", "label": "Ancient city", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.mansion", "label": "Woodland mansion", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.monument", "label": "Ocean monument", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.outpost", "label": "Pillager outpost", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.desert_pyramid", "label": "Desert pyramid", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.jungle_temple", "label": "Jungle temple", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.swamp_hut", "label": "Swamp hut", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.igloo", "label": "Igloo", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.trail_ruins", "label": "Trail ruins", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.ruined_portal", "label": "Ruined portal", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.shipwreck", "label": "Shipwreck", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.mineshaft", "label": "Mineshaft", "kind": "structure", "category": "Overworld", "dimension": "overworld"}
];

export const KNOWN_BIOMES:FeatureOption[]=[
  {"id": "biome.cherry_grove", "label": "Cherry grove", "kind": "biome", "category": "Overworld", "dimension": "overworld"},
  {"id": "biome.mushroom_fields", "label": "Mushroom fields", "kind": "biome", "category": "Overworld", "dimension": "overworld"},
  {"id": "biome.bamboo_jungle", "label": "Bamboo jungle", "kind": "biome", "category": "Overworld", "dimension": "overworld"},
  {"id": "biome.desert", "label": "Desert", "kind": "biome", "category": "Overworld", "dimension": "overworld"},
  {"id": "biome.badlands", "label": "Badlands", "kind": "biome", "category": "Overworld", "dimension": "overworld"},
  {"id": "biome.snowy", "label": "Snowy terrain", "kind": "biome", "category": "Overworld", "dimension": "overworld"},
  {"id": "biome.mangrove_swamp", "label": "Mangrove swamp", "kind": "biome", "category": "Overworld", "dimension": "overworld"},
  {"id": "biome.forest", "label": "Forest / birch", "kind": "biome", "category": "Overworld", "dimension": "overworld"},
  {"id": "biome.plains", "label": "Plains / meadow", "kind": "biome", "category": "Overworld", "dimension": "overworld"}
];

// V2 Additional Features: 1 OW Stronghold, 2 Nether structures, 5 Nether biomes (8 total)
export const V2_NEW_STRUCTURES: FeatureOption[] = [
  {"id": "structure.stronghold", "label": "Stronghold", "kind": "structure", "category": "Overworld", "dimension": "overworld"},
  {"id": "structure.fortress", "label": "Nether fortress", "kind": "structure", "category": "Nether", "dimension": "nether"},
  {"id": "structure.bastion", "label": "Bastion remnant", "kind": "structure", "category": "Nether", "dimension": "nether"}
];

export const V2_NEW_BIOMES: FeatureOption[] = [
  {"id": "biome.nether_wastes", "label": "Nether Wastes", "kind": "biome", "category": "Nether", "dimension": "nether"},
  {"id": "biome.crimson_forest", "label": "Crimson Forest", "kind": "biome", "category": "Nether", "dimension": "nether"},
  {"id": "biome.warped_forest", "label": "Warped Forest", "kind": "biome", "category": "Nether", "dimension": "nether"},
  {"id": "biome.soul_sand_valley", "label": "Soul Sand Valley", "kind": "biome", "category": "Nether", "dimension": "nether"},
  {"id": "biome.basalt_deltas", "label": "Basalt Deltas", "kind": "biome", "category": "Nether", "dimension": "nether"}
];

export const V2_STRUCTURES: FeatureOption[] = [
  ...KNOWN_STRUCTURES,
  ...V2_NEW_STRUCTURES
];

export const V2_BIOMES: FeatureOption[] = [
  ...KNOWN_BIOMES,
  ...V2_NEW_BIOMES
];

export const ALL_FEATURES_V2: FeatureOption[] = [
  ...V2_STRUCTURES,
  ...V2_BIOMES
];

export const V3_NEW_STRUCTURES: FeatureOption[] = [
  {
    id: "structure.igloo_with_basement",
    label: "Igloo with basement",
    kind: "structure",
    category: "Overworld",
    dimension: "overworld",
    available: false,
    unavailable_reason: "Requires independent positive/negative auxiliary controls.",
    eligible_y: [63]
  },
  {
    id: "structure.bastion_treasure",
    label: "Bastion treasure room",
    kind: "structure",
    category: "Nether",
    dimension: "nether",
    available: false,
    unavailable_reason: "Requires independent positive/negative auxiliary controls.",
    eligible_y: [64]
  }
];

export const V3_STRUCTURES: FeatureOption[] = [
  ...V2_STRUCTURES,
  ...V3_NEW_STRUCTURES
];

export const V3_BIOME_GROUPS: FeatureOption[] = [
  {
    id: "biome.group.badlands",
    label: "Badlands group",
    kind: "biome",
    category: "Groups",
    dimension: "overworld",
    available: true,
    unavailable_reason: null,
    canonical_members: [
      "biome.exact.badlands",
      "biome.exact.eroded_badlands",
      "biome.exact.wooded_badlands"
    ]
  },
  {
    id: "biome.group.snowy",
    label: "Snowy group",
    kind: "biome",
    category: "Groups",
    dimension: "overworld",
    available: true,
    unavailable_reason: null,
    canonical_members: [
      "biome.exact.snowy_plains",
      "biome.exact.snowy_slopes",
      "biome.exact.snowy_taiga",
      "biome.exact.ice_spikes"
    ]
  },
  {
    id: "biome.group.forest",
    label: "Forest / birch group",
    kind: "biome",
    category: "Groups",
    dimension: "overworld",
    available: true,
    unavailable_reason: null,
    canonical_members: [
      "biome.exact.forest",
      "biome.exact.birch_forest",
      "biome.exact.flower_forest",
      "biome.exact.old_growth_birch_forest"
    ]
  },
  {
    id: "biome.group.plains",
    label: "Plains / meadow group",
    kind: "biome",
    category: "Groups",
    dimension: "overworld",
    available: true,
    unavailable_reason: null,
    canonical_members: [
      "biome.exact.plains",
      "biome.exact.sunflower_plains",
      "biome.exact.meadow"
    ]
  }
];

export const V3_EXACT_BIOMES: FeatureOption[] = [
  // Oceans (9)
  { id: "biome.exact.ocean", label: "Ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.deep_ocean", label: "Deep ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.warm_ocean", label: "Warm ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.lukewarm_ocean", label: "Lukewarm ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.deep_lukewarm_ocean", label: "Deep lukewarm ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.cold_ocean", label: "Cold ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.deep_cold_ocean", label: "Deep cold ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.frozen_ocean", label: "Frozen ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.deep_frozen_ocean", label: "Deep frozen ocean", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Rivers & Shores (5)
  { id: "biome.exact.river", label: "River", kind: "biome", category: "Rivers & Shores", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.frozen_river", label: "Frozen river", kind: "biome", category: "Rivers & Shores", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.beach", label: "Beach", kind: "biome", category: "Rivers & Shores", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.snowy_beach", label: "Snowy beach", kind: "biome", category: "Rivers & Shores", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.stony_shore", label: "Stony shore", kind: "biome", category: "Rivers & Shores", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Forest & Taiga (7)
  { id: "biome.exact.dark_forest", label: "Dark forest", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.pale_garden", label: "Pale garden", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.dappled_forest", label: "Dappled forest", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.taiga", label: "Taiga", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.old_growth_pine_taiga", label: "Old growth pine taiga", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.old_growth_spruce_taiga", label: "Old growth spruce taiga", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.windswept_forest", label: "Windswept forest", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Jungle (2)
  { id: "biome.exact.jungle", label: "Jungle", kind: "biome", category: "Jungle", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.sparse_jungle", label: "Sparse jungle", kind: "biome", category: "Jungle", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Savanna (3)
  { id: "biome.exact.savanna", label: "Savanna", kind: "biome", category: "Savanna", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.savanna_plateau", label: "Savanna plateau", kind: "biome", category: "Savanna", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.windswept_savanna", label: "Windswept savanna", kind: "biome", category: "Savanna", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Swamp (1)
  { id: "biome.exact.swamp", label: "Swamp", kind: "biome", category: "Swamp", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Split Badlands (3)
  { id: "biome.exact.badlands", label: "Badlands", kind: "biome", category: "Badlands", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.eroded_badlands", label: "Eroded badlands", kind: "biome", category: "Badlands", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.wooded_badlands", label: "Wooded badlands", kind: "biome", category: "Badlands", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Split Snowy (4)
  { id: "biome.exact.snowy_plains", label: "Snowy plains", kind: "biome", category: "Snowy", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.snowy_slopes", label: "Snowy slopes", kind: "biome", category: "Snowy", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.snowy_taiga", label: "Snowy taiga", kind: "biome", category: "Snowy", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.ice_spikes", label: "Ice spikes", kind: "biome", category: "Snowy", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Split Forest / Birch (4)
  { id: "biome.exact.forest", label: "Forest", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.birch_forest", label: "Birch forest", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.flower_forest", label: "Flower forest", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.old_growth_birch_forest", label: "Old growth birch forest", kind: "biome", category: "Forest & Taiga", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Split Plains / Meadow (3)
  { id: "biome.exact.plains", label: "Plains", kind: "biome", category: "Plains & Meadow", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.sunflower_plains", label: "Sunflower plains", kind: "biome", category: "Plains & Meadow", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.meadow", label: "Meadow", kind: "biome", category: "Plains & Meadow", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Singletons (5)
  { id: "biome.exact.cherry_grove", label: "Cherry grove", kind: "biome", category: "Plains & Meadow", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.mushroom_fields", label: "Mushroom fields", kind: "biome", category: "Oceans", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.bamboo_jungle", label: "Bamboo jungle", kind: "biome", category: "Jungle", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.desert", label: "Desert", kind: "biome", category: "Savanna", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },
  { id: "biome.exact.mangrove_swamp", label: "Mangrove swamp", kind: "biome", category: "Swamp", dimension: "overworld", available: true, unavailable_reason: null, eligible_y: [63] },

  // Mountains (6 - gated initially)
  { id: "biome.exact.windswept_hills", label: "Windswept hills", kind: "biome", category: "Mountains", dimension: "overworld", available: false, unavailable_reason: "Requires multi-height mountain profile validation (Y96/Y160/Y224).", eligible_y: [96, 160, 224] },
  { id: "biome.exact.windswept_gravelly_hills", label: "Windswept gravelly hills", kind: "biome", category: "Mountains", dimension: "overworld", available: false, unavailable_reason: "Requires multi-height mountain profile validation (Y96/Y160/Y224).", eligible_y: [96, 160, 224] },
  { id: "biome.exact.jagged_peaks", label: "Jagged peaks", kind: "biome", category: "Mountains", dimension: "overworld", available: false, unavailable_reason: "Requires multi-height mountain profile validation (Y96/Y160/Y224).", eligible_y: [96, 160, 224] },
  { id: "biome.exact.frozen_peaks", label: "Frozen peaks", kind: "biome", category: "Mountains", dimension: "overworld", available: false, unavailable_reason: "Requires multi-height mountain profile validation (Y96/Y160/Y224).", eligible_y: [96, 160, 224] },
  { id: "biome.exact.stony_peaks", label: "Stony peaks", kind: "biome", category: "Mountains", dimension: "overworld", available: false, unavailable_reason: "Requires multi-height mountain profile validation (Y96/Y160/Y224).", eligible_y: [96, 160, 224] },
  { id: "biome.exact.grove", label: "Grove", kind: "biome", category: "Mountains", dimension: "overworld", available: false, unavailable_reason: "Requires multi-height mountain profile validation (Y96/Y160/Y224).", eligible_y: [96, 160, 224] },

  // Caves (4 - gated initially)
  { id: "biome.exact.lush_caves", label: "Lush caves", kind: "biome", category: "Caves", dimension: "overworld", available: false, unavailable_reason: "Requires subterranean cave height profile validation (Y-48/Y0).", eligible_y: [-48, 0] },
  { id: "biome.exact.dripstone_caves", label: "Dripstone caves", kind: "biome", category: "Caves", dimension: "overworld", available: false, unavailable_reason: "Requires subterranean cave height profile validation (Y-48/Y0).", eligible_y: [-48, 0] },
  { id: "biome.exact.deep_dark", label: "Deep dark", kind: "biome", category: "Caves", dimension: "overworld", available: false, unavailable_reason: "Requires subterranean cave height profile validation (Y-48/Y0).", eligible_y: [-48, 0] },
  { id: "biome.exact.sulfur_caves", label: "Sulfur caves", kind: "biome", category: "Caves", dimension: "overworld", available: false, unavailable_reason: "Requires subterranean cave height profile validation (Y-48/Y0).", eligible_y: [-48, 0] }
];

export const V3_ALL_BIOMES: FeatureOption[] = [
  ...V3_BIOME_GROUPS,
  ...V3_EXACT_BIOMES,
  ...V2_NEW_BIOMES
];

export const ALL_FEATURES_V3: FeatureOption[] = [
  ...V3_STRUCTURES,
  ...V3_ALL_BIOMES,
  ...KNOWN_BIOMES
];

export function isV3Feature(featureId: string): boolean {
  return featureId.startsWith('biome.exact.') ||
    featureId.startsWith('biome.group.') ||
    featureId === 'structure.igloo_with_basement' ||
    featureId === 'structure.bastion_treasure';
}

export function getFeatureV3Metadata(featureId: string): FeatureOption | undefined {
  return ALL_FEATURES_V3.find(f => f.id === featureId);
}

export function getFeatureDimension(featureId: string): Dimension {
  const feat = ALL_FEATURES_V3.find(f => f.id === featureId) || ALL_FEATURES_V2.find(f => f.id === featureId);
  return feat?.dimension || 'overworld';
}

export function isNetherFeature(featureId: string): boolean {
  return getFeatureDimension(featureId) === 'nether';
}

export function normalizeRadiusForDimension(dimension: Dimension, radius?: NearRadius): NearRadius {
  if (dimension === 'nether') {
    if (radius === 64 || radius === 128 || radius === 256) {
      return radius;
    }
    return DEFAULT_NETHER_NEAR_RADIUS;
  }
  if (radius === 256 || radius === 512 || radius === 1024) {
    return radius;
  }
  return DEFAULT_OVERWORLD_NEAR_RADIUS;
}

export function getValidRadiiForDimension(dimension: Dimension): NearRadius[] {
  return dimension === 'nether' ? [...NETHER_NEAR_RADII] : [...OVERWORLD_NEAR_RADII];
}
export const DEFAULT_PROFILES:CatalogProfile[]=[{"id": "balanced_survival", "label": "Balanced Survival"}, {"id": "village_life", "label": "Village Life"}, {"id": "trial_adventurer", "label": "Trial Adventurer"}, {"id": "ancient_city_explorer", "label": "Ancient City Explorer"}, {"id": "ocean_explorer", "label": "Ocean Explorer"}, {"id": "biome_variety", "label": "Biome Variety"}, {"id": "structure_collector", "label": "Structure Collector"}, {"id": "archaeology", "label": "Archaeology"}, {"id": "compact_starter", "label": "Compact Starter"}, {"id": "village_and_trials", "label": "Village And Trials"}, {"id": "village_and_ocean", "label": "Village And Ocean"}, {"id": "village_and_biomes", "label": "Village And Biomes"}, {"id": "cities_and_trials", "label": "Cities And Trials"}, {"id": "ocean_and_biomes", "label": "Ocean And Biomes"}, {"id": "rare_and_biomes", "label": "Rare And Biomes"}, {"id": "multiplayer_variety", "label": "Multiplayer Variety"}];
export const CATEGORY_PRESETS: CatalogPreset[] = [
  {
    id: 'cherry_blossom_haven',
    label: 'Cherry Blossom Haven',
    fallback_profile: 'biome_variety',
    priority: 'high',
    description: 'Picturesque cherry grove settlement starter for builders, featuring village access and building space.',
    rows: [
      { rule: 'preferred', kind: 'biome_witness', any_of: ['biome.cherry_grove'], importance: 5, scope: { kind: 'near_base', radius: 256 } },
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.village', at_least: 1, importance: 3, scope: { kind: 'near_base', radius: 512 } },
      { rule: 'preferred', kind: 'biome_witness', any_of: ['biome.plains'], importance: 1, scope: { kind: 'near_base', radius: 512 } }
    ],
    editable: true,
    adds_hidden_requirements: false
  },
  {
    id: 'village_portal_starter',
    label: 'Village & Portal Starter',
    fallback_profile: 'village_life',
    priority: 'high',
    description: 'Classic survival start with a village and ruined portal near base for quick Nether access.',
    rows: [
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.village', at_least: 1, importance: 5, scope: { kind: 'near_base', radius: 512 } },
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.ruined_portal', at_least: 1, importance: 4, scope: { kind: 'near_base', radius: 512 } },
      { rule: 'preferred', kind: 'biome_witness', any_of: ['biome.plains'], importance: 1, scope: { kind: 'near_base', radius: 512 } }
    ],
    editable: true,
    adds_hidden_requirements: false
  },
  {
    id: 'deep_adventure',
    label: 'Deep Adventure',
    fallback_profile: 'trial_adventurer',
    priority: 'high',
    description: 'Underground trial chamber and ancient city exploration within 1024m. Optional desert pyramid access.',
    rows: [
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.trial_chamber', at_least: 1, importance: 5, scope: { kind: 'near_base', radius: 1024 } },
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.ancient_city', at_least: 1, importance: 4, scope: { kind: 'near_base', radius: 1024 } },
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.desert_pyramid', at_least: 1, importance: 1, scope: { kind: 'near_base', radius: 1024 } }
    ],
    editable: true,
    adds_hidden_requirements: false
  },
  {
    id: 'biome_explorer',
    label: 'Biome Explorer',
    fallback_profile: 'biome_variety',
    priority: 'high',
    description: 'Scenic surface biome diversity near base. Highlights scenic Overworld contrasts, distinct from Rare pillar\'s all-14-family record.',
    rows: [
      { rule: 'preferred', kind: 'biome_witness', any_of: ['biome.cherry_grove', 'biome.bamboo_jungle'], importance: 5, scope: { kind: 'near_base', radius: 1024 } },
      { rule: 'preferred', kind: 'biome_witness', any_of: ['biome.mangrove_swamp', 'biome.badlands'], importance: 4, scope: { kind: 'near_base', radius: 1024 } },
      { rule: 'preferred', kind: 'biome_witness', any_of: ['biome.forest', 'biome.plains'], importance: 2, scope: { kind: 'near_base', radius: 512 } }
    ],
    editable: true,
    adds_hidden_requirements: false
  },
  {
    id: 'ocean_expedition',
    label: 'Ocean Expedition',
    fallback_profile: 'ocean_explorer',
    priority: 'high',
    description: 'Coastal aquatic start with ocean monument and shipwreck exploration within border.',
    rows: [
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.monument', at_least: 1, importance: 5, scope: { kind: 'inside_border' } },
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.shipwreck', at_least: 2, importance: 3, scope: { kind: 'near_base', radius: 1024 } }
    ],
    editable: true,
    adds_hidden_requirements: false
  },
  {
    id: 'outpost_witch_hut',
    label: 'Outpost & Witch Hut',
    fallback_profile: 'structure_collector',
    priority: 'low',
    description: 'Pillager outpost and swamp hut starts within border. Proximity only; does not claim or imply mob farm or stacking suitability.',
    disclaimer: 'Structure start coordinates only; Bedrock mob spawning rules and farm suitability are unverified.',
    rows: [
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.outpost', at_least: 1, importance: 4, scope: { kind: 'near_base', radius: 1024 } },
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.swamp_hut', at_least: 1, importance: 3, scope: { kind: 'inside_border' } }
    ],
    editable: true,
    adds_hidden_requirements: false
  },
  {
    id: 'mushroom_mansion',
    label: 'Mushroom & Mansion',
    fallback_profile: 'structure_collector',
    priority: 'optional',
    description: 'Mushroom fields island and woodland mansion inside border for specialized world collection.',
    rows: [
      { rule: 'preferred', kind: 'biome_witness', any_of: ['biome.mushroom_fields'], importance: 4, scope: { kind: 'near_base', radius: 1024 } },
      { rule: 'preferred', kind: 'structure_count', feature: 'structure.mansion', at_least: 1, importance: 3, scope: { kind: 'inside_border' } }
    ],
    editable: true,
    adds_hidden_requirements: false
  }
];

export const RARE_RECORD_ADDITIONS: RareProductDefinition[] = [
  {
    id: 'record.v2.stronghold_proximity',
    pillar_id: 'rare',
    kind: 'proximity',
    label: 'Stronghold Near Spawn',
    category: 'Start Proximity',
    criteria_summary: 'Closest predicted stronghold start within 1000 blocks of estimated world spawn. Strong practical goal for progression.',
    availability_status: 'predicted',
    missing_dependencies: [],
    evidence_needed: ['Compatible source-bound predictor observations.'],
    scope: { dimension: 'overworld', anchor: 'world_spawn_estimated', radius: 1000, scope_type: 'closed_horizontal_circle' },
    ranking: { capacity: 100, ties: ['world_id_ascending'] },
  },
  {
    id: 'record.v2.mansion_village_pair',
    pillar_id: 'rare',
    kind: 'cluster',
    label: 'Closest Mansion–Village Pair',
    category: 'Structure Clusters',
    criteria_summary: 'Woodland mansion and village start pair with minimal mutual distance and proximity to estimated world spawn (within 1500 blocks).',
    availability_status: 'predicted',
    missing_dependencies: [],
    evidence_needed: ['Compatible source-bound predictor observations.'],
    scope: { dimension: 'overworld', anchor: 'world_spawn_estimated', radius: 1500, scope_type: 'closed_horizontal_circle' },
    ranking: { capacity: 100, ties: ['world_id_ascending'] },
  },
  {
    id: 'record.v3.igloo_basement_cluster',
    pillar_id: 'rare',
    kind: 'cluster',
    label: 'Igloo Basement Cluster',
    category: 'Structure Clusters',
    criteria_summary: 'Multiple igloos with confirmed basements clustered within 1000 blocks of estimated world spawn. Supported via basement-specific auxiliary observations.',
    availability_status: 'gated',
    missing_dependencies: ['igloo_basement_evidence', 'auxiliary_substructure_controls'],
    evidence_needed: ['Compatible public observation and exact predicate evaluator.', 'Igloo basement evidence.', 'Auxiliary substructure controls.'],
    scope: { dimension: 'overworld', anchor: 'world_spawn_estimated', radius: 1000, scope_type: 'closed_horizontal_circle' },
    ranking: { capacity: 100, ties: ['world_id_ascending'] },
  },
  {
    id: 'record.v3.bastion_treasure_cluster',
    pillar_id: 'rare',
    kind: 'cluster',
    label: 'Bastion Treasure Cluster',
    category: 'Structure Clusters',
    criteria_summary: 'Clustered bastion remnants with confirmed treasure room variants, within 500 Nether blocks of the projected starter portal reference point (floor OW/8).',
    availability_status: 'gated',
    missing_dependencies: ['bastion_treasure_observations', 'starter_portal_reference'],
    evidence_needed: ['Compatible public observation and exact predicate evaluator.', 'Bastion treasure observations.', 'Starter portal reference.'],
    scope: { dimension: 'nether', anchor: 'projected_world_spawn', radius: 500, scope_type: 'closed_horizontal_circle' },
    ranking: { capacity: 100, ties: ['world_id_ascending'] },
  },
];

const PROFILE_COMPONENT_LABELS:Record<string,string>={V:'Villages',T:'Trial chambers',A:'Ancient cities',O:'Ocean structures',E:'Structure variety',B:'Biome variety',H:'Village proximity',R:'Special structures'};
export function featureLabel(id:string):string {
  return PROFILE_COMPONENT_LABELS[id] ||
    ALL_FEATURES_V3.find(f=>f.id===id)?.label ||
    ALL_FEATURES_V2.find(f=>f.id===id)?.label ||
    [...KNOWN_STRUCTURES,...KNOWN_BIOMES].find(f=>f.id===id)?.label ||
    id.replace(/^(structure|biome)\.(exact\.|group\.)?/,'').replace(/_/g, ' ');
}

export const ANCHOR_LABELS = {recommended:'Recommended settlement',origin:'Origin (advanced)',world_spawn_estimated:'World spawn (estimated)',world_spawn_observed:'World spawn (game observed)'} as const;

export const FEATURE_ICONS: Record<string, string> = {
  'structure.village': '🌾',
  'structure.trial_chamber': '⚔️',
  'structure.ancient_city': '🏙️',
  'structure.mansion': '🏛️',
  'structure.monument': '🔱',
  'structure.outpost': '🏹',
  'structure.desert_pyramid': '🏜️',
  'structure.jungle_temple': '🌿',
  'structure.swamp_hut': '🧙',
  'structure.igloo': '❄️',
  'structure.igloo_with_basement': '❄️',
  'structure.trail_ruins': '🏺',
  'structure.ruined_portal': '🔮',
  'structure.shipwreck': '🚢',
  'structure.mineshaft': '⛏️',
  'structure.stronghold': '🏰',
  'structure.fortress': '🏯',
  'structure.bastion': '🐖',
  'structure.bastion_treasure': '🐖',
  // Biomes
  'biome.cherry_grove': '🌸',
  'biome.mushroom_fields': '🍄',
  'biome.bamboo_jungle': '🎋',
  'biome.desert': '🏜️',
  'biome.badlands': '🏜️',
  'biome.snowy': '❄️',
  'biome.mangrove_swamp': '🌳',
  'biome.forest': '🌲',
  'biome.plains': '🌿',
  'biome.deep_dark': '👁️',
  'biome.ice_spikes': '🧊',
  'biome.warm_ocean': '🐠',
  'biome.jagged_peaks': '🏔️',
  'biome.sunflower_plains': '🌻',
  'biome.flower_forest': '🌺',
  'biome.meadow': '🌼',
  'biome.swamp': '🐸',
  'biome.taiga': '🌲',
  'biome.old_growth_pine_taiga': '🌲',
  'biome.savanna': '🦁',
  'biome.lush_caves': '🌿',
  'biome.dripstone_caves': '💧',
  // Nether Biomes
  'biome.nether_wastes': '🔥',
  'biome.crimson_forest': '🔴',
  'biome.warped_forest': '🔵',
  'biome.soul_sand_valley': '💀',
  'biome.basalt_deltas': '🌋',
};

export const STRUCTURE_ABBR: Record<string, string> = {
  'structure.village': 'VIL',
  'structure.trial_chamber': 'TRI',
  'structure.ancient_city': 'ANC',
  'structure.mansion': 'MAN',
  'structure.monument': 'MON',
  'structure.outpost': 'OUT',
  'structure.desert_pyramid': 'PYR',
  'structure.jungle_temple': 'JNG',
  'structure.swamp_hut': 'HUT',
  'structure.igloo': 'IGL',
  'structure.igloo_with_basement': 'IGL',
  'structure.trail_ruins': 'RUIN',
  'structure.ruined_portal': 'PRT',
  'structure.shipwreck': 'SHP',
  'structure.mineshaft': 'MSH',
  'structure.stronghold': 'SH',
  'structure.fortress': 'FRT',
  'structure.bastion': 'BST',
  'structure.bastion_treasure': 'BST',
};

export const STRUCTURE_COLORS: Record<string, string> = {
  'structure.village': '#f59e0b',
  'structure.trial_chamber': '#fb923c',
  'structure.ancient_city': '#06b6d4',
  'structure.mansion': '#a855f7',
  'structure.monument': '#38bdf8',
  'structure.outpost': '#ef4444',
  'structure.desert_pyramid': '#eab308',
  'structure.jungle_temple': '#10b981',
  'structure.swamp_hut': '#84cc16',
  'structure.igloo': '#38bdf8',
  'structure.igloo_with_basement': '#38bdf8',
  'structure.trail_ruins': '#d97706',
  'structure.ruined_portal': '#c084fc',
  'structure.shipwreck': '#60a5fa',
  'structure.mineshaft': '#78716c',
  'structure.stronghold': '#34d399',
  'structure.fortress': '#f43f5e',
  'structure.bastion': '#e11d48',
  'structure.bastion_treasure': '#e11d48',
};

export const BIOME_COLORS: Record<string, string> = {
  // Oceans
  ocean: '#1e40af',
  deep_ocean: '#172554',
  warm_ocean: '#0284c7',
  deep_warm_ocean: '#0369a1',
  lukewarm_ocean: '#0ea5e9',
  deep_lukewarm_ocean: '#0284c7',
  cold_ocean: '#3b82f6',
  deep_cold_ocean: '#1d4ed8',
  frozen_ocean: '#93c5fd',
  deep_frozen_ocean: '#60a5fa',

  // Rivers & Shores
  river: '#2563eb',
  frozen_river: '#7dd3fc',
  beach: '#fef08a',
  snowy_beach: '#e2e8f0',
  stony_shore: '#94a3b8',

  // Plains & Meadows
  plains: '#84cc16',
  sunflower_plains: '#a3e635',
  snowy_plains: '#f8fafc',
  ice_spikes: '#e0f2fe',
  meadow: '#4ade80',
  cherry_grove: '#f472b6',
  mushroom_fields: '#c084fc',

  // Forests
  forest: '#15803d',
  flower_forest: '#22c55e',
  birch_forest: '#16a34a',
  old_growth_birch_forest: '#15803d',
  dark_forest: '#14532d',
  pale_garden: '#64748b',

  // Taigas
  taiga: '#047857',
  snowy_taiga: '#0f766e',
  old_growth_pine_taiga: '#065f46',
  old_growth_spruce_taiga: '#064e3b',

  // Jungles
  jungle: '#16a34a',
  sparse_jungle: '#65a30d',
  bamboo_jungle: '#84cc16',

  // Savannas & Deserts
  savanna: '#ca8a04',
  savanna_plateau: '#a16207',
  windswept_savanna: '#b45309',
  desert: '#d97706',
  badlands: '#ea580c',
  wooded_badlands: '#c2410c',
  eroded_badlands: '#9a3412',

  // Swamps
  swamp: '#0d9488',
  mangrove_swamp: '#115e59',

  // Mountains & Peaks
  jagged_peaks: '#cbd5e1',
  frozen_peaks: '#e2e8f0',
  stony_peaks: '#94a3b8',
  snowy_slopes: '#f1f5f9',
  grove: '#0284c7',
  windswept_hills: '#64748b',
  windswept_gravelly_hills: '#475569',
  windswept_forest: '#334155',

  // Caves & Subterranean
  dripstone_caves: '#78350f',
  lush_caves: '#059669',
  deep_dark: '#030712',

  // Nether
  nether_wastes: '#7f1d1d',
  crimson_forest: '#991b1b',
  warped_forest: '#0f766e',
  soul_sand_valley: '#451a03',
  basalt_deltas: '#334155',
};

export function getFeatureIcon(id: string): string {
  if (FEATURE_ICONS[id]) return FEATURE_ICONS[id];
  const clean = id.replace(/^(structure|biome)\.(exact\.|group\.)?/, '');
  if (FEATURE_ICONS[`structure.${clean}`]) return FEATURE_ICONS[`structure.${clean}`];
  if (FEATURE_ICONS[`biome.${clean}`]) return FEATURE_ICONS[`biome.${clean}`];
  if (id.startsWith('biome.')) return '🌱';
  return '📍';
}

export function getFeatureColor(id: string): string {
  if (STRUCTURE_COLORS[id]) return STRUCTURE_COLORS[id];
  const clean = id.replace(/^(structure|biome)\.(exact\.|group\.)?/, '');
  if (STRUCTURE_COLORS[`structure.${clean}`]) return STRUCTURE_COLORS[`structure.${clean}`];
  if (BIOME_COLORS[clean]) return BIOME_COLORS[clean];
  if (id.startsWith('biome.')) return '#34d399';
  return '#94a3b8';
}

export function getStructureAbbr(id: string, name?: string): string {
  if (STRUCTURE_ABBR[id]) return STRUCTURE_ABBR[id];
  const clean = id.replace(/^(structure|biome)\.(exact\.|group\.)?/, '');
  if (STRUCTURE_ABBR[`structure.${clean}`]) return STRUCTURE_ABBR[`structure.${clean}`];
  return (name || clean).replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase();
}
