// Test-only metadata fixture; production availability always comes from the server.
module.exports = constants => constants.ALL_FEATURES_V3.map(feature => ({
  ...feature,
  kind: feature.id.startsWith('structure.') ? 'structure_count' : 'biome_witness',
  dimension: feature.dimension || 'overworld',
  available: feature.available !== false,
  unavailable_reason: feature.unavailable_reason ?? null,
  atomic_members: feature.canonical_members,
}));
