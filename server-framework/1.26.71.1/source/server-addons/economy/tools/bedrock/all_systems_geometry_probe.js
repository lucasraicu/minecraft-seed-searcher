// Standalone disposable BDS native bank & chest geometry probe.
// Target API: @minecraft/server 2.11.0-beta.
// Runs strictly in isolated, disposable qualification test worlds; never execute in production/live worlds.
// Uses only headless server APIs; no API that requires a connected player.

import { world, system, BlockPermutation, ItemStack } from "@minecraft/server";

const RECEIPT_PREFIX = "[ECONOMY_RECEIPT]";
const waitTicks = (ticks) => new Promise((resolve) => system.runTimeout(resolve, ticks));

const PAIR_REGISTRY = [
  {
    "a": {
      "x": 22,
      "y": 13,
      "z": 9
    },
    "b": {
      "x": 22,
      "y": 13,
      "z": 10
    },
    "facing": 5,
    "approach": {
      "x": 23,
      "y": 13,
      "z": 9
    },
    "stallId": "retail_x3_y1_z15",
    "unitId": "s01A"
  },
  {
    "a": {
      "x": 22,
      "y": 13,
      "z": 18
    },
    "b": {
      "x": 22,
      "y": 13,
      "z": 19
    },
    "facing": 5,
    "approach": {
      "x": 23,
      "y": 13,
      "z": 18
    },
    "stallId": "retail_x3_y1_z15",
    "unitId": "s01B"
  },
  {
    "a": {
      "x": 23,
      "y": 13,
      "z": 25
    },
    "b": {
      "x": 23,
      "y": 13,
      "z": 26
    },
    "facing": 5,
    "approach": {
      "x": 24,
      "y": 13,
      "z": 25
    },
    "stallId": "retail_x3_y1_z15",
    "unitId": "s01C"
  },
  {
    "a": {
      "x": 19,
      "y": 13,
      "z": 14
    },
    "b": {
      "x": 20,
      "y": 13,
      "z": 14
    },
    "facing": 2,
    "approach": {
      "x": 19,
      "y": 13,
      "z": 13
    },
    "stallId": "retail_x3_y1_z17",
    "unitId": "s02A"
  },
  {
    "a": {
      "x": 4,
      "y": 13,
      "z": 19
    },
    "b": {
      "x": 4,
      "y": 13,
      "z": 20
    },
    "facing": 5,
    "approach": {
      "x": 5,
      "y": 13,
      "z": 19
    },
    "stallId": "retail_x3_y1_z17",
    "unitId": "s02B"
  },
  {
    "a": {
      "x": 17,
      "y": 13,
      "z": 15
    },
    "b": {
      "x": 18,
      "y": 13,
      "z": 15
    },
    "facing": 2,
    "approach": {
      "x": 17,
      "y": 13,
      "z": 14
    },
    "stallId": "retail_x3_y1_z17",
    "unitId": "s02C"
  },
  {
    "a": {
      "x": 18,
      "y": 13,
      "z": 7
    },
    "b": {
      "x": 19,
      "y": 13,
      "z": 7
    },
    "facing": 2,
    "approach": {
      "x": 18,
      "y": 13,
      "z": 6
    },
    "stallId": "retail_x3_y1_z18",
    "unitId": "s03A"
  },
  {
    "a": {
      "x": 15,
      "y": 13,
      "z": 14
    },
    "b": {
      "x": 15,
      "y": 13,
      "z": 15
    },
    "facing": 5,
    "approach": {
      "x": 16,
      "y": 13,
      "z": 14
    },
    "stallId": "retail_x3_y1_z18",
    "unitId": "s03B"
  },
  {
    "a": {
      "x": 14,
      "y": 13,
      "z": 7
    },
    "b": {
      "x": 15,
      "y": 13,
      "z": 7
    },
    "facing": 2,
    "approach": {
      "x": 14,
      "y": 13,
      "z": 6
    },
    "stallId": "retail_x3_y1_z18",
    "unitId": "s03C"
  },
  {
    "a": {
      "x": 9,
      "y": 13,
      "z": 11
    },
    "b": {
      "x": 10,
      "y": 13,
      "z": 11
    },
    "facing": 2,
    "approach": {
      "x": 9,
      "y": 13,
      "z": 10
    },
    "stallId": "retail_x3_y1_z20",
    "unitId": "s04A"
  },
  {
    "a": {
      "x": 6,
      "y": 13,
      "z": 11
    },
    "b": {
      "x": 7,
      "y": 13,
      "z": 11
    },
    "facing": 2,
    "approach": {
      "x": 6,
      "y": 13,
      "z": 10
    },
    "stallId": "retail_x3_y1_z20",
    "unitId": "s04B"
  },
  {
    "a": {
      "x": 10,
      "y": 13,
      "z": 3
    },
    "b": {
      "x": 10,
      "y": 13,
      "z": 4
    },
    "facing": 5,
    "approach": {
      "x": 11,
      "y": 13,
      "z": 3
    },
    "stallId": "retail_x3_y1_z20",
    "unitId": "s04C"
  },
  {
    "a": {
      "x": 4,
      "y": 13,
      "z": 10
    },
    "b": {
      "x": 4,
      "y": 13,
      "z": 11
    },
    "facing": 5,
    "approach": {
      "x": 5,
      "y": 13,
      "z": 10
    },
    "stallId": "retail_x5_y1_z15",
    "unitId": "s05A"
  },
  {
    "a": {
      "x": 4,
      "y": 13,
      "z": 7
    },
    "b": {
      "x": 5,
      "y": 13,
      "z": 7
    },
    "facing": 2,
    "approach": {
      "x": 4,
      "y": 13,
      "z": 6
    },
    "stallId": "retail_x5_y1_z15",
    "unitId": "s05B"
  },
  {
    "a": {
      "x": 11,
      "y": 13,
      "z": 20
    },
    "b": {
      "x": 12,
      "y": 13,
      "z": 20
    },
    "facing": 2,
    "approach": {
      "x": 11,
      "y": 13,
      "z": 19
    },
    "stallId": "retail_x5_y1_z15",
    "unitId": "s05C"
  },
  {
    "a": {
      "x": 15,
      "y": 13,
      "z": 9
    },
    "b": {
      "x": 15,
      "y": 13,
      "z": 10
    },
    "facing": 5,
    "approach": {
      "x": 16,
      "y": 13,
      "z": 9
    },
    "stallId": "retail_x6_y1_z15",
    "unitId": "s06A"
  },
  {
    "a": {
      "x": 11,
      "y": 13,
      "z": 12
    },
    "b": {
      "x": 12,
      "y": 13,
      "z": 12
    },
    "facing": 2,
    "approach": {
      "x": 11,
      "y": 13,
      "z": 11
    },
    "stallId": "retail_x6_y1_z15",
    "unitId": "s06B"
  },
  {
    "a": {
      "x": 4,
      "y": 13,
      "z": 13
    },
    "b": {
      "x": 4,
      "y": 13,
      "z": 14
    },
    "facing": 5,
    "approach": {
      "x": 5,
      "y": 13,
      "z": 13
    },
    "stallId": "retail_x6_y1_z15",
    "unitId": "s06C"
  },
  {
    "a": {
      "x": 9,
      "y": 13,
      "z": 7
    },
    "b": {
      "x": 10,
      "y": 13,
      "z": 7
    },
    "facing": 2,
    "approach": {
      "x": 9,
      "y": 13,
      "z": 6
    },
    "stallId": "retail_x8_y1_z15",
    "unitId": "s07A"
  },
  {
    "a": {
      "x": 25,
      "y": 13,
      "z": 26
    },
    "b": {
      "x": 26,
      "y": 13,
      "z": 26
    },
    "facing": 2,
    "approach": {
      "x": 25,
      "y": 13,
      "z": 25
    },
    "stallId": "retail_x8_y1_z15",
    "unitId": "s07B"
  },
  {
    "a": {
      "x": 26,
      "y": 13,
      "z": 17
    },
    "b": {
      "x": 26,
      "y": 13,
      "z": 18
    },
    "facing": 5,
    "approach": {
      "x": 27,
      "y": 13,
      "z": 17
    },
    "stallId": "retail_x8_y1_z15",
    "unitId": "s07C"
  },
  {
    "a": {
      "x": 23,
      "y": 13,
      "z": 3
    },
    "b": {
      "x": 23,
      "y": 13,
      "z": 4
    },
    "facing": 5,
    "approach": {
      "x": 24,
      "y": 13,
      "z": 3
    },
    "stallId": "retail_x9_y1_z16",
    "unitId": "s08A"
  },
  {
    "a": {
      "x": 23,
      "y": 13,
      "z": 20
    },
    "b": {
      "x": 23,
      "y": 13,
      "z": 21
    },
    "facing": 5,
    "approach": {
      "x": 24,
      "y": 13,
      "z": 20
    },
    "stallId": "retail_x9_y1_z16",
    "unitId": "s08B"
  },
  {
    "a": {
      "x": 28,
      "y": 13,
      "z": 20
    },
    "b": {
      "x": 29,
      "y": 13,
      "z": 20
    },
    "facing": 2,
    "approach": {
      "x": 28,
      "y": 13,
      "z": 19
    },
    "stallId": "retail_x9_y1_z16",
    "unitId": "s08C"
  },
  {
    "a": {
      "x": 26,
      "y": 13,
      "z": 14
    },
    "b": {
      "x": 26,
      "y": 13,
      "z": 15
    },
    "facing": 5,
    "approach": {
      "x": 27,
      "y": 13,
      "z": 14
    },
    "stallId": "retail_x13_y1_z16",
    "unitId": "s09A"
  },
  {
    "a": {
      "x": 26,
      "y": 13,
      "z": 10
    },
    "b": {
      "x": 26,
      "y": 13,
      "z": 11
    },
    "facing": 5,
    "approach": {
      "x": 27,
      "y": 13,
      "z": 10
    },
    "stallId": "retail_x13_y1_z16",
    "unitId": "s09B"
  },
  {
    "a": {
      "x": 7,
      "y": 13,
      "z": 20
    },
    "b": {
      "x": 8,
      "y": 13,
      "z": 20
    },
    "facing": 2,
    "approach": {
      "x": 7,
      "y": 13,
      "z": 19
    },
    "stallId": "retail_x13_y1_z16",
    "unitId": "s09C"
  },
  {
    "a": {
      "x": 24,
      "y": 13,
      "z": 9
    },
    "b": {
      "x": 25,
      "y": 13,
      "z": 9
    },
    "facing": 2,
    "approach": {
      "x": 24,
      "y": 13,
      "z": 8
    },
    "stallId": "retail_x17_y1_z26",
    "unitId": "s10A"
  },
  {
    "a": {
      "x": 4,
      "y": 13,
      "z": 16
    },
    "b": {
      "x": 4,
      "y": 13,
      "z": 17
    },
    "facing": 5,
    "approach": {
      "x": 5,
      "y": 13,
      "z": 16
    },
    "stallId": "retail_x17_y1_z26",
    "unitId": "s10B"
  },
  {
    "a": {
      "x": 23,
      "y": 13,
      "z": 6
    },
    "b": {
      "x": 23,
      "y": 13,
      "z": 7
    },
    "facing": 5,
    "approach": {
      "x": 24,
      "y": 13,
      "z": 6
    },
    "stallId": "retail_x17_y1_z26",
    "unitId": "s10C"
  },
  {
    "a": {
      "x": 28,
      "y": 13,
      "z": 9
    },
    "b": {
      "x": 29,
      "y": 13,
      "z": 9
    },
    "facing": 2,
    "approach": {
      "x": 28,
      "y": 13,
      "z": 8
    },
    "stallId": "retail_x21_y1_z16",
    "unitId": "s11A"
  },
  {
    "a": {
      "x": 15,
      "y": 13,
      "z": 4
    },
    "b": {
      "x": 15,
      "y": 13,
      "z": 5
    },
    "facing": 5,
    "approach": {
      "x": 16,
      "y": 13,
      "z": 4
    },
    "stallId": "retail_x21_y1_z16",
    "unitId": "s11B"
  },
  {
    "a": {
      "x": 13,
      "y": 13,
      "z": 4
    },
    "b": {
      "x": 13,
      "y": 13,
      "z": 5
    },
    "facing": 5,
    "approach": {
      "x": 14,
      "y": 13,
      "z": 4
    },
    "stallId": "retail_x21_y1_z16",
    "unitId": "s11C"
  },
  {
    "a": {
      "x": 26,
      "y": 13,
      "z": 24
    },
    "b": {
      "x": 27,
      "y": 13,
      "z": 24
    },
    "facing": 2,
    "approach": {
      "x": 26,
      "y": 13,
      "z": 23
    },
    "stallId": "retail_x29_y1_z16",
    "unitId": "s12A"
  },
  {
    "a": {
      "x": 26,
      "y": 13,
      "z": 3
    },
    "b": {
      "x": 26,
      "y": 13,
      "z": 4
    },
    "facing": 5,
    "approach": {
      "x": 27,
      "y": 13,
      "z": 3
    },
    "stallId": "retail_x29_y1_z16",
    "unitId": "s12B"
  },
  {
    "a": {
      "x": 17,
      "y": 13,
      "z": 4
    },
    "b": {
      "x": 17,
      "y": 13,
      "z": 5
    },
    "facing": 5,
    "approach": {
      "x": 18,
      "y": 13,
      "z": 4
    },
    "stallId": "retail_x29_y1_z16",
    "unitId": "s12C"
  },
  {
    "a": {
      "x": 26,
      "y": 13,
      "z": 7
    },
    "b": {
      "x": 27,
      "y": 13,
      "z": 7
    },
    "facing": 2,
    "approach": {
      "x": 26,
      "y": 13,
      "z": 6
    },
    "stallId": "retail_x31_y1_z16",
    "unitId": "s13A"
  },
  {
    "a": {
      "x": 23,
      "y": 13,
      "z": 23
    },
    "b": {
      "x": 24,
      "y": 13,
      "z": 23
    },
    "facing": 2,
    "approach": {
      "x": 23,
      "y": 13,
      "z": 22
    },
    "stallId": "retail_x31_y1_z16",
    "unitId": "s13B"
  },
  {
    "a": {
      "x": 15,
      "y": 13,
      "z": 12
    },
    "b": {
      "x": 16,
      "y": 13,
      "z": 12
    },
    "facing": 2,
    "approach": {
      "x": 15,
      "y": 13,
      "z": 11
    },
    "stallId": "retail_x31_y1_z16",
    "unitId": "s13C"
  },
  {
    "a": {
      "x": 20,
      "y": 13,
      "z": 5
    },
    "b": {
      "x": 21,
      "y": 13,
      "z": 5
    },
    "facing": 2,
    "approach": {
      "x": 20,
      "y": 13,
      "z": 4
    },
    "stallId": "retail_x31_y1_z17",
    "unitId": "s14A"
  },
  {
    "a": {
      "x": 25,
      "y": 13,
      "z": 19
    },
    "b": {
      "x": 25,
      "y": 13,
      "z": 20
    },
    "facing": 5,
    "approach": {
      "x": 26,
      "y": 13,
      "z": 19
    },
    "stallId": "retail_x31_y1_z17",
    "unitId": "s14B"
  },
  {
    "a": {
      "x": 26,
      "y": 13,
      "z": 22
    },
    "b": {
      "x": 27,
      "y": 13,
      "z": 22
    },
    "facing": 2,
    "approach": {
      "x": 26,
      "y": 13,
      "z": 21
    },
    "stallId": "retail_x31_y1_z17",
    "unitId": "s14C"
  },
  {
    "a": {
      "x": 15,
      "y": 13,
      "z": 18
    },
    "b": {
      "x": 15,
      "y": 13,
      "z": 19
    },
    "facing": 5,
    "approach": {
      "x": 16,
      "y": 13,
      "z": 18
    },
    "stallId": "retail_x31_y1_z18",
    "unitId": "s15A"
  },
  {
    "a": {
      "x": 4,
      "y": 13,
      "z": 26
    },
    "b": {
      "x": 5,
      "y": 13,
      "z": 26
    },
    "facing": 2,
    "approach": {
      "x": 4,
      "y": 13,
      "z": 25
    },
    "stallId": "retail_x31_y1_z18",
    "unitId": "s15B"
  },
  {
    "a": {
      "x": 4,
      "y": 13,
      "z": 23
    },
    "b": {
      "x": 4,
      "y": 13,
      "z": 24
    },
    "facing": 5,
    "approach": {
      "x": 5,
      "y": 13,
      "z": 23
    },
    "stallId": "retail_x31_y1_z18",
    "unitId": "s15C"
  },
  {
    "a": {
      "x": 9,
      "y": 13,
      "z": 26
    },
    "b": {
      "x": 10,
      "y": 13,
      "z": 26
    },
    "facing": 2,
    "approach": {
      "x": 9,
      "y": 13,
      "z": 25
    },
    "stallId": "retail_x31_y1_z20",
    "unitId": "s16A"
  },
  {
    "a": {
      "x": 7,
      "y": 13,
      "z": 23
    },
    "b": {
      "x": 7,
      "y": 13,
      "z": 24
    },
    "facing": 5,
    "approach": {
      "x": 8,
      "y": 13,
      "z": 23
    },
    "stallId": "retail_x31_y1_z20",
    "unitId": "s16B"
  },
  {
    "a": {
      "x": 9,
      "y": 13,
      "z": 23
    },
    "b": {
      "x": 9,
      "y": 13,
      "z": 24
    },
    "facing": 5,
    "approach": {
      "x": 10,
      "y": 13,
      "z": 23
    },
    "stallId": "retail_x31_y1_z20",
    "unitId": "s16C"
  },
  {
    "a": {
      "x": 18,
      "y": 20,
      "z": 17
    },
    "b": {
      "x": 19,
      "y": 20,
      "z": 17
    },
    "facing": 2,
    "approach": {
      "x": 18,
      "y": 20,
      "z": 16
    },
    "stallId": "retail_x22_y2_z15",
    "unitId": "s17A"
  },
  {
    "a": {
      "x": 17,
      "y": 20,
      "z": 8
    },
    "b": {
      "x": 17,
      "y": 20,
      "z": 9
    },
    "facing": 5,
    "approach": {
      "x": 18,
      "y": 20,
      "z": 8
    },
    "stallId": "retail_x22_y2_z15",
    "unitId": "s17B"
  },
  {
    "a": {
      "x": 24,
      "y": 20,
      "z": 7
    },
    "b": {
      "x": 25,
      "y": 20,
      "z": 7
    },
    "facing": 2,
    "approach": {
      "x": 24,
      "y": 20,
      "z": 6
    },
    "stallId": "retail_x22_y2_z15",
    "unitId": "s17C"
  },
  {
    "a": {
      "x": 18,
      "y": 20,
      "z": 4
    },
    "b": {
      "x": 18,
      "y": 20,
      "z": 5
    },
    "facing": 5,
    "approach": {
      "x": 19,
      "y": 20,
      "z": 4
    },
    "stallId": "retail_x24_y2_z15",
    "unitId": "s18A"
  },
  {
    "a": {
      "x": 20,
      "y": 20,
      "z": 18
    },
    "b": {
      "x": 20,
      "y": 20,
      "z": 19
    },
    "facing": 5,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 18
    },
    "stallId": "retail_x24_y2_z15",
    "unitId": "s18B"
  },
  {
    "a": {
      "x": 21,
      "y": 20,
      "z": 26
    },
    "b": {
      "x": 22,
      "y": 20,
      "z": 26
    },
    "facing": 2,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 25
    },
    "stallId": "retail_x24_y2_z15",
    "unitId": "s18C"
  },
  {
    "a": {
      "x": 20,
      "y": 20,
      "z": 10
    },
    "b": {
      "x": 20,
      "y": 20,
      "z": 11
    },
    "facing": 5,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 10
    },
    "stallId": "retail_x3_y1_z21",
    "unitId": "s19A"
  },
  {
    "a": {
      "x": 20,
      "y": 20,
      "z": 3
    },
    "b": {
      "x": 20,
      "y": 20,
      "z": 4
    },
    "facing": 5,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 3
    },
    "stallId": "retail_x3_y1_z21",
    "unitId": "s19B"
  },
  {
    "a": {
      "x": 20,
      "y": 20,
      "z": 21
    },
    "b": {
      "x": 20,
      "y": 20,
      "z": 22
    },
    "facing": 5,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 21
    },
    "stallId": "retail_x3_y1_z21",
    "unitId": "s19C"
  },
  {
    "a": {
      "x": 20,
      "y": 20,
      "z": 13
    },
    "b": {
      "x": 20,
      "y": 20,
      "z": 14
    },
    "facing": 5,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 13
    },
    "stallId": "retail_x3_y1_z24",
    "unitId": "s20A"
  },
  {
    "a": {
      "x": 20,
      "y": 20,
      "z": 6
    },
    "b": {
      "x": 20,
      "y": 20,
      "z": 7
    },
    "facing": 5,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 6
    },
    "stallId": "retail_x3_y1_z24",
    "unitId": "s20B"
  },
  {
    "a": {
      "x": 21,
      "y": 20,
      "z": 16
    },
    "b": {
      "x": 22,
      "y": 20,
      "z": 16
    },
    "facing": 2,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 15
    },
    "stallId": "retail_x3_y1_z24",
    "unitId": "s20C"
  },
  {
    "a": {
      "x": 13,
      "y": 20,
      "z": 3
    },
    "b": {
      "x": 14,
      "y": 20,
      "z": 3
    },
    "facing": 3,
    "approach": {
      "x": 13,
      "y": 20,
      "z": 4
    },
    "stallId": "job_owner_01",
    "unitId": "job_01"
  },
  {
    "a": {
      "x": 6,
      "y": 20,
      "z": 3
    },
    "b": {
      "x": 6,
      "y": 20,
      "z": 4
    },
    "facing": 5,
    "approach": {
      "x": 7,
      "y": 20,
      "z": 3
    },
    "stallId": "job_owner_02",
    "unitId": "job_02"
  },
  {
    "a": {
      "x": 24,
      "y": 20,
      "z": 21
    },
    "b": {
      "x": 25,
      "y": 20,
      "z": 21
    },
    "facing": 3,
    "approach": {
      "x": 24,
      "y": 20,
      "z": 22
    },
    "stallId": "job_owner_03",
    "unitId": "job_03"
  },
  {
    "a": {
      "x": 15,
      "y": 20,
      "z": 8
    },
    "b": {
      "x": 15,
      "y": 20,
      "z": 9
    },
    "facing": 4,
    "approach": {
      "x": 14,
      "y": 20,
      "z": 8
    },
    "stallId": "job_owner_04",
    "unitId": "job_04"
  },
  {
    "a": {
      "x": 17,
      "y": 20,
      "z": 22
    },
    "b": {
      "x": 18,
      "y": 20,
      "z": 22
    },
    "facing": 2,
    "approach": {
      "x": 17,
      "y": 20,
      "z": 21
    },
    "stallId": "job_owner_05",
    "unitId": "job_05"
  },
  {
    "a": {
      "x": 22,
      "y": 20,
      "z": 3
    },
    "b": {
      "x": 22,
      "y": 20,
      "z": 4
    },
    "facing": 4,
    "approach": {
      "x": 21,
      "y": 20,
      "z": 3
    },
    "stallId": "job_owner_06",
    "unitId": "job_06"
  },
  {
    "a": {
      "x": 26,
      "y": 20,
      "z": 22
    },
    "b": {
      "x": 27,
      "y": 20,
      "z": 22
    },
    "facing": 3,
    "approach": {
      "x": 26,
      "y": 20,
      "z": 23
    },
    "stallId": "job_owner_07",
    "unitId": "job_07"
  },
  {
    "a": {
      "x": 24,
      "y": 20,
      "z": 15
    },
    "b": {
      "x": 25,
      "y": 20,
      "z": 15
    },
    "facing": 3,
    "approach": {
      "x": 24,
      "y": 20,
      "z": 16
    },
    "stallId": "job_owner_08",
    "unitId": "job_08"
  },
  {
    "a": {
      "x": 26,
      "y": 20,
      "z": 24
    },
    "b": {
      "x": 27,
      "y": 20,
      "z": 24
    },
    "facing": 2,
    "approach": {
      "x": 26,
      "y": 20,
      "z": 23
    },
    "stallId": "job_owner_09",
    "unitId": "job_09"
  },
  {
    "a": {
      "x": 26,
      "y": 20,
      "z": 6
    },
    "b": {
      "x": 27,
      "y": 20,
      "z": 6
    },
    "facing": 2,
    "approach": {
      "x": 26,
      "y": 20,
      "z": 5
    },
    "stallId": "job_owner_10",
    "unitId": "job_10"
  },
  {
    "a": {
      "x": 5,
      "y": 13,
      "z": 9
    },
    "b": {
      "x": 6,
      "y": 13,
      "z": 9
    },
    "facing": 3,
    "approach": {
      "x": 5,
      "y": 13,
      "z": 10
    },
    "stallId": "job_owner_11",
    "unitId": "job_11"
  },
  {
    "a": {
      "x": 17,
      "y": 13,
      "z": 17
    },
    "b": {
      "x": 17,
      "y": 13,
      "z": 18
    },
    "facing": 4,
    "approach": {
      "x": 16,
      "y": 13,
      "z": 17
    },
    "stallId": "job_owner_12",
    "unitId": "job_12"
  },
  {
    "a": {
      "x": 31,
      "y": 13,
      "z": 7
    },
    "b": {
      "x": 31,
      "y": 13,
      "z": 8
    },
    "facing": 4,
    "approach": {
      "x": 30,
      "y": 13,
      "z": 7
    },
    "stallId": "job_owner_13",
    "unitId": "job_13"
  },
  {
    "a": {
      "x": 14,
      "y": 13,
      "z": 20
    },
    "b": {
      "x": 14,
      "y": 13,
      "z": 21
    },
    "facing": 5,
    "approach": {
      "x": 15,
      "y": 13,
      "z": 20
    },
    "stallId": "job_owner_14",
    "unitId": "job_14"
  },
  {
    "a": {
      "x": 19,
      "y": 13,
      "z": 3
    },
    "b": {
      "x": 20,
      "y": 13,
      "z": 3
    },
    "facing": 3,
    "approach": {
      "x": 19,
      "y": 13,
      "z": 4
    },
    "stallId": "job_owner_15",
    "unitId": "job_15"
  },
  {
    "a": {
      "x": 30,
      "y": 13,
      "z": 21
    },
    "b": {
      "x": 31,
      "y": 13,
      "z": 21
    },
    "facing": 2,
    "approach": {
      "x": 30,
      "y": 13,
      "z": 20
    },
    "stallId": "job_owner_16",
    "unitId": "job_16"
  },
  {
    "a": {
      "x": 31,
      "y": 13,
      "z": 18
    },
    "b": {
      "x": 31,
      "y": 13,
      "z": 19
    },
    "facing": 4,
    "approach": {
      "x": 30,
      "y": 13,
      "z": 18
    },
    "stallId": "job_owner_17",
    "unitId": "job_17"
  },
  {
    "a": {
      "x": 30,
      "y": 13,
      "z": 10
    },
    "b": {
      "x": 31,
      "y": 13,
      "z": 10
    },
    "facing": 2,
    "approach": {
      "x": 30,
      "y": 13,
      "z": 9
    },
    "stallId": "job_owner_18",
    "unitId": "job_18"
  },
  {
    "a": {
      "x": 10,
      "y": 13,
      "z": 9
    },
    "b": {
      "x": 11,
      "y": 13,
      "z": 9
    },
    "facing": 3,
    "approach": {
      "x": 10,
      "y": 13,
      "z": 10
    },
    "stallId": "job_owner_19",
    "unitId": "job_19"
  },
  {
    "a": {
      "x": 12,
      "y": 13,
      "z": 16
    },
    "b": {
      "x": 12,
      "y": 13,
      "z": 17
    },
    "facing": 4,
    "approach": {
      "x": 11,
      "y": 13,
      "z": 16
    },
    "stallId": "job_owner_20",
    "unitId": "job_20"
  }
];

