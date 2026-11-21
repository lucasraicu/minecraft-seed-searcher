export const nonFullBlocks = new Set([
    "minecraft:grass_path",
    "minecraft:farmland",
    "minecraft:mud",
    "minecraft:soul_sand",
]);

export const defaultOffsets = [
    { dx: 0, dy: 1, dz: 0 },
    { dx: 1, dy: 0, dz: 0 },
    { dx: 1, dy: 1, dz: 0 },
    { dx: -1, dy: 0, dz: 0 },
    { dx: -1, dy: 1, dz: 0 },
    { dx: 0, dy: 0, dz: 1 },
    { dx: 0, dy: 1, dz: 1 },
    { dx: 0, dy: 0, dz: -1 },
    { dx: 0, dy: 1, dz: -1 },
];

export const inWaterOffsets = [
    { dx: 1, dy: 0, dz: 0 },
    { dx: 1, dy: 1, dz: 0 },
    { dx: -1, dy: 0, dz: 0 },
    { dx: -1, dy: 1, dz: 0 },
    { dx: 0, dy: 0, dz: 1 },
    { dx: 0, dy: 1, dz: 1 },
    { dx: 0, dy: 0, dz: -1 },
    { dx: 0, dy: 1, dz: -1 },
];

export const targetOffsets = {
    Up: { x: 0, y: -1, z: 0 },
    North: { x: 0, y: 0, z: 1 },
    South: { x: 0, y: 0, z: -1 },
    West: { x: 1, y: 0, z: 0 },
    East: { x: -1, y: 0, z: 0 },
};

