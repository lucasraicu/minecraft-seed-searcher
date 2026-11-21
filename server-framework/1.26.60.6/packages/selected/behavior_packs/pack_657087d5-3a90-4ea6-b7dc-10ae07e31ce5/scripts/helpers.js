export const playerOnWater = (block) =>
    block?.matches("minecraft:water", { liquid_depth: 0 }) ||
    block?.matches("minecraft:flowing_water", { liquid_depth: 0 }) ||
    block?.isWaterlogged;

export const waterBlock = (block) =>
    block?.matches("minecraft:water", { liquid_depth: 0 }) ||
    block?.matches("minecraft:flowing_water", { liquid_depth: 0 });

export const getBlock = (dimension, loc) => {
    try {
        return dimension.getBlock(loc) ?? null;
    } catch {
        return null;
    }
};