const LANDING_ANCHORS = {
  floor13: { x: 4, y: 13, z: 6 },
  floor20: { x: 16, y: 20, z: 3 },
};

const SOLID_SUPPORT_TYPES = new Set([
  "minecraft:quartz_block",
  "minecraft:chiseled_quartz_block",
  "minecraft:quartz_pillar",
  "minecraft:iron_block",
]);

world.afterEvents.worldLoad.subscribe(() => {
  system.runTimeout(async () => {
    const receipt = {
      probe: "all-systems-geometry-probe-v2",
      timestamp: new Date().toISOString(),
      sourceStructureHash: "e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe",
      candidateRegistry: {
        stallPairsTarget: 60,
        jobPairsTarget: 20,
        totalPairsTarget: 80,
      },
      pairsQualifiedCount: 0,
      pairs: [],
      landingAnchors: {
        floor13Verified: false,
        floor20Verified: false,
      },
      crossUnitNoAliasVerified: false,
      joiningGapTest: {
        attempted: true,
        isolatedChestsDoNotMerge: false,
        detail: "",
      },
      invariants: {
        all160ChestsOnSolidSupport: false,
        allClearLids: false,
        all54SlotsDoubleChests: false,
        bidirectionalFirstLastSlotAliases: false,
        crossUnitNoAlias: false,
        landingAnchorsUnobstructed: false,
        joiningGapPreserved: false,
      },
      passed: false,
      errors: [],
      executionStatus: "DISPOSABLE_PROBE_STANDALONE_READY",
    };

    const dimension = world.getDimension("overworld");
    const manager = world.tickingAreaManager;
    const areaName = "economy_all_systems_probe";
    const baseOrigin = { x: 5000, y: 220, z: 5000 };

    try {
      // 1. Create dedicated ticking area around probe origin
      try {
        await manager.createTickingArea(areaName, {
          dimension,
          from: { x: baseOrigin.x - 16, y: baseOrigin.y - 5, z: baseOrigin.z - 16 },
          to: { x: baseOrigin.x + 48, y: baseOrigin.y + 40, z: baseOrigin.z + 48 },
        });
      } catch (areaErr) {
        // Area may already exist in reused test world
      }

      await waitTicks(5);

      // 2. Load and place namespaced bank structure at safe origin
      const structure = world.structureManager.get("economy:bank");
      if (!structure) {
        throw new Error("Structure economy:bank not found in structureManager");
      }
      world.structureManager.place(structure, dimension, baseOrigin);
      await waitTicks(10);

      // 3. Verify actual stair landing anchors in the placed structure
      const l13World = {
        x: baseOrigin.x + LANDING_ANCHORS.floor13.x,
        y: baseOrigin.y + LANDING_ANCHORS.floor13.y,
        z: baseOrigin.z + LANDING_ANCHORS.floor13.z,
      };
      const l20World = {
        x: baseOrigin.x + LANDING_ANCHORS.floor20.x,
        y: baseOrigin.y + LANDING_ANCHORS.floor20.y,
        z: baseOrigin.z + LANDING_ANCHORS.floor20.z,
      };

      const blockL13 = dimension.getBlock(l13World);
      const underL13 = dimension.getBlock({ x: l13World.x, y: l13World.y - 1, z: l13World.z });
      const overL13 = dimension.getBlock({ x: l13World.x, y: l13World.y + 1, z: l13World.z });
      const l13Ok =
        blockL13?.typeId === "minecraft:air" &&
        SOLID_SUPPORT_TYPES.has(underL13?.typeId) &&
        overL13?.typeId === "minecraft:air";
      receipt.landingAnchors.floor13Verified = l13Ok;

      const blockL20 = dimension.getBlock(l20World);
      const underL20 = dimension.getBlock({ x: l20World.x, y: l20World.y - 1, z: l20World.z });
      const overL20 = dimension.getBlock({ x: l20World.x, y: l20World.y + 1, z: l20World.z });
      const l20Ok =
        blockL20?.typeId === "minecraft:air" &&
        SOLID_SUPPORT_TYPES.has(underL20?.typeId) &&
        overL20?.typeId === "minecraft:air";
      receipt.landingAnchors.floor20Verified = l20Ok;

      if (!l13Ok || !l20Ok) {
        receipt.errors.push(`Landing anchor verification failed: F13=${l13Ok}, F20=${l20Ok}`);
      }

      // 4. Place all 160 chest blocks on their actual support inside the placed structure
      let allSupportsSolid = true;
      let allLidsClear = true;

      for (const pair of PAIR_REGISTRY) {
        const posA = { x: baseOrigin.x + pair.a.x, y: baseOrigin.y + pair.a.y, z: baseOrigin.z + pair.a.z };
        const posB = { x: baseOrigin.x + pair.b.x, y: baseOrigin.y + pair.b.y, z: baseOrigin.z + pair.b.z };
        const posApp = { x: baseOrigin.x + pair.approach.x, y: baseOrigin.y + pair.approach.y, z: baseOrigin.z + pair.approach.z };

        // Verify solid support below posA and posB
        const underA = dimension.getBlock({ x: posA.x, y: posA.y - 1, z: posA.z });
        const underB = dimension.getBlock({ x: posB.x, y: posB.y - 1, z: posB.z });
        if (!SOLID_SUPPORT_TYPES.has(underA?.typeId) || !SOLID_SUPPORT_TYPES.has(underB?.typeId)) {
          allSupportsSolid = false;
          receipt.errors.push(`Unsolid support under unit ${pair.unitId}: A=${underA?.typeId}, B=${underB?.typeId}`);
        }

        // Verify clear lids above posA and posB
        const overA = dimension.getBlock({ x: posA.x, y: posA.y + 1, z: posA.z });
        const overB = dimension.getBlock({ x: posB.x, y: posB.y + 1, z: posB.z });
        if (overA?.typeId !== "minecraft:air" || overB?.typeId !== "minecraft:air") {
          allLidsClear = false;
          receipt.errors.push(`Obstructed lid over unit ${pair.unitId}: A=${overA?.typeId}, B=${overB?.typeId}`);
        }

        // Verify approach block is air and supported
        const appBlock = dimension.getBlock(posApp);
        const underApp = dimension.getBlock({ x: posApp.x, y: posApp.y - 1, z: posApp.z });
        const overApp = dimension.getBlock({ x: posApp.x, y: posApp.y + 1, z: posApp.z });
        if (appBlock?.typeId !== "minecraft:air" || !SOLID_SUPPORT_TYPES.has(underApp?.typeId) || overApp?.typeId !== "minecraft:air") {
          receipt.errors.push(`Approach block invalid for unit ${pair.unitId} at (${posApp.x}, ${posApp.y}, ${posApp.z})`);
        }

        // Place chest block permutations
        dimension.getBlock(posA).setPermutation(
          BlockPermutation.resolve("minecraft:chest", { facing_direction: pair.facing })
        );
        dimension.getBlock(posB).setPermutation(
          BlockPermutation.resolve("minecraft:chest", { facing_direction: pair.facing })
        );
      }

      receipt.invariants.all160ChestsOnSolidSupport = allSupportsSolid;
      receipt.invariants.allClearLids = allLidsClear;

      // Allow double-chest block entities to link natively
      await waitTicks(10);

      // 5. Qualify all 80 pairs: 54 slots, bidirectional slot 0 & 53 aliases, cross-unit no-alias
      let all54Slots = true;
      let allBidirectionalAliases = true;
      let crossUnitOk = true;

      for (let idx = 0; idx < PAIR_REGISTRY.length; idx++) {
        const pair = PAIR_REGISTRY[idx];
        const posA = { x: baseOrigin.x + pair.a.x, y: baseOrigin.y + pair.a.y, z: baseOrigin.z + pair.a.z };
        const posB = { x: baseOrigin.x + pair.b.x, y: baseOrigin.y + pair.b.y, z: baseOrigin.z + pair.b.z };

        const blockA = dimension.getBlock(posA);
        const blockB = dimension.getBlock(posB);
        const invA = blockA?.getComponent("inventory")?.container;
        const invB = blockB?.getComponent("inventory")?.container;

        const record = {
          unitId: pair.unitId,
          stallId: pair.stallId,
          facing: pair.facing,
          sizes: [invA ? invA.size : -1, invB ? invB.size : -1],
          joined54: false,
          firstSlotAlias: false,
          lastSlotAlias: false,
        };

        if (invA && invB && invA.size === 54 && invB.size === 54) {
          record.joined54 = true;

          // Bidirectional alias test:
          // A -> write slot 0 -> read B slot 0
          const item0 = new ItemStack("minecraft:paper", 1);
          item0.nameTag = `tag-s0-${pair.unitId}`;
          invA.setItem(0, item0);
          const readB0 = invB.getItem(0);
          if (readB0 && readB0.nameTag === item0.nameTag) {
            record.firstSlotAlias = true;
          } else {
            allBidirectionalAliases = false;
          }

          // B -> write slot 53 -> read A slot 53
          const item53 = new ItemStack("minecraft:paper", 1);
          item53.nameTag = `tag-s53-${pair.unitId}`;
          invB.setItem(53, item53);
          const readA53 = invA.getItem(53);
          if (readA53 && readA53.nameTag === item53.nameTag) {
            record.lastSlotAlias = true;
          } else {
            allBidirectionalAliases = false;
          }

          // Cross-unit no-alias check against previous pair
          if (idx > 0) {
            const prevPair = PAIR_REGISTRY[idx - 1];
            const prevA = { x: baseOrigin.x + prevPair.a.x, y: baseOrigin.y + prevPair.a.y, z: baseOrigin.z + prevPair.a.z };
            const prevInv = dimension.getBlock(prevA)?.getComponent("inventory")?.container;
            if (prevInv) {
              const leaked0 = prevInv.getItem(0);
              const leaked53 = prevInv.getItem(53);
              if (leaked0?.nameTag === item0.nameTag || leaked53?.nameTag === item53.nameTag) {
                crossUnitOk = false;
                receipt.errors.push(`Cross-unit alias leak between ${pair.unitId} and ${prevPair.unitId}`);
              }
            }
          }

          // Cleanup test items
          invA.clearAll();
          invB.clearAll();
        } else {
          all54Slots = false;
          receipt.errors.push(`Double chest pair ${pair.unitId} failed 54-slot link`);
        }

        receipt.pairs.push(record);
      }

      receipt.pairsQualifiedCount = receipt.pairs.filter((p) => p.joined54 && p.firstSlotAlias && p.lastSlotAlias).length;
      receipt.crossUnitNoAliasVerified = crossUnitOk;
      receipt.invariants.all54SlotsDoubleChests = all54Slots && receipt.pairs.length === 80;
      receipt.invariants.bidirectionalFirstLastSlotAliases = allBidirectionalAliases && receipt.pairs.length === 80;
      receipt.invariants.crossUnitNoAlias = crossUnitOk;
      receipt.invariants.landingAnchorsUnobstructed = receipt.landingAnchors.floor13Verified && receipt.landingAnchors.floor20Verified;

      // 6. Generic 4-facings joining gap test (isolated test area)
      const gapA1 = { x: baseOrigin.x + 40, y: baseOrigin.y + 25, z: baseOrigin.z + 40 };
      const gapB1 = { x: gapA1.x + 1, y: gapA1.y, z: gapA1.z };
      const gapA2 = { x: gapB1.x + 2, y: gapA1.y, z: gapA1.z };
      const gapB2 = { x: gapA2.x + 1, y: gapA2.y, z: gapA2.z };

      for (const p of [gapA1, gapB1, gapA2, gapB2]) {
        dimension.getBlock({ x: p.x, y: p.y - 1, z: p.z }).setType("minecraft:quartz_block");
        dimension.getBlock({ x: p.x, y: p.y + 1, z: p.z }).setType("minecraft:air");
        dimension.getBlock(p).setPermutation(BlockPermutation.resolve("minecraft:chest", { facing_direction: 2 }));
      }
      dimension.getBlock({ x: gapB1.x + 1, y: gapA1.y, z: gapA1.z }).setType("minecraft:air");
      await waitTicks(6);

      const invGap1 = dimension.getBlock(gapA1)?.getComponent("inventory")?.container;
      const invGap2 = dimension.getBlock(gapA2)?.getComponent("inventory")?.container;
      if (invGap1 && invGap2 && invGap1.size === 54 && invGap2.size === 54) {
        const gapItem = new ItemStack("minecraft:paper", 1);
        gapItem.nameTag = "joining-gap-probe";
        invGap1.setItem(0, gapItem);
        if (!invGap2.getItem(0)) {
          receipt.joiningGapTest.isolatedChestsDoNotMerge = true;
          receipt.joiningGapTest.detail = "Isolated pairs separated by 1 air block did not merge";
        } else {
          receipt.joiningGapTest.isolatedChestsDoNotMerge = false;
          receipt.joiningGapTest.detail = "Cross-pair slot leak detected";
          receipt.errors.push("joining_gap_cross_leak");
        }
        invGap1.clearAll();
        invGap2.clearAll();
      }
      receipt.invariants.joiningGapPreserved = receipt.joiningGapTest.isolatedChestsDoNotMerge;

      receipt.passed =
        receipt.invariants.all160ChestsOnSolidSupport &&
        receipt.invariants.allClearLids &&
        receipt.invariants.all54SlotsDoubleChests &&
        receipt.invariants.bidirectionalFirstLastSlotAliases &&
        receipt.invariants.crossUnitNoAlias &&
        receipt.invariants.landingAnchorsUnobstructed &&
        receipt.invariants.joiningGapPreserved &&
        receipt.pairsQualifiedCount === 80 &&
        receipt.errors.length === 0;
    } catch (err) {
      receipt.errors.push(String(err));
      receipt.passed = false;
    } finally {
      try {
        manager.removeTickingArea(areaName);
      } catch {}
      console.warn(`${RECEIPT_PREFIX} ${JSON.stringify(receipt)}`);
    }
  }, 20);
});
