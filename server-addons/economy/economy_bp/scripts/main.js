// server-addons/economy/src/main.ts
import { system as system12, world as world13 } from "@minecraft/server";

// server-addons/economy/src/gameplay/storage_builder.ts
import { world as world2, system, PlayerPermissionLevel } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";

// server-addons/economy/src/runtime/layout.ts
var BANK_LAYOUT = {
  "verified": true,
  "name": "economy:bank_empty",
  "structureHash": "2c5f18278afa3ecd7c02190899827fa480239550ae0532ba2dfd22b13023e2b7",
  "dimensions": {
    "width": 33,
    "height": 32,
    "length": 37
  },
  "centroidOffset": {
    "x": 16,
    "y": 0,
    "z": 18
  },
  "shulkers": [
    {
      "id": "retail_x3_y1_z15",
      "x": 3,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x3_y1_z17",
      "x": 3,
      "y": 1,
      "z": 17,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 17
      }
    },
    {
      "id": "retail_x3_y1_z18",
      "x": 3,
      "y": 1,
      "z": 18,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 18
      }
    },
    {
      "id": "retail_x3_y1_z20",
      "x": 3,
      "y": 1,
      "z": 20,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 3,
        "y": 2,
        "z": 20
      }
    },
    {
      "id": "retail_x5_y1_z15",
      "x": 5,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 5,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x6_y1_z15",
      "x": 6,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 6,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x8_y1_z15",
      "x": 8,
      "y": 1,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 8,
        "y": 2,
        "z": 15
      }
    },
    {
      "id": "retail_x9_y1_z16",
      "x": 9,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 9,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x13_y1_z16",
      "x": 13,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 13,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x17_y1_z26",
      "x": 17,
      "y": 1,
      "z": 26,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 17,
        "y": 2,
        "z": 26
      }
    },
    {
      "id": "retail_x21_y1_z16",
      "x": 21,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 21,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x29_y1_z16",
      "x": 29,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 29,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x31_y1_z16",
      "x": 31,
      "y": 1,
      "z": 16,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 16
      }
    },
    {
      "id": "retail_x31_y1_z17",
      "x": 31,
      "y": 1,
      "z": 17,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 17
      }
    },
    {
      "id": "retail_x31_y1_z18",
      "x": 31,
      "y": 1,
      "z": 18,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 18
      }
    },
    {
      "id": "retail_x31_y1_z20",
      "x": 31,
      "y": 1,
      "z": 20,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 31,
        "y": 2,
        "z": 20
      }
    },
    {
      "id": "retail_x22_y2_z15",
      "x": 22,
      "y": 2,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 22,
        "y": 3,
        "z": 15
      }
    },
    {
      "id": "retail_x24_y2_z15",
      "x": 24,
      "y": 2,
      "z": 15,
      "blockType": "economy:market_stall",
      "sign": {
        "x": 24,
        "y": 3,
        "z": 15
      }
    },
    {
      "id": "retail_x3_y1_z21",
      "x": 3,
      "y": 1,
      "z": 21,
      "blockType": "economy:market_stall"
    },
    {
      "id": "retail_x3_y1_z24",
      "x": 3,
      "y": 1,
      "z": 24,
      "blockType": "economy:market_stall"
    }
  ],
  "tellers": [
    {
      "typeId": "economy:teller",
      "x": 16.5,
      "y": 2,
      "z": 15.5
    }
  ],
  "displays": [
    {
      "typeId": "economy:display",
      "x": 16.5,
      "y": 4,
      "z": 15.5
    }
  ],
  "terminals": [
    {
      "typeId": "minecraft:enchanting_table",
      "x": 29,
      "y": 1,
      "z": 4
    }
  ],
  "overlay": [
    {
      "x": 3,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 17,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 17,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 18,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 18,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 20,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 2,
      "z": 20,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 5,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 5,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 6,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 6,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 8,
      "y": 1,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 8,
      "y": 2,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 9,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 9,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 13,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 13,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 17,
      "y": 1,
      "z": 26,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 17,
      "y": 2,
      "z": 26,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 2
      }
    },
    {
      "x": 21,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 21,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 29,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 29,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 3
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 16,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 16,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 17,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 17,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 18,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 18,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 31,
      "y": 1,
      "z": 20,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 31,
      "y": 2,
      "z": 20,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 22,
      "y": 2,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 22,
      "y": 3,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 5
      }
    },
    {
      "x": 24,
      "y": 2,
      "z": 15,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 24,
      "y": 3,
      "z": 15,
      "typeId": "minecraft:wall_sign",
      "states": {
        "facing_direction": 4
      }
    },
    {
      "x": 3,
      "y": 1,
      "z": 21,
      "typeId": "economy:market_stall",
      "states": {}
    },
    {
      "x": 3,
      "y": 1,
      "z": 24,
      "typeId": "economy:market_stall",
      "states": {}
    }
  ],
  "layoutVersion": 2,
  "storagePairs": [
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
    }
  ],
  "staffMinY": 6,
  "sourceStructureHash": "e572d384b4d7a72a5527d0adaa2b883e446587729bdf7c2912fbfebbd0f3cfbe",
  "registrationAnchors": [
    {
      "x": 2,
      "y": 0,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 0,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 0,
      "z": 34,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 0,
      "z": 34,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 12,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 12,
      "z": 26,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 2,
      "y": 19,
      "z": 2,
      "typeId": "minecraft:quartz_block"
    },
    {
      "x": 30,
      "y": 19,
      "z": 26,
      "typeId": "minecraft:quartz_block"
    }
  ]
};

// server-addons/economy/src/runtime/bank_storage.ts
import { world, BlockPermutation } from "@minecraft/server";

// server-addons/economy/src/core/ports.ts
var EscrowCapacityError = class extends Error {
  constructor(message = "All 162 slots assigned to this stall are occupied or reserved") {
    super(message);
    this.name = "EscrowCapacityError";
  }
};

// server-addons/economy/src/core/types.ts
var DEFAULT_ECONOMY_CONFIG = {
  maxBalanceCoins: 2e9,
  minPriceCoins: 1,
  maxPriceCoins: 9999,
  maxLotsPerStall: 20,
  maxStallsPerAccount: 1,
  diamondToCoinRate: 10,
  maxShardBytes: 3e4,
  maxAuditLogEntries: 100,
  maxDisplayNameLength: 32,
  maxRecoveriesPerAccount: 50,
  maxTotalRecoveries: 1e3
};
var EconomyError = class extends Error {
  constructor(code, message, context) {
    super(message);
    this.code = code;
    this.context = context;
    this.name = "EconomyError";
  }
};
function ok(value) {
  return { ok: true, value };
}
function fail(code, message, context) {
  return { ok: false, error: new EconomyError(code, message, context) };
}

// server-addons/economy/src/core/storage.ts
var CURRENT_SCHEMA_VERSION = 2;
function computeChecksum(str) {
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ code & 255, 16777619);
    h2 = Math.imul(h2 ^ code >> 8 & 255, 1540483477);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
function utf8ByteLength(str) {
  let s = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 127) s += 1;
    else if (code <= 2047) s += 2;
    else if (code >= 55296 && code <= 56319) {
      s += 4;
      i++;
    } else s += 3;
  }
  return s;
}
var StorageManager = class {
  constructor(storagePort, config) {
    this.storagePort = storagePort;
    this.config = config;
  }
  loadAll() {
    const allKeys = this.storagePort.listShardKeys("econ_");
    for (const key of allKeys) {
      if (key === "econ_meta") continue;
      const raw = this.storagePort.loadShard(key);
      if (raw !== null) {
        try {
          JSON.parse(raw);
        } catch (err) {
          throw new EconomyError(
            "CORRUPTED_DATA",
            `Shard '${key}' contains malformed JSON: ${String(err)}`
          );
        }
      }
    }
    const metaRaw = this.storagePort.loadShard("econ_meta");
    if (metaRaw === null) {
      return null;
    }
    let meta;
    try {
      meta = JSON.parse(metaRaw);
    } catch (err) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Meta shard 'econ_meta' is malformed JSON: ${String(err)}`
      );
    }
    if (typeof meta !== "object" || meta === null) {
      throw new EconomyError("CORRUPTED_DATA", "Meta shard 'econ_meta' is not an object");
    }
    if (meta.schemaVersion !== 1 && meta.schemaVersion !== CURRENT_SCHEMA_VERSION) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Unsupported schema version ${meta.schemaVersion}; expected ${CURRENT_SCHEMA_VERSION}`
      );
    }
    if (!Number.isSafeInteger(meta.generation) || meta.generation < 0) {
      throw new EconomyError("CORRUPTED_DATA", `Invalid generation in meta: ${meta.generation}`);
    }
    if (!Number.isSafeInteger(meta.reserveDiamonds) || meta.reserveDiamonds < 0) {
      throw new EconomyError(
        "CORRUPTED_DATA",
        `Invalid reserveDiamonds in meta: ${meta.reserveDiamonds}`
      );
    }
    const shardBytesUsage = {
      econ_meta: utf8ByteLength(metaRaw)
    };
    const categories = [
      ["econ_acc", meta.accountShardCount],
      ["econ_stl", meta.stallShardCount],
      ["econ_lot", meta.lotShardCount],
      ["econ_rec", meta.recoveryShardCount],
      ["econ_op", meta.opShardCount]
    ];
    for (const [prefix, count] of categories) {
      if (!Number.isSafeInteger(count) || count < 0 || count > allKeys.length) {
        throw new EconomyError("CORRUPTED_DATA", `Invalid shard count for ${prefix}`);
      }
    }
    if (meta.shards !== void 0 && !Array.isArray(meta.shards)) throw new EconomyError("CORRUPTED_DATA", "Invalid shard descriptors");
    if (meta.schemaVersion === 2 && (!Array.isArray(meta.shards) || !meta.metaChecksum)) {
      throw new EconomyError("CORRUPTED_DATA", "Version 2 requires checksummed shard descriptors");
    }
    if (meta.metaChecksum !== void 0 && (!Array.isArray(meta.shards) || meta.metaChecksum !== computeChecksum(JSON.stringify(meta.shards)))) {
      throw new EconomyError("CORRUPTED_DATA", "Shard descriptor checksum mismatch");
    }
    if (Array.isArray(meta.shards)) {
      const expected = /* @__PURE__ */ new Set();
      for (const [prefix, count] of categories) for (let i = 0; i < count; i++) expected.add(`${prefix}_g${meta.generation}_${i}`);
      if (meta.shards.length !== expected.size) throw new EconomyError("CORRUPTED_DATA", "Shard descriptor count mismatch");
      for (const desc of meta.shards) {
        if (!desc || !expected.delete(desc.key) || !Number.isSafeInteger(desc.byteLength) || desc.byteLength < 0 || typeof desc.checksum !== "string") {
          throw new EconomyError("CORRUPTED_DATA", "Invalid or duplicate shard descriptor");
        }
        const raw = this.storagePort.loadShard(desc.key);
        if (raw === null) throw new EconomyError("CORRUPTED_DATA", `Missing expected referenced shard '${desc.key}' for generation ${meta.generation}`);
        if (utf8ByteLength(raw) !== desc.byteLength || computeChecksum(raw) !== desc.checksum) {
          throw new EconomyError("CORRUPTED_DATA", `Checksum or byte length mismatch on shard '${desc.key}'`);
        }
      }
    }
    const accounts = this.loadCategoryShards(
      "econ_acc",
      meta.generation,
      meta.accountShardCount,
      shardBytesUsage,
      (item) => this.validateAccountRecord(item, meta.schemaVersion),
      meta.shards
    );
    const stalls = this.loadCategoryShards(
      "econ_stl",
      meta.generation,
      meta.stallShardCount,
      shardBytesUsage,
      (item) => this.validateStallRecord(item, meta.schemaVersion),
      meta.shards
    );
    const lots = this.loadCategoryShards(
      "econ_lot",
      meta.generation,
      meta.lotShardCount,
      shardBytesUsage,
      (item) => this.validateLotRecord(item, meta.schemaVersion),
      meta.shards
    );
    const recoveries = this.loadCategoryShards(
      "econ_rec",
      meta.generation,
      meta.recoveryShardCount,
      shardBytesUsage,
      (item) => this.validateQuarantineRecord(item, meta.schemaVersion),
      meta.shards
    );
    const operations = this.loadCategoryShards(
      "econ_op",
      meta.generation,
      meta.opShardCount,
      shardBytesUsage,
      (item) => this.validateOperationRecord(item, meta.schemaVersion),
      meta.shards
    );
    for (const ids of [
      accounts.map((r) => r.accountId),
      stalls.map((r) => r.stallId),
      lots.map((r) => r.lotId),
      recoveries.map((r) => r.recoveryId),
      operations.map((r) => r.opId)
    ]) {
      if (new Set(ids).size !== ids.length) throw new EconomyError("CORRUPTED_DATA", "Duplicate persisted record identity");
    }
    return {
      schemaVersion: meta.schemaVersion,
      generation: meta.generation,
      reserveDiamonds: meta.reserveDiamonds,
      bankCommission: meta.bankCommission,
      accounts,
      stalls,
      lots,
      recoveries,
      operations,
      shardBytesUsage
    };
  }
  saveAll(data) {
    const shardBytesUsage = {};
    const shardDescriptors = [];
    const generation = data.generation;
    const accountShardCount = this.saveCategoryShards(
      "econ_acc",
      generation,
      data.accounts,
      shardBytesUsage,
      shardDescriptors
    );
    const stallShardCount = this.saveCategoryShards(
      "econ_stl",
      generation,
      data.stalls,
      shardBytesUsage,
      shardDescriptors
    );
    const lotShardCount = this.saveCategoryShards(
      "econ_lot",
      generation,
      data.lots,
      shardBytesUsage,
      shardDescriptors
    );
    const recoveryShardCount = this.saveCategoryShards(
      "econ_rec",
      generation,
      data.recoveries,
      shardBytesUsage,
      shardDescriptors
    );
    const opShardCount = this.saveCategoryShards(
      "econ_op",
      generation,
      data.operations,
      shardBytesUsage,
      shardDescriptors
    );
    const meta = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      generation,
      reserveDiamonds: data.reserveDiamonds,
      bankCommission: data.bankCommission,
      accountShardCount,
      stallShardCount,
      lotShardCount,
      recoveryShardCount,
      opShardCount,
      shards: shardDescriptors,
      metaChecksum: computeChecksum(JSON.stringify(shardDescriptors))
    };
    const metaRaw = JSON.stringify(meta);
    this.storagePort.saveShard("econ_meta", metaRaw);
    if (this.storagePort.loadShard("econ_meta") !== metaRaw) throw new EconomyError("STORAGE_ERROR", "Meta write read-back mismatch");
    shardBytesUsage["econ_meta"] = utf8ByteLength(metaRaw);
    this.cleanupOldGenerations(generation - 2);
    return shardBytesUsage;
  }
  loadCategoryShards(prefix, generation, shardCount, shardBytesUsage, validator, explicitDescriptors) {
    const items = [];
    let keys = [];
    if (explicitDescriptors && explicitDescriptors.length > 0) {
      keys = explicitDescriptors.filter((d) => d.key.startsWith(`${prefix}_g${generation}_`)).map((d) => d.key);
    }
    if (keys.length === 0) {
      for (let i = 0; i < shardCount; i++) {
        const genKey = `${prefix}_g${generation}_${i}`;
        const legacyKey = `${prefix}_${i}`;
        if (this.storagePort.loadShard(genKey) !== null) {
          keys.push(genKey);
        } else {
          keys.push(legacyKey);
        }
      }
    }
    for (const key of keys) {
      const raw = this.storagePort.loadShard(key);
      if (raw === null) {
        throw new EconomyError(
          "CORRUPTED_DATA",
          `Missing expected shard '${key}' (declared count: ${shardCount})`
        );
      }
      shardBytesUsage[key] = utf8ByteLength(raw);
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new EconomyError(
          "CORRUPTED_DATA",
          `Shard '${key}' contains malformed JSON: ${String(err)}`
        );
      }
      if (!Array.isArray(parsed)) {
        throw new EconomyError("CORRUPTED_DATA", `Shard '${key}' is not an array`);
      }
      for (const item of parsed) {
        items.push(validator(item));
      }
    }
    return items;
  }
  saveCategoryShards(prefix, generation, items, shardBytesUsage, shardDescriptors) {
    const chunks = [];
    let currentChunk = [];
    for (const item of items) {
      if (utf8ByteLength(JSON.stringify([item])) > this.config.maxShardBytes) {
        throw new EconomyError("STORAGE_ERROR", `Single item in category '${prefix}' exceeds maxShardBytes`);
      }
      currentChunk.push(item);
      const testJson = JSON.stringify(currentChunk);
      const bytes = utf8ByteLength(testJson);
      if (bytes > this.config.maxShardBytes) {
        currentChunk.pop();
        if (currentChunk.length === 0) {
          throw new EconomyError(
            "STORAGE_ERROR",
            `Single item in category '${prefix}' exceeds maxShardBytes (${bytes} > ${this.config.maxShardBytes})`
          );
        }
        chunks.push(currentChunk);
        currentChunk = [item];
      }
    }
    if (currentChunk.length > 0 || chunks.length === 0) {
      chunks.push(currentChunk);
    }
    for (let i = 0; i < chunks.length; i++) {
      const key = `${prefix}_g${generation}_${i}`;
      const raw = JSON.stringify(chunks[i]);
      this.storagePort.saveShard(key, raw);
      if (this.storagePort.loadShard(key) !== raw) throw new EconomyError("STORAGE_ERROR", `Shard '${key}' write read-back mismatch`);
      const byteLen = utf8ByteLength(raw);
      const chk = computeChecksum(raw);
      shardBytesUsage[key] = byteLen;
      shardDescriptors.push({ key, byteLength: byteLen, checksum: chk });
    }
    return chunks.length;
  }
  cleanupOldGenerations(maxRetainedOldGen) {
    if (maxRetainedOldGen < 1) return;
    const allKeys = this.storagePort.listShardKeys("econ_");
    const genRegex = /^econ_[a-z]+_g(\d+)_\d+$/;
    for (const key of allKeys) {
      const match = genRegex.exec(key);
      if (match) {
        const gen = parseInt(match[1], 10);
        if (gen <= maxRetainedOldGen) {
          this.storagePort.deleteShard(key);
        }
      }
    }
  }
  validateAccountRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid account record: not an object");
    }
    const rec = val;
    if (typeof rec.accountId !== "string" || rec.accountId.length === 0) {
      throw new EconomyError("CORRUPTED_DATA", "Account record missing accountId");
    }
    if (typeof rec.coins !== "number" || !Number.isSafeInteger(rec.coins) || rec.coins < 0 || rec.coins > 2e9) {
      throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid coins: ${rec.coins}`);
    }
    if (typeof rec.revision !== "number" || !Number.isSafeInteger(rec.revision) || rec.revision < 0) {
      throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid revision`);
    }
    const pendingCoins = schemaVersion === 1 ? 0 : rec.pendingCoins;
    const lifetimeSalesCoins = schemaVersion === 1 ? 0 : rec.lifetimeSalesCoins;
    const salesTrackedSince = schemaVersion === 1 ? Date.now() : rec.salesTrackedSince;
    for (const [name, value] of Object.entries({ pendingCoins, lifetimeSalesCoins, salesTrackedSince })) {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new EconomyError("CORRUPTED_DATA", `Account ${rec.accountId} has invalid ${name}`);
    }
    if (rec.coins + pendingCoins > this.config.maxBalanceCoins) throw new EconomyError("CORRUPTED_DATA", "Combined account balance exceeds cap");
    return {
      accountId: rec.accountId,
      pendingCoins,
      lifetimeSalesCoins,
      salesTrackedSince,
      displayName: typeof rec.displayName === "string" ? rec.displayName : rec.accountId,
      coins: rec.coins,
      revision: rec.revision,
      firstListingMilestonePending: Boolean(rec.firstListingMilestonePending),
      hasListedBefore: Boolean(rec.hasListedBefore),
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateStallRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid stall record");
    }
    const rec = val;
    if (typeof rec.stallId !== "string" || typeof rec.ownerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Stall record missing stallId or ownerAccountId");
    }
    if (!Array.isArray(rec.lotIds)) {
      throw new EconomyError("CORRUPTED_DATA", `Stall ${rec.stallId} lotIds must be an array`);
    }
    if (schemaVersion === 2 && (!["ACTIVE", "DRAINING"].includes(rec.status) || !Number.isSafeInteger(rec.revision) || rec.revision < 0 || rec.stallId.length === 0 || rec.ownerAccountId.length === 0 || rec.lotIds.some((id) => typeof id !== "string" || id.length === 0) || new Set(rec.lotIds).size !== rec.lotIds.length)) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 stall ${rec.stallId}`);
    return {
      status: rec.status === "DRAINING" ? "DRAINING" : "ACTIVE",
      stallId: rec.stallId,
      ownerAccountId: rec.ownerAccountId,
      displayName: typeof rec.displayName === "string" ? rec.displayName : rec.stallId,
      location: rec.location ?? { dimension: "overworld", x: 0, y: 0, z: 0 },
      revision: typeof rec.revision === "number" ? rec.revision : 1,
      lotIds: rec.lotIds,
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateLotRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid lot record");
    }
    const rec = val;
    if (typeof rec.lotId !== "string" || typeof rec.stallId !== "string" || typeof rec.sellerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Lot record missing IDs");
    }
    if (typeof rec.priceCoins !== "number" || !Number.isSafeInteger(rec.priceCoins) || rec.priceCoins < 1 || rec.priceCoins > 9999) {
      throw new EconomyError("CORRUPTED_DATA", `Lot ${rec.lotId} has invalid price: ${rec.priceCoins}`);
    }
    if (typeof rec.count !== "number" || !Number.isSafeInteger(rec.count) || rec.count < 1) {
      throw new EconomyError("CORRUPTED_DATA", `Lot ${rec.lotId} has invalid count: ${rec.count}`);
    }
    if (schemaVersion === 2 && (!["ACTIVE", "SOLD", "DELISTED", "FORECLOSED"].includes(rec.status) || !Number.isSafeInteger(rec.revision) || rec.revision < 0 || !rec.lotId || !rec.stallId || !rec.sellerAccountId || typeof rec.escrowSlotKey !== "string" || !rec.escrowSlotKey)) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 lot ${rec.lotId}`);
    return {
      lotId: rec.lotId,
      stallId: rec.stallId,
      sellerAccountId: rec.sellerAccountId,
      priceCoins: rec.priceCoins,
      count: rec.count,
      escrowSlotKey: typeof rec.escrowSlotKey === "string" ? rec.escrowSlotKey : `esc_${rec.lotId}`,
      itemPreview: rec.itemPreview ?? { typeId: "unknown", amount: rec.count },
      revision: typeof rec.revision === "number" ? rec.revision : 1,
      status: rec.status ?? "ACTIVE",
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now()
    };
  }
  validateQuarantineRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid quarantine record");
    }
    const rec = val;
    if (typeof rec.recoveryId !== "string" || typeof rec.ownerAccountId !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Quarantine record missing recoveryId or ownerAccountId");
    }
    const validStatuses = ["PENDING", "CLAIMED", "WRITTEN_OFF", "BLOCKED"];
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status) || !rec.recoveryId || !rec.ownerAccountId || !Number.isSafeInteger(rec.count) || rec.count < 1 || rec.originStallId !== void 0 && (typeof rec.originStallId !== "string" || !rec.originStallId))) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 recovery ${rec.recoveryId}`);
    const status = validStatuses.includes(rec.status) ? rec.status : "PENDING";
    return {
      recoveryId: rec.recoveryId,
      originStallId: rec.originStallId,
      ownerAccountId: rec.ownerAccountId,
      opId: typeof rec.opId === "string" ? rec.opId : "",
      escrowSlotKey: typeof rec.escrowSlotKey === "string" ? rec.escrowSlotKey : "",
      itemPreview: rec.itemPreview ?? { typeId: "unknown", amount: 1 },
      count: typeof rec.count === "number" ? rec.count : 1,
      reason: typeof rec.reason === "string" ? rec.reason : "unknown",
      status,
      createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
      claimedAt: rec.claimedAt
    };
  }
  validateOperationRecord(val, schemaVersion) {
    if (typeof val !== "object" || val === null) {
      throw new EconomyError("CORRUPTED_DATA", "Invalid operation record");
    }
    const rec = val;
    if (typeof rec.opId !== "string" || typeof rec.type !== "string") {
      throw new EconomyError("CORRUPTED_DATA", "Operation record missing opId or type");
    }
    const validStatuses = ["COMMITTED", "FAILED", "QUARANTINED", "PENDING"];
    const validTypes = [
      "COLLECT_EARNINGS",
      "DEPOSIT",
      "WITHDRAW",
      "CLAIM_STALL",
      "RENAME_STALL",
      "ABANDON_STALL",
      "FORECLOSE_STALL",
      "LIST",
      "REPRICE",
      "DELIST",
      "BUY",
      "RECOVERY_CLAIM",
      "ADMIN_GIVE",
      "ADMIN_TAKE",
      "COMMISSION_BANK",
      "DECOMMISSION_BANK"
    ];
    if (schemaVersion === 2 && (!validStatuses.includes(rec.status) || !validTypes.includes(rec.type) || !rec.opId || !Number.isSafeInteger(rec.generation) || rec.generation < 0 || !Array.isArray(rec.affectedAccounts) || rec.affectedAccounts.some((id) => typeof id !== "string" || !id))) throw new EconomyError("CORRUPTED_DATA", `Invalid version 2 operation ${rec.opId}`);
    const status = validStatuses.includes(rec.status) ? rec.status : "COMMITTED";
    return {
      opId: rec.opId,
      type: rec.type,
      status,
      initiatorAccountId: typeof rec.initiatorAccountId === "string" ? rec.initiatorAccountId : "system",
      timestamp: typeof rec.timestamp === "number" ? rec.timestamp : Date.now(),
      details: typeof rec.details === "object" && rec.details !== null ? rec.details : {},
      affectedAccounts: Array.isArray(rec.affectedAccounts) ? rec.affectedAccounts : [],
      beforeRevisions: typeof rec.beforeRevisions === "object" && rec.beforeRevisions !== null ? rec.beforeRevisions : {},
      afterRevisions: typeof rec.afterRevisions === "object" && rec.afterRevisions !== null ? rec.afterRevisions : {},
      generation: typeof rec.generation === "number" ? rec.generation : 0,
      failureReason: rec.failureReason
    };
  }
};

// server-addons/economy/src/core/registered_storage.ts
var RegisteredStorage = class {
  constructor(store, bankId, units, container, clone, fingerprint) {
    this.store = store;
    this.bankId = bankId;
    this.units = units;
    this.container = container;
    this.clone = clone;
    this.fingerprint = fingerprint;
    if (!bankId || units.length !== 60 || new Set(units.map((u) => u.unitId)).size !== 60) throw new Error("Bank requires 60 unique storage units");
    const counts = /* @__PURE__ */ new Map();
    for (const u of units) {
      if (!u.stallId || !u.unitId) throw new Error("Missing storage identity");
      counts.set(u.stallId, (counts.get(u.stallId) ?? 0) + 1);
    }
    if (counts.size !== 20 || [...counts.values()].some((n) => n !== 3)) throw new Error("Bank requires three units per each of 20 stalls");
  }
  journals = /* @__PURE__ */ new Map();
  bindings = /* @__PURE__ */ new Map();
  loaded = false;
  failed = false;
  journalKey(unit) {
    return `stock_${this.bankId}_${unit.unitId}`;
  }
  load() {
    if (this.failed) throw new Error("Stock journal held after persistence failure");
    if (this.loaded) return;
    const journals = /* @__PURE__ */ new Map();
    const bindings = /* @__PURE__ */ new Map();
    const keys = /* @__PURE__ */ new Set();
    for (const unit of this.units) {
      const raw = this.store.loadShard(this.journalKey(unit));
      if (raw !== null && utf8ByteLength(raw) > 3e4) throw new Error("Stock unit journal exceeds byte limit");
      const journal = raw === null ? { version: 1, bankId: this.bankId, unitId: unit.unitId, records: [] } : JSON.parse(raw);
      if (!journal || journal.version !== 1 || journal.bankId !== this.bankId || journal.unitId !== unit.unitId || !Array.isArray(journal.records) || journal.records.length > 54) throw new Error("Invalid stock journal identity");
      const slots = /* @__PURE__ */ new Set();
      for (const r of journal.records) {
        if (!r || typeof r.key !== "string" || !r.key || keys.has(r.key) || !Number.isInteger(r.slot) || r.slot < 0 || r.slot >= 54 || slots.has(r.slot) || !["RESERVED", "WRITE_INTENT", "STORED", "TAKE_INTENT", "WITHDRAWN"].includes(r.phase)) throw new Error("Invalid or duplicate stock binding");
        if (["WRITE_INTENT", "STORED", "TAKE_INTENT"].includes(r.phase) && typeof r.fingerprint !== "string") throw new Error("Stock evidence missing");
        keys.add(r.key);
        slots.add(r.slot);
        bindings.set(r.key, { unit, record: r });
      }
      journals.set(unit.unitId, journal);
    }
    for (const [id, journal] of journals) this.journals.set(id, journal);
    for (const [key, binding] of bindings) this.bindings.set(key, binding);
    this.loaded = true;
  }
  save(unit) {
    try {
      const raw = JSON.stringify(this.journals.get(unit.unitId));
      if (utf8ByteLength(raw) > 3e4) throw new Error("Stock unit journal exceeds byte limit");
      this.store.saveShard(this.journalKey(unit), raw);
      if (this.store.loadShard(this.journalKey(unit)) !== raw) throw new Error("Stock journal read-back mismatch");
    } catch (error) {
      this.failed = true;
      throw error;
    }
  }
  getContainer(unit) {
    const result = this.container(unit);
    if (result.size !== 54) throw new Error("Storage pair must expose one joined 54-slot container");
    return result;
  }
  binding(key) {
    this.load();
    const value = this.bindings.get(key);
    if (!value) throw new Error(`Missing stock reservation ${key}`);
    return value;
  }
  reserve(key, stallId) {
    if (!key || typeof key !== "string") throw new Error("Missing stock reservation key");
    this.load();
    if (this.bindings.has(key)) throw new Error("Duplicate stock reservation");
    const units = this.units.filter((u) => u.stallId === stallId);
    if (units.length !== 3) throw new Error("Unknown stall storage domain");
    for (const unit of units) {
      const journal = this.journals.get(unit.unitId);
      const c = this.getContainer(unit);
      const reserved = new Set(journal.records.map((r) => r.slot));
      for (let slot = 0; slot < 54; slot++) {
        if (reserved.has(slot) || c.getItem(slot) !== void 0) continue;
        const record = { key, slot, phase: "RESERVED" };
        journal.records.push(record);
        this.save(unit);
        this.bindings.set(key, { unit, record });
        return;
      }
    }
    throw new EscrowCapacityError();
  }
  deposit(key, item) {
    const { unit, record } = this.binding(key);
    const c = this.getContainer(unit);
    if (!["RESERVED", "WITHDRAWN"].includes(record.phase) || c.getItem(record.slot) !== void 0) throw new Error("Stock deposit would overwrite occupied or uncertain slot");
    record.fingerprint = this.fingerprint(item);
    record.phase = "WRITE_INTENT";
    this.save(unit);
    c.setItem(record.slot, this.clone(item));
    const written = c.getItem(record.slot);
    if (written === void 0 || this.fingerprint(written) !== record.fingerprint) throw new Error("Stock write verification failed");
    record.phase = "STORED";
    this.save(unit);
  }
  peek(key) {
    this.load();
    const binding = this.bindings.get(key);
    if (!binding) return void 0;
    const { unit, record } = binding;
    const item = this.getContainer(unit).getItem(record.slot);
    if (record.phase === "STORED") {
      if (item === void 0 || this.fingerprint(item) !== record.fingerprint) throw new Error("Missing or altered physical stock");
      return this.clone(item);
    }
    if (record.phase === "WRITE_INTENT" || record.phase === "TAKE_INTENT" || item !== void 0) throw new Error("Stock effect uncertain; reconciliation required");
    return void 0;
  }
  withdraw(key) {
    const { unit, record } = this.binding(key);
    const item = this.peek(key);
    if (item === void 0 || record.phase !== "STORED") throw new Error("Stock is not available for withdrawal");
    const c = this.getContainer(unit);
    record.phase = "TAKE_INTENT";
    this.save(unit);
    c.setItem(record.slot, void 0);
    if (c.getItem(record.slot) !== void 0) throw new Error("Stock removal verification failed");
    record.phase = "WITHDRAWN";
    this.save(unit);
    return item;
  }
  release(key) {
    const { unit, record } = this.binding(key);
    if (!["RESERVED", "WITHDRAWN"].includes(record.phase) || this.getContainer(unit).getItem(record.slot) !== void 0) throw new Error("Cannot release occupied or uncertain stock");
    const journal = this.journals.get(unit.unitId);
    journal.records = journal.records.filter((r) => r.key !== key);
    this.save(unit);
    this.bindings.delete(key);
  }
  isStallEmpty(stallId) {
    this.load();
    const units = this.units.filter((u) => u.stallId === stallId);
    if (units.length !== 3) throw new Error("Unknown stall storage domain");
    for (const unit of units) {
      if (this.journals.get(unit.unitId).records.length) return false;
      const c = this.getContainer(unit);
      for (let slot = 0; slot < 54; slot++) if (c.getItem(slot) !== void 0) return false;
    }
    return true;
  }
  has(key) {
    return this.peek(key) !== void 0;
  }
  cloneItem(item) {
    return this.clone(item);
  }
};

// server-addons/economy/src/runtime/bank_storage.ts
var KEY = "bedrock_econ:bank_storage_registry";
var absolute = (origin, point) => ({ x: origin.x + point.x, y: origin.y + point.y, z: origin.z + point.z });
var coord = (p) => `${p.x},${p.y},${p.z}`;
function registryChecksum(reg) {
  const { checksum: _, ...value } = reg;
  return computeChecksum(JSON.stringify(value));
}
function save(reg) {
  reg.checksum = registryChecksum(reg);
  const raw = JSON.stringify(reg);
  if (utf8ByteLength(raw) > 3e4) throw new Error("Bank registry exceeds byte budget");
  world.setDynamicProperty(KEY, raw);
  if (world.getDynamicProperty(KEY) !== raw) throw new Error("Registry verification failed");
}
function validPoint(p) {
  return !!p && [p.x, p.y, p.z].every(Number.isSafeInteger);
}
function validateUnits(units) {
  if (!Array.isArray(units) || units.length !== 60) throw new Error("Exactly three storage units per 20 stalls required");
  const seen = /* @__PURE__ */ new Set();
  const ids = /* @__PURE__ */ new Set();
  const counts = /* @__PURE__ */ new Map();
  for (const unit of units) {
    if (!unit || typeof unit.unitId !== "string" || !unit.unitId || unit.unitId.length > 128 || typeof unit.stallId !== "string" || !unit.stallId || unit.stallId.length > 128 || ids.has(unit.unitId)) throw new Error("Invalid or duplicate storage unit");
    ids.add(unit.unitId);
    counts.set(unit.stallId, (counts.get(unit.stallId) ?? 0) + 1);
    for (const p of [unit.a, unit.b]) {
      if (!validPoint(p) || seen.has(coord(p))) throw new Error("Duplicate or invalid chest coordinates");
      if (p.y < 6 || p.y > 29 || p.x < 1 || p.x > 31 || p.z < 1 || p.z > 35) throw new Error("Storage coordinates must remain inside the upstairs bank");
      seen.add(coord(p));
    }
    const adjacent = unit.a.y === unit.b.y && Math.abs(unit.a.x - unit.b.x) + Math.abs(unit.a.z - unit.b.z) === 1;
    if (!adjacent || ![2, 3, 4, 5].includes(unit.facing) || (unit.facing < 4 ? unit.a.z !== unit.b.z : unit.a.x !== unit.b.x)) throw new Error("Invalid chest pairing");
    const front = unit.facing === 2 ? { x: 0, z: -1 } : unit.facing === 3 ? { x: 0, z: 1 } : unit.facing === 4 ? { x: -1, z: 0 } : { x: 1, z: 0 };
    if (!validPoint(unit.approach) || ![unit.a, unit.b].some((p) => unit.approach.x === p.x + front.x && unit.approach.y === p.y && unit.approach.z === p.z + front.z)) throw new Error("Storage approach must face its pair");
  }
  if (counts.size !== 20 || [...counts.values()].some((n) => n !== 3)) throw new Error("Three units per 20 stalls required");
  for (const unit of units) {
    if (seen.has(coord(unit.approach))) throw new Error("Storage blocks another unit approach");
    for (const rel of [unit.a, unit.b]) for (const other of units) if (other.unitId !== unit.unitId) {
      for (const q of [other.a, other.b]) if (q.y === rel.y && Math.abs(q.x - rel.x) + Math.abs(q.z - rel.z) <= 1) throw new Error("Registered storage pairs must have a gap");
    }
  }
}
function validateExpected(reg, pairs) {
  if (!pairs) return;
  validateUnits(pairs);
  if (reg.layoutHash !== computeChecksum(JSON.stringify(pairs))) throw new Error("Bank registry layout version mismatch");
  for (const unit of reg.units) {
    const expected = pairs.find((p) => p.unitId === unit.unitId);
    if (!expected || expected.stallId !== unit.stallId || expected.facing !== unit.facing) throw new Error("Storage unit ownership or facing differs from the authoritative layout");
  }
}
function readStorageRegistry(state, pairs) {
  const raw = world.getDynamicProperty(KEY);
  if (raw === void 0) return void 0;
  if (typeof raw !== "string") throw new Error("Invalid bank registry");
  const reg = JSON.parse(raw);
  if (!reg || reg.version !== 1 || typeof reg.bankId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(reg.bankId) || reg.dimension !== "minecraft:overworld" || !validPoint(reg.origin) || typeof reg.layoutHash !== "string" || !reg.layoutHash || !["BUILDING", "READY"].includes(reg.phase) || !Array.isArray(reg.units)) throw new Error("Invalid bank registry schema");
  if (reg.checksum !== registryChecksum(reg)) throw new Error("Bank registry checksum mismatch");
  if (state && (reg.dimension !== state.dimension || coord(reg.origin) !== coord(state.origin))) throw new Error("Bank registry location mismatch");
  validateUnits(reg.units);
  if (reg.units.some((u) => !["PLANNED", "BUILDING", "READY"].includes(u.phase)) || reg.phase === "READY" && reg.units.some((u) => u.phase !== "READY")) throw new Error("Invalid storage readiness phases");
  validateExpected(reg, pairs);
  return reg;
}
function containerAt(dim, p) {
  const block = dim.getBlock(p);
  if (!block || block.typeId !== "minecraft:chest") throw new Error(`Native chest unavailable at ${coord(p)}`);
  const c = block.getComponent("inventory")?.container;
  if (!c || c.size !== 54) throw new Error(`Chest at ${coord(p)} is not a joined54-slot pair`);
  return c;
}
function pairContainer(reg, unit) {
  const dim = world.getDimension(reg.dimension);
  const a = absolute(reg.origin, unit.a), b = absolute(reg.origin, unit.b);
  const approach = absolute(reg.origin, unit.approach);
  if (!dim.getBlock(approach)?.isAir || !dim.getBlock({ ...approach, y: approach.y + 1 })?.isAir || !dim.getBlock({ ...approach, y: approach.y - 1 })?.isSolid) throw new Error("Storage approach is obstructed or unsupported");
  for (const p of [a, b]) {
    if (!dim.getBlock({ ...p, y: p.y + 1 })?.isAir || !dim.getBlock({ ...p, y: p.y - 1 })?.isSolid) throw new Error("Storage support or lid clearance changed");
    const block = dim.getBlock(p);
    if (block?.permutation.getState("facing_direction") !== unit.facing) throw new Error("Storage chest facing changed");
    containerAt(dim, p);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const other = { x: p.x + dx, y: p.y, z: p.z + dz };
      if (coord(other) === coord(a) || coord(other) === coord(b)) continue;
      const n = dim.getBlock(other);
      if (!n) throw new Error("Storage neighbour unloaded");
      if (n.typeId === "minecraft:chest") throw new Error("Unexpected adjacent chest; pair identity uncertain");
    }
  }
  return containerAt(dim, a);
}
function storageReady(state, pairs) {
  try {
    const reg = readStorageRegistry(state, pairs);
    return !!reg && reg.phase === "READY" && reg.units.every((u) => u.phase === "READY" && pairContainer(reg, u).size === 54);
  } catch (_) {
    return false;
  }
}
function preflightUnit(reg, unit) {
  const dim = world.getDimension(reg.dimension);
  const approach = absolute(reg.origin, unit.approach);
  if (!dim.getBlock(approach)?.isAir || !dim.getBlock({ ...approach, y: approach.y + 1 })?.isAir || !dim.getBlock({ ...approach, y: approach.y - 1 })?.isSolid) throw new Error("Storage approach is obstructed or unsupported");
  for (const rel of [unit.a, unit.b]) {
    const p = absolute(reg.origin, rel), block = dim.getBlock(p), above = dim.getBlock({ ...p, y: p.y + 1 }), below = dim.getBlock({ ...p, y: p.y - 1 });
    if (rel.y < 6 || rel.x < 1 || rel.x > 31 || rel.z < 1 || rel.z > 35 || rel.y > 29 || !block?.isAir || !above?.isAir || !below?.isSolid) throw new Error(`Storage needs clear supported upstairs space at ${coord(p)}`);
    for (const other of reg.units) if (other.unitId !== unit.unitId) {
      for (const q of [other.a, other.b]) if (q.y === rel.y && Math.abs(q.x - rel.x) + Math.abs(q.z - rel.z) <= 1) throw new Error("Registered storage pairs must have a gap");
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = dim.getBlock({ x: p.x + dx, y: p.y, z: p.z + dz });
      if (!n) throw new Error("Storage neighbour unloaded");
      if (n.typeId === "minecraft:chest") throw new Error("Existing adjacent chest prevents safe pairing");
    }
  }
}
function proposedRegistry(state, pairs) {
  if (state.dimension !== "minecraft:overworld" || !validPoint(state.origin)) throw new Error("Storage requires an integer Overworld bank origin");
  validateUnits(pairs);
  return { version: 1, bankId: `bank-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, dimension: state.dimension, origin: { ...state.origin }, layoutHash: computeChecksum(JSON.stringify(pairs)), phase: "BUILDING", units: pairs.map((p) => ({ ...p, a: { ...p.a }, b: { ...p.b }, approach: { ...p.approach }, phase: "PLANNED" })) };
}
function registryForBuild(state, pairs) {
  return readStorageRegistry(state, pairs) ?? proposedRegistry(state, pairs);
}
function preflightStorageConstruction(state, pairs) {
  const reg = registryForBuild(state, pairs);
  if (reg.units.some((u) => u.phase === "BUILDING")) throw new Error("Interrupted storage build held for inspection; no automatic retry");
  for (const unit of reg.units) {
    if (unit.phase === "PLANNED") preflightUnit(reg, unit);
    else pairContainer(reg, unit);
  }
}
function placeUnit(reg, unit) {
  const dim = world.getDimension(reg.dimension);
  unit.phase = "BUILDING";
  save(reg);
  for (const rel of [unit.a, unit.b]) dim.getBlock(absolute(reg.origin, rel)).setPermutation(BlockPermutation.resolve("minecraft:chest", { facing_direction: unit.facing }));
}
function beginStorageConstruction(state, pairs) {
  preflightStorageConstruction(state, pairs);
  const reg = registryForBuild(state, pairs);
  if (reg.phase === "READY") return true;
  save(reg);
  for (const unit of reg.units) if (unit.phase === "PLANNED") placeUnit(reg, unit);
  return false;
}
function buildSelectedStorage(state, pairs, unitId, target) {
  const reg = registryForBuild(state, pairs);
  if (reg.units.some((u) => u.phase === "BUILDING")) throw new Error("Interrupted storage build held for inspection; no automatic retry");
  const unit = reg.units.find((u) => u.unitId === unitId);
  if (!unit || unit.phase !== "PLANNED") throw new Error("This unit is already linked or held; a fourth chest pair is not allowed");
  if (!validPoint(target)) throw new Error("Storage target must be an integer block location");
  const delta = { x: unit.b.x - unit.a.x, y: 0, z: unit.b.z - unit.a.z };
  const approachDelta = { x: unit.approach.x - unit.a.x, y: 0, z: unit.approach.z - unit.a.z };
  unit.a = { x: target.x - state.origin.x, y: target.y - state.origin.y, z: target.z - state.origin.z };
  unit.b = { x: unit.a.x + delta.x, y: unit.a.y, z: unit.a.z + delta.z };
  unit.approach = { x: unit.a.x + approachDelta.x, y: unit.a.y, z: unit.a.z + approachDelta.z };
  validateUnits(reg.units);
  preflightUnit(reg, unit);
  save(reg);
  placeUnit(reg, unit);
}
function finishStorageConstruction(state, unitId) {
  const reg = readStorageRegistry(state);
  if (!reg) throw new Error("No storage build journal");
  if (unitId && !reg.units.some((u) => u.unitId === unitId)) throw new Error("Unknown storage unit");
  for (const unit of reg.units) {
    if (unitId && unit.unitId !== unitId) continue;
    if (unit.phase === "PLANNED") throw new Error("Storage unit has not been built");
    if (unit.phase === "READY") {
      pairContainer(reg, unit);
      continue;
    }
    const c = pairContainer(reg, unit);
    if (c.emptySlotsCount !== 54) throw new Error("New storage must be empty; adoption refused");
    unit.phase = "READY";
  }
  if (reg.units.every((u) => u.phase === "READY")) reg.phase = "READY";
  save(reg);
}
function itemFingerprint(item) {
  const durability = item.getComponent("durability");
  const enchantable = item.getComponent("enchantable");
  return computeChecksum(JSON.stringify({
    type: item.typeId,
    amount: item.amount,
    name: item.nameTag,
    lore: item.getLore(),
    damage: durability?.damage,
    enchants: enchantable?.getEnchantments().map((e) => [e.type.id, e.level]).sort(),
    dynamic: item.getDynamicPropertyIds().sort().map((k) => [k, item.getDynamicProperty(k)]),
    canDestroy: item.getCanDestroy().sort(),
    canPlace: item.getCanPlaceOn().sort(),
    tags: item.getTags().sort(),
    lock: item.lockMode,
    keep: item.keepOnDeath
  }));
}
var BankChestEscrow = class {
  constructor(store, state, expectedPairs) {
    this.store = store;
    this.state = state;
    this.expectedPairs = expectedPairs;
  }
  cached;
  bankId;
  active() {
    const state = this.state();
    if (!state) throw new Error("Bank registration required");
    const reg = readStorageRegistry(state, this.expectedPairs);
    if (!reg || reg.phase !== "READY") throw new Error("Registered upstairs storage is not ready; legacy stock requires migration");
    if (this.bankId !== reg.bankId) {
      this.cached = new RegisteredStorage(this.store, reg.bankId, reg.units, (u) => {
        const latestState = this.state();
        if (!latestState) throw new Error("Bank registration disappeared");
        const current = readStorageRegistry(latestState, this.expectedPairs);
        if (!current || current.bankId !== reg.bankId || current.phase !== "READY") throw new Error("Bank registry changed");
        const unit = current.units.find((p) => p.unitId === u.unitId && p.stallId === u.stallId && p.phase === "READY");
        if (!unit) throw new Error("Storage unit identity changed");
        return pairContainer(current, unit);
      }, (item) => item.clone(), itemFingerprint);
      this.bankId = reg.bankId;
    }
    return this.cached;
  }
  reserve(key, stall) {
    this.active().reserve(key, stall);
  }
  release(key) {
    this.active().release(key);
  }
  deposit(key, item) {
    this.active().deposit(key, item);
  }
  withdraw(key) {
    return this.active().withdraw(key);
  }
  peek(key) {
    return this.active().peek(key);
  }
  has(key) {
    return this.active().has(key);
  }
  isStallEmpty(stall) {
    return this.active().isStallEmpty(stall);
  }
  cloneItem(item) {
    return item.clone();
  }
};

// server-addons/economy/src/gameplay/validation.ts
function validateIntegerText(input, min, max, fieldName = "Value") {
  if (input === void 0 || input === null) {
    return { valid: false, error: `${fieldName} is required.` };
  }
  const trimmed = input.trim();
  if (trimmed === "") {
    return { valid: false, error: `${fieldName} cannot be empty.` };
  }
  if (!/^(?:0|[1-9]\d*)$/.test(trimmed)) {
    return {
      valid: false,
      error: `${fieldName} must be a valid whole number (no decimals or non-numeric characters).`
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed)) {
    return { valid: false, error: `${fieldName} exceeds maximum supported integer range.` };
  }
  if (parsed < min) {
    return { valid: false, error: `${fieldName} must be at least ${min}.` };
  }
  if (parsed > max) {
    return { valid: false, error: `${fieldName} cannot exceed ${max}.` };
  }
  return { valid: true, value: parsed };
}
function sanitizeDisplayName(name, maxLength = 24) {
  if (!name) return "";
  const stripped = name.replace(/§[0-9a-fk-or]/gi, "").replace(/[\x00-\x1F\x7F]/g, "").trim();
  return stripped.slice(0, maxLength);
}
var SessionManager = class {
  static activeSessions = /* @__PURE__ */ new Map();
  static SESSION_TIMEOUT_MS = 6e4;
  /**
   * Attempts to acquire a form session for a player.
   * If a prior session timed out (>60s), it is automatically superseded.
   */
  static acquire(player, formType) {
    const existing = this.activeSessions.get(player.id);
    const now = Date.now();
    if (existing) {
      if (now - existing.startedAt > this.SESSION_TIMEOUT_MS) {
        this.activeSessions.delete(player.id);
      } else {
        return false;
      }
    }
    this.activeSessions.set(player.id, {
      playerId: player.id,
      formType,
      startedAt: now
    });
    return true;
  }
  /**
   * Releases an active session. Must be called in finally block after form completion/cancellation.
   */
  static release(playerOrId) {
    const id = typeof playerOrId === "string" ? playerOrId : playerOrId.id;
    this.activeSessions.delete(id);
  }
  /**
   * Checks whether a player currently has an active session.
   */
  static isBusy(player) {
    const existing = this.activeSessions.get(player.id);
    if (!existing) return false;
    if (Date.now() - existing.startedAt > this.SESSION_TIMEOUT_MS) {
      this.activeSessions.delete(player.id);
      return false;
    }
    return true;
  }
};
function isPlayerInProximity(player, location, maxDistance = 8) {
  try {
    if (!player.isValid) return false;
    if (location.dimension && player.dimension.id !== location.dimension) return false;
    const loc = player.location;
    const dx = loc.x - location.x;
    const dy = loc.y - location.y;
    const dz = loc.z - location.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    return distSq <= maxDistance * maxDistance;
  } catch {
    return false;
  }
}

// server-addons/economy/src/gameplay/storage_builder.ts
async function chooseUnit(player, platform, target) {
  if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;
  const state = platform.bank.getState();
  if (!state || !platform.bank.isMaintenance() || player.dimension.id !== state.dimension) {
    player.sendMessage("\xA7cRegister the bank and enable maintenance before placing storage.");
    return;
  }
  if (!SessionManager.acquire(player, "storage_builder")) return;
  const playerId = player.id;
  try {
    const form = new ActionFormData().title("Link double chest").body("Choose the stall that owns this storage. Each stall has three dedicated double chests.");
    BANK_LAYOUT.shulkers.forEach((s, i) => form.button(`Stall ${String(i + 1).padStart(2, "0")}
${platform.engine.getLedger().stalls.get(s.id)?.displayName ?? "Unclaimed"}`));
    const response = await form.show(player);
    if (response.canceled || response.selection === void 0) return;
    const stall = BANK_LAYOUT.shulkers[response.selection];
    if (!stall) return;
    const units = BANK_LAYOUT.storagePairs?.filter((u) => u.stallId === stall.id) ?? [];
    const choices = new ActionFormData().title("Storage unit").body("Choose A, B or C. Existing units cannot be overwritten.");
    units.forEach((u, i) => choices.button(`Double chest ${"ABC"[i]}`));
    const choice = await choices.show(player);
    if (choice.canceled || choice.selection === void 0) return;
    const unit = units[choice.selection];
    if (!unit) return;
    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel.Operator || !platform.bank.isMaintenance() || player.dimension.id !== state.dimension || Math.hypot(player.location.x - target.x, player.location.y - target.y, player.location.z - target.z) > 8) throw new Error("Return to the target in maintenance mode");
    const current = platform.bank.getState();
    if (!current || JSON.stringify(current) !== JSON.stringify(state)) throw new Error("Bank registration changed; reopen storage setup");
    buildSelectedStorage(current, BANK_LAYOUT.storagePairs ?? [], unit.unitId, target);
    system.runTimeout(() => {
      try {
        finishStorageConstruction(state, unit.unitId);
        if (player.isValid) player.sendMessage(`\xA7aLinked double chest ${"ABC"[choice.selection]} to stall ${String(response.selection + 1).padStart(2, "0")}.`);
      } catch (error) {
        if (player.isValid) player.sendMessage(`\xA7cStorage held for inspection: ${String(error)}`);
      }
    }, 4);
  } catch (error) {
    if (player.isValid) player.sendMessage(`\xA7cStorage placement failed: ${String(error)}`);
  } finally {
    SessionManager.release(playerId);
  }
}
function installStorageBuilder(platform) {
  world2.beforeEvents.playerInteractWithBlock.subscribe((event) => {
    if (event.itemStack?.typeId !== "economy:bank_storage_double_chest") return;
    event.cancel = true;
    const player = event.player;
    if (player.playerPermissionLevel !== PlayerPermissionLevel.Operator) return;
    const target = { x: event.block.location.x, y: event.block.location.y + 1, z: event.block.location.z };
    system.run(() => {
      void chooseUnit(player, platform, target);
    });
  });
}

// server-addons/economy/src/gameplay/index.ts
import { world as world12, system as system11 } from "@minecraft/server";

// server-addons/economy/src/runtime/platform.ts
import { world as world6, system as system5 } from "@minecraft/server";

// server-addons/economy/src/core/ledger.ts
function totalWealth(account) {
  return account.coins + account.pendingCoins;
}
function compareWealth(a, b) {
  return totalWealth(b) - totalWealth(a) || (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0);
}
var Ledger = class {
  constructor(config) {
    this.config = config;
  }
  accounts = /* @__PURE__ */ new Map();
  stalls = /* @__PURE__ */ new Map();
  lots = /* @__PURE__ */ new Map();
  recoveries = /* @__PURE__ */ new Map();
  operations = [];
  reserveDiamonds = 0;
  generation = 0;
  bankCommission = null;
  corrupted = false;
  corruptionReason;
  loadFromParsed(data) {
    this.generation = data.generation;
    this.reserveDiamonds = data.reserveDiamonds;
    this.bankCommission = data.bankCommission;
    this.accounts.clear();
    for (const acc of data.accounts) {
      this.accounts.set(acc.accountId, acc);
    }
    this.stalls.clear();
    for (const stall of data.stalls) {
      this.stalls.set(stall.stallId, stall);
    }
    this.lots.clear();
    for (const lot of data.lots) {
      this.lots.set(lot.lotId, lot);
    }
    this.recoveries.clear();
    for (const rec of data.recoveries) {
      this.recoveries.set(rec.recoveryId, rec);
    }
    this.operations = [...data.operations];
    this.pruneOperations();
    this.corrupted = false;
    delete this.corruptionReason;
  }
  markCorrupted(reason) {
    this.corrupted = true;
    this.corruptionReason = reason;
  }
  calculateTotalCoins() {
    let total = 0;
    for (const acc of this.accounts.values()) {
      total += totalWealth(acc);
    }
    return total;
  }
  checkInvariant() {
    const totalCoins = this.calculateTotalCoins();
    const expectedReserveCoins = this.reserveDiamonds * this.config.diamondToCoinRate;
    const diff = totalCoins - expectedReserveCoins;
    return {
      holds: Number.isSafeInteger(totalCoins) && Number.isSafeInteger(expectedReserveCoins) && diff === 0,
      totalCoins,
      expectedReserveCoins,
      diff
    };
  }
  getLeaderboard(limit = 100) {
    const sorted = Array.from(this.accounts.values()).sort(compareWealth).slice(0, limit);
    let rank = 1;
    return sorted.map((acc, index) => {
      if (index > 0 && totalWealth(acc) !== totalWealth(sorted[index - 1])) rank = index + 1;
      return {
        rank,
        accountId: acc.accountId,
        displayName: acc.displayName,
        coins: totalWealth(acc),
        availableCoins: acc.coins,
        pendingCoins: acc.pendingCoins,
        diamondEquivalent: Math.floor(totalWealth(acc) / this.config.diamondToCoinRate)
      };
    });
  }
  getChatTopAccounts() {
    return this.getLeaderboard(5);
  }
  getHologramTopAccounts() {
    return this.getLeaderboard(3);
  }
  getStallByOwner(ownerAccountId) {
    for (const stall of this.stalls.values()) {
      if (stall.ownerAccountId === ownerAccountId && stall.status !== "DRAINING") {
        return stall;
      }
    }
    return void 0;
  }
  appendOperation(op) {
    this.operations.push(op);
    this.pruneOperations();
  }
  pruneOperations() {
    const resolved = [];
    for (const op of this.operations) {
      if (op.status !== "PENDING" && op.status !== "QUARANTINED") {
        resolved.push(op);
      }
    }
    if (resolved.length > this.config.maxAuditLogEntries) {
      const keptResolvedIds = new Set(
        resolved.slice(-this.config.maxAuditLogEntries).map((o) => o.opId)
      );
      this.operations = this.operations.filter(
        (op) => op.status === "PENDING" || op.status === "QUARANTINED" || keptResolvedIds.has(op.opId)
      );
    }
  }
  getDiagnostics(shardBytesUsage = {}) {
    const invariant = this.checkInvariant();
    let activeLots = 0;
    for (const lot of this.lots.values()) {
      if (lot.status === "ACTIVE") {
        activeLots++;
      }
    }
    let pendingQuarantine = 0;
    let blockedQuarantine = 0;
    for (const rec of this.recoveries.values()) {
      if (rec.status === "PENDING") {
        pendingQuarantine++;
      } else if (rec.status === "BLOCKED") {
        blockedQuarantine++;
      }
    }
    const warnings = [];
    if (this.corrupted) {
      warnings.push(`DATA_CORRUPTION: ${this.corruptionReason ?? "unknown"}`);
    }
    if (!invariant.holds) {
      warnings.push(
        `INVARIANT_DISCREPANCY: total coins (${invariant.totalCoins}) !== reserve coins (${invariant.expectedReserveCoins}), diff = ${invariant.diff}`
      );
    }
    if (pendingQuarantine > 0) {
      warnings.push(`QUARANTINE_PENDING: ${pendingQuarantine} items waiting in recovery queue`);
    }
    if (blockedQuarantine > 0) {
      warnings.push(`QUARANTINE_BLOCKED: ${blockedQuarantine} ambiguous incident(s) require admin review`);
    }
    return {
      healthy: !this.corrupted && invariant.holds,
      totalAccounts: this.accounts.size,
      totalCoins: invariant.totalCoins,
      reserveDiamonds: this.reserveDiamonds,
      invariantHolds: invariant.holds,
      discrepancyCoins: invariant.diff,
      activeStalls: this.stalls.size,
      activeLots,
      quarantineCount: this.recoveries.size,
      pendingQuarantineCount: pendingQuarantine,
      currentGeneration: this.generation,
      shardCount: Object.keys(shardBytesUsage).length,
      shardBytesUsage,
      warnings
    };
  }
};

// server-addons/economy/src/core/locks.ts
var ResourceLocker = class {
  lockedKeys = /* @__PURE__ */ new Set();
  /**
   * Deterministically acquires locks for the given resource keys in lexicographical order.
   * Throws EconomyError with LOCK_CONTENTION if any resource is already held.
   * Returns an idempotent release function.
   */
  acquire(keys) {
    const uniqueSortedKeys = Array.from(new Set(keys)).sort();
    for (const key of uniqueSortedKeys) {
      if (this.lockedKeys.has(key)) {
        throw new EconomyError(
          "LOCK_CONTENTION",
          `Concurrent lock contention on resource '${key}'`,
          { resource: key, requestedKeys: uniqueSortedKeys }
        );
      }
    }
    for (const key of uniqueSortedKeys) {
      this.lockedKeys.add(key);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const key of uniqueSortedKeys) {
        this.lockedKeys.delete(key);
      }
    };
  }
  /**
   * Executes synchronous action within deterministic locks, releasing in finally block.
   */
  withLocks(keys, action) {
    const release = this.acquire(keys);
    try {
      return action();
    } finally {
      release();
    }
  }
  isLocked(key) {
    return this.lockedKeys.has(key);
  }
  activeLockCount() {
    return this.lockedKeys.size;
  }
  clearAllForTesting() {
    this.lockedKeys.clear();
  }
};

// server-addons/economy/src/core/engine.ts
var EconomyEngine = class {
  constructor(storagePort, escrowPort, inventoryPort, customConfig) {
    this.storagePort = storagePort;
    this.escrowPort = escrowPort;
    this.inventoryPort = inventoryPort;
    this.config = { ...DEFAULT_ECONOMY_CONFIG, ...customConfig };
    this.storageManager = new StorageManager(this.storagePort, this.config);
    this.ledger = new Ledger(this.config);
  }
  config;
  locker = new ResourceLocker();
  storageManager;
  ledger;
  shardBytesUsage = {};
  opSeq = 0;
  lotSeq = 0;
  recSeq = 0;
  frozen = false;
  freezeReason;
  fencedOpIds = /* @__PURE__ */ new Set();
  fencedAccounts = /* @__PURE__ */ new Set();
  globalFenced = false;
  getConfig() {
    return this.config;
  }
  getLedger() {
    return this.ledger;
  }
  isFrozen() {
    return this.frozen;
  }
  getFrozenReason() {
    return this.freezeReason;
  }
  isAccountFenced(accountId) {
    return this.globalFenced || this.fencedAccounts.has(accountId);
  }
  getFencedOpIds() {
    return Array.from(this.fencedOpIds);
  }
  getFencedAccounts() {
    return Array.from(this.fencedAccounts);
  }
  freezeGateway(reason) {
    this.frozen = true;
    this.freezeReason = reason;
  }
  checkReady(accountIds) {
    if (this.ledger.corrupted) {
      return fail("READ_ONLY_MODE", `Ledger in read-only mode: ${this.ledger.corruptionReason ?? "data corruption"}`);
    }
    if (this.frozen) {
      return fail("READ_ONLY_MODE", `Mutation gateway is frozen: ${this.freezeReason ?? "storage write failure"}`);
    }
    if (this.globalFenced) {
      return fail("READ_ONLY_MODE", "Mutation gateway is fenced by in-flight interrupted global operation(s)");
    }
    if (accountIds === void 0) {
      if (this.fencedOpIds.size > 0) {
        return fail("READ_ONLY_MODE", "Mutation gateway is fenced by in-flight interrupted operation(s)");
      }
    } else {
      const ids = Array.isArray(accountIds) ? accountIds : [accountIds];
      for (const id of ids) {
        if (this.fencedAccounts.has(id)) {
          return fail("READ_ONLY_MODE", `Account '${id}' is fenced by in-flight interrupted operation until explicit reconciliation`);
        }
      }
    }
    return null;
  }
  checkRecoveryCapacity(ownerAccountId, additionalCount = 1) {
    let totalPending = 0;
    let accountPending = 0;
    for (const rec of this.ledger.recoveries.values()) {
      if (rec.status === "PENDING" || rec.status === "BLOCKED") {
        totalPending++;
        if (rec.ownerAccountId === ownerAccountId) {
          accountPending++;
        }
      }
    }
    if (totalPending + additionalCount > this.config.maxTotalRecoveries) {
      return fail("QUARANTINE_ERROR", `Total recoveries would exceed system limit of ${this.config.maxTotalRecoveries}`);
    }
    if (accountPending + additionalCount > this.config.maxRecoveriesPerAccount) {
      return fail(
        "QUARANTINE_ERROR",
        `Account '${ownerAccountId}' would exceed recovery capacity of ${this.config.maxRecoveriesPerAccount}`
      );
    }
    return null;
  }
  validateDelivery(result, requestedCount) {
    const invalid = (reason) => ({ valid: false, deliveredCount: 0, remainderCount: requestedCount, reason });
    if (!result || result.ambiguous) return invalid("Delivery result missing or marked ambiguous");
    if (!Number.isSafeInteger(result.overflowCount) || result.overflowCount < 0) return invalid("Invalid overflow count");
    const remainder = result.remainderCount ?? result.overflowCount;
    if (!Number.isSafeInteger(remainder) || remainder < 0 || remainder !== result.overflowCount) {
      return invalid("Overflow and remainder counts disagree");
    }
    if (result.success === true) {
      if (remainder !== 0 || result.remainderItem !== void 0 || result.deliveredCount !== void 0 && result.deliveredCount !== requestedCount) {
        return invalid("Successful delivery has contradictory count or remainder evidence");
      }
      return { valid: true, deliveredCount: requestedCount, remainderCount: 0 };
    }
    const delivered = result.deliveredCount;
    if (result.success !== false || !Number.isSafeInteger(delivered) || delivered < 0 || remainder < 1 || delivered + remainder !== requestedCount) {
      return invalid("Partial delivery counts do not prove the requested amount");
    }
    const unprovenRemainder = (reason) => ({ valid: false, deliveredCount: delivered, remainderCount: remainder, reason });
    if (result.remainderItem === void 0 || result.remainderItem === null) return unprovenRemainder("Reported remainder item was absent");
    try {
      if (this.inventoryPort.createPreview(result.remainderItem).amount !== remainder) return unprovenRemainder("Remainder preview amount disagrees");
      const rawAmount = result.remainderItem.amount;
      if (typeof rawAmount === "number" && rawAmount !== remainder) return unprovenRemainder("Remainder item amount disagrees");
    } catch (error) {
      return unprovenRemainder(`Remainder inspection failed: ${String(error)}`);
    }
    return { valid: true, deliveredCount: delivered, remainderCount: remainder, remainderItem: result.remainderItem };
  }
  /**
   * Initializes the engine by synchronously loading and parsing state.
   * If corruption is detected, enters read-only mode and records actionable diagnostics.
   * Interrupted in-flight operations are detected, quarantined, and fenced against unsafe retry.
   */
  initialize() {
    try {
      const data = this.storageManager.loadAll();
      if (data === null) {
        this.ledger.generation = 1;
        this.ledger.reserveDiamonds = 0;
        this.commit();
      } else {
        this.ledger.loadFromParsed(data);
        this.shardBytesUsage = data.shardBytesUsage;
        if (!this.ledger.checkInvariant().holds) throw new Error("Reserve invariant failed; startup and migration refused");
        this.reconcileStartupOperations();
        if (data.schemaVersion === 1) this.commit();
      }
      return ok(this.getDiagnostics());
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.ledger.markCorrupted(reason);
      return fail("CORRUPTED_DATA", `Failed to initialize economy ledger: ${reason}`, {
        error: reason
      });
    }
  }
  reconcileStartupOperations() {
    this.fencedOpIds.clear();
    this.fencedAccounts.clear();
    this.globalFenced = false;
    let pendingCount = 0;
    for (const op of this.ledger.operations) {
      if (op.status === "PENDING") {
        op.status = "QUARANTINED";
        op.failureReason = `INTERRUPTED_AT_STARTUP: In-flight operation fenced at generation ${op.generation}`;
        this.fencedOpIds.add(op.opId);
        pendingCount++;
      } else if (op.status === "QUARANTINED") {
        this.fencedOpIds.add(op.opId);
      }
    }
    this.recomputeFences();
    if (pendingCount > 0) {
      this.commit();
    }
  }
  recomputeFences() {
    this.fencedAccounts.clear();
    this.globalFenced = false;
    for (const opId of this.fencedOpIds) {
      const op = this.ledger.operations.find((o) => o.opId === opId);
      if (!op) continue;
      if (!op.affectedAccounts || op.affectedAccounts.length === 0 || op.type === "COMMISSION_BANK" || op.type === "DECOMMISSION_BANK") {
        this.globalFenced = true;
      }
      if (op.affectedAccounts && op.affectedAccounts.length > 0) {
        for (const accId of op.affectedAccounts) {
          this.fencedAccounts.add(accId);
        }
      }
      if (op.initiatorAccountId && op.initiatorAccountId !== "system") {
        this.fencedAccounts.add(op.initiatorAccountId);
      }
    }
  }
  reconcileFencedOperation(adminId, opId, action, reason) {
    if (this.ledger.corrupted) {
      return fail("READ_ONLY_MODE", `Ledger in read-only mode: ${this.ledger.corruptionReason}`);
    }
    if (this.frozen) {
      return fail("READ_ONLY_MODE", `Mutation gateway is frozen: ${this.freezeReason}`);
    }
    const op = this.ledger.operations.find((o) => o.opId === opId);
    if (!op || !this.fencedOpIds.has(opId)) {
      return fail("QUARANTINE_ERROR", `Operation '${opId}' is not currently fenced`);
    }
    op.status = action === "RESOLVE" ? "COMMITTED" : "FAILED";
    const auditEvidence = reason && reason.trim().length > 0 ? `: ${reason.trim()}` : "";
    op.failureReason = `${op.failureReason ?? ""} [RECONCILED: ${action} by ${adminId}${auditEvidence}]`;
    this.fencedOpIds.delete(opId);
    this.recomputeFences();
    this.ledger.pruneOperations();
    try {
      this.commit();
    } catch (err) {
      return fail("STORAGE_ERROR", `Failed to commit operation reconciliation: ${String(err)}`);
    }
    return ok(op);
  }
  quarantineOperation(op, reason) {
    op.status = "QUARANTINED";
    op.failureReason = reason;
    this.fencedOpIds.add(op.opId);
    this.recomputeFences();
  }
  commit(allowIfFrozen = false) {
    if (this.ledger.corrupted) {
      throw new EconomyError("READ_ONLY_MODE", "Cannot commit mutations to corrupted ledger");
    }
    if (this.frozen && !allowIfFrozen) {
      throw new EconomyError("READ_ONLY_MODE", `Cannot commit mutations to frozen gateway: ${this.freezeReason}`);
    }
    for (const operation of this.ledger.operations) {
      if (operation.status === "QUARANTINED") this.fencedOpIds.add(operation.opId);
    }
    this.recomputeFences();
    this.ledger.pruneOperations();
    this.ledger.generation++;
    try {
      this.shardBytesUsage = this.storageManager.saveAll({
        generation: this.ledger.generation,
        reserveDiamonds: this.ledger.reserveDiamonds,
        bankCommission: this.ledger.bankCommission,
        accounts: Array.from(this.ledger.accounts.values()),
        stalls: Array.from(this.ledger.stalls.values()),
        lots: Array.from(this.ledger.lots.values()),
        recoveries: Array.from(this.ledger.recoveries.values()),
        operations: this.ledger.operations
      });
    } catch (err) {
      this.freezeGateway(`Storage write failed at generation ${this.ledger.generation}: ${String(err)}`);
      throw err;
    }
  }
  /**
   * Persists a unique operation intent BEFORE any external inventory or escrow side effects.
   * If persistence fails, the gateway is frozen immediately, preventing contradictory success.
   */
  createAndPersistIntent(type, initiatorAccountId, details, affectedAccounts = []) {
    let pendingCount = 0;
    let unresolvedCount = 0;
    for (const op2 of this.ledger.operations) {
      if (op2.status === "PENDING") {
        pendingCount++;
        unresolvedCount++;
      } else if (op2.status === "QUARANTINED") {
        unresolvedCount++;
      }
    }
    if (pendingCount > 0) {
      throw new EconomyError(
        "READ_ONLY_MODE",
        `Cannot persist new intent: ${pendingCount} pending operation(s) in flight`
      );
    }
    if (unresolvedCount >= this.config.maxTotalRecoveries) {
      throw new EconomyError(
        "QUARANTINE_ERROR",
        `Cannot persist new intent: unresolved operations limit of ${this.config.maxTotalRecoveries} exceeded`
      );
    }
    const beforeRevisions = {};
    const afterRevisions = {};
    for (const accId of affectedAccounts) {
      const acc = this.ledger.accounts.get(accId);
      if (acc) {
        beforeRevisions[accId] = acc.revision;
        afterRevisions[accId] = acc.revision + 1;
      }
    }
    const op = {
      opId: this.generateOpId(type),
      type,
      status: "PENDING",
      initiatorAccountId,
      timestamp: Date.now(),
      details,
      affectedAccounts,
      beforeRevisions,
      afterRevisions,
      generation: this.ledger.generation
    };
    this.ledger.appendOperation(op);
    this.commit();
    return op;
  }
  // ==========================================
  // BANK COMMISSIONING & STATUS
  // ==========================================
  commissionBank(adminId, origin, bounds, structureHash, dimension) {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    return this.locker.withLocks(["global:bank"], () => {
      let intent;
      try {
        intent = this.createAndPersistIntent("COMMISSION_BANK", adminId, {
          origin,
          bounds,
          structureHash,
          dimension
        });
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist commission intent: ${String(err)}`);
      }
      const record = {
        commissioned: true,
        origin,
        bounds,
        structureHash,
        dimension,
        commissionedAt: Date.now(),
        commissionedBy: adminId
      };
      this.ledger.bankCommission = record;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit bank commission: ${String(err)}`);
      }
      return ok(record);
    });
  }
  decommissionBank(adminId) {
    const blocked = this.checkReady();
    if (blocked) return blocked;
    return this.locker.withLocks(["global:bank"], () => {
      let intent;
      try {
        intent = this.createAndPersistIntent("DECOMMISSION_BANK", adminId, {});
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist decommission intent: ${String(err)}`);
      }
      this.ledger.bankCommission = null;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit bank decommission: ${String(err)}`);
      }
      return ok(void 0);
    });
  }
  getBankCommission() {
    return this.ledger.bankCommission;
  }
  // ==========================================
  // ACCOUNT APIS
  // ==========================================
  getOrCreateAccount(accountId, displayName) {
    let acc = this.ledger.accounts.get(accountId);
    if (!acc) {
      if (this.ledger.corrupted || this.frozen || this.globalFenced || this.fencedAccounts.has(accountId)) {
        throw new EconomyError("READ_ONLY_MODE", "Cannot create account in read-only / frozen / fenced mode");
      }
      const sanitizedName = this.sanitizeDisplayName(displayName || accountId);
      acc = {
        accountId,
        displayName: sanitizedName,
        coins: 0,
        pendingCoins: 0,
        lifetimeSalesCoins: 0,
        salesTrackedSince: Date.now(),
        revision: 1,
        firstListingMilestonePending: false,
        hasListedBefore: false,
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      this.ledger.accounts.set(accountId, acc);
      this.commit();
    }
    return acc;
  }
  getAccount(accountId) {
    return this.ledger.accounts.get(accountId) ?? null;
  }
  updateDisplayName(accountId, newDisplayName) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
      const sanitized = this.sanitizeDisplayName(newDisplayName);
      acc.displayName = sanitized;
      acc.revision++;
      acc.updatedAt = Date.now();
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit display name update: ${String(err)}`);
      }
      return ok(acc);
    });
  }
  getBalance(accountId) {
    const acc = this.ledger.accounts.get(accountId);
    if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
    return ok({
      coins: acc.coins,
      pendingCoins: acc.pendingCoins,
      totalWealth: totalWealth(acc),
      lifetimeSalesCoins: acc.lifetimeSalesCoins,
      salesTrackedSince: acc.salesTrackedSince,
      diamondEquivalent: Math.floor(acc.coins / this.config.diamondToCoinRate),
      firstListingMilestonePending: acc.firstListingMilestonePending,
      revision: acc.revision
    });
  }
  /** Ledger-only transfer; runtime must enforce physical teller proximity. */
  collectEarnings(accountId, expectedRevision) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const account = this.ledger.accounts.get(accountId);
      if (!account) return fail("ACCOUNT_NOT_FOUND", "Account not found");
      if (expectedRevision !== void 0 && expectedRevision !== account.revision) return fail("STALE_REVISION", "Balance changed; review earnings again");
      if (account.pendingCoins === 0) return ok({ collectedCoins: 0, availableCoins: account.coins });
      const amount = account.pendingCoins;
      try {
        const intent = this.createAndPersistIntent("COLLECT_EARNINGS", accountId, { amount }, [accountId]);
        account.coins += amount;
        account.pendingCoins = 0;
        account.revision++;
        account.updatedAt = Date.now();
        intent.status = "COMMITTED";
        this.commit();
        return ok({ collectedCoins: amount, availableCoins: account.coins, opId: intent.opId });
      } catch (error) {
        return fail("STORAGE_ERROR", `Earnings collection held: ${String(error)}`);
      }
    });
  }
  clearMilestonePending(accountId) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
      if (acc.firstListingMilestonePending) {
        acc.firstListingMilestonePending = false;
        acc.revision++;
        acc.updatedAt = Date.now();
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Failed to commit milestone clear: ${String(err)}`);
        }
      }
      return ok(void 0);
    });
  }
  // ==========================================
  // TELLER APIS (1:10 RATIO)
  // ==========================================
  deposit(accountId, diamondCount) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(diamondCount) || diamondCount < 1) {
      return fail("INVALID_AMOUNT", "Deposit diamond count must be an integer >= 1");
    }
    return this.locker.withLocks([`acc:${accountId}`, "global:reserve"], () => {
      const acc = this.getOrCreateAccount(accountId, accountId);
      const coinsToCredit = diamondCount * this.config.diamondToCoinRate;
      if (totalWealth(acc) + coinsToCredit > this.config.maxBalanceCoins) {
        return fail("BALANCE_OVERFLOW", `Deposit exceeds maximum balance cap of ${this.config.maxBalanceCoins}`);
      }
      const availableDiamonds = this.inventoryPort.countDiamonds(accountId);
      if (availableDiamonds < diamondCount) {
        return fail("INSUFFICIENT_ITEMS", `Holder only has ${availableDiamonds} diamonds; requires ${diamondCount}`);
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "DEPOSIT",
          accountId,
          { diamondCount, coinsToCredit },
          [accountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist deposit intent: ${String(err)}`);
      }
      let removal;
      try {
        removal = this.inventoryPort.removeDiamonds(accountId, diamondCount);
      } catch (err) {
        this.freezeGateway(`Diamond removal threw unexpectedly: ${String(err)}`);
        this.quarantineOperation(intent, `Diamond removal threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", `Diamond removal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      if (!removal.success || removal.removedCount !== diamondCount) {
        intent.status = "FAILED";
        intent.failureReason = "Failed to remove diamonds from player inventory";
        try {
          this.commit();
        } catch (_) {
        }
        return fail("INSUFFICIENT_ITEMS", "Failed to remove diamonds from player inventory");
      }
      acc.coins += coinsToCredit;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.ledger.reserveDiamonds += diamondCount;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during deposit commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        accountId,
        diamondCount,
        coinsCredited: coinsToCredit,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp
      });
    });
  }
  withdraw(accountId, coinAmount) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(coinAmount) || coinAmount < this.config.diamondToCoinRate) {
      return fail(
        "INVALID_AMOUNT",
        `Withdrawal coin amount must be >= ${this.config.diamondToCoinRate} coins`
      );
    }
    return this.locker.withLocks([`acc:${accountId}`, "global:reserve"], () => {
      const acc = this.ledger.accounts.get(accountId);
      if (!acc) return fail("ACCOUNT_NOT_FOUND", `Account '${accountId}' not found`);
      const diamondsToDispense = Math.floor(coinAmount / this.config.diamondToCoinRate);
      const coinsToDebit = diamondsToDispense * this.config.diamondToCoinRate;
      const remainderCoins = coinAmount % this.config.diamondToCoinRate;
      if (acc.coins < coinsToDebit) {
        return fail("INSUFFICIENT_FUNDS", `Account has ${acc.coins} coins; requires ${coinsToDebit}`);
      }
      if (this.ledger.reserveDiamonds < diamondsToDispense) {
        return fail("INSUFFICIENT_RESERVE", "Bank reserve has insufficient diamonds for withdrawal");
      }
      const capacity = this.inventoryPort.getDiamondCapacity(accountId);
      if (capacity < diamondsToDispense) {
        return fail(
          "INSUFFICIENT_ITEM_SPACE",
          `Inventory capacity (${capacity}) is insufficient for ${diamondsToDispense} diamonds`
        );
      }
      const capErr = this.checkRecoveryCapacity(accountId, 1);
      if (capErr) return capErr;
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "WITHDRAW",
          accountId,
          { coinAmount, coinsToDebit, diamondsToDispense, remainderCoins },
          [accountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist withdraw intent: ${String(err)}`);
      }
      acc.coins -= coinsToDebit;
      acc.revision++;
      acc.updatedAt = Date.now();
      this.ledger.reserveDiamonds -= diamondsToDispense;
      let dispenseSuccess = false;
      let dispenseError = void 0;
      try {
        const addResult = this.inventoryPort.addDiamonds(accountId, diamondsToDispense);
        dispenseSuccess = Boolean(addResult.success && addResult.addedCount === diamondsToDispense);
      } catch (err) {
        dispenseError = err;
        dispenseSuccess = false;
      }
      if (!dispenseSuccess) {
        const recoveryId = this.generateRecoveryId();
        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          ownerAccountId: accountId,
          opId: intent.opId,
          escrowSlotKey: "",
          // no physical recovery item in escrow
          itemPreview: {
            typeId: "minecraft:diamond",
            amount: diamondsToDispense
          },
          count: diamondsToDispense,
          reason: `WITHDRAW_DISPENSE_AMBIGUITY: ${dispenseError ? String(dispenseError) : "External dispense failure"}`,
          status: "BLOCKED",
          createdAt: Date.now()
        });
        intent.status = "QUARANTINED";
        intent.failureReason = "Diamond dispense encountered external failure; placed into blocked quarantine";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during quarantine commit: ${String(err)}`);
        }
        return fail(
          "QUARANTINE_ERROR",
          `Diamond dispensing failed ambiguously. Dispense liability quarantined under recoveryId '${recoveryId}'.`,
          { recoveryId }
        );
      }
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during withdraw commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        accountId,
        coinsDebited: coinsToDebit,
        diamondCountDispensed: diamondsToDispense,
        remainderCoins,
        newBalanceCoins: acc.coins,
        reserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp
      });
    });
  }
  // ==========================================
  // STALL APIS (CLAIM, RENAME, ABANDON, FORECLOSE)
  // ==========================================
  claimStall(accountId, stallId, displayName, location) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      this.getOrCreateAccount(accountId, accountId);
      if (this.ledger.stalls.has(stallId)) {
        return fail("STALL_ALREADY_EXISTS", `Stall '${stallId}' is already claimed`);
      }
      try {
        if (!this.escrowPort.isStallEmpty(stallId)) return fail("ESCROW_ERROR", "Stall storage is not clear; turnover refused");
      } catch (error) {
        return fail("ESCROW_ERROR", `Storage unavailable: ${String(error)}`);
      }
      const existingStall = this.ledger.getStallByOwner(accountId);
      if (existingStall) {
        return fail(
          "STALL_LIMIT_EXCEEDED",
          `Account '${accountId}' already owns stall '${existingStall.stallId}' (max 1 stall/account)`
        );
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("CLAIM_STALL", accountId, { stallId, location }, [accountId]);
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist claim stall intent: ${String(err)}`);
      }
      const stall = {
        status: "ACTIVE",
        stallId,
        ownerAccountId: accountId,
        displayName: this.sanitizeDisplayName(displayName || stallId),
        location,
        revision: 1,
        lotIds: [],
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      this.ledger.stalls.set(stallId, stall);
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit stall claim: ${String(err)}`);
      }
      return ok(stall);
    });
  }
  renameStall(accountId, stallId, newDisplayName) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`acc:${accountId}`, `stl:${stallId}`], () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== accountId) {
        return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "RENAME_STALL",
          accountId,
          { stallId, newDisplayName },
          [accountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist rename stall intent: ${String(err)}`);
      }
      stall.displayName = this.sanitizeDisplayName(newDisplayName);
      stall.revision++;
      stall.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit rename stall: ${String(err)}`);
      }
      return ok(stall);
    });
  }
  /**
   * Abandon safely assigns unsold active lots to owner recovery before releasing stall.
   * Serializes with buyLot by locking all active lot keys in deterministic order.
   */
  abandonStall(accountId, stallId) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const prelimStall = this.ledger.stalls.get(stallId);
    if (!prelimStall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
    if (prelimStall.ownerAccountId !== accountId) {
      return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
    }
    const lotLockKeys = prelimStall.lotIds.map((id) => `lot:${id}`);
    const lockKeys = [`acc:${accountId}`, `stl:${stallId}`, ...lotLockKeys];
    return this.locker.withLocks(lockKeys, () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== accountId) {
        return fail("STALL_NOT_OWNED", `Account '${accountId}' does not own stall '${stallId}'`);
      }
      let activeLotsCount = 0;
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === "ACTIVE") activeLotsCount++;
      }
      if (activeLotsCount > 0) {
        const capErr = this.checkRecoveryCapacity(accountId, activeLotsCount);
        if (capErr) return capErr;
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "ABANDON_STALL",
          accountId,
          { stallId, activeLotsCount },
          [accountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist abandon stall intent: ${String(err)}`);
      }
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === "ACTIVE") {
          lot.status = "DELISTED";
          lot.revision++;
          lot.updatedAt = Date.now();
          const recoveryId = this.generateRecoveryId();
          const recSlotKey = lot.escrowSlotKey;
          let present = false;
          try {
            present = this.escrowPort.has(recSlotKey);
          } catch (error) {
            this.quarantineOperation(intent, `Abandon stock unavailable: ${String(error)}`);
          }
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: accountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: "STALL_ABANDONED",
            status: present ? "PENDING" : "BLOCKED",
            createdAt: Date.now()
          });
        }
      }
      stall.status = "DRAINING";
      stall.lotIds = [];
      stall.revision++;
      this.releaseDrainedStalls();
      if (intent.status !== "QUARANTINED") intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit stall abandonment: ${String(err)}`);
      }
      return ok(void 0);
    });
  }
  releaseDrainedStalls() {
    for (const [id, stall] of this.ledger.stalls) {
      if (stall.status !== "DRAINING") continue;
      const held = Array.from(this.ledger.recoveries.values()).some((r) => r.originStallId === id && (r.status === "PENDING" || r.status === "BLOCKED"));
      if (held || this.isAccountFenced(stall.ownerAccountId)) continue;
      try {
        if (this.escrowPort.isStallEmpty(id)) this.ledger.stalls.delete(id);
      } catch (_) {
      }
    }
  }
  forecloseStall(adminId, stallId, reason) {
    const prelimStall = this.ledger.stalls.get(stallId);
    if (!prelimStall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
    const blocked = this.checkReady(prelimStall.ownerAccountId);
    if (blocked) return blocked;
    const lotLockKeys = prelimStall.lotIds.map((id) => `lot:${id}`);
    const lockKeys = [`stl:${stallId}`, ...lotLockKeys];
    return this.locker.withLocks(lockKeys, () => {
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      let foreclosedCount = 0;
      let quarantinedCount = 0;
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === "ACTIVE") {
          foreclosedCount++;
          quarantinedCount += lot.count;
        }
      }
      const ownerAccountId = stall.ownerAccountId;
      if (foreclosedCount > 0) {
        const capErr = this.checkRecoveryCapacity(ownerAccountId, foreclosedCount);
        if (capErr) return capErr;
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "FORECLOSE_STALL",
          adminId,
          { stallId, ownerAccountId, reason, foreclosedCount, quarantinedCount },
          [ownerAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist foreclose stall intent: ${String(err)}`);
      }
      for (const lotId of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId);
        if (lot && lot.status === "ACTIVE") {
          lot.status = "FORECLOSED";
          lot.revision++;
          lot.updatedAt = Date.now();
          const recoveryId = this.generateRecoveryId();
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: lot.sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: lot.escrowSlotKey,
            itemPreview: lot.itemPreview,
            count: lot.count,
            reason: `STALL_FORECLOSED: ${reason}`,
            status: "PENDING",
            createdAt: Date.now()
          });
        }
      }
      stall.status = "DRAINING";
      stall.lotIds = [];
      stall.revision++;
      this.releaseDrainedStalls();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit foreclose stall: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        stallId,
        ownerAccountId,
        lotsForeclosed: foreclosedCount,
        quarantinedItemCount: quarantinedCount,
        timestamp: intent.timestamp
      });
    });
  }
  // ==========================================
  // SHOP LISTING APIS (LIST, REPRICE, DELIST, BUY)
  // ==========================================
  listLot(sellerAccountId, stallId, item, priceCoins, count) {
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(priceCoins) || priceCoins < this.config.minPriceCoins || priceCoins > this.config.maxPriceCoins) {
      return fail(
        "INVALID_PRICE",
        `Listing price must be between ${this.config.minPriceCoins} and ${this.config.maxPriceCoins} coins`
      );
    }
    if (!Number.isSafeInteger(count) || count < 1) {
      return fail("INVALID_AMOUNT", "Listing count must be an integer >= 1");
    }
    return this.locker.withLocks([`acc:${sellerAccountId}`, `stl:${stallId}`], () => {
      const seller = this.getOrCreateAccount(sellerAccountId, sellerAccountId);
      const stall = this.ledger.stalls.get(stallId);
      if (!stall) return fail("STALL_NOT_FOUND", `Stall '${stallId}' not found`);
      if (stall.ownerAccountId !== sellerAccountId) {
        return fail("STALL_NOT_OWNED", `Account '${sellerAccountId}' does not own stall '${stallId}'`);
      }
      if (stall.status === "DRAINING") return fail("STALL_NOT_OWNED", "Stall is closing; collect remaining goods at the teller");
      let activeLots = 0;
      for (const lotId2 of stall.lotIds) {
        const lot = this.ledger.lots.get(lotId2);
        if (lot && lot.status === "ACTIVE") activeLots++;
      }
      if (activeLots >= this.config.maxLotsPerStall) {
        return fail("LOT_LIMIT_EXCEEDED", `Stall reached maximum capacity of ${this.config.maxLotsPerStall} lots`);
      }
      const support = this.inventoryPort.isSupportedItem(item);
      if (!support.supported) {
        return fail("ITEM_TYPE_UNSUPPORTED", support.reason ?? "Item type is unsupported for economy listing");
      }
      const preview = this.inventoryPort.createPreview(item);
      const lotId = this.generateLotId();
      const escrowSlotKey = `esc_${stallId}_${lotId}`;
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "LIST",
          sellerAccountId,
          { stallId, lotId, escrowSlotKey, priceCoins, count },
          [sellerAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist list intent: ${String(err)}`);
      }
      try {
        this.escrowPort.reserve(escrowSlotKey, stallId);
      } catch (error) {
        if (error instanceof EscrowCapacityError) {
          intent.status = "FAILED";
          intent.failureReason = error.message;
          try {
            this.commit();
          } catch (failure) {
            return fail("STORAGE_ERROR", `Failed to record full storage: ${String(failure)}`);
          }
          return fail("ESCROW_ERROR", error.message);
        }
        this.quarantineOperation(intent, `Storage reservation failed: ${String(error)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("ESCROW_ERROR", `Storage reservation failed; listing held: ${String(error)}`);
      }
      let removal;
      try {
        removal = this.inventoryPort.removeItem(sellerAccountId, (it) => it === item, count);
      } catch (err) {
        this.freezeGateway(`removeItem threw unexpectedly during listLot: ${String(err)}`);
        this.quarantineOperation(intent, `Item removal threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", `Item removal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      if (!removal.success || !removal.item) {
        try {
          this.escrowPort.release(escrowSlotKey);
        } catch (error) {
          this.freezeGateway(`Reservation release failed: ${String(error)}`);
        }
        intent.status = "FAILED";
        intent.failureReason = removal.errorReason ?? "Failed to remove item from seller inventory";
        try {
          this.commit();
        } catch (_) {
        }
        return fail("INSUFFICIENT_ITEMS", removal.errorReason ?? "Failed to remove item from seller inventory");
      }
      try {
        this.escrowPort.deposit(escrowSlotKey, removal.item);
      } catch (err) {
        this.freezeGateway(`escrow deposit threw unexpectedly during listLot: ${String(err)}`);
        this.quarantineOperation(intent, `Escrow deposit threw unexpectedly: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      const lotRecord = {
        lotId,
        stallId,
        sellerAccountId,
        priceCoins,
        count,
        escrowSlotKey,
        itemPreview: preview,
        revision: 1,
        status: "ACTIVE",
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      this.ledger.lots.set(lotId, lotRecord);
      stall.lotIds.push(lotId);
      stall.updatedAt = Date.now();
      let milestonePending = false;
      if (!seller.hasListedBefore) {
        seller.hasListedBefore = true;
        seller.firstListingMilestonePending = true;
        milestonePending = true;
        seller.revision++;
        seller.updatedAt = Date.now();
      }
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit list lot: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        stallId,
        lotId,
        sellerAccountId,
        priceCoins,
        count,
        escrowSlotKey,
        itemPreview: preview,
        firstListingMilestonePending: milestonePending,
        timestamp: intent.timestamp
      });
    });
  }
  repriceLot(sellerAccountId, lotId, newPriceCoins, expectedRevision) {
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(newPriceCoins) || newPriceCoins < this.config.minPriceCoins || newPriceCoins > this.config.maxPriceCoins) {
      return fail(
        "INVALID_PRICE",
        `New price must be between ${this.config.minPriceCoins} and ${this.config.maxPriceCoins} coins`
      );
    }
    return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
      if (lot.sellerAccountId !== sellerAccountId) {
        return fail("LOT_NOT_OWNED", `Account '${sellerAccountId}' does not own lot '${lotId}'`);
      }
      if (lot.status !== "ACTIVE") {
        return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is not active`);
      }
      if (expectedRevision !== void 0 && lot.revision !== expectedRevision) {
        return fail("STALE_REVISION", `Stale revision: expected ${expectedRevision}, actual is ${lot.revision}`);
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("REPRICE", sellerAccountId, { lotId, newPriceCoins }, [sellerAccountId]);
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist reprice intent: ${String(err)}`);
      }
      lot.priceCoins = newPriceCoins;
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit reprice: ${String(err)}`);
      }
      return ok(lot);
    });
  }
  delistLot(sellerAccountId, lotId, expectedRevision) {
    const blocked = this.checkReady(sellerAccountId);
    if (blocked) return blocked;
    const preliminary = this.ledger.lots.get(lotId);
    if (!preliminary) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
    return this.locker.withLocks([`acc:${sellerAccountId}`, `lot:${lotId}`, `stl:${preliminary.stallId}`, `esc:${preliminary.escrowSlotKey}`], () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
      if (lot.sellerAccountId !== sellerAccountId) {
        return fail("LOT_NOT_OWNED", `Account '${sellerAccountId}' does not own lot '${lotId}'`);
      }
      if (lot.status !== "ACTIVE") {
        return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is not active`);
      }
      if (expectedRevision !== void 0 && lot.revision !== expectedRevision) {
        return fail("STALE_REVISION", `Stale revision: expected ${expectedRevision}, actual ${lot.revision}`);
      }
      const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
      if (!escrowItem) {
        return fail("ESCROW_ERROR", `Missing escrow item at slot '${lot.escrowSlotKey}'`);
      }
      const capacity = this.inventoryPort.getAvailableCapacity(sellerAccountId, escrowItem, lot.count);
      if (capacity < lot.count) {
        return fail("INSUFFICIENT_ITEM_SPACE", "Seller inventory has insufficient space to receive delisted item");
      }
      const capErr = this.checkRecoveryCapacity(sellerAccountId, 1);
      if (capErr) return capErr;
      let intent;
      try {
        intent = this.createAndPersistIntent("DELIST", sellerAccountId, { lotId, count: lot.count }, [sellerAccountId]);
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist delist intent: ${String(err)}`);
      }
      let item;
      try {
        item = this.escrowPort.withdraw(lot.escrowSlotKey);
      } catch (err) {
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit(true);
        } catch (_) {
        }
        this.freezeGateway(`Escrow withdraw threw during delist: ${String(err)}`);
        return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      let addRes;
      let addException = void 0;
      try {
        addRes = this.inventoryPort.addItem(sellerAccountId, item);
      } catch (err) {
        addException = err;
      }
      if (addException !== void 0) {
        const recoveryId = this.generateRecoveryId();
        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          originStallId: lot.stallId,
          ownerAccountId: sellerAccountId,
          opId: intent.opId,
          escrowSlotKey: "",
          // no physical recovery item in escrow
          itemPreview: lot.itemPreview,
          count: lot.count,
          reason: `DELIST_DELIVERY_AMBIGUITY: ${String(addException)}`,
          status: "BLOCKED",
          createdAt: Date.now()
        });
        lot.status = "DELISTED";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = "QUARANTINED";
        intent.failureReason = "Delist delivery ambiguous; incident blocked pending investigation";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during delist quarantine commit: ${String(err)}`);
        }
        return fail(
          "QUARANTINE_ERROR",
          `Delist delivery failed ambiguously; incident quarantined under recoveryId '${recoveryId}'`,
          { recoveryId }
        );
      }
      const remainderVal = this.validateDelivery(addRes, lot.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {
        const recoveryId = this.generateRecoveryId();
        const recSlotKey = lot.escrowSlotKey;
        if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(recSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during delist remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {
            }
            return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: "DELIST_PARTIAL_DELIVERY_REMAINDER",
            status: "PENDING",
            createdAt: Date.now()
          });
        } else {
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: sellerAccountId,
            opId: intent.opId,
            escrowSlotKey: "",
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: `DELIST_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`,
            status: "BLOCKED",
            createdAt: Date.now()
          });
        }
        lot.status = "DELISTED";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during delist partial commit: ${String(err)}`);
        }
        return fail(
          "QUARANTINE_ERROR",
          `Delist partially delivered (${remainderVal.deliveredCount} delivered, ${remainderVal.remainderCount} in recovery)`,
          { recoveryId, deliveredCount: remainderVal.deliveredCount, remainderCount: remainderVal.remainderCount }
        );
      }
      try {
        this.escrowPort.release(lot.escrowSlotKey);
      } catch (error) {
        this.quarantineOperation(intent, `Release failed: ${String(error)}`);
        this.freezeGateway("Escrow release failed");
        try {
          this.commit(true);
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", "Delivery recorded for investigation; storage release failed");
      }
      lot.status = "DELISTED";
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during delist commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        stallId: lot.stallId,
        lotId,
        sellerAccountId,
        returnedCount: lot.count,
        timestamp: intent.timestamp
      });
    });
  }
  buyLot(buyerAccountId, lotId, options) {
    const buyerBlocked = this.checkReady(buyerAccountId);
    if (buyerBlocked) return buyerBlocked;
    const prelimLot = this.ledger.lots.get(lotId);
    if (!prelimLot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
    const sellerBlocked = this.checkReady(prelimLot.sellerAccountId);
    if (sellerBlocked) return sellerBlocked;
    const lockKeys = [
      `acc:${buyerAccountId}`,
      `acc:${prelimLot.sellerAccountId}`,
      `lot:${lotId}`,
      `stl:${prelimLot.stallId}`,
      `esc:${prelimLot.escrowSlotKey}`
    ];
    return this.locker.withLocks(lockKeys, () => {
      const lot = this.ledger.lots.get(lotId);
      if (!lot) return fail("LOT_NOT_FOUND", `Lot '${lotId}' not found`);
      if (lot.status !== "ACTIVE") {
        return fail("LOT_NOT_ACTIVE", `Lot '${lotId}' is no longer active (status: ${lot.status})`);
      }
      if (options?.expectedRevision !== void 0 && lot.revision !== options.expectedRevision) {
        return fail("STALE_REVISION", `Stale lot revision: expected ${options.expectedRevision}, actual ${lot.revision}`);
      }
      if (options?.expectedPrice !== void 0 && lot.priceCoins !== options.expectedPrice) {
        return fail("STALE_PRICE", `Stale lot price: expected ${options.expectedPrice}, actual ${lot.priceCoins}`);
      }
      if (buyerAccountId === lot.sellerAccountId) {
        return fail("CANNOT_BUY_OWN_LOT", "Sellers cannot purchase their own lots");
      }
      const buyer = this.getOrCreateAccount(buyerAccountId, buyerAccountId);
      if (buyer.coins < lot.priceCoins) {
        return fail("INSUFFICIENT_FUNDS", `Buyer has ${buyer.coins} coins; lot requires ${lot.priceCoins} coins`);
      }
      const seller = this.getOrCreateAccount(lot.sellerAccountId, lot.sellerAccountId);
      if (totalWealth(seller) + lot.priceCoins > this.config.maxBalanceCoins) {
        return fail("BALANCE_OVERFLOW", "Seller account would exceed maximum balance cap");
      }
      if (!Number.isSafeInteger(seller.lifetimeSalesCoins + lot.priceCoins)) {
        return fail("BALANCE_OVERFLOW", "Lifetime sales counter exceeds exact integer capacity");
      }
      const escrowItem = this.escrowPort.peek(lot.escrowSlotKey);
      if (!escrowItem) {
        return fail("ESCROW_ERROR", `Missing escrow item for lot '${lotId}'`);
      }
      const capacity = this.inventoryPort.getAvailableCapacity(buyerAccountId, escrowItem, lot.count);
      if (capacity < lot.count) {
        return fail(
          "INSUFFICIENT_ITEM_SPACE",
          `Buyer inventory only has capacity for ${capacity} items; requires ${lot.count}`
        );
      }
      const capErr = this.checkRecoveryCapacity(buyerAccountId, 1);
      if (capErr) return capErr;
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "BUY",
          buyerAccountId,
          {
            stallId: lot.stallId,
            lotId,
            sellerAccountId: lot.sellerAccountId,
            priceCoins: lot.priceCoins,
            count: lot.count
          },
          [buyerAccountId, lot.sellerAccountId]
        );
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist buy intent: ${String(err)}`);
      }
      buyer.coins -= lot.priceCoins;
      buyer.revision++;
      buyer.updatedAt = Date.now();
      seller.pendingCoins += lot.priceCoins;
      seller.lifetimeSalesCoins += lot.priceCoins;
      seller.revision++;
      seller.updatedAt = Date.now();
      let item;
      try {
        item = this.escrowPort.withdraw(lot.escrowSlotKey);
      } catch (err) {
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit(true);
        } catch (_) {
        }
        this.freezeGateway(`Escrow withdraw threw during buy: ${String(err)}`);
        return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      let addRes;
      let addException = void 0;
      try {
        addRes = this.inventoryPort.addItem(buyerAccountId, item);
      } catch (err) {
        addException = err;
      }
      let recoveryId;
      if (addException !== void 0) {
        recoveryId = this.generateRecoveryId();
        this.ledger.recoveries.set(recoveryId, {
          recoveryId,
          originStallId: lot.stallId,
          ownerAccountId: buyerAccountId,
          opId: intent.opId,
          escrowSlotKey: "",
          // no physical recovery item in escrow
          itemPreview: lot.itemPreview,
          count: lot.count,
          reason: `BUY_DELIVERY_AMBIGUITY: ${String(addException)}`,
          status: "BLOCKED",
          createdAt: Date.now()
        });
        lot.status = "SOLD";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = "QUARANTINED";
        intent.failureReason = "Buyer item delivery ambiguous; incident blocked pending investigation";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during buy quarantine commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          stallId: lot.stallId,
          lotId,
          buyerAccountId,
          sellerAccountId: lot.sellerAccountId,
          priceCoins: lot.priceCoins,
          count: lot.count,
          quarantined: true,
          recoveryId,
          timestamp: intent.timestamp
        });
      }
      const remainderVal = this.validateDelivery(addRes, lot.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {
        recoveryId = this.generateRecoveryId();
        const recSlotKey = lot.escrowSlotKey;
        if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(recSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during buy remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {
            }
            return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: buyerAccountId,
            opId: intent.opId,
            escrowSlotKey: recSlotKey,
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: "BUY_PARTIAL_DELIVERY_REMAINDER",
            status: "PENDING",
            createdAt: Date.now()
          });
        } else {
          this.ledger.recoveries.set(recoveryId, {
            recoveryId,
            originStallId: lot.stallId,
            ownerAccountId: buyerAccountId,
            opId: intent.opId,
            escrowSlotKey: "",
            itemPreview: lot.itemPreview,
            count: remainderVal.remainderCount,
            reason: `BUY_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`,
            status: "BLOCKED",
            createdAt: Date.now()
          });
        }
        lot.status = "SOLD";
        lot.revision++;
        lot.updatedAt = Date.now();
        intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during buy partial commit: ${String(err)}`);
        }
        return ok({
          opId: intent.opId,
          stallId: lot.stallId,
          lotId,
          buyerAccountId,
          sellerAccountId: lot.sellerAccountId,
          priceCoins: lot.priceCoins,
          count: lot.count,
          quarantined: true,
          recoveryId,
          timestamp: intent.timestamp
        });
      }
      try {
        this.escrowPort.release(lot.escrowSlotKey);
      } catch (error) {
        this.quarantineOperation(intent, `Release failed: ${String(error)}`);
        this.freezeGateway("Escrow release failed");
        try {
          this.commit(true);
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", "Delivery recorded for investigation; storage release failed");
      }
      lot.status = "SOLD";
      lot.revision++;
      lot.updatedAt = Date.now();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during buy commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        stallId: lot.stallId,
        lotId,
        buyerAccountId,
        sellerAccountId: lot.sellerAccountId,
        priceCoins: lot.priceCoins,
        count: lot.count,
        quarantined: false,
        timestamp: intent.timestamp
      });
    });
  }
  // ==========================================
  // RECOVERY & OWNER CLAIMS
  // ==========================================
  getRecoveryEntries(accountId) {
    const list = [];
    for (const rec of this.ledger.recoveries.values()) {
      if (rec.ownerAccountId === accountId) {
        list.push(rec);
      }
    }
    return list;
  }
  claimRecoveryItem(accountId, recoveryId) {
    const blocked = this.checkReady(accountId);
    if (blocked) return blocked;
    const preliminary = this.ledger.recoveries.get(recoveryId);
    if (!preliminary) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
    const lockKeys = [`acc:${accountId}`, `rec:${recoveryId}`, `esc:${preliminary.escrowSlotKey}`];
    if (preliminary.originStallId) lockKeys.push(`stl:${preliminary.originStallId}`);
    return this.locker.withLocks(lockKeys, () => {
      const rec = this.ledger.recoveries.get(recoveryId);
      if (!rec) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
      if (rec.ownerAccountId !== accountId) {
        return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' belongs to another account`);
      }
      if (rec.status === "BLOCKED") {
        return fail(
          "QUARANTINE_ERROR",
          `Recovery entry '${recoveryId}' is blocked for investigation and cannot be claimed automatically`
        );
      }
      if (rec.status !== "PENDING") {
        return fail("RECOVERY_ALREADY_CLAIMED", `Recovery entry '${recoveryId}' is already ${rec.status}`);
      }
      if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
        return fail("ESCROW_ERROR", `No untouched physical escrow item exists for recovery slot '${rec.escrowSlotKey}'`);
      }
      const escrowItem = this.escrowPort.peek(rec.escrowSlotKey);
      if (!escrowItem) {
        return fail("ESCROW_ERROR", `Missing item in escrow slot '${rec.escrowSlotKey}'`);
      }
      const capacity = this.inventoryPort.getAvailableCapacity(accountId, escrowItem, rec.count);
      if (capacity < rec.count) {
        return fail(
          "INSUFFICIENT_ITEM_SPACE",
          `Inventory capacity (${capacity}) is insufficient for ${rec.count} items`
        );
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("RECOVERY_CLAIM", accountId, { recoveryId, count: rec.count }, [accountId]);
      } catch (err) {
        if (err instanceof EconomyError) {
          return fail(err.code, err.message, err.context);
        }
        return fail("STORAGE_ERROR", `Failed to persist recovery claim intent: ${String(err)}`);
      }
      let item;
      try {
        item = this.escrowPort.withdraw(rec.escrowSlotKey);
      } catch (err) {
        this.freezeGateway(`Escrow withdraw threw during claim: ${String(err)}`);
        this.quarantineOperation(intent, `Escrow withdraw threw: ${String(err)}`);
        try {
          this.commit();
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", `Escrow withdrawal threw unexpectedly; gateway frozen: ${String(err)}`);
      }
      let addRes;
      let addException = void 0;
      try {
        addRes = this.inventoryPort.addItem(accountId, item);
      } catch (err) {
        addException = err;
      }
      if (addException !== void 0) {
        rec.status = "BLOCKED";
        rec.escrowSlotKey = "";
        rec.reason = `CLAIM_DELIVERY_AMBIGUITY: ${String(addException)}`;
        intent.status = "QUARANTINED";
        intent.failureReason = "Recovery claim delivery ambiguous; entry blocked";
        try {
          this.commit();
        } catch (_) {
        }
        return fail("QUARANTINE_ERROR", "Delivery failed ambiguously during recovery claim; incident blocked");
      }
      const remainderVal = this.validateDelivery(addRes, rec.count);
      if (!remainderVal.valid || remainderVal.remainderCount > 0) {
        if (remainderVal.valid && remainderVal.remainderItem !== void 0 && remainderVal.remainderCount > 0) {
          try {
            this.escrowPort.deposit(rec.escrowSlotKey, remainderVal.remainderItem);
          } catch (err) {
            this.freezeGateway(`Escrow deposit threw during claim remainder: ${String(err)}`);
            this.quarantineOperation(intent, `Escrow deposit threw: ${String(err)}`);
            try {
              this.commit();
            } catch (_) {
            }
            return fail("READ_ONLY_MODE", `Escrow deposit threw unexpectedly; gateway frozen: ${String(err)}`);
          }
          rec.count = remainderVal.remainderCount;
          rec.status = "PENDING";
        } else {
          rec.count = remainderVal.remainderCount;
          rec.status = "BLOCKED";
          rec.escrowSlotKey = "";
          rec.reason = `CLAIM_PARTIAL_AMBIGUITY: ${remainderVal.reason ?? "Contradictory or absent remainder"}`;
        }
        intent.status = remainderVal.valid ? "COMMITTED" : "QUARANTINED";
        try {
          this.commit();
        } catch (err) {
          return fail("STORAGE_ERROR", `Storage failure during partial claim commit: ${String(err)}`);
        }
        if (!remainderVal.valid) return fail("QUARANTINE_ERROR", "Recovery delivery evidence is contradictory or incomplete; incident blocked", { recoveryId });
        return ok({
          opId: intent.opId,
          recoveryId,
          accountId,
          count: remainderVal.deliveredCount,
          timestamp: intent.timestamp
        });
      }
      try {
        this.escrowPort.release(rec.escrowSlotKey);
      } catch (error) {
        this.quarantineOperation(intent, `Recovery release failed: ${String(error)}`);
        this.freezeGateway("Recovery release failed");
        try {
          this.commit(true);
        } catch (_) {
        }
        return fail("READ_ONLY_MODE", "Recovery requires investigation");
      }
      rec.status = "CLAIMED";
      rec.claimedAt = Date.now();
      this.releaseDrainedStalls();
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during claim commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        recoveryId,
        accountId,
        count: rec.count,
        timestamp: intent.timestamp
      });
    });
  }
  reviewRecoveryIncident(adminId, recoveryId, action) {
    const recCheck = this.ledger.recoveries.get(recoveryId);
    if (!recCheck) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
    const blocked = this.checkReady(recCheck.ownerAccountId);
    if (blocked) return blocked;
    return this.locker.withLocks([`rec:${recoveryId}`], () => {
      const rec = this.ledger.recoveries.get(recoveryId);
      if (!rec) return fail("RECOVERY_NOT_FOUND", `Recovery entry '${recoveryId}' not found`);
      if (rec.status !== "BLOCKED") {
        return fail("QUARANTINE_ERROR", `Recovery entry '${recoveryId}' is not blocked (status: ${rec.status})`);
      }
      if (action === "APPROVE") {
        if (!rec.escrowSlotKey || !this.escrowPort.has(rec.escrowSlotKey)) {
          return fail(
            "QUARANTINE_ERROR",
            `Cannot approve recovery entry '${recoveryId}': absent proven untouched existing escrow item`
          );
        }
      }
      let intent;
      try {
        intent = this.createAndPersistIntent("ADMIN_TAKE", adminId, { recoveryId, action });
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist review intent: ${String(err)}`);
      }
      rec.status = action === "APPROVE" ? "PENDING" : "WRITTEN_OFF";
      rec.reason = `${rec.reason} [REVIEWED: ${action} by ${adminId}]`;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to commit incident review: ${String(err)}`);
      }
      return ok(rec);
    });
  }
  // ==========================================
  // BACKED ADMIN GIVE / TAKE
  // ==========================================
  adminGiveCoins(adminId, targetAccountId, amount, reason) {
    const blocked = this.checkReady(targetAccountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
      return fail(
        "INVALID_AMOUNT",
        `Admin give amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
      );
    }
    return this.locker.withLocks([`acc:${targetAccountId}`, "global:reserve"], () => {
      const target = this.getOrCreateAccount(targetAccountId, targetAccountId);
      if (totalWealth(target) + amount > this.config.maxBalanceCoins) {
        return fail("BALANCE_OVERFLOW", `Target account would exceed balance cap of ${this.config.maxBalanceCoins}`);
      }
      const reserveIncrease = amount / this.config.diamondToCoinRate;
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "ADMIN_GIVE",
          adminId,
          { targetAccountId, amount, reason, reserveIncrease },
          [targetAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist admin give intent: ${String(err)}`);
      }
      target.coins += amount;
      target.revision++;
      target.updatedAt = Date.now();
      this.ledger.reserveDiamonds += reserveIncrease;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during admin give commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        targetAccountId,
        amountCoins: amount,
        reserveChangeDiamonds: reserveIncrease,
        newBalanceCoins: target.coins,
        newReserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp
      });
    });
  }
  adminTakeCoins(adminId, targetAccountId, amount, reason) {
    const blocked = this.checkReady(targetAccountId);
    if (blocked) return blocked;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount % this.config.diamondToCoinRate !== 0) {
      return fail(
        "INVALID_AMOUNT",
        `Admin take amount must be a positive integer multiple of ${this.config.diamondToCoinRate}`
      );
    }
    return this.locker.withLocks([`acc:${targetAccountId}`, "global:reserve"], () => {
      const target = this.ledger.accounts.get(targetAccountId);
      if (!target) return fail("ACCOUNT_NOT_FOUND", `Account '${targetAccountId}' not found`);
      if (totalWealth(target) < amount) {
        return fail("INSUFFICIENT_FUNDS", `Target account has ${target.coins} coins; requires ${amount}`);
      }
      const reserveDecrease = amount / this.config.diamondToCoinRate;
      if (this.ledger.reserveDiamonds < reserveDecrease) {
        return fail("INSUFFICIENT_RESERVE", "Bank reserve has insufficient diamonds for backed deduction");
      }
      let intent;
      try {
        intent = this.createAndPersistIntent(
          "ADMIN_TAKE",
          adminId,
          { targetAccountId, amount, reason, reserveDecrease },
          [targetAccountId]
        );
      } catch (err) {
        return fail("STORAGE_ERROR", `Failed to persist admin take intent: ${String(err)}`);
      }
      const fromAvailable = Math.min(target.coins, amount);
      target.coins -= fromAvailable;
      target.pendingCoins -= amount - fromAvailable;
      target.revision++;
      target.updatedAt = Date.now();
      this.ledger.reserveDiamonds -= reserveDecrease;
      intent.status = "COMMITTED";
      try {
        this.commit();
      } catch (err) {
        return fail("STORAGE_ERROR", `Storage failure during admin take commit: ${String(err)}`);
      }
      return ok({
        opId: intent.opId,
        targetAccountId,
        amountCoins: amount,
        reserveChangeDiamonds: -reserveDecrease,
        newBalanceCoins: target.coins,
        newReserveDiamonds: this.ledger.reserveDiamonds,
        timestamp: intent.timestamp
      });
    });
  }
  // ==========================================
  // RANKINGS & BROADCAST DATA
  // ==========================================
  getLeaderboard(limit = 100) {
    return this.ledger.getLeaderboard(limit);
  }
  getChatTopAccounts() {
    return this.ledger.getChatTopAccounts();
  }
  getHologramTopAccounts() {
    return this.ledger.getHologramTopAccounts();
  }
  // ==========================================
  // DIAGNOSTICS & AUDITING
  // ==========================================
  getDiagnostics() {
    const diag = this.ledger.getDiagnostics(this.shardBytesUsage);
    const extraWarnings = [...diag.warnings];
    if (this.frozen) {
      extraWarnings.push(`GATEWAY_FROZEN: ${this.freezeReason ?? "storage write failure"}`);
    }
    if (this.fencedOpIds.size > 0) {
      extraWarnings.push(`INTERRUPTED_OPERATIONS_FENCED: ${this.fencedOpIds.size} interrupted operation(s) fenced on startup`);
    }
    if (this.fencedAccounts.size > 0) {
      extraWarnings.push(`FENCED_ACCOUNTS: ${this.fencedAccounts.size} account(s) fenced pending explicit reconciliation`);
    }
    return {
      ...diag,
      healthy: !this.ledger.corrupted && !this.frozen && this.fencedOpIds.size === 0 && diag.invariantHolds,
      warnings: extraWarnings
    };
  }
  getAuditLog(limit = 50) {
    return this.ledger.operations.slice(-limit);
  }
  // ==========================================
  // INTERNAL HELPERS
  // ==========================================
  sanitizeDisplayName(name) {
    const trimmed = name.trim().replace(/§[0-9a-fk-or]/gi, "");
    const clean = trimmed.length > 0 ? trimmed : "Unknown";
    return clean.slice(0, this.config.maxDisplayNameLength);
  }
  generateOpId(type) {
    return `op_${type.toLowerCase()}_${Date.now()}_${++this.opSeq}`;
  }
  generateLotId() {
    return `lot_${Date.now()}_${++this.lotSeq}`;
  }
  generateRecoveryId() {
    return `rec_${Date.now()}_${++this.recSeq}`;
  }
};

// server-addons/economy/src/runtime/inventory.ts
import {
  world as world3,
  system as system2,
  ItemStack as ItemStack2
} from "@minecraft/server";
var MinecraftInventory = class {
  activeBindings = /* @__PURE__ */ new Map();
  getPlayer(holderId) {
    if (!holderId || typeof holderId !== "string") {
      throw new Error("Invalid holderId: account ID must be a non-empty string");
    }
    const matching = [];
    for (const p of world3.getAllPlayers()) {
      if (p.getDynamicProperty("bedrock_econ:account_id") === holderId) {
        matching.push(p);
      }
    }
    if (matching.length === 0) {
      throw new Error(`Player with account ID ${holderId} not found`);
    }
    if (matching.length > 1) {
      throw new Error(`Duplicate players found for account ID ${holderId}`);
    }
    const player = matching[0];
    const worldPlayerId = world3.getDynamicProperty(`bedrock_econ:account_binding:${holderId}`);
    if (typeof worldPlayerId === "string" && worldPlayerId !== player.id) {
      throw new Error(`Conflicting world reverse binding for account ${holderId}`);
    }
    const worldAccountId = world3.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
    if (typeof worldAccountId === "string" && worldAccountId !== holderId) {
      throw new Error(`Conflicting world reverse binding for player ${player.id}`);
    }
    return player;
  }
  isOrdinaryDiamond(item) {
    if (!item || item.typeId !== "minecraft:diamond") return false;
    if (item.nameTag !== void 0 && item.nameTag !== "") return false;
    const lore = item.getLore();
    if (lore && lore.length > 0) return false;
    const dpIds = item.getDynamicPropertyIds();
    if (dpIds && dpIds.length > 0) return false;
    const enchantComp = item.getComponent("enchantable");
    if (enchantComp && typeof enchantComp.getEnchantments === "function") {
      const enchants = enchantComp.getEnchantments();
      if (enchants && enchants.length > 0) return false;
    }
    const durabilityComp = item.getComponent("durability");
    if (durabilityComp && typeof durabilityComp.damage === "number" && durabilityComp.damage > 0) return false;
    return true;
  }
  selectStack(holderId, slot) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) throw new Error("Player inventory container unavailable");
    if (slot < 0 || slot >= inv.container.size) {
      throw new Error(`Invalid slot index ${slot}`);
    }
    const item = inv.container.getItem(slot);
    if (!item) throw new Error(`No item at slot ${slot}`);
    const handle = item.clone();
    this.activeBindings.set(holderId, {
      slot,
      tick: system2.currentTick,
      handle
    });
    return handle;
  }
  isSupportedItem(item) {
    if (!item || item.typeId === "minecraft:air") {
      return { supported: false, reason: "Air or empty item is not supported" };
    }
    if (item.typeId.includes("shulker_box") || item.typeId.includes("bundle")) {
      return { supported: false, reason: "Nested containers (all shulker boxes and bundles, including empty ones) are not qualified for listing" };
    }
    return { supported: true };
  }
  createPreview(item) {
    const durability = item.getComponent("durability");
    const enchantable = item.getComponent("enchantable");
    let enchants;
    if (enchantable && typeof enchantable.getEnchantments === "function") {
      enchants = enchantable.getEnchantments().map((e) => {
        const typeId = e?.type?.id ?? "unknown";
        return `${typeId}:${e.level}`;
      });
    }
    return {
      typeId: item.typeId,
      nameTag: item.nameTag,
      amount: item.amount,
      damage: durability ? durability.damage : void 0,
      enchantmentsSummary: enchants,
      lore: item.getLore()
    };
  }
  getAvailableCapacity(holderId, itemTemplate, requestedCount) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    const maxStack = itemTemplate.maxAmount || 64;
    let space = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item = inv.container.getItem(i);
      if (!item) {
        space += maxStack;
      } else if (item.isStackableWith(itemTemplate)) {
        space += Math.max(0, maxStack - item.amount);
      }
      if (space >= requestedCount) return requestedCount;
    }
    return space;
  }
  getDiamondCapacity(holderId) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    let space = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item = inv.container.getItem(i);
      if (!item) {
        space += 64;
      } else if (this.isOrdinaryDiamond(item)) {
        space += Math.max(0, 64 - item.amount);
      }
    }
    return space;
  }
  countDiamonds(holderId) {
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return 0;
    let count = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item = inv.container.getItem(i);
      if (item && this.isOrdinaryDiamond(item)) {
        count += item.amount;
      }
    }
    return count;
  }
  removeDiamonds(holderId, count) {
    if (count <= 0) return { success: true, removedCount: 0 };
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return { success: false, removedCount: 0 };
    if (this.countDiamonds(holderId) < count) {
      return { success: false, removedCount: 0 };
    }
    let remaining = count;
    for (let i = 0; i < inv.container.size && remaining > 0; i++) {
      const item = inv.container.getItem(i);
      if (item && this.isOrdinaryDiamond(item)) {
        if (item.amount <= remaining) {
          remaining -= item.amount;
          inv.container.setItem(i, void 0);
        } else {
          item.amount -= remaining;
          inv.container.setItem(i, item);
          remaining = 0;
        }
      }
    }
    return { success: remaining === 0, removedCount: count - remaining };
  }
  addDiamonds(holderId, count) {
    if (count <= 0) return { success: true, addedCount: 0 };
    if (this.getDiamondCapacity(holderId) < count) {
      return { success: false, addedCount: 0 };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return { success: false, addedCount: 0 };
    let remaining = count;
    while (remaining > 0) {
      const chunk = Math.min(remaining, 64);
      const stack = new ItemStack2("minecraft:diamond", chunk);
      const rem = inv.container.addItem(stack);
      if (rem && rem.amount > 0) {
        remaining -= chunk - rem.amount;
        break;
      }
      remaining -= chunk;
    }
    return { success: remaining === 0, addedCount: count - remaining };
  }
  hasItem(holderId, itemMatcher, count) {
    if (count <= 0) return true;
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) return false;
    const binding = this.activeBindings.get(holderId);
    if (binding && binding.tick === system2.currentTick && itemMatcher(binding.handle)) {
      const actual = inv.container.getItem(binding.slot);
      if (actual && (actual.isStackableWith(binding.handle) || actual.maxAmount === 1 && actual.typeId === binding.handle.typeId) && actual.amount >= count) {
        return true;
      }
    }
    let total = 0;
    for (let i = 0; i < inv.container.size; i++) {
      const item = inv.container.getItem(i);
      if (item && itemMatcher(item)) {
        total += item.amount;
        if (total >= count) return true;
      }
    }
    return false;
  }
  removeItem(holderId, matcherOrSlot, count) {
    if (count <= 0) {
      return { success: false, errorReason: "INVALID_COUNT" };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) {
      return { success: false, errorReason: "INVENTORY_UNAVAILABLE" };
    }
    let targetSlot = -1;
    let expectedHandle;
    if (typeof matcherOrSlot === "number") {
      targetSlot = matcherOrSlot;
    } else {
      const binding = this.activeBindings.get(holderId);
      if (!binding) {
        return { success: false, errorReason: "NO_ACTIVE_BINDING" };
      }
      if (binding.tick !== system2.currentTick) {
        this.activeBindings.delete(holderId);
        return { success: false, errorReason: "SELECTION_EXPIRED" };
      }
      if (!matcherOrSlot(binding.handle)) {
        return { success: false, errorReason: "MATCHER_MISMATCH" };
      }
      targetSlot = binding.slot;
      expectedHandle = binding.handle;
    }
    this.activeBindings.delete(holderId);
    if (targetSlot < 0 || targetSlot >= inv.container.size) {
      return { success: false, errorReason: "ITEM_NOT_FOUND" };
    }
    const currentStack = inv.container.getItem(targetSlot);
    if (!currentStack) {
      return { success: false, errorReason: "SLOT_EMPTY" };
    }
    if (expectedHandle) {
      if (currentStack.typeId !== expectedHandle.typeId || !currentStack.isStackableWith(expectedHandle) && currentStack.maxAmount !== 1) {
        return { success: false, errorReason: "SLOT_MUTATED" };
      }
    }
    if (currentStack.amount < count) {
      return { success: false, errorReason: "INSUFFICIENT_ITEMS" };
    }
    const removedPayload = currentStack.clone();
    removedPayload.amount = count;
    if (currentStack.amount === count) {
      inv.container.setItem(targetSlot, void 0);
    } else {
      currentStack.amount -= count;
      inv.container.setItem(targetSlot, currentStack);
    }
    return { success: true, item: removedPayload };
  }
  addItem(holderId, item) {
    if (!item || item.amount <= 0) {
      return { success: true, overflowCount: 0, deliveredCount: 0, remainderCount: 0, ambiguous: false };
    }
    const player = this.getPlayer(holderId);
    const inv = player.getComponent("inventory");
    if (!inv || !inv.container) {
      return {
        success: false,
        overflowCount: item.amount,
        deliveredCount: 0,
        remainderCount: item.amount,
        remainderItem: item.clone(),
        ambiguous: false
      };
    }
    const original = item.amount;
    const capacity = this.getAvailableCapacity(holderId, item, original);
    if (capacity === 0) {
      return {
        success: false,
        overflowCount: original,
        deliveredCount: 0,
        remainderCount: original,
        remainderItem: item.clone(),
        ambiguous: false
      };
    }
    try {
      const toAdd = item.clone();
      const remainder = inv.container.addItem(toAdd);
      if (!remainder || remainder.amount === 0) {
        return {
          success: true,
          overflowCount: 0,
          deliveredCount: original,
          remainderCount: 0,
          ambiguous: false
        };
      }
      const remCount = remainder.amount;
      const delivered = original - remCount;
      return {
        success: false,
        overflowCount: remCount,
        deliveredCount: delivered,
        remainderCount: remCount,
        remainderItem: remainder.clone(),
        ambiguous: false
      };
    } catch (err) {
      return {
        success: false,
        overflowCount: original,
        deliveredCount: 0,
        remainderCount: original,
        remainderItem: item.clone(),
        errorReason: err instanceof Error ? err.message : String(err),
        ambiguous: true
      };
    }
  }
};

// server-addons/economy/src/runtime/storage.ts
import { world as world4 } from "@minecraft/server";
var WorldStoragePort = class _WorldStoragePort {
  static PREFIX = "bedrock_econ:shard:";
  static INDEX_KEY = "bedrock_econ:shard_index";
  static MAX_SHARD_BYTES = 3e4;
  static getUtf8Bytes(str) {
    let bytes = 0;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code <= 127) {
        bytes += 1;
      } else if (code <= 2047) {
        bytes += 2;
      } else if (code >= 55296 && code <= 56319) {
        const next = str.charCodeAt(i + 1);
        if (next >= 56320 && next <= 57343) {
          bytes += 4;
          i++;
        } else bytes += 3;
      } else {
        bytes += 3;
      }
    }
    return bytes;
  }
  validateKey(key) {
    if (typeof key !== "string" || key.length === 0) {
      throw new Error("Storage key must be a non-empty string");
    }
    if (key.includes("\0")) {
      throw new Error(`Storage key '${key}' contains invalid characters`);
    }
  }
  getIndex() {
    const raw = world4.getDynamicProperty(_WorldStoragePort.INDEX_KEY);
    if (raw === void 0 || raw === null) return [];
    if (typeof raw !== "string") {
      throw new Error(`Corrupted index property for ${_WorldStoragePort.INDEX_KEY}`);
    }
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        throw new Error("Index JSON root is not an array");
      }
      if (parsed.some((k) => typeof k !== "string" || !k || k.includes("\0")) || new Set(parsed).size !== parsed.length) {
        throw new Error("Invalid or duplicate shard index keys");
      }
      return parsed;
    } catch (err) {
      throw new Error(`Corrupted shard index in world storage, failing closed: ${err}`);
    }
  }
  saveIndex(keys) {
    const serialized = JSON.stringify(keys);
    const bytes = _WorldStoragePort.getUtf8Bytes(serialized);
    if (bytes > _WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard index exceeds ${_WorldStoragePort.MAX_SHARD_BYTES} byte limit (${bytes} bytes)`);
    }
    world4.setDynamicProperty(_WorldStoragePort.INDEX_KEY, serialized);
  }
  loadShard(key) {
    this.validateKey(key);
    this.getIndex();
    const val = world4.getDynamicProperty(_WorldStoragePort.PREFIX + key);
    if (val === void 0) return null;
    if (typeof val !== "string") throw new Error(`Corrupted non-string shard '${key}'`);
    return val;
  }
  saveShard(key, data) {
    this.validateKey(key);
    if (typeof data !== "string") {
      throw new Error(`Data for shard '${key}' must be a string`);
    }
    const bytes = _WorldStoragePort.getUtf8Bytes(data);
    if (bytes > _WorldStoragePort.MAX_SHARD_BYTES) {
      throw new Error(`Shard '${key}' exceeds ${_WorldStoragePort.MAX_SHARD_BYTES} UTF-8 byte limit (${bytes} bytes)`);
    }
    const index = this.getIndex();
    if (!index.includes(key)) {
      index.push(key);
      if (_WorldStoragePort.getUtf8Bytes(JSON.stringify(index)) > _WorldStoragePort.MAX_SHARD_BYTES) {
        throw new Error("Shard index capacity exhausted before write");
      }
    }
    world4.setDynamicProperty(_WorldStoragePort.PREFIX + key, data);
    if (!this.getIndex().includes(key)) {
      this.saveIndex(index);
    }
  }
  deleteShard(key) {
    this.validateKey(key);
    const index = this.getIndex();
    world4.setDynamicProperty(_WorldStoragePort.PREFIX + key, void 0);
    if (index.includes(key)) {
      const updated = index.filter((k) => k !== key);
      this.saveIndex(updated);
    }
  }
  listShardKeys(prefix) {
    const index = this.getIndex();
    if (prefix === void 0 || prefix === null || prefix === "") {
      return [...index];
    }
    if (typeof prefix !== "string") {
      throw new Error("Storage key prefix must be a string");
    }
    return index.filter((k) => k.startsWith(prefix));
  }
};

// server-addons/economy/src/runtime/bank_protection_bridge.ts
import { system as system3, ScriptEventSource } from "@minecraft/server";
var acknowledgements = /* @__PURE__ */ new Map();
var installed = false;
function bankZoneId(state) {
  return computeChecksum(JSON.stringify([state.dimension, state.origin, state.bounds]));
}
function installBankProtectionBridge() {
  if (installed) return;
  installed = true;
  system3.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.id !== "economy:bank_protection_ack" || event.sourceType !== ScriptEventSource.Server || event.sourceEntity || event.sourceBlock) return;
    try {
      const data = JSON.parse(event.message);
      if (data.version !== 1 || !["landclaim", "grave"].includes(data.addon) || typeof data.zoneId !== "string" || typeof data.ready !== "boolean") return;
      const record = acknowledgements.get(data.zoneId);
      if (!record) return;
      if (data.ready) record[data.addon] = Date.now();
      else delete record[data.addon];
    } catch (_) {
    }
  });
}
function requestBankProtection(state, createClaim = false) {
  installBankProtectionBridge();
  const zoneId = bankZoneId(state);
  if (!acknowledgements.has(zoneId)) acknowledgements.set(zoneId, {});
  system3.sendScriptEvent("economy:bank_protection", JSON.stringify({ version: 1, zoneId, dimension: state.dimension, bounds: state.bounds, origin: state.origin, createClaim }));
}
function bankProtectionReady(state) {
  const a = acknowledgements.get(bankZoneId(state));
  const now = Date.now(), cutoff = now - 9e4;
  return !!a && a.landclaim !== void 0 && a.grave !== void 0 && a.landclaim > cutoff && a.landclaim <= now && a.grave > cutoff && a.grave <= now;
}

// server-addons/economy/src/runtime/bank.ts
import {
  world as world5,
  system as system4,
  BlockVolume,
  BlockPermutation as BlockPermutation2,
  PlayerPermissionLevel as PlayerPermissionLevel2
} from "@minecraft/server";
var defaultLayoutConfig = {
  verified: false,
  name: "economy:bank",
  dimensions: { width: 33, height: 32, length: 37 },
  centroidOffset: { x: 16, y: 0, z: 18 },
  shulkers: [],
  tellers: [],
  displays: [],
  terminals: []
};
function configureBankLayout(layout) {
  defaultLayoutConfig = layout;
}
function isOperator(player) {
  return player.playerPermissionLevel === PlayerPermissionLevel2.Operator;
}
function surveyFootprint(dimension, origin, layout) {
  if (dimension.id !== "minecraft:overworld") {
    return { valid: false, reason: "Bank can only be placed in minecraft:overworld" };
  }
  const { width, height, length } = layout.dimensions;
  const buffer = 2;
  const minY = origin.y - 4 - buffer;
  const maxY = origin.y + height - 1 + buffer;
  if (minY < -64 || maxY > 319) {
    return { valid: false, reason: `Bank bounds [${minY}, ${maxY}] exceed Overworld height limits [-64, 319]` };
  }
  if (Math.abs(origin.x) > 3e7 || Math.abs(origin.z) > 3e7 || Math.abs(origin.x + width) > 3e7 || Math.abs(origin.z + length) > 3e7) {
    return { valid: false, reason: "Bank bounds exceed world border limits" };
  }
  for (let dx = 0; dx < width; dx++) {
    for (let dz = 0; dz < length; dz++) {
      const x = origin.x + dx, z = origin.z + dz;
      const b = dimension.getTopmostBlock({ x, z });
      if (!b) return { valid: false, reason: `Unloaded survey column (${x}, ${z})` };
      if (b.isLiquid) return { valid: false, reason: `Liquid surface at (${x}, ${z})` };
      if (b.location.y >= origin.y) return { valid: false, reason: `Occupied bank volume at (${x}, ${b.location.y}, ${z})` };
    }
  }
  for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
    const vx = origin.x + 1 + i % 16 * 2;
    const vy = origin.y - 3;
    const vz = origin.z + 1 + Math.floor(i / 16) * 2;
    const vb = dimension.getBlock({ x: vx, y: vy, z: vz });
    if (!vb) return { valid: false, reason: `Vault chunk unloaded at (${vx}, ${vy}, ${vz})` };
    if (vb.isLiquid) return { valid: false, reason: `Liquid in vault volume at (${vx}, ${vy}, ${vz})` };
    if (!vb.isAir && vb.typeId !== "minecraft:barrel") {
      return { valid: false, reason: `Vault volume obstructed by ${vb.typeId} at (${vx}, ${vy}, ${vz}). Manual vault preparation required.` };
    }
  }
  return { valid: true };
}
function createBankRuntime(customLayout) {
  function getActiveLayout() {
    return customLayout || defaultLayoutConfig;
  }
  let activeEngine;
  const pendingPreviews = /* @__PURE__ */ new Map();
  let lastLeaderboardUpdate = 0;
  let cachedLeaderboardText = "\xA76\xA7lCentral Bank Status\xA7r\n\xA77Awaiting core data\xA7r";
  let reconciliationIntervalId;
  function getState() {
    const raw = world5.getDynamicProperty("bedrock_econ:bank_state");
    if (raw === void 0 || raw === null || raw === "") return void 0;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("Bank state dynamic property corrupted: invalid JSON syntax");
    }
    if (typeof parsed !== "object" || parsed === null || typeof parsed.cx !== "number" || !Number.isInteger(parsed.cx) || typeof parsed.cz !== "number" || !Number.isInteger(parsed.cz) || typeof parsed.dimension !== "string" || parsed.dimension !== "minecraft:overworld" || !parsed.origin || typeof parsed.origin.x !== "number" || typeof parsed.origin.y !== "number" || typeof parsed.origin.z !== "number" || ![parsed.origin.x, parsed.origin.y, parsed.origin.z].every(Number.isSafeInteger) || !parsed.bounds || !parsed.bounds.min || !parsed.bounds.max || typeof parsed.bounds.min.x !== "number" || typeof parsed.bounds.min.y !== "number" || typeof parsed.bounds.min.z !== "number" || typeof parsed.bounds.max.x !== "number" || typeof parsed.bounds.max.y !== "number" || typeof parsed.bounds.max.z !== "number" || ![parsed.bounds.min.x, parsed.bounds.min.y, parsed.bounds.min.z, parsed.bounds.max.x, parsed.bounds.max.y, parsed.bounds.max.z].every(Number.isSafeInteger) || parsed.bounds.min.x > parsed.bounds.max.x || parsed.bounds.min.y > parsed.bounds.max.y || parsed.bounds.min.z > parsed.bounds.max.z) {
      throw new Error("Bank state dynamic property corrupted: schema validation failed");
    }
    return parsed;
  }
  function isMaintenance() {
    const comm = world5.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (!comm) return true;
    const raw = world5.getDynamicProperty("bedrock_econ:maintenance_mode");
    return raw === void 0 ? true : raw === true || raw === "true";
  }
  function setMaintenance(player, enabled) {
    if (!isOperator(player)) {
      throw new Error("Operator permission required to modify maintenance mode");
    }
    world5.setDynamicProperty("bedrock_econ:maintenance_mode", enabled);
  }
  function canMutate(player) {
    const layout = getActiveLayout();
    const state = getState();
    if (!state) return false;
    if (getActiveLayout().layoutVersion === 2 && !bankProtectionReady(state)) return false;
    const commProp = world5.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (!commProp) return false;
    if (activeEngine) {
      const coreComm = activeEngine.getBankCommission();
      if (!coreComm || !coreComm.commissioned) return false;
      if (activeEngine.isFrozen()) return false;
      const diag = activeEngine.getDiagnostics();
      if (!diag.healthy || !diag.invariantHolds) return false;
    }
    if (isMaintenance()) return false;
    if (player.dimension.id !== state.dimension) return false;
    const ploc = player.location;
    const cx = state.cx;
    const cz = state.cz;
    const dx = ploc.x - cx;
    const dz = ploc.z - cz;
    if (dx * dx + dz * dz > 48 * 48) return false;
    if (ploc.y < state.bounds.min.y - 2 || ploc.y > state.bounds.max.y + 4) {
      return false;
    }
    if (layout.layoutVersion === 2) return ploc.y < state.origin.y + (layout.staffMinY ?? 6) && storageReady(state, layout.storagePairs);
    for (let i = 0; i < 80; i++) {
      const vx = state.origin.x + 1 + i % 16 * 2;
      const vy = state.origin.y - 3;
      const vz = state.origin.z + 1 + Math.floor(i / 16) * 2;
      const vb = player.dimension.getBlock({ x: vx, y: vy, z: vz });
      if (!vb || vb.typeId !== "minecraft:barrel") return false;
    }
    return true;
  }
  function stallAt(block) {
    const layout = getActiveLayout();
    const state = getState();
    if (!state || block.dimension.id !== state.dimension) return void 0;
    const relX = block.location.x - state.origin.x;
    const relY = block.location.y - state.origin.y;
    const relZ = block.location.z - state.origin.z;
    const match = layout.shulkers.find((s) => s.x === relX && s.y === relY && s.z === relZ);
    if (!match) return void 0;
    return {
      id: match.id,
      location: { dimension: state.dimension, x: block.location.x, y: block.location.y, z: block.location.z }
    };
  }
  function isTerminal(block) {
    const layout = getActiveLayout();
    const state = getState();
    if (!state || block.dimension.id !== state.dimension) return false;
    const relX = block.location.x - state.origin.x;
    const relY = block.location.y - state.origin.y;
    const relZ = block.location.z - state.origin.z;
    return layout.terminals.some((t) => t.x === relX && t.y === relY && t.z === relZ);
  }
  function isTeller(entity) {
    if (!entity || !entity.isValid) return false;
    if (entity.typeId !== "economy:teller") return false;
    if (!entity.hasTag("economy:bank")) return false;
    const state = getState();
    if (!state) return false;
    if (entity.dimension.id !== state.dimension) return false;
    const layout = getActiveLayout();
    const loc = entity.location;
    return layout.tellers.some((t) => {
      const tx = state.origin.x + t.x;
      const ty = state.origin.y + t.y;
      const tz = state.origin.z + t.z;
      return Math.abs(loc.x - tx) <= 1.5 && Math.abs(loc.y - ty) <= 2 && Math.abs(loc.z - tz) <= 1.5;
    });
  }
  function canUseTeller(player) {
    if (!player.isValid || !canMutate(player)) return false;
    const state = getState();
    if (!state || player.location.y >= state.origin.y + 6) return false;
    const dim = world5.getDimension(state.dimension);
    return dim.getEntities({ type: "economy:teller", tags: ["economy:bank"] }).some((entity) => {
      if (!isTeller(entity)) return false;
      const a = player.location, b = entity.location;
      return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2 <= 64;
    });
  }
  function cardAllowed(player) {
    if (player.dimension.id !== "minecraft:overworld") return false;
    const state = getState();
    if (!state) return false;
    const cx = state.cx;
    const cz = state.cz;
    return Math.abs(player.location.x - cx) <= 1024 && Math.abs(player.location.z - cz) <= 1024;
  }
  function previewPlacement(player, cx, cz) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (player.dimension.id !== "minecraft:overworld") {
      throw new Error("Bank placement only allowed in minecraft:overworld");
    }
    if (!Number.isInteger(cx) || !Number.isInteger(cz)) {
      throw new Error("Centroid coordinates CX and CZ must be finite integers");
    }
    let groundY = -64;
    const surveyLayout = getActiveLayout();
    for (let dx = 0; dx < surveyLayout.dimensions.width; dx++) {
      for (let dz = 0; dz < surveyLayout.dimensions.length; dz++) {
        const x = cx - surveyLayout.centroidOffset.x + dx;
        const z = cz - surveyLayout.centroidOffset.z + dz;
        const surface = player.dimension.getTopmostBlock({ x, z });
        if (!surface || surface.isLiquid) throw new Error(`Unloaded or liquid survey column (${x}, ${z})`);
        groundY = Math.max(groundY, surface.location.y + 1);
      }
    }
    if (!Number.isInteger(groundY)) {
      throw new Error("Player ground Y must be a finite integer");
    }
    const layout = getActiveLayout();
    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };
    const survey = surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Footprint survey rejected: ${survey.reason}`);
    }
    const token = "prev_" + Date.now() + "_" + Math.floor(Math.random() * 1e6);
    const preview = {
      cx,
      cz,
      groundY,
      origin,
      summary: `Placement preview centroid (${cx}, ${cz}) origin (${originX}, ${groundY}, ${originZ}) size ${layout.dimensions.width}x${layout.dimensions.height}x${layout.dimensions.length}`,
      token,
      expiresAt: Date.now() + 6e4
    };
    pendingPreviews.set(token, { ...preview, issuedTo: player.id });
    return preview;
  }
  function place(player, preview) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    const layout = getActiveLayout();
    const stored = pendingPreviews.get(preview.token);
    if (!stored || stored.issuedTo !== player.id || Date.now() > stored.expiresAt) {
      pendingPreviews.delete(preview.token);
      throw new Error("Placement token invalid or expired");
    }
    pendingPreviews.delete(preview.token);
    preview = stored;
    const freshSurvey = surveyFootprint(player.dimension, preview.origin, layout);
    if (!freshSurvey.valid) {
      throw new Error(`Fresh placement survey failed: ${freshSurvey.reason}`);
    }
    if (!layout.verified) {
      throw new Error("Placement blocked: clean verified bank asset not certified; manual template required");
    }
    const assetId = layout.name;
    const structure = world5.structureManager.get(assetId);
    if (!structure) {
      throw new Error(`Bank structure asset '${assetId}' not found in StructureManager`);
    }
    if (structure.size.x !== layout.dimensions.width || structure.size.y !== layout.dimensions.height || structure.size.z !== layout.dimensions.length) {
      throw new Error("Structure asset dimension mismatch with layout configuration");
    }
    world5.structureManager.place(structure, player.dimension, preview.origin);
    register(player, preview.cx, preview.groundY, preview.cz);
  }
  function register(player, cx, groundY, cz) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (player.dimension.id !== "minecraft:overworld") {
      throw new Error("Bank registration only allowed in minecraft:overworld");
    }
    if (!Number.isInteger(cx) || !Number.isInteger(groundY) || !Number.isInteger(cz)) {
      throw new Error("Centroid coordinates and ground Y must be finite integers");
    }
    const existingState = getState();
    const isCommissioned = world5.getDynamicProperty("bedrock_econ:commissioned") === true;
    if (existingState || isCommissioned) {
      throw new Error("Registration blocked: existing commissioned bank or state already present; replacement is currently unsupported");
    }
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error("Registration blocked: unverified bank layout");
    }
    const originX = cx - layout.centroidOffset.x;
    const originZ = cz - layout.centroidOffset.z;
    const origin = { x: originX, y: groundY, z: originZ };
    const survey = layout.layoutVersion === 2 ? { valid: groundY >= -58 && groundY + layout.dimensions.height + 1 <= 319 && Math.abs(origin.x - 2) < 3e7 && Math.abs(origin.z - 2) < 3e7 && Math.abs(origin.x + layout.dimensions.width + 1) < 3e7 && Math.abs(origin.z + layout.dimensions.length + 1) < 3e7, reason: "Bank bounds exceed height or world limits" } : surveyFootprint(player.dimension, origin, layout);
    if (!survey.valid) {
      throw new Error(`Registration footprint validation failed: ${survey.reason}`);
    }
    if (layout.layoutVersion === 2) {
      if (!layout.registrationAnchors || layout.registrationAnchors.length < 8 || new Set(layout.registrationAnchors.map((p) => `${p.x},${p.y},${p.z}`)).size !== layout.registrationAnchors.length) throw new Error("Registration requires certified structure anchors");
      if (layout.shulkers.length !== 20 || new Set(layout.shulkers.map((s) => s.id)).size !== 20) throw new Error("Registration requires twenty unique stall identities");
      for (const anchor of layout.registrationAnchors) {
        if (![anchor.x, anchor.y, anchor.z].every(Number.isSafeInteger) || anchor.x < 0 || anchor.x >= layout.dimensions.width || anchor.y < 0 || anchor.y >= layout.dimensions.height || anchor.z < 0 || anchor.z >= layout.dimensions.length) throw new Error("Invalid certified structure anchor");
        const block = player.dimension.getBlock({ x: origin.x + anchor.x, y: origin.y + anchor.y, z: origin.z + anchor.z });
        if (!block || block.typeId !== anchor.typeId) throw new Error(`Bank structure anchor missing or changed at ${anchor.x},${anchor.y},${anchor.z}`);
      }
    }
    for (const stall of layout.shulkers) {
      const b = player.dimension.getBlock({
        x: origin.x + stall.x,
        y: origin.y + stall.y,
        z: origin.z + stall.z
      });
      if (!b || (layout.layoutVersion === 2 ? !b.isAir && b.typeId !== "economy:market_stall" : !b.typeId.includes("shulker_box"))) {
        throw new Error(`Registration failed: stall '${stall.id}' at (${origin.x + stall.x}, ${origin.y + stall.y}, ${origin.z + stall.z}) must be ${layout.layoutVersion === 2 ? "an empty market stall destination" : "a valid shulker box"} (found ${b?.typeId ?? "unloaded"})`);
      }
    }
    for (const term of layout.terminals) {
      const b = player.dimension.getBlock({
        x: origin.x + term.x,
        y: origin.y + term.y,
        z: origin.z + term.z
      });
      if (!b) {
        throw new Error(`Registration failed: terminal at (${origin.x + term.x}, ${origin.y + term.y}, ${origin.z + term.z}) chunk unloaded`);
      }
      if (term.typeId && b.typeId !== term.typeId) {
        throw new Error(`Registration failed: terminal at (${origin.x + term.x}, ${origin.y + term.y}, ${origin.z + term.z}) expected ${term.typeId}, found ${b.typeId}`);
      }
    }
    const buffer = 2;
    const state = {
      cx,
      cz,
      origin,
      dimension: player.dimension.id,
      bounds: {
        min: {
          x: originX - buffer,
          y: groundY - 4 - buffer,
          z: originZ - buffer
        },
        max: {
          x: originX + layout.dimensions.width - 1 + buffer,
          y: groundY + layout.dimensions.height - 1 + buffer,
          z: originZ + layout.dimensions.length - 1 + buffer
        }
      }
    };
    if (layout.layoutVersion === 2) preflightStorageConstruction(state, layout.storagePairs ?? []);
    world5.setDynamicProperty("bedrock_econ:bank_state", JSON.stringify(state));
    if (layout.layoutVersion === 2) requestBankProtection(state);
    world5.setDynamicProperty("bedrock_econ:maintenance_mode", true);
  }
  function commission(player, claimConfirmed) {
    if (!isOperator(player)) throw new Error("Operator permission required");
    if (!claimConfirmed) {
      throw new Error("Commission requires explicit confirmation of manual external claim for uncancellable hazards (placement, fire, piston, fluids)");
    }
    const layout = getActiveLayout();
    if (!layout.verified) {
      throw new Error("Commission blocked: bank asset layout is unverified; awaiting certified asset");
    }
    if (!layout.structureHash || typeof layout.structureHash !== "string" || layout.structureHash.trim() === "") {
      throw new Error("Commission blocked: verified non-empty structureHash required in layout configuration");
    }
    const state = getState();
    if (!state) throw new Error("Bank state must be registered before commissioning");
    const dim = world5.getDimension(state.dimension);
    if (!activeEngine) throw new Error("Commission blocked: economy engine unavailable");
    for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
      const pos = { x: state.origin.x + 1 + i % 16 * 2, y: state.origin.y - 3, z: state.origin.z + 1 + Math.floor(i / 16) * 2 };
      const block = dim.getBlock(pos);
      if (!block || block.isLiquid) throw new Error(`Vault preflight unavailable at ${JSON.stringify(pos)}`);
      if (block.typeId === "minecraft:barrel") {
        const container = block.getComponent("minecraft:inventory")?.container;
        if (!container || container.size !== 27 || container.emptySlotsCount !== 27) throw new Error("Vault preflight requires empty intact barrels");
      } else if (!block.isAir) throw new Error("Vault preflight requires prepared air space; no automatic excavation");
    }
    let applyRetailOverlay = () => {
    };
    if (layout.overlay && layout.overlay.length > 0) {
      const ownershipKey = `bedrock_econ:retail_owner_${state.origin.x}_${state.origin.y}_${state.origin.z}`;
      const ownershipFingerprint = `${state.dimension}:${layout.structureHash}:${JSON.stringify(layout.overlay)}`;
      const isOwned = world5.getDynamicProperty(ownershipKey) === ownershipFingerprint;
      const permutations = layout.overlay.map((entry) => BlockPermutation2.resolve(entry.typeId, entry.states));
      for (const entry of layout.overlay) {
        if (entry.typeId !== "minecraft:wall_sign") continue;
        const facing = entry.states?.facing_direction;
        const direction = facing === 2 ? { x: 0, z: 1 } : facing === 3 ? { x: 0, z: -1 } : facing === 4 ? { x: 1, z: 0 } : facing === 5 ? { x: -1, z: 0 } : void 0;
        if (!direction) throw new Error("Retail sign facing is invalid");
        const support = dim.getBlock({ x: state.origin.x + entry.x + direction.x, y: state.origin.y + entry.y, z: state.origin.z + entry.z + direction.z });
        if (!support?.isSolid) throw new Error("Retail sign backing is missing or altered");
      }
      for (const entry of layout.overlay) {
        const wx = state.origin.x + entry.x;
        const wy = state.origin.y + entry.y;
        const wz = state.origin.z + entry.z;
        const block = dim.getBlock({ x: wx, y: wy, z: wz });
        if (!block) throw new Error(`Retail overlay block at (${wx}, ${wy}, ${wz}) unloaded`);
        if (isOwned) {
          if (block.typeId !== entry.typeId) {
            throw new Error(`Owned retail stall altered: expected ${entry.typeId} at (${wx}, ${wy}, ${wz}) but found ${block.typeId}`);
          }
          if (entry.typeId.includes("shulker_box")) {
            const inv = block.getComponent("minecraft:inventory");
            if (!inv?.container || inv.container.size !== 27) {
              throw new Error(`Owned retail container at (${wx}, ${wy}, ${wz}) corrupted`);
            }
            if (inv.container.emptySlotsCount !== 27) {
              throw new Error(`Owned retail container at (${wx}, ${wy}, ${wz}) not empty; manual evacuation required`);
            }
          }
        } else {
          if (!block.isAir) {
            throw new Error(`Retail overlay position obstructed by non-air block ${block.typeId} at (${wx}, ${wy}, ${wz}). Refusing automatic adoption/excavation`);
          }
        }
      }
      applyRetailOverlay = () => {
        if (!isOwned) {
          for (const [index, entry] of (layout.overlay ?? []).entries()) {
            const wx = state.origin.x + entry.x;
            const wy = state.origin.y + entry.y;
            const wz = state.origin.z + entry.z;
            const block = dim.getBlock({ x: wx, y: wy, z: wz });
            block.setPermutation(permutations[index]);
            if (entry.typeId.includes("shulker_box")) {
              const inv = block.getComponent("minecraft:inventory");
              if (!inv?.container || inv.container.size !== 27) {
                throw new Error(`Placed retail shulker at (${wx}, ${wy}, ${wz}) missing valid 27-slot container`);
              }
            }
          }
          world5.setDynamicProperty(ownershipKey, ownershipFingerprint);
        }
      };
    }
    if (layout.layoutVersion === 2) preflightStorageConstruction(state, layout.storagePairs ?? []);
    if (layout.layoutVersion === 2) {
      const min = { x: state.bounds.min.x - 12, y: Math.max(-64, state.bounds.min.y - 12), z: state.bounds.min.z - 12 };
      const max = { x: state.bounds.max.x + 12, y: Math.min(319, state.bounds.max.y + 12), z: state.bounds.max.z + 12 };
      const types = ["minecraft:hopper", "minecraft:piston", "minecraft:sticky_piston", "minecraft:rail", "minecraft:golden_rail", "minecraft:detector_rail", "minecraft:activator_rail"];
      for (let x = min.x; x <= max.x; x += 16) for (let y = min.y; y <= max.y; y += 16) for (let z = min.z; z <= max.z; z += 16) {
        const hazards = dim.getBlocks(new BlockVolume({ x, y, z }, { x: Math.min(x + 15, max.x), y: Math.min(y + 15, max.y), z: Math.min(z + 15, max.z) }), { includeTypes: types }, false);
        if (hazards.getCapacity() > 0) throw new Error("Remove extraction rails, hoppers and pistons within 12 blocks of the bank before commissioning.");
      }
      const carts = dim.getEntities({ type: "minecraft:hopper_minecart" }).some((entity) => entity.typeId === "minecraft:hopper_minecart" && entity.location.x >= min.x && entity.location.x <= max.x && entity.location.y >= min.y && entity.location.y <= max.y && entity.location.z >= min.z && entity.location.z <= max.z);
      if (carts) throw new Error("Remove extraction hopper minecarts within 12 blocks of the bank before commissioning.");
    }
    if (layout.layoutVersion === 2 && !bankProtectionReady(state)) {
      requestBankProtection(state, true);
      system4.runTimeout(() => {
        try {
          if (!bankProtectionReady(state)) throw new Error("Land Claim and Grave protection must both acknowledge this bank. Check overlapping claims and addon logs.");
          const status = commission(player, claimConfirmed);
          if (status === "ready" && player.isValid) player.sendMessage("\xA7a[Central Bank] Protection verified; the bank is open.");
        } catch (error) {
          if (player.isValid) player.sendMessage(`\xA7cBank remains closed: ${String(error)}`);
        }
      }, 20);
      return "preparing";
    }
    if (layout.layoutVersion === 2) applyRetailOverlay();
    if (layout.layoutVersion === 2 && !storageReady(state, layout.storagePairs)) {
      const ready = beginStorageConstruction(state, layout.storagePairs ?? []);
      if (!ready) {
        system4.runTimeout(() => {
          try {
            finishStorageConstruction(state);
            const status = commission(player, claimConfirmed);
            if (status === "ready" && player.isValid) player.sendMessage("\xA7a[Central Bank] Storage verified; the bank is open.");
          } catch (error) {
            world5.setDynamicProperty("bedrock_econ:maintenance_mode", true);
            console.warn(`[Central Bank] Storage held: ${String(error)}`);
            if (player.isValid) player.sendMessage(`\xA7cBank remains closed: ${String(error)}`);
          }
        }, 4);
        return "preparing";
      }
    }
    if (layout.layoutVersion !== 2) applyRetailOverlay();
    for (let i = 0; layout.layoutVersion !== 2 && i < 80; i++) {
      const bx = state.origin.x + 1 + i % 16 * 2;
      const by = state.origin.y - 3;
      const bz = state.origin.z + 1 + Math.floor(i / 16) * 2;
      const block = dim.getBlock({ x: bx, y: by, z: bz });
      if (!block) throw new Error(`Vault block at (${bx}, ${by}, ${bz}) unloaded`);
      if (block.typeId === "minecraft:barrel") {
        const inv = block.getComponent("minecraft:inventory");
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Vault barrel ${i} does not have a 27-slot container`);
        }
        if (inv.container.emptySlotsCount !== 27) {
          throw new Error(`Vault barrel ${i} at (${bx}, ${by}, ${bz}) is not empty; existing stock overwrites prohibited`);
        }
      } else if (block.isAir) {
        block.setPermutation(BlockPermutation2.resolve("minecraft:barrel"));
        const inv = block.getComponent("minecraft:inventory");
        if (!inv?.container || inv.container.size !== 27) {
          throw new Error(`Constructed vault barrel ${i} missing valid 27-slot container`);
        }
      } else {
        throw new Error(
          `Vault position ${i} obstructed by non-air block ${block.typeId} at (${bx}, ${by}, ${bz}). Manual vault preparation required: clear terrain before commissioning (automatic excavation disabled).`
        );
      }
    }
    if (activeEngine) {
      const res = activeEngine.commissionBank(
        player.name,
        state.origin,
        state.bounds,
        layout.structureHash,
        state.dimension
      );
      if (!res.ok) {
        throw new Error(`Core commissionBank failed: ${res.error.message}`);
      }
    }
    world5.setDynamicProperty("bedrock_econ:commissioned", true);
    world5.setDynamicProperty("bedrock_econ:maintenance_mode", false);
    refreshDisplays();
    return "ready";
  }
  function getEscrowContainer(barrelIndex) {
    if (getActiveLayout().layoutVersion === 2) {
      const state2 = getState();
      if (!state2) return void 0;
      const reg = readStorageRegistry(state2, getActiveLayout().storagePairs);
      const unit = reg?.units[barrelIndex];
      return reg && unit ? pairContainer(reg, unit) : void 0;
    }
    if (barrelIndex < 0 || barrelIndex >= 80) return void 0;
    const state = getState();
    if (!state) return void 0;
    const dim = world5.getDimension(state.dimension);
    const bx = state.origin.x + 1 + barrelIndex % 16 * 2;
    const by = state.origin.y - 3;
    const bz = state.origin.z + 1 + Math.floor(barrelIndex / 16) * 2;
    const block = dim.getBlock({ x: bx, y: by, z: bz });
    if (!block || block.typeId !== "minecraft:barrel") return void 0;
    const inv = block.getComponent("minecraft:inventory");
    return inv?.container;
  }
  function updateLeaderboardCache(force = false) {
    const now = Date.now();
    if (!force && now - lastLeaderboardUpdate < 5e3) return;
    if (!activeEngine) return;
    lastLeaderboardUpdate = now;
    try {
      const top = activeEngine.getHologramTopAccounts();
      const diag = activeEngine.getDiagnostics();
      const lines = [
        "\xA76\xA7lCentral Bank Status\xA7r",
        `\xA77Circulation: \xA7e${diag.totalCoins ?? 0} \xA77| Reserve: \xA7b${diag.reserveDiamonds ?? 0} \xA7r`
      ];
      if (!top || top.length === 0) {
        lines.push("\xA77No accounts registered\xA7r");
      } else {
        lines.push("\xA7e-- Top Accounts --\xA7r");
        for (const a of top.slice(0, 3)) {
          lines.push(`\xA7e#${a.rank} \xA7f${a.displayName}\xA7r: \xA7a${a.coins} coins\xA7r`);
        }
      }
      cachedLeaderboardText = lines.join("\n");
    } catch {
    }
  }
  function reconcileEntitiesAndDisplays() {
    let state;
    try {
      state = getState();
    } catch {
      return;
    }
    if (!state) return;
    let dim;
    try {
      dim = world5.getDimension(state.dimension);
    } catch {
      return;
    }
    if (!dim) return;
    updateLeaderboardCache();
    const layout = getActiveLayout();
    for (const spec of layout.shulkers) {
      if (!spec.sign) continue;
      const block = dim.getBlock({ x: state.origin.x + spec.sign.x, y: state.origin.y + spec.sign.y, z: state.origin.z + spec.sign.z });
      if (!block) continue;
      const sign = block.getComponent("minecraft:sign");
      if (!sign) continue;
      const stall = activeEngine?.getLedger().stalls.get(spec.id);
      const owner = stall?.ownerAccountId ? activeEngine?.getAccount(stall.ownerAccountId)?.displayName : void 0;
      const clean = (text) => text.replace(/§./g, "").replace(/[\x00-\x1f\x7f]/g, "").slice(0, 24);
      sign.setText(stall?.ownerAccountId ? `${clean(stall.displayName)}
${clean(owner ?? "Merchant")}
Tap to browse` : "Market Stall\nAvailable\nTap to claim");
      sign.setWaxed(true);
    }
    const centroid = {
      x: state.origin.x + layout.centroidOffset.x,
      y: state.origin.y,
      z: state.origin.z + layout.centroidOffset.z
    };
    let nearbyEntities = [];
    try {
      nearbyEntities = dim.getEntities({ location: centroid, maxDistance: 48 });
    } catch {
      return;
    }
    for (let i = 0; i < layout.tellers.length; i++) {
      const tellerSpec = layout.tellers[i];
      const targetLoc = {
        x: state.origin.x + tellerSpec.x,
        y: state.origin.y + tellerSpec.y,
        z: state.origin.z + tellerSpec.z
      };
      const blockCheck = dim.getBlock({
        x: Math.floor(targetLoc.x),
        y: Math.floor(targetLoc.y),
        z: Math.floor(targetLoc.z)
      });
      if (!blockCheck) continue;
      const matching = nearbyEntities.filter(
        (e) => e.isValid && e.typeId === tellerSpec.typeId && e.hasTag("economy:bank") && Math.abs(e.location.x - targetLoc.x) <= 2.5 && Math.abs(e.location.z - targetLoc.z) <= 2.5
      );
      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity(tellerSpec.typeId, targetLoc);
          spawned.addTag("economy:bank");
          spawned.addTag("economy:teller");
          spawned.nameTag = "\xA7b\xA7lBank Teller\xA7r";
        } catch {
        }
      } else {
        const primary = matching[0];
        const distSq = (primary.location.x - targetLoc.x) ** 2 + (primary.location.y - targetLoc.y) ** 2 + (primary.location.z - targetLoc.z) ** 2;
        if (distSq > 0.05) {
          try {
            primary.teleport(targetLoc);
          } catch {
          }
        }
        if (primary.nameTag !== "\xA7b\xA7lBank Teller\xA7r") {
          primary.nameTag = "\xA7b\xA7lBank Teller\xA7r";
        }
        for (let j = 1; j < matching.length; j++) {
          try {
            matching[j].remove();
          } catch {
          }
        }
      }
    }
    for (let i = 0; i < layout.displays.length; i++) {
      const dispSpec = layout.displays[i];
      const targetLoc = {
        x: state.origin.x + dispSpec.x,
        y: state.origin.y + dispSpec.y,
        z: state.origin.z + dispSpec.z
      };
      const blockCheck = dim.getBlock({
        x: Math.floor(targetLoc.x),
        y: Math.floor(targetLoc.y),
        z: Math.floor(targetLoc.z)
      });
      if (!blockCheck) continue;
      const matching = nearbyEntities.filter(
        (e) => e.isValid && e.typeId === dispSpec.typeId && e.hasTag("economy:bank") && Math.abs(e.location.x - targetLoc.x) <= 2.5 && Math.abs(e.location.z - targetLoc.z) <= 2.5
      );
      if (matching.length === 0) {
        try {
          const spawned = dim.spawnEntity(dispSpec.typeId, targetLoc);
          spawned.addTag("economy:bank");
          spawned.addTag("economy:display");
          spawned.nameTag = cachedLeaderboardText;
        } catch {
        }
      } else {
        const primary = matching[0];
        primary.nameTag = cachedLeaderboardText;
        const distSq = (primary.location.x - targetLoc.x) ** 2 + (primary.location.y - targetLoc.y) ** 2 + (primary.location.z - targetLoc.z) ** 2;
        if (distSq > 0.05) {
          try {
            primary.teleport(targetLoc);
          } catch {
          }
        }
        for (let j = 1; j < matching.length; j++) {
          try {
            matching[j].remove();
          } catch {
          }
        }
      }
    }
  }
  function refreshDisplays() {
    updateLeaderboardCache(true);
    reconcileEntitiesAndDisplays();
  }
  function setEngine(engine) {
    activeEngine = engine;
  }
  function installProtection() {
    installBankProtectionBridge();
    system4.runInterval(() => {
      try {
        const state = getState();
        if (!state || getActiveLayout().layoutVersion !== 2) return;
        const landing = { x: state.origin.x + 16.5, y: state.origin.y + 2, z: state.origin.z + 15.5 };
        const dim = world5.getDimension(state.dimension);
        for (const player of world5.getAllPlayers()) {
          if (isOperator(player) || player.dimension.id !== state.dimension) continue;
          const p = player.location;
          if (p.x < state.bounds.min.x || p.x > state.bounds.max.x + 1 || p.z < state.bounds.min.z || p.z > state.bounds.max.z + 1 || p.y < state.origin.y + (getActiveLayout().staffMinY ?? 6) || p.y > state.bounds.max.y + 1) continue;
          const feet = dim.getBlock(landing), head = dim.getBlock({ ...landing, y: landing.y + 1 }), floor = dim.getBlock({ ...landing, y: landing.y - 1 });
          if (feet?.isAir && head?.isAir && floor?.isSolid) {
            player.teleport(landing, { dimension: dim });
            player.sendMessage("\xA7eBank storage is staff-only. Manage stock at your stall downstairs.");
          } else {
            world5.setDynamicProperty("bedrock_econ:maintenance_mode", true);
          }
        }
      } catch (error) {
        console.warn(`[Central Bank] Access guard: ${String(error)}`);
      }
    }, 1);
    if (reconciliationIntervalId === void 0) {
      reconciliationIntervalId = system4.runInterval(() => {
        try {
          reconcileEntitiesAndDisplays();
          const state = getState();
          if (state && getActiveLayout().layoutVersion === 2) requestBankProtection(state);
        } catch {
        }
      }, 600);
    }
    world5.beforeEvents.playerBreakBlock.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.block.dimension.id !== state.dimension) return;
      const { x, y, z } = event.block.location;
      let reg;
      try {
        reg = getActiveLayout().layoutVersion === 2 ? readStorageRegistry(state, getActiveLayout().storagePairs) : void 0;
      } catch (_) {
        event.cancel = true;
        return;
      }
      if (reg?.units.some((u) => [u.a, u.b].some((p) => p.x + state.origin.x === x && p.y + state.origin.y === y && p.z + state.origin.z === z))) {
        event.cancel = true;
        return;
      }
      if (x >= state.bounds.min.x && x <= state.bounds.max.x && y >= state.bounds.min.y && y <= state.bounds.max.y && z >= state.bounds.min.z && z <= state.bounds.max.z) {
        if (!isMaintenance() || !isOperator(event.player)) {
          event.cancel = true;
        }
      }
    });
    world5.beforeEvents.playerPlaceBlock.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.block.dimension.id !== state.dimension) return;
      const offsets = {
        Up: { x: 0, y: 1, z: 0 },
        Down: { x: 0, y: -1, z: 0 },
        East: { x: 1, y: 0, z: 0 },
        West: { x: -1, y: 0, z: 0 },
        South: { x: 0, y: 0, z: 1 },
        North: { x: 0, y: 0, z: -1 }
      };
      const delta = offsets[event.face];
      const origin = event.block.location;
      const target = delta ? { x: origin.x + delta.x, y: origin.y + delta.y, z: origin.z + delta.z } : origin;
      const inside = (point) => point.x >= state.bounds.min.x && point.x <= state.bounds.max.x && point.y >= state.bounds.min.y && point.y <= state.bounds.max.y && point.z >= state.bounds.min.z && point.z <= state.bounds.max.z;
      if ((inside(origin) || inside(target)) && (!isMaintenance() || !isOperator(event.player))) event.cancel = true;
      if ((inside(origin) || inside(target)) && /hopper|piston|chest|barrel/.test(event.permutationToPlace.type.id)) event.cancel = true;
      if (getActiveLayout().layoutVersion === 2 && /hopper|piston|rail/.test(event.permutationToPlace.type.id) && target.x >= state.bounds.min.x - 12 && target.x <= state.bounds.max.x + 12 && target.z >= state.bounds.min.z - 12 && target.z <= state.bounds.max.z + 12 && target.y >= state.bounds.min.y - 12 && target.y <= state.bounds.max.y + 12) event.cancel = true;
    });
    world5.beforeEvents.explosion.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.dimension.id !== state.dimension) return;
      const min = state.bounds.min;
      const max = state.bounds.max;
      for (const b of event.getImpactedBlocks()) {
        if (b.x >= min.x && b.x <= max.x && b.y >= min.y && b.y <= max.y && b.z >= min.z && b.z <= max.z) {
          event.cancel = true;
          return;
        }
      }
    });
    world5.beforeEvents.playerInteractWithBlock.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.block.dimension.id !== state.dimension) return;
      const { x, y, z } = event.block.location;
      if (getActiveLayout().layoutVersion === 2 && event.itemStack?.typeId === "minecraft:hopper_minecart" && x >= state.bounds.min.x - 12 && x <= state.bounds.max.x + 12 && y >= state.bounds.min.y - 12 && y <= state.bounds.max.y + 12 && z >= state.bounds.min.z - 12 && z <= state.bounds.max.z + 12) {
        event.cancel = true;
        return;
      }
      if (x < state.bounds.min.x || x > state.bounds.max.x || y < state.bounds.min.y || y > state.bounds.max.y || z < state.bounds.min.z || z > state.bounds.max.z) {
        return;
      }
      if (getActiveLayout().layoutVersion === 2 && y >= state.origin.y + (getActiveLayout().staffMinY ?? 6)) {
        if (!isMaintenance() || !isOperator(event.player)) {
          event.cancel = true;
          return;
        }
      }
      if (y >= state.bounds.min.y && y <= state.origin.y - 1) {
        if (!isMaintenance() || !isOperator(event.player)) {
          event.cancel = true;
          return;
        }
      }
      const stall = stallAt(event.block);
      const term = isTerminal(event.block);
      const inv = event.block.getComponent("minecraft:inventory");
      if (stall || term || inv) {
        if (!isMaintenance() || !isOperator(event.player)) {
          event.cancel = true;
          return;
        }
      }
    });
    world5.beforeEvents.playerInteractWithEntity.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        event.cancel = true;
        return;
      }
      if (!state || event.target.dimension.id !== state.dimension) return;
      if (event.target.typeId === "economy:display" || event.target.hasTag("economy:display") || isTeller(event.target)) {
        event.cancel = true;
      }
    });
    world5.beforeEvents.entityHurt.subscribe((event) => {
      let state;
      try {
        state = getState();
      } catch {
        return;
      }
      if (!state || event.hurtEntity.dimension.id !== state.dimension) return;
      if (event.hurtEntity.hasTag("economy:bank") || event.hurtEntity.typeId === "economy:display" || isTeller(event.hurtEntity)) {
        event.cancel = true;
      }
    });
  }
  return {
    getState,
    isMaintenance,
    setMaintenance,
    canMutate,
    canUseTeller,
    stallAt,
    isTerminal,
    isTeller,
    cardAllowed,
    previewPlacement,
    place,
    register,
    commission,
    refreshDisplays,
    setEngine,
    installProtection,
    getEscrowContainer
  };
}

// server-addons/economy/src/runtime/platform.ts
function createPlatform() {
  const storage = new WorldStoragePort();
  const bank = createBankRuntime();
  const escrow = new BankChestEscrow(storage, () => bank.getState(), BANK_LAYOUT.storagePairs);
  const inventory = new MinecraftInventory();
  const engine = new EconomyEngine(storage, escrow, inventory, DEFAULT_ECONOMY_CONFIG);
  const initResult = engine.initialize();
  if (!initResult.ok) {
    throw new Error(`EconomyEngine failed to initialize: ${initResult.error.message}`);
  }
  bank.setEngine(engine);
  bank.installProtection();
  function generateUUID() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      const v = c === "x" ? r : r & 3 | 8;
      return v.toString(16);
    });
  }
  function account(player) {
    const playerProp = player.getDynamicProperty("bedrock_econ:account_id");
    const worldProp = world6.getDynamicProperty(`bedrock_econ:player_binding:${player.id}`);
    if (playerProp && worldProp && playerProp !== worldProp) {
      throw new Error(`Identity conflict: player DP (${playerProp}) != world binding (${worldProp}) for player ${player.id}`);
    }
    let accountId = playerProp || worldProp;
    if (accountId) {
      const boundPlayerId = world6.getDynamicProperty(`bedrock_econ:account_binding:${accountId}`);
      if (boundPlayerId && boundPlayerId !== player.id) {
        throw new Error(`Conflicting cloned account binding: account ${accountId} is bound to player ${boundPlayerId}, not ${player.id}`);
      }
    } else {
      accountId = generateUUID();
    }
    if (playerProp !== accountId) {
      player.setDynamicProperty("bedrock_econ:account_id", accountId);
    }
    if (worldProp !== accountId) {
      world6.setDynamicProperty(`bedrock_econ:player_binding:${player.id}`, accountId);
    }
    const reverseBinding = world6.getDynamicProperty(`bedrock_econ:account_binding:${accountId}`);
    if (reverseBinding !== player.id) {
      world6.setDynamicProperty(`bedrock_econ:account_binding:${accountId}`, player.id);
    }
    const acc = engine.getAccount(accountId);
    if (!acc) {
      engine.getOrCreateAccount(accountId, player.name);
      engine.commit();
    } else if (acc.displayName !== player.name) {
      const updateResult = engine.updateDisplayName(accountId, player.name);
      if (updateResult.ok) {
        engine.commit();
      }
    }
    return accountId;
  }
  function status() {
    const diag = engine.getDiagnostics();
    const bankState = bank.getState();
    const comm = engine.getBankCommission();
    return JSON.stringify({
      healthy: diag.healthy,
      invariantHolds: diag.invariantHolds,
      discrepancyCoins: diag.discrepancyCoins,
      commissioned: comm ? comm.commissioned : bankState !== void 0,
      maintenance: bank.isMaintenance(),
      totalAccounts: diag.totalAccounts,
      totalCoins: diag.totalCoins,
      reserveDiamonds: diag.reserveDiamonds,
      activeStalls: diag.activeStalls,
      activeLots: diag.activeLots,
      quarantineCount: diag.quarantineCount,
      pendingQuarantineCount: diag.pendingQuarantineCount,
      currentGeneration: diag.currentGeneration,
      shardCount: diag.shardCount,
      warnings: diag.warnings,
      tick: system5.currentTick
    });
  }
  return { engine, inventory, account, bank, status };
}

// server-addons/economy/src/gameplay/teller_ui.ts
import {
  ActionFormData as ActionFormData3,
  MessageFormData,
  ModalFormData
} from "@minecraft/server-ui";
import { ItemStack as ItemStack5 } from "@minecraft/server";

// server-addons/economy/src/gameplay/leaderboard_ui.ts
import { ActionFormData as ActionFormData2 } from "@minecraft/server-ui";
var cachedLeaderboard;
var cachedLedger;
var CACHE_TTL_MS = 15e3;
function getRankedLeaderboard(platform, refresh = false) {
  const ledger = platform.engine.getLedger();
  const now = Date.now();
  if (!refresh && cachedLedger === ledger && cachedLeaderboard && cachedLeaderboard.generation === ledger.generation && now - cachedLeaderboard.timestamp < CACHE_TTL_MS) {
    return cachedLeaderboard;
  }
  let totalCoins = 0;
  const accountsList = Array.from(ledger.accounts.values());
  for (const acc of accountsList) {
    totalCoins += totalWealth(acc);
  }
  const sorted = [...accountsList].sort(compareWealth);
  let activeLotsCount = 0;
  for (const lot of ledger.lots.values()) {
    if (lot.status === "ACTIVE") activeLotsCount++;
  }
  const rankedEntries = [];
  let currentRank = 1;
  for (let i = 0; i < sorted.length; i++) {
    const acc = sorted[i];
    if (i > 0 && totalWealth(acc) < totalWealth(sorted[i - 1])) {
      currentRank = i + 1;
    }
    const diamonds = totalWealth(acc) / 10;
    const pct = totalCoins > 0 ? (totalWealth(acc) / totalCoins * 100).toFixed(1) + "%" : "0.0%";
    rankedEntries.push({
      rank: currentRank,
      accountId: acc.accountId,
      displayName: acc.displayName,
      coins: totalWealth(acc),
      diamonds,
      percentOfSupply: pct
    });
  }
  cachedLedger = ledger;
  cachedLeaderboard = {
    generation: ledger.generation,
    timestamp: now,
    totalCoins,
    totalDiamonds: totalCoins / 10,
    activeLotsCount,
    entries: rankedEntries
  };
  return cachedLeaderboard;
}
var MAX_LEADERBOARD_ITERATIONS = 50;
async function openTerminalLeaderboard(player, platform, page = 0) {
  if (!player.isValid) return;
  const sessionPlayerId = player.id;
  if (!SessionManager.acquire(player, "leaderboard")) {
    player.sendMessage("\xA7e[Wealth Registry] You already have an open menu.");
    return;
  }
  try {
    let currentPage = Math.max(0, page);
    for (let iter = 0; iter < MAX_LEADERBOARD_ITERATIONS; iter++) {
      if (!player.isValid) return;
      const data = getRankedLeaderboard(platform, true);
      const myAccountId = platform.account(player);
      const myEntry = data.entries.find((e) => e.accountId === myAccountId);
      const pageSize = 10;
      const totalPages = Math.max(1, Math.ceil(data.entries.length / pageSize));
      currentPage = Math.max(0, Math.min(currentPage, totalPages - 1));
      const pageEntries = data.entries.slice(
        currentPage * pageSize,
        (currentPage + 1) * pageSize
      );
      let personalStatus = "";
      if (myEntry) {
        personalStatus = `\xA77Your Wealth: \xA7eRank #${myEntry.rank} \xA77\u2014 \xA76${myEntry.coins.toLocaleString()} coins \xA77(\xA7b${myEntry.diamonds.toLocaleString()} diamonds\xA77, \xA7a${myEntry.percentOfSupply}\xA77)

`;
      } else {
        personalStatus = "\xA77Your Wealth: \xA78(No registered account)\n\n";
      }
      let bodyText = `\xA7eCentral Bank Wealth Registry
\xA77Ranked by total wealth: available + pending earnings.
\xA77Circulating Coins: \xA76${data.totalCoins.toLocaleString()} \xA77(\xA7b${data.totalDiamonds.toLocaleString()} reserve diamonds\xA77)
\xA77Active Market Lots: \xA7f${data.activeLotsCount}
\xA77Page: \xA7f${currentPage + 1} / ${totalPages}

` + personalStatus + `\xA7fServer Accounts (select an account for details):`;
      const form = new ActionFormData2().title("\xA76SMP Wealth Registry").body(bodyText);
      for (const e of pageEntries) {
        form.button(
          `#${e.rank} \xA7f${e.displayName}
\xA76${e.coins.toLocaleString()} coins \xA77(\xA7b${e.diamonds} dia\xA77, \xA7a${e.percentOfSupply}\xA77)`,
          "textures/items/gold_ingot"
        );
      }
      let buttonIndex = pageEntries.length;
      let prevIndex = -1;
      let nextIndex = -1;
      if (currentPage > 0) {
        prevIndex = buttonIndex++;
        form.button("\xA7b\xAB Previous Page", "textures/ui/left_arrow");
      }
      if (currentPage < totalPages - 1) {
        nextIndex = buttonIndex++;
        form.button("\xA7bNext Page \xBB", "textures/ui/right_arrow");
      }
      const closeIndex = buttonIndex++;
      form.button("\xA7cClose", "textures/ui/cancel");
      const res = await form.show(player);
      if (res.canceled || res.selection === void 0) return;
      if (res.selection === closeIndex) {
        return;
      }
      if (res.selection === prevIndex) {
        currentPage = Math.max(0, currentPage - 1);
        continue;
      }
      if (res.selection === nextIndex) {
        currentPage = Math.min(totalPages - 1, currentPage + 1);
        continue;
      }
      const selected = pageEntries[res.selection];
      if (!selected) continue;
      const freshData = getRankedLeaderboard(platform, true);
      const freshEntry = freshData.entries.find((e) => e.accountId === selected.accountId);
      if (!freshEntry) {
        const notFoundForm = new ActionFormData2().title("\xA76Account Details").body(`\xA7cAccount for "\xA7f${selected.displayName}\xA7c" is no longer available in the registry.`).button("\xA7b\xAB Back to Registry", "textures/ui/left_arrow").button("\xA7cClose", "textures/ui/cancel");
        const nfRes = await notFoundForm.show(player);
        if (nfRes.canceled || nfRes.selection !== 0) return;
        continue;
      }
      const detailBody = `\xA7eAccount Wealth Breakdown

\xA77Holder: \xA7f${freshEntry.displayName}
\xA77Standing: \xA7eRank #${freshEntry.rank} \xA77of \xA7f${freshData.entries.length}
\xA77Total wealth: \xA76${freshEntry.coins.toLocaleString()} coins
\xA77Diamond Equivalent: \xA7b${freshEntry.diamonds.toLocaleString()} diamonds
\xA77Economy Share: \xA7a${freshEntry.percentOfSupply}

\xA77Central Reserve Context:
\xA77Circulating Supply: \xA76${freshData.totalCoins.toLocaleString()} coins
\xA77Reserve Diamonds: \xA7b${freshData.totalDiamonds.toLocaleString()} diamonds
\xA77Active Market Lots: \xA7f${freshData.activeLotsCount}`;
      const detailForm = new ActionFormData2().title("\xA76Account Details").body(detailBody).button("\xA7b\xAB Back to Registry", "textures/ui/left_arrow").button("\xA7cClose", "textures/ui/cancel");
      const detailRes = await detailForm.show(player);
      if (detailRes.canceled || detailRes.selection !== 0) return;
    }
  } finally {
    SessionManager.release(sessionPlayerId);
  }
}

// server-addons/economy/src/gameplay/portable_items.ts
import { EquipmentSlot, ItemLockMode, ItemStack as ItemStack4, system as system6, world as world7 } from "@minecraft/server";
var PORTABLE_ITEMS = /* @__PURE__ */ new Set(["economy:bank_card", "ba:advancements_book", "effect99:key"]);
function isPortableItem(item) {
  return Boolean(item && PORTABLE_ITEMS.has(item.typeId));
}
function protectPortableItem(item) {
  if (!item || !isPortableItem(item)) return false;
  if (item.lockMode === ItemLockMode.inventory && item.keepOnDeath) return false;
  item.lockMode = ItemLockMode.inventory;
  item.keepOnDeath = true;
  return true;
}
function protectPlayerPortableItems(player) {
  try {
    if (!player.isValid) return;
    const inventory = player.getComponent("minecraft:inventory")?.container;
    if (inventory) {
      for (let slot = 0; slot < inventory.size; slot++) {
        const item = inventory.getItem(slot);
        if (protectPortableItem(item)) inventory.setItem(slot, item);
      }
    }
    const equipment = player.getComponent("minecraft:equippable");
    const offhand = equipment?.getEquipment(EquipmentSlot.Offhand);
    if (equipment && protectPortableItem(offhand)) equipment.setEquipment(EquipmentSlot.Offhand, offhand);
  } catch {
  }
}
function ensurePlayerPortableItems(player) {
  try {
    if (!player.isValid) return;
    const inventory = player.getComponent("minecraft:inventory")?.container;
    if (!inventory) return;
    const present = /* @__PURE__ */ new Set();
    const emptySlots = [];
    for (let slot = 0; slot < inventory.size; slot++) {
      const item = inventory.getItem(slot);
      if (!item) emptySlots.push(slot);
      else if (isPortableItem(item)) present.add(item.typeId);
    }
    const offhand = player.getComponent("minecraft:equippable")?.getEquipment(EquipmentSlot.Offhand);
    if (isPortableItem(offhand)) present.add(offhand.typeId);
    for (const typeId of PORTABLE_ITEMS) {
      if (present.has(typeId)) continue;
      const slot = emptySlots.shift();
      if (slot === void 0) break;
      try {
        const item = new ItemStack4(typeId, 1);
        protectPortableItem(item);
        inventory.setItem(slot, item);
        const written = inventory.getItem(slot);
        if (written?.typeId === typeId && written.lockMode === ItemLockMode.inventory && written.keepOnDeath) {
          console.warn(`[PORTABLE_ITEMS] ${JSON.stringify({ player: player.name, issued: typeId, protected: true, keepOnDeath: true })}`);
        }
      } catch {
        emptySlots.unshift(slot);
      }
    }
  } catch {
  }
}
function refreshPortableItems(player) {
  protectPlayerPortableItems(player);
  ensurePlayerPortableItems(player);
}
function installPortableItemProtection() {
  world7.afterEvents.playerSpawn.subscribe(({ player }) => {
    system6.run(() => refreshPortableItems(player));
  });
  world7.afterEvents.playerInventoryItemChange.subscribe(({ player }) => {
    system6.run(() => refreshPortableItems(player));
  });
  system6.runInterval(() => {
    for (const player of world7.getAllPlayers()) refreshPortableItems(player);
  }, 20);
  for (const player of world7.getAllPlayers()) refreshPortableItems(player);
}

// server-addons/economy/src/gameplay/teller_ui.ts
var cardIssueCooldowns = /* @__PURE__ */ new Map();
var CARD_COOLDOWN_MS = 6e4;
var MAX_TELLER_ITERATIONS = 50;
async function openTellerMenu(player, platform) {
  if (!player.isValid) return;
  const sessionPlayerId = player.id;
  if (!SessionManager.acquire(player, "teller")) {
    player.sendMessage("\xA7e[Central Bank] You already have an active menu open.");
    return;
  }
  let ownsSession = true;
  try {
    for (let iter = 0; iter < MAX_TELLER_ITERATIONS; iter++) {
      if (!player.isValid) return;
      const accountId = platform.account(player);
      const balRes = platform.engine.getBalance(accountId);
      if (!balRes.ok) {
        await showMessage(player, "Account Unavailable", `Your balance could not be loaded: ${balRes.error.message}. Please try again later.`, "Close");
        return;
      }
      const coins = balRes.value.coins;
      const diamonds = coins / 10;
      const isMaintenance = platform.bank.isMaintenance();
      const canMutate = platform.bank.canUseTeller(player);
      let statusHeader = `\xA77Available: \xA76${coins.toLocaleString()} coins
\xA77Pending: \xA76${balRes.value.pendingCoins.toLocaleString()} coins
\xA77Total wealth: \xA76${balRes.value.totalWealth.toLocaleString()} coins
\xA77Collect pending earnings here to make them available to spend.`;
      if (isMaintenance) {
        statusHeader += "\n\xA7c\u26A0 Bank is currently undergoing scheduled maintenance. Financial transactions are paused.";
      } else if (!canMutate) {
        statusHeader += "\n\xA7e\u26A0 Bank teller services are currently restricted (verify proximity and gateway readiness).";
      }
      const form = new ActionFormData3().title("\xA76Central Bank Teller").body(`\xA7eWelcome to the Central Bank of the SMP, \xA7f${player.name}\xA7e!

${statusHeader}

\xA77Exchange rate: \xA7f1 diamond = 10 coins\xA77. Choose an option:`).button("\xA7aDeposit Diamonds\n\xA78Exchange diamonds for coins", "textures/items/diamond").button("\xA7bWithdraw Diamonds\n\xA78Redeem coins for diamonds", "textures/items/diamond").button("\xA7eWealth Registry\n\xA78View server rankings", "textures/items/book_written").button("\xA76Issue Bank Card\n\xA78Portable balance & shop tracker", "textures/items/paper").button("\xA7dRecover Items\n\xA78Retrieve quarantined goods", "textures/items/chest").button("\xA7aCollect Earnings\n\xA78Move pending coins to available", "textures/items/gold_ingot");
      const res = await form.show(player);
      if (res.canceled || res.selection === void 0) return;
      let reopenTeller = false;
      switch (res.selection) {
        case 0:
          reopenTeller = await handleDepositFlow(player, platform, accountId);
          break;
        case 1:
          reopenTeller = await handleWithdrawFlow(player, platform, accountId);
          break;
        case 2:
          SessionManager.release(sessionPlayerId);
          ownsSession = false;
          await openTerminalLeaderboard(player, platform, 0);
          return;
        case 3:
          reopenTeller = await handleCardIssueFlow(player, platform);
          break;
        case 5:
          reopenTeller = await handleEarningsFlow(player, platform, accountId);
          break;
        case 4:
          reopenTeller = await handleRecoveryFlow(player, platform, accountId);
          break;
      }
      if (!reopenTeller) {
        return;
      }
    }
  } finally {
    if (ownsSession) SessionManager.release(sessionPlayerId);
  }
}
async function handleEarningsFlow(player, platform, accountId) {
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("\xA7cVisit the active teller downstairs to collect earnings.");
    return false;
  }
  const balance = platform.engine.getBalance(accountId);
  if (!balance.ok) {
    player.sendMessage(`\xA7cBalance unavailable: ${balance.error.message}`);
    return false;
  }
  if (balance.value.pendingCoins === 0) {
    return await showMessage(player, "No pending earnings", "You have collected all your earnings. New sales will appear here.", "Back to Teller") === 0;
  }
  const response = await new MessageFormData().title("Collect earnings").body(`Collect ${balance.value.pendingCoins.toLocaleString()} coins?

Available after collection: ${balance.value.totalWealth.toLocaleString()} coins.
Your total wealth and leaderboard rank stay the same.`).button1("Collect coins").button2("Cancel").show(player);
  if (response.canceled || response.selection !== 0) return false;
  if (!player.isValid || !platform.bank.canUseTeller(player)) {
    player.sendMessage("\xA7cCollection cancelled: return to the active teller downstairs.");
    return false;
  }
  const result = platform.engine.collectEarnings(accountId, balance.value.revision);
  if (!result.ok) {
    player.sendMessage(`\xA7cCollection failed: ${result.error.message}`);
    return false;
  }
  platform.bank.refreshDisplays();
  return await showMessage(player, "Earnings collected", `${result.value.collectedCoins.toLocaleString()} coins are now available.
Available: ${result.value.availableCoins.toLocaleString()} coins.`, "Back to Teller") === 0;
}
async function handleDepositFlow(player, platform, accountId) {
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    const backRes = await showMessage(
      player,
      "\xA7cTransaction Unavailable",
      "The Central Bank cannot process deposits right now (maintenance or gateway paused).",
      "Back to Teller"
    );
    return backRes === 0;
  }
  const diamondCount = platform.inventory.countDiamonds(accountId);
  if (diamondCount <= 0) {
    const backRes = await showMessage(
      player,
      "\xA7cNo Diamonds Available",
      "You do not have any ordinary diamonds in your inventory to deposit.\n\n\xA77Rate: 1 diamond = 10 coins.",
      "Back to Teller"
    );
    return backRes === 0;
  }
  const modal = new ModalFormData().title("\xA76Deposit Diamonds").slider(
    `Select diamonds to deposit (Available: ${diamondCount}):`,
    1,
    diamondCount,
    { defaultValue: 1 }
  ).submitButton("Review Deposit");
  const modalRes = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return false;
  const rawQty = modalRes.formValues[0];
  const depositQuantity = typeof rawQty === "number" ? Math.floor(rawQty) : 1;
  if (depositQuantity < 1 || depositQuantity > diamondCount) {
    player.sendMessage("\xA7cInvalid deposit quantity.");
    return false;
  }
  const coinsCredited = depositQuantity * 10;
  const confirmForm = new MessageFormData().title("\xA76Confirm Diamond Deposit").body(
    `\xA7eDeposit Summary:

\xA77Diamonds to Deposit: \xA7b${depositQuantity} diamonds
\xA77Coins to Credit: \xA76+${coinsCredited} coins
\xA77Exchange Rate: \xA7f1 diamond = 10 coins

\xA7fDo you confirm this exchange?`
  ).button1("\xA7aConfirm Deposit").button2("\xA7cCancel");
  const confirmRes = await confirmForm.show(player);
  if (confirmRes.selection !== 0) {
    player.sendMessage("\xA77Deposit cancelled.");
    return false;
  }
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("\xA7cDeposit failed: bank availability changed.");
    return false;
  }
  const freshDiamonds = platform.inventory.countDiamonds(accountId);
  if (freshDiamonds < depositQuantity) {
    player.sendMessage("\xA7cDeposit failed: diamond count in inventory changed.");
    return false;
  }
  const result = platform.engine.deposit(accountId, depositQuantity);
  if (!result.ok) {
    player.sendMessage(`\xA7cDeposit failed: ${result.error.message}`);
    return false;
  }
  platform.bank.refreshDisplays();
  const successRes = await showMessage(
    player,
    "\xA7aDeposit Successful",
    `\xA77Credited: \xA76+${result.value.coinsCredited} coins
\xA77New Balance: \xA76${result.value.newBalanceCoins} coins
\xA78Operation ID: ${result.value.opId}`,
    "Back to Teller"
  );
  return successRes === 0;
}
async function handleWithdrawFlow(player, platform, accountId) {
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    const backRes = await showMessage(
      player,
      "\xA7cTransaction Unavailable",
      "The Central Bank cannot process withdrawals right now (maintenance or gateway paused).",
      "Back to Teller"
    );
    return backRes === 0;
  }
  const balRes = platform.engine.getBalance(accountId);
  if (!balRes.ok) {
    await showMessage(player, "Account Unavailable", `Your balance could not be loaded: ${balRes.error.message}. Please try again later.`, "Close");
    return false;
  }
  const coins = balRes.value.coins;
  const maxDiamondsByCoins = Math.floor(coins / 10);
  if (maxDiamondsByCoins <= 0) {
    const backRes = await showMessage(
      player,
      "\xA7cInsufficient Balance",
      `Your balance is \xA76${coins} coins\xA7c.
Minimum withdrawal is 10 coins (1 diamond).`,
      "Back to Teller"
    );
    return backRes === 0;
  }
  const capacity = platform.inventory.getDiamondCapacity(accountId);
  if (capacity <= 0) {
    const backRes = await showMessage(
      player,
      "\xA7cInventory Full",
      "Your inventory has no room to receive diamonds. Please make space before withdrawing.",
      "Back to Teller"
    );
    return backRes === 0;
  }
  const allowedDiamonds = Math.min(maxDiamondsByCoins, capacity);
  const modal = new ModalFormData().title("\xA7bWithdraw Diamonds").slider(
    `Select diamonds to withdraw (Max: ${allowedDiamonds}):`,
    1,
    allowedDiamonds,
    { defaultValue: 1 }
  ).submitButton("Review Withdrawal");
  const modalRes = await modal.show(player);
  if (modalRes.canceled || !modalRes.formValues) return false;
  const rawQty = modalRes.formValues[0];
  const withdrawDiamonds = typeof rawQty === "number" ? Math.floor(rawQty) : 1;
  if (withdrawDiamonds < 1 || withdrawDiamonds > allowedDiamonds) {
    player.sendMessage("\xA7cInvalid withdrawal quantity.");
    return false;
  }
  const coinsToDebit = withdrawDiamonds * 10;
  const confirmForm = new MessageFormData().title("\xA7bConfirm Diamond Withdrawal").body(
    `\xA7eWithdrawal Summary:

\xA77Diamonds to Receive: \xA7b${withdrawDiamonds} diamonds
\xA77Coins to Debit: \xA76-${coinsToDebit} coins
\xA77Remaining Balance: \xA76${coins - coinsToDebit} coins

\xA7fDo you confirm this withdrawal?`
  ).button1("\xA7aConfirm Withdrawal").button2("\xA7cCancel");
  const confirmRes = await confirmForm.show(player);
  if (confirmRes.selection !== 0) {
    player.sendMessage("\xA77Withdrawal cancelled.");
    return false;
  }
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("\xA7cWithdrawal failed: bank availability changed.");
    return false;
  }
  const freshCapacity = platform.inventory.getDiamondCapacity(accountId);
  if (freshCapacity < withdrawDiamonds) {
    player.sendMessage("\xA7cWithdrawal failed: inventory capacity changed.");
    return false;
  }
  const result = platform.engine.withdraw(accountId, coinsToDebit);
  if (!result.ok) {
    player.sendMessage(`\xA7cWithdrawal failed: ${result.error.message}`);
    return false;
  }
  platform.bank.refreshDisplays();
  const successRes = await showMessage(
    player,
    "\xA7aWithdrawal Successful",
    `\xA77Dispensed: \xA7b${result.value.diamondCountDispensed} diamonds
\xA77Coins Debited: \xA76-${result.value.coinsDebited}
\xA77New Balance: \xA76${result.value.newBalanceCoins} coins
\xA78Operation ID: ${result.value.opId}`,
    "Back to Teller"
  );
  return successRes === 0;
}
async function handleCardIssueFlow(player, platform) {
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("\xA7cVisit the active bank teller to request a card.");
    return false;
  }
  const now = Date.now();
  const lastIssued = cardIssueCooldowns.get(player.id) ?? 0;
  if (now - lastIssued < CARD_COOLDOWN_MS) {
    const remainingSec = Math.ceil((CARD_COOLDOWN_MS - (now - lastIssued)) / 1e3);
    const backRes = await showMessage(
      player,
      "\xA7cCard Issuance Cooldown",
      `Please wait \xA7e${remainingSec} seconds\xA77 before requesting another Bank Card.`,
      "Back to Teller"
    );
    return backRes === 0;
  }
  const alreadyHasCard = platform.inventory.hasItem(
    platform.account(player),
    (item) => item.typeId === "economy:bank_card",
    1
  );
  if (alreadyHasCard) {
    const backRes = await showMessage(
      player,
      "\xA7eBank Card In Inventory",
      "You already have a Central Bank Card in your inventory.\nCards are reusable and read-only.",
      "Back to Teller"
    );
    return backRes === 0;
  }
  try {
    const cardStack = new ItemStack5("economy:bank_card", 1);
    protectPortableItem(cardStack);
    const delivery = platform.inventory.addItem(platform.account(player), cardStack);
    if (!delivery.success || delivery.overflowCount > 0) {
      const backRes = await showMessage(
        player,
        "\xA7cInventory Full",
        "Your inventory has no empty slots to receive the Bank Card.",
        "Back to Teller"
      );
      return backRes === 0;
    }
    cardIssueCooldowns.set(player.id, now);
    player.sendMessage(
      "\xA7a[Central Bank] Bank Card issued! You can use it within the 2048x2048 Overworld zone to inspect your balance and stall listings."
    );
    return false;
  } catch {
    player.sendMessage("\xA7cUnable to issue Bank Card at this time.");
    return false;
  }
}
async function handleRecoveryFlow(player, platform, accountId) {
  if (!player.isValid) return false;
  const recoveries = platform.engine.getRecoveryEntries(accountId);
  const pending = recoveries.filter((r) => r.status === "PENDING");
  if (pending.length === 0) {
    const backRes = await showMessage(
      player,
      "\xA7dItem Recovery Vault",
      "No pending recovery items found for your account.\nAll transactions are clean and reconciled.",
      "Back to Teller"
    );
    return backRes === 0;
  }
  const form = new ActionFormData3().title("\xA7dPending Item Recoveries").body(`\xA7eFound \xA7f${pending.length}\xA7e quarantined item(s) awaiting claim:
Select an item to claim to your inventory:`);
  for (const r of pending) {
    const itemName = r.itemPreview.nameTag || r.itemPreview.typeId;
    form.button(`\xA7f${itemName} x${r.count}
\xA77Reason: ${r.reason}`, "textures/items/chest");
  }
  form.button("\xA7b\xAB Back to Teller", "textures/ui/left_arrow");
  const res = await form.show(player);
  if (res.canceled || res.selection === void 0) return false;
  if (res.selection === pending.length) {
    return true;
  }
  const selectedEntry = pending[res.selection];
  if (!selectedEntry) return false;
  const confirmForm = new MessageFormData().title("\xA7dClaim Quarantined Item").body(
    `\xA7eItem Details:
\xA77Item: \xA7f${selectedEntry.itemPreview.nameTag || selectedEntry.itemPreview.typeId} x${selectedEntry.count}
\xA77Reason: \xA77${selectedEntry.reason}
\xA77Recovery ID: \xA78${selectedEntry.recoveryId}

\xA7fClaim this item into your inventory?`
  ).button1("\xA7aClaim Item").button2("\xA7cCancel");
  const confirmRes = await confirmForm.show(player);
  if (confirmRes.selection !== 0) return false;
  if (!player.isValid) return false;
  if (!platform.bank.canUseTeller(player)) {
    player.sendMessage("\xA7cClaim failed: bank conditions changed.");
    return false;
  }
  const claimRes = platform.engine.claimRecoveryItem(accountId, selectedEntry.recoveryId);
  if (!claimRes.ok) {
    player.sendMessage(`\xA7cClaim failed: ${claimRes.error.message}`);
    return false;
  }
  player.sendMessage(`\xA7a[Recovery] Successfully retrieved \xA7f${selectedEntry.itemPreview.typeId} x${claimRes.value.count}\xA7a!`);
  return false;
}
async function showMessage(player, title, body, buttonText) {
  const form = new MessageFormData().title(title).body(body).button1(buttonText).button2("Close");
  const res = await form.show(player);
  return res.selection;
}

// server-addons/economy/src/gameplay/stall_ui.ts
import {
  ActionFormData as ActionFormData4,
  MessageFormData as MessageFormData2,
  ModalFormData as ModalFormData2
} from "@minecraft/server-ui";
function matchesOriginalItem(original, fresh) {
  if (!original || !fresh) return false;
  try {
    const view = (item) => ({
      typeId: item.typeId,
      nameTag: item.nameTag,
      amount: item.amount,
      lore: item.getLore?.() ?? [],
      damage: item.getComponent?.("minecraft:durability")?.damage,
      enchantments: (item.getComponent?.("minecraft:enchantable")?.getEnchantments?.() ?? []).map((e) => `${e.type.id}:${e.level}`).sort(),
      canPlaceOn: [...item.getCanPlaceOn?.() ?? []].sort(),
      canDestroy: [...item.getCanDestroy?.() ?? []].sort(),
      properties: [...item.getDynamicPropertyIds?.() ?? []].sort().map((id) => {
        const value = item.getDynamicProperty(id);
        return [id, typeof value === "object" && value !== null ? { x: value.x, y: value.y, z: value.z } : value];
      })
    });
    if (JSON.stringify(view(original)) !== JSON.stringify(view(fresh))) return false;
    if (original.isStackable === true && fresh.isStackable === true) return original.isStackableWith(fresh);
    return true;
  } catch {
    return false;
  }
}
async function handleStallInteraction(player, block, platform, milestonesCompanion2) {
  if (!player.isValid) return;
  const stallMeta = platform.bank.stallAt(block);
  if (!stallMeta) return;
  if (!SessionManager.acquire(player, "stall")) {
    player.sendMessage("\xA7e[Market Stall] You already have an open menu.");
    return;
  }
  const playerId = player.id;
  try {
    const accountId = platform.account(player);
    const ledger = platform.engine.getLedger();
    const stall = ledger.stalls.get(stallMeta.id);
    if (!stall) {
      if (!platform.bank.canMutate(player)) {
        await showNotice(
          player,
          "\xA7cStall Inactive",
          "Market stall interactions are currently unavailable (bank maintenance, uncommissioned, or gateway paused)."
        );
        return;
      }
      await handleClaimFlow(player, stallMeta.id, stallMeta.location, platform);
    } else if (stall.ownerAccountId === accountId) {
      await handleOwnerMenu(player, stall, stallMeta.location, platform, milestonesCompanion2);
    } else {
      await handleBuyerMenu(player, stall, stallMeta.location, platform);
    }
  } finally {
    SessionManager.release(playerId);
  }
}
async function handleClaimFlow(player, stallId, location, platform) {
  if (!player.isValid) return;
  const accountId = platform.account(player);
  let draftName = `${player.name}'s Shop`;
  let sanitized = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const prompt = attempt > 0 ? "\xA7cStall name cannot be empty.\n\xA7rEnter a display name for your new stall (max 24 characters):" : "Enter a display name for your new stall (max 24 characters):";
    const modal = new ModalFormData2().title("\xA76Claim Market Stall").textField(prompt, "e.g. Diamond Emporium", { defaultValue: draftName }).submitButton("Confirm Claim");
    const res = await modal.show(player);
    if (res.canceled || !res.formValues) return;
    const rawName = String(res.formValues[0] ?? "");
    draftName = rawName;
    sanitized = sanitizeDisplayName(rawName, 24);
    if (sanitized.length > 0) break;
    if (attempt === 4) {
      player.sendMessage("\xA7cStall name cannot be empty.");
      return;
    }
  }
  const confirm = new MessageFormData2().title("\xA76Confirm Stall Claim").body(
    `\xA7eClaim Details:

\xA77Stall ID: \xA7f${stallId}
\xA77Shop Name: \xA7f${sanitized}
\xA77Owner: \xA7f${player.name}

\xA7fClaim this market stall?`
  ).button1("\xA7aClaim Stall").button2("\xA7cCancel");
  const confirmRes = await confirm.show(player);
  if (confirmRes.selection !== 0) return;
  if (!player.isValid) return;
  if (!isPlayerInProximity(player, location, 8)) {
    player.sendMessage("\xA7cClaim failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("\xA7cClaim failed: bank conditions changed.");
    return;
  }
  const claimRes = platform.engine.claimStall(accountId, stallId, sanitized, location);
  if (!claimRes.ok) {
    player.sendMessage(`\xA7cClaim failed: ${claimRes.error.message}`);
    return;
  }
  platform.bank.refreshDisplays();
  player.sendMessage(`\xA7a[Market Stall] Successfully claimed \xA7f${sanitized}\xA7a! Tap again to manage your listings.`);
}
async function handleOwnerMenu(player, stall, stallLocation, platform, milestonesCompanion2) {
  if (!player.isValid) return;
  const activeLotCount = stall.lotIds.filter((id) => platform.engine.getLedger().lots.get(id)?.status === "ACTIVE").length;
  const account = platform.engine.getAccount(stall.ownerAccountId);
  const grossSales = account?.lifetimeSalesCoins ?? 0;
  const form = new ActionFormData4().title(`\xA76Stall: ${stall.displayName}`).body(
    `\xA77Stall ID: \xA78${stall.stallId}
\xA77Active Listings: \xA7e${activeLotCount} / ${platform.engine.getConfig().maxLotsPerStall}
\xA77Lifetime sales (since bank upgrade): \xA76${grossSales} coins

\xA7fSelect a management action:`
  ).button("\xA7aView Active Listings\n\xA78Reprice or delist items", "textures/items/book_written").button("\xA76List New Lot\n\xA78Offer an item from inventory", "textures/items/emerald").button("\xA7eRename Stall\n\xA78Update shop display name", "textures/items/sign").button("\xA7cAbandon Stall\n\xA78Close shop and return goods", "textures/ui/cancel");
  const res = await form.show(player);
  if (res.canceled || res.selection === void 0) return;
  switch (res.selection) {
    case 0:
      await handleOwnerListingsList(player, stall, stallLocation, platform);
      break;
    case 1:
      await handleOwnerCreateListing(player, stall, stallLocation, platform, milestonesCompanion2);
      break;
    case 2:
      await handleOwnerRename(player, stall, stallLocation, platform);
      break;
    case 3:
      await handleOwnerAbandon(player, stall, stallLocation, platform);
      break;
  }
}
async function handleOwnerListingsList(player, stall, stallLocation, platform) {
  if (!player.isValid) return;
  const ledger = platform.engine.getLedger();
  const lots = [];
  for (const lotId of stall.lotIds) {
    const lot = ledger.lots.get(lotId);
    if (lot && lot.status === "ACTIVE") {
      lots.push(lot);
    }
  }
  if (lots.length === 0) {
    await showNotice(player, "\xA76Active Listings", "You currently have no active items listed in this stall.");
    return;
  }
  const form = new ActionFormData4().title("\xA76Your Active Listings").body(`\xA77Select an item to reprice or delist:`);
  for (const lot of lots) {
    const name = lot.itemPreview.nameTag || lot.itemPreview.typeId;
    form.button(`\xA7f${name} x${lot.count}
\xA76${lot.priceCoins} coins`, "textures/items/chest");
  }
  const res = await form.show(player);
  if (res.canceled || res.selection === void 0) return;
  const selectedLot = lots[res.selection];
  if (!selectedLot) return;
  await handleLotOptions(player, selectedLot, stall, stallLocation, platform);
}
async function handleLotOptions(player, lot, stall, stallLocation, platform) {
  if (!player.isValid) return;
  const itemName = lot.itemPreview.nameTag || lot.itemPreview.typeId;
  const form = new ActionFormData4().title(`\xA76Listing: ${itemName}`).body(
    `\xA77Item: \xA7f${itemName} x${lot.count}
\xA77Current Price: \xA76${lot.priceCoins} coins
\xA77Revision: \xA78${lot.revision}

\xA7fChoose an action:`
  ).button("\xA7eReprice Lot\n\xA78Change coin price", "textures/items/gold_ingot").button("\xA7cDelist Lot\n\xA78Return item to inventory", "textures/ui/cancel");
  const res = await form.show(player);
  if (res.canceled || res.selection === void 0) return;
  if (res.selection === 0) {
    let draftPrice = String(lot.priceCoins);
    let validatedPrice = { valid: false, error: "" };
    for (let attempt = 0; attempt < 5; attempt++) {
      const prompt = validatedPrice.error ? `\xA7c${validatedPrice.error}
\xA7rEnter new integer price (1\u20139999 coins for entire lot of ${lot.count} items):` : `Enter new integer price (1\u20139999 coins for entire lot of ${lot.count} items):`;
      const modal = new ModalFormData2().title("\xA7eReprice Lot").textField(prompt, "1\u20139999", { defaultValue: draftPrice }).submitButton("Confirm New Price");
      const modalRes = await modal.show(player);
      if (modalRes.canceled || !modalRes.formValues) return;
      const rawPrice = String(modalRes.formValues[0] ?? "");
      draftPrice = rawPrice;
      validatedPrice = validateIntegerText(rawPrice, 1, 9999, "Price");
      if (validatedPrice.valid) break;
      if (attempt === 4) {
        player.sendMessage(`\xA7c${validatedPrice.error}`);
        return;
      }
    }
    if (!validatedPrice.valid) return;
    const confirm = new MessageFormData2().title("\xA7eConfirm Reprice").body(
      `\xA77Item: \xA7f${itemName} x${lot.count}
\xA77Old Price: \xA76${lot.priceCoins} coins (whole lot)
\xA77New Price: \xA76${validatedPrice.value} coins (whole lot)

\xA7fConfirm price update?`
    ).button1("\xA7aUpdate Price").button2("\xA7cCancel");
    const cRes = await confirm.show(player);
    if (cRes.selection !== 0) return;
    if (!player.isValid) return;
    if (!isPlayerInProximity(player, stallLocation, 8)) {
      player.sendMessage("\xA7cReprice failed: you moved too far from the market stall.");
      return;
    }
    if (!platform.bank.canMutate(player)) {
      player.sendMessage("\xA7cReprice failed: bank conditions changed.");
      return;
    }
    const accountId = platform.account(player);
    const repriceRes = platform.engine.repriceLot(
      accountId,
      lot.lotId,
      validatedPrice.value,
      lot.revision
    );
    if (!repriceRes.ok) {
      player.sendMessage(`\xA7cReprice failed: ${repriceRes.error.message}`);
      return;
    }
    platform.bank.refreshDisplays();
    player.sendMessage(`\xA7a[Market Stall] Lot repriced to \xA76${validatedPrice.value} coins\xA7a.`);
  } else if (res.selection === 1) {
    const confirm = new MessageFormData2().title("\xA7cConfirm Delist").body(
      `\xA77Item: \xA7f${itemName} x${lot.count}
\xA77Price: \xA76${lot.priceCoins} coins

\xA7fDelist this lot and return the items to your inventory?`
    ).button1("\xA7cDelist Lot").button2("\xA77Cancel");
    const cRes = await confirm.show(player);
    if (cRes.selection !== 0) return;
    if (!player.isValid) return;
    if (!isPlayerInProximity(player, stallLocation, 8)) {
      player.sendMessage("\xA7cDelist failed: you moved too far from the market stall.");
      return;
    }
    if (!platform.bank.canMutate(player)) {
      player.sendMessage("\xA7cDelist failed: bank conditions changed.");
      return;
    }
    const accountId = platform.account(player);
    const delistRes = platform.engine.delistLot(accountId, lot.lotId, lot.revision);
    if (!delistRes.ok) {
      player.sendMessage(`\xA7cDelist failed: ${delistRes.error.message}`);
      return;
    }
    platform.bank.refreshDisplays();
    player.sendMessage(`\xA7a[Market Stall] Lot delisted. Returned \xA7f${delistRes.value.returnedCount} items\xA7a.`);
  }
}
async function handleOwnerCreateListing(player, stall, stallLocation, platform, milestonesCompanion2) {
  if (!player.isValid) return;
  if (stall.lotIds.length >= 10) {
    await showNotice(player, "\xA7cListing Limit Reached", "This stall already has the maximum of 10 active listings.");
    return;
  }
  let draftQty = "1";
  let draftPrice = "10";
  let trackedItemOriginal = null;
  let trackedSlot = -1;
  let inlineError = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const invComp = player.getComponent("minecraft:inventory");
    if (!invComp || !invComp.container) {
      player.sendMessage("\xA7cUnable to access player inventory.");
      return;
    }
    const container = invComp.container;
    const eligibleSlots = [];
    for (let slot = 0; slot < container.size; slot++) {
      const item = container.getItem(slot);
      if (item && !isPortableItem(item)) {
        const cloned = typeof item.clone === "function" ? item.clone() : item;
        eligibleSlots.push({
          slot,
          typeId: item.typeId,
          nameTag: item.nameTag,
          amount: item.amount,
          originalItem: cloned
        });
      }
    }
    if (eligibleSlots.length === 0) {
      await showNotice(player, "\xA7cNo Items", "You do not have any eligible items in your inventory to sell.");
      return;
    }
    let defaultIndex = 0;
    if (trackedItemOriginal !== null) {
      const sameSlotIdx = eligibleSlots.findIndex(
        (s) => s.slot === trackedSlot && matchesOriginalItem(trackedItemOriginal, s.originalItem)
      );
      if (sameSlotIdx !== -1) {
        defaultIndex = sameSlotIdx;
      } else {
        const fallbackIdx = eligibleSlots.findIndex((s) => matchesOriginalItem(trackedItemOriginal, s.originalItem));
        if (fallbackIdx !== -1) {
          defaultIndex = fallbackIdx;
        } else if (inlineError) {
          player.sendMessage("\xA7cThe selected item changed. Open a new listing to select it again; no items were removed.");
          return;
        }
      }
    }
    const slotOptions = eligibleSlots.map(
      (s) => `Slot ${s.slot}: ${s.nameTag || s.typeId} (x${s.amount})`
    );
    const prompt = inlineError ? `\xA7c${inlineError}
\xA7rSelect item from inventory:` : "Select item from inventory:";
    const modal = new ModalFormData2().title("\xA76List Item For Sale").dropdown(prompt, slotOptions, { defaultValueIndex: Math.min(defaultIndex, slotOptions.length - 1) }).textField("Quantity to sell (1 to stack count):", "1", { defaultValue: draftQty }).textField("Total price for the entire lot (1\u20139999 coins):", "10", { defaultValue: draftPrice }).submitButton("Review Listing");
    const modalRes = await modal.show(player);
    if (modalRes.canceled || !modalRes.formValues) return;
    const selectedIndex = typeof modalRes.formValues[0] === "number" ? modalRes.formValues[0] : 0;
    const chosenSlotMeta = eligibleSlots[selectedIndex];
    if (!chosenSlotMeta) return;
    const rawQty = String(modalRes.formValues[1] ?? "");
    const rawPrice = String(modalRes.formValues[2] ?? "");
    draftQty = rawQty;
    draftPrice = rawPrice;
    trackedItemOriginal = chosenSlotMeta.originalItem;
    trackedSlot = chosenSlotMeta.slot;
    const validatedQty = validateIntegerText(rawQty, 1, chosenSlotMeta.amount, "Quantity");
    if (!validatedQty.valid) {
      inlineError = validatedQty.error;
      continue;
    }
    const validatedPrice = validateIntegerText(rawPrice, 1, 9999, "Price");
    if (!validatedPrice.valid) {
      inlineError = validatedPrice.error;
      continue;
    }
    const listingQty = validatedQty.value;
    const listingPrice = validatedPrice.value;
    const itemName = chosenSlotMeta.nameTag || chosenSlotMeta.typeId;
    const confirm = new MessageFormData2().title("\xA76Confirm Listing").body(
      `\xA7eListing Summary:

\xA77Item: \xA7f${itemName} x${listingQty}
\xA77Slot: \xA78${chosenSlotMeta.slot}
\xA77Price for Entire Lot: \xA76${listingPrice} coins (whole lot)

\xA7fPlace this lot into Central Bank escrow?`
    ).button1("\xA7aConfirm Listing").button2("\xA7cCancel");
    const confirmRes = await confirm.show(player);
    if (confirmRes.selection !== 0) return;
    if (!player.isValid) return;
    if (!isPlayerInProximity(player, stallLocation, 8)) {
      player.sendMessage("\xA7cListing failed: you moved too far from the market stall.");
      return;
    }
    if (!platform.bank.canMutate(player)) {
      player.sendMessage("\xA7cListing failed: bank conditions changed.");
      return;
    }
    const accountId = platform.account(player);
    const freshStack = platform.inventory.selectStack(accountId, chosenSlotMeta.slot);
    if (!freshStack || !matchesOriginalItem(chosenSlotMeta.originalItem, freshStack) || freshStack.amount < listingQty) {
      player.sendMessage("\xA7cListing failed: the selected item slot was moved or modified.");
      return;
    }
    const listRes = platform.engine.listLot(
      accountId,
      stall.stallId,
      freshStack,
      listingPrice,
      listingQty
    );
    if (!listRes.ok) {
      player.sendMessage(`\xA7cListing failed: ${listRes.error.message}`);
      return;
    }
    platform.bank.refreshDisplays();
    player.sendMessage(
      `\xA7a[Market Stall] Successfully listed \xA7f${itemName} x${listingQty} \xA7afor \xA76${listingPrice} coins (whole lot)\xA7a!`
    );
    if (listRes.value.firstListingMilestonePending && milestonesCompanion2) {
      milestonesCompanion2.awardMilestone8(player, accountId);
    }
    return;
  }
}
async function handleOwnerRename(player, stall, stallLocation, platform) {
  if (!player.isValid) return;
  let draftName = stall.displayName;
  let sanitized = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const prompt = attempt > 0 ? "\xA7cStall name cannot be empty.\n\xA7rNew Shop Name (max 24 characters):" : "New Shop Name (max 24 characters):";
    const modal = new ModalFormData2().title("\xA7eRename Market Stall").textField(prompt, "Stall name", { defaultValue: draftName }).submitButton("Update Name");
    const res = await modal.show(player);
    if (res.canceled || !res.formValues) return;
    const rawName = String(res.formValues[0] ?? "");
    draftName = rawName;
    sanitized = sanitizeDisplayName(rawName, 24);
    if (sanitized.length > 0) break;
    if (attempt === 4) {
      player.sendMessage("\xA7cStall name cannot be empty.");
      return;
    }
  }
  if (!player.isValid) return;
  if (!isPlayerInProximity(player, stallLocation, 8)) {
    player.sendMessage("\xA7cRename failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("\xA7cRename failed: bank conditions changed.");
    return;
  }
  const accountId = platform.account(player);
  const renameRes = platform.engine.renameStall(accountId, stall.stallId, sanitized);
  if (!renameRes.ok) {
    player.sendMessage(`\xA7cRename failed: ${renameRes.error.message}`);
    return;
  }
  platform.bank.refreshDisplays();
  player.sendMessage(`\xA7a[Market Stall] Renamed stall to \xA7f${sanitized}\xA7a.`);
}
async function handleOwnerAbandon(player, stall, stallLocation, platform) {
  if (!player.isValid) return;
  const confirm = new MessageFormData2().title("\xA7c\u26A0 Abandon Market Stall").body(
    `\xA7cWarning: Abandoning your stall will relinquish your ownership immediately.

\xA77All ${stall.lotIds.length} active listing(s) will be closed.
\xA77Unsold goods will be returned to your inventory or recovery vault.

\xA7fAre you sure you want to abandon this stall?`
  ).button1("\xA7cAbandon Stall").button2("\xA77Cancel");
  const res = await confirm.show(player);
  if (res.selection !== 0) return;
  if (!player.isValid) return;
  if (!isPlayerInProximity(player, stallLocation, 8)) {
    player.sendMessage("\xA7cAbandon failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("\xA7cAbandon failed: bank conditions changed.");
    return;
  }
  const accountId = platform.account(player);
  const abandonRes = platform.engine.abandonStall(accountId, stall.stallId);
  if (!abandonRes.ok) {
    player.sendMessage(`\xA7cAbandon failed: ${abandonRes.error.message}`);
    return;
  }
  platform.bank.refreshDisplays();
  player.sendMessage("\xA7e[Market Stall] You have abandoned this market stall. Unsold goods have been safely returned.");
}
async function handleBuyerMenu(player, stall, stallLocation, platform) {
  if (!player.isValid) return;
  const ledger = platform.engine.getLedger();
  const lots = [];
  for (const lotId of stall.lotIds) {
    const lot = ledger.lots.get(lotId);
    if (lot && lot.status === "ACTIVE") {
      lots.push(lot);
    }
  }
  const ownerAccount = platform.engine.getAccount(stall.ownerAccountId);
  const ownerName = ownerAccount?.displayName || "Unknown Merchant";
  if (lots.length === 0) {
    await showNotice(
      player,
      `\xA76${stall.displayName}`,
      `\xA77Owner: \xA7e${ownerName}

\xA78(No items currently listed for sale in this stall)`
    );
    return;
  }
  const form = new ActionFormData4().title(`\xA76${stall.displayName}`).body(`\xA77Merchant: \xA7e${ownerName}
\xA7fSelect an item to purchase:`);
  for (const lot of lots) {
    const name = lot.itemPreview.nameTag || lot.itemPreview.typeId;
    form.button(`\xA7f${name} x${lot.count}
\xA76${lot.priceCoins} coins`, "textures/items/chest");
  }
  const res = await form.show(player);
  if (res.canceled || res.selection === void 0) return;
  const chosenLot = lots[res.selection];
  if (!chosenLot) return;
  await handleBuyerPurchaseConfirmation(player, chosenLot, stall, stallLocation, platform);
}
async function handleBuyerPurchaseConfirmation(player, lot, stall, stallLocation, platform) {
  if (!player.isValid) return;
  const buyerAccountId = platform.account(player);
  if (buyerAccountId === stall.ownerAccountId) {
    player.sendMessage("\xA7cPurchase failed: you cannot purchase items from your own stall.");
    return;
  }
  const balRes = platform.engine.getBalance(buyerAccountId);
  if (!balRes.ok) {
    player.sendMessage(`\xA7cAccount unavailable: ${balRes.error.message}`);
    return;
  }
  const buyerCoins = balRes.value.coins;
  if (buyerCoins < lot.priceCoins) {
    player.sendMessage(
      `\xA7cPurchase unavailable: insufficient coin balance (price: \xA76${lot.priceCoins} coins\xA7c, balance: \xA76${buyerCoins} coins\xA7c).`
    );
    return;
  }
  const itemName = lot.itemPreview.nameTag || lot.itemPreview.typeId;
  let metadataSummary = "";
  if (lot.itemPreview.enchantmentsSummary && lot.itemPreview.enchantmentsSummary.length > 0) {
    metadataSummary += `
\xA7dEnchantments: \xA77${lot.itemPreview.enchantmentsSummary.join(", ")}`;
  }
  if (lot.itemPreview.damage !== void 0 && lot.itemPreview.maxDamage) {
    metadataSummary += `
\xA77Durability: \xA7f${lot.itemPreview.maxDamage - lot.itemPreview.damage} / ${lot.itemPreview.maxDamage}`;
  }
  if (lot.itemPreview.lore && lot.itemPreview.lore.length > 0) {
    metadataSummary += `
\xA77Lore: \xA7o${lot.itemPreview.lore.join(" ")}\xA7r`;
  }
  const confirm = new MessageFormData2().title("\xA76Confirm Purchase").body(
    `\xA7ePurchase Summary:

\xA77Item: \xA7f${itemName} x${lot.count}${metadataSummary}

\xA77Price for Entire Lot: \xA76${lot.priceCoins} coins (whole lot)
\xA77Available: \xA76${buyerCoins} coins
\xA77Available after purchase: \xA76${buyerCoins - lot.priceCoins} coins

\xA7fConfirm purchase?`
  ).button1("\xA7aConfirm Purchase").button2("\xA7cCancel");
  const cRes = await confirm.show(player);
  if (cRes.selection !== 0) return;
  if (!player.isValid) return;
  if (!isPlayerInProximity(player, stallLocation, 8)) {
    player.sendMessage("\xA7cPurchase failed: you moved too far from the market stall.");
    return;
  }
  if (!platform.bank.canMutate(player)) {
    player.sendMessage("\xA7cPurchase failed: bank conditions changed.");
    return;
  }
  const ledger = platform.engine.getLedger();
  const currentLot = ledger.lots.get(lot.lotId);
  if (!currentLot || currentLot.status !== "ACTIVE" || currentLot.stallId !== stall.stallId) {
    player.sendMessage("\xA7cPurchase failed: this lot is no longer available.");
    return;
  }
  const freshBuyerAccountId = platform.account(player);
  if (freshBuyerAccountId === stall.ownerAccountId) {
    player.sendMessage("\xA7cPurchase failed: you cannot purchase items from your own stall.");
    return;
  }
  const freshBalRes = platform.engine.getBalance(freshBuyerAccountId);
  if (!freshBalRes.ok) {
    player.sendMessage(`\xA7cAccount unavailable: ${freshBalRes.error.message}`);
    return;
  }
  const freshBuyerCoins = freshBalRes.value.coins;
  if (freshBuyerCoins < currentLot.priceCoins) {
    player.sendMessage("\xA7cPurchase failed: insufficient coin balance.");
    return;
  }
  const buyRes = platform.engine.buyLot(freshBuyerAccountId, currentLot.lotId, {
    expectedRevision: currentLot.revision,
    expectedPrice: currentLot.priceCoins
  });
  if (!buyRes.ok) {
    player.sendMessage(`\xA7cPurchase failed: ${buyRes.error.message}`);
    return;
  }
  platform.bank.refreshDisplays();
  if (buyRes.value.quarantined) {
    player.sendMessage(
      `\xA7e[Market Stall] Purchase successful! However, your inventory had insufficient space for the item, so it was placed in the Central Bank recovery vault (Recovery ID: \xA78${buyRes.value.recoveryId}\xA7e).`
    );
  } else {
    player.sendMessage(
      `\xA7a[Market Stall] Successfully purchased \xA7f${itemName} x${buyRes.value.count} \xA7afor \xA76${buyRes.value.priceCoins} coins\xA7a!`
    );
  }
}
async function showNotice(player, title, body) {
  const form = new MessageFormData2().title(title).body(body).button1("OK").button2("Close");
  await form.show(player);
}

// server-addons/economy/src/gameplay/card_ui.ts
import { ActionFormData as ActionFormData5 } from "@minecraft/server-ui";
async function openCardUI(player, platform) {
  if (!player.isValid) return;
  if (!platform.bank.cardAllowed(player)) {
    player.sendMessage(
      "\xA7c[Bank Card] Signal unreachable. Bank Cards function exclusively within the certified 2048x2048 Overworld territory."
    );
    return;
  }
  const sessionPlayerId = player.id;
  if (!SessionManager.acquire(player, "bank_card")) {
    player.sendMessage("\xA7e[Bank Card] You already have an open menu.");
    return;
  }
  let showRankings = false;
  try {
    const accountId = platform.account(player);
    const balRes = platform.engine.getBalance(accountId);
    if (!balRes.ok) {
      player.sendMessage(`\xA7c[Bank Card] Balance unavailable: ${balRes.error.message}`);
      return;
    }
    const coins = balRes.value.coins;
    const diamonds = coins / 10;
    const ledger = platform.engine.getLedger();
    const myLots = [];
    for (const lot of ledger.lots.values()) {
      if (lot.sellerAccountId === accountId && lot.status === "ACTIVE") {
        myLots.push(lot);
      }
    }
    let bodyText = `\xA77Account: \xA7e${player.name}\xA7r
\xA77Available: \xA76${coins.toLocaleString()} coins\xA7r
\xA77Pending: \xA76${balRes.value.pendingCoins.toLocaleString()} coins \xA77(collect at the bank)
\xA77Total wealth: \xA76${balRes.value.totalWealth.toLocaleString()} coins
\xA77Withdrawable value: \xA7b${diamonds.toLocaleString()} diamonds\xA7r

\xA7eActive Market Listings (${myLots.length} / ${platform.engine.getConfig().maxLotsPerStall}):
`;
    if (myLots.length === 0) {
      bodyText += "\xA78(No active lots currently listed)\n";
    } else {
      for (const lot of myLots) {
        const itemName = lot.itemPreview.nameTag || lot.itemPreview.typeId;
        bodyText += ` \xA77\u2022 \xA7f${itemName} x${lot.count} \xA77\u2014 \xA76${lot.priceCoins} coins \xA78[Stall ${lot.stallId}]
`;
      }
    }
    bodyText += `
\xA78Note: Bank Cards are strictly read-only.
\xA78Financial transactions and market operations require visiting the Central Bank.`;
    const form = new ActionFormData5().title("\xA76Central Bank Card").body(bodyText).button("\xA76Wealth Rankings", "textures/items/gold_ingot").button("\xA7cClose", "textures/ui/cancel");
    const response = await form.show(player);
    showRankings = !response.canceled && response.selection === 0;
  } finally {
    SessionManager.release(sessionPlayerId);
  }
  if (showRankings && player.isValid && platform.bank.cardAllowed(player)) {
    await openTerminalLeaderboard(player, platform);
  }
}

// server-addons/economy/src/gameplay/wealth_hud.ts
import { ScriptEventSource as ScriptEventSource2, system as system7, world as world8 } from "@minecraft/server";
var HUD_NOTICE_EVENT = "economy:hud_notice";
var REFRESH_TICKS = 40;
var MAX_NOTICE_TICKS = 100;
function installWealthHud(platform) {
  const noticeUntil = /* @__PURE__ */ new Map();
  system7.afterEvents.scriptEventReceive.subscribe((event) => {
    if (event.id !== HUD_NOTICE_EVENT || event.sourceType !== ScriptEventSource2.Server) return;
    if (event.message.length > 512) return;
    try {
      const data = JSON.parse(event.message);
      if (typeof data.player !== "string" || !Number.isInteger(data.ticks) || typeof data.ticks !== "number" || data.ticks < 1 || data.ticks > MAX_NOTICE_TICKS) return;
      if (!world8.getAllPlayers().some((player) => player.id === data.player)) return;
      noticeUntil.set(data.player, Math.max(noticeUntil.get(data.player) ?? 0, system7.currentTick + data.ticks));
    } catch {
    }
  });
  system7.runInterval(() => {
    const players = world8.getAllPlayers();
    const online = new Set(players.map((player) => player.id));
    for (const [id, until] of noticeUntil) {
      if (!online.has(id) || until <= system7.currentTick) noticeUntil.delete(id);
    }
    for (const player of players) {
      if (noticeUntil.has(player.id)) continue;
      refreshWealthHud(player, platform);
    }
  }, REFRESH_TICKS);
}
function refreshWealthHud(player, platform) {
  try {
    if (!player.isValid) return;
    const accountId = player.getDynamicProperty("bedrock_econ:account_id");
    if (typeof accountId !== "string") {
      player.onScreenDisplay.setActionBar("\xA76Coins: \xA7f0 \xA77| \xA7ePending: \xA7f0\xA7r");
      return;
    }
    const balance = platform.engine.getBalance(accountId);
    if (!balance.ok) {
      player.onScreenDisplay.setActionBar("\xA77Coins: unavailable\xA7r");
      return;
    }
    player.onScreenDisplay.setActionBar(
      `\xA76Coins: \xA7f${balance.value.coins.toLocaleString()} \xA77| \xA7ePending: \xA7f${balance.value.pendingCoins.toLocaleString()}\xA7r`
    );
  } catch {
  }
}

// server-addons/economy/src/gameplay/chat_and_commands.ts
import {
  world as world10,
  system as system9,
  PlayerPermissionLevel as PlayerPermissionLevel5,
  CommandPermissionLevel,
  CustomCommandParamType,
  CustomCommandSource,
  CustomCommandStatus
} from "@minecraft/server";

// server-addons/economy/src/gameplay/admin_ui.ts
import {
  ActionFormData as ActionFormData7,
  FormCancelationReason,
  MessageFormData as MessageFormData4,
  ModalFormData as ModalFormData5
} from "@minecraft/server-ui";
import { PlayerPermissionLevel as PlayerPermissionLevel4, system as system8 } from "@minecraft/server";

// server-addons/economy/src/gameplay/blocked_recovery_review.ts
import { ModalFormData as ModalFormData4 } from "@minecraft/server-ui";

// server-addons/economy/src/gameplay/admin_recovery_tools.ts
import {
  ActionFormData as ActionFormData6,
  MessageFormData as MessageFormData3,
  ModalFormData as ModalFormData3
} from "@minecraft/server-ui";
import {
  world as world9,
  PlayerPermissionLevel as PlayerPermissionLevel3
} from "@minecraft/server";
var AUDIT_PROPERTY_KEY = "bank:op_audit_records";
var MAX_AUDIT_RECORDS = 100;
var MAX_CHUNK_LENGTH = 1800;
var adminMilestonesCompanion = null;
function setAdminMilestonesCompanion(companion) {
  adminMilestonesCompanion = companion;
}
function isOperator2(player) {
  return Boolean(
    player && player.isValid && player.playerPermissionLevel === PlayerPermissionLevel3.Operator
  );
}
function readAuditRecords() {
  const raw = world9.getDynamicProperty(AUDIT_PROPERTY_KEY);
  if (raw === void 0) return [];
  if (typeof raw !== "string") throw new Error("Operator audit property has invalid type");
  const records = JSON.parse(raw);
  if (!Array.isArray(records) || records.length > MAX_AUDIT_RECORDS || records.some((record) => !record || typeof record.reason !== "string" || typeof record.operatorId !== "string" || typeof record.action !== "string")) throw new Error("Operator audit is corrupt; restore matching backup before changes");
  return records;
}
function appendAuditRecord(record) {
  try {
    const records = readAuditRecords();
    records.push({ ...record, reason: record.reason.slice(0, 512), error: record.error?.slice(0, 256) });
    while (records.length > MAX_AUDIT_RECORDS || JSON.stringify(records).length > 9500) records.shift();
    const payload = JSON.stringify(records);
    world9.setDynamicProperty(AUDIT_PROPERTY_KEY, payload);
    return world9.getDynamicProperty(AUDIT_PROPERTY_KEY) === payload;
  } catch {
    return false;
  }
}
function recoveryReady(platform) {
  const engine = platform.engine;
  if (!platform.bank.isMaintenance() || !engine.getDiagnostics().invariantHolds || engine.isFrozen() || engine.getLedger().corrupted) return false;
  for (let index = 0; index < 80; index++) {
    const container = platform.bank.getEscrowContainer(index);
    if (!container || container.size !== 27) return false;
  }
  return true;
}
function chunkText(text, maxLen = MAX_CHUNK_LENGTH) {
  if (!text || text.length === 0) return ["{}"];
  const chunks = [];
  for (let i = 0; i < text.length; i += maxLen) {
    chunks.push(text.slice(i, i + maxLen));
  }
  return chunks;
}
async function openRecoveryTools(player, platform, companion, initialView) {
  if (!isOperator2(player)) {
    player.sendMessage("\xA7cAccess denied: Player is not a server Operator.");
    return;
  }
  const comp = companion ?? adminMilestonesCompanion;
  if (initialView === "milestones") {
    await handleMilestonesFlow(player, platform, comp);
    return;
  }
  if (initialView === "fenced") {
    await handleFencedOpsFlow(player, platform);
    return;
  }
  if (initialView === "diagnostics") {
    await handleDiagnosticsChunksFlow(player, platform);
    return;
  }
  if (initialView === "audit") {
    await handleAuditHistoryFlow(player);
    return;
  }
  const menu = new ActionFormData6().title("\xA74Recovery & Admin Audit Tools").body("\xA7eOperator Gateway \u2014 Fenced operation recovery, diagnostics chunks & milestone attestations:").button("\xA7eMachine Diagnostics Chunks\n\xA78Copyable JSON slices (<=1800 chars)", "textures/items/book_enchanted").button("\xA7cFenced Operations Recovery\n\xA78Reconcile frozen transactions (Maint mode)", "textures/items/recovery_compass_item").button("\xA7dOperator Audit History\n\xA78Inspect 100 dynamic property records", "textures/items/paper").button("\xA7bMilestone Attestation Gateway\n\xA78Verify BA milestones (#2, #4, #6, #8)", "textures/items/totem").button("\xA77Close", "textures/ui/cancel");
  const res = await menu.show(player);
  if (!isOperator2(player)) return;
  if (res.canceled || res.selection === void 0) return;
  switch (res.selection) {
    case 0:
      await handleDiagnosticsChunksFlow(player, platform);
      break;
    case 1:
      await handleFencedOpsFlow(player, platform);
      break;
    case 2:
      await handleAuditHistoryFlow(player);
      break;
    case 3:
      await handleMilestonesFlow(player, platform, comp);
      break;
  }
}
async function handleDiagnosticsChunksFlow(player, platform, chunkIndex = 0) {
  if (!isOperator2(player)) return;
  const diag = platform.engine.getDiagnostics();
  const eng = platform.engine;
  const fencedOps = typeof eng.getFencedOpIds === "function" ? eng.getFencedOpIds() : [];
  const fencedAccts = typeof eng.getFencedAccounts === "function" ? eng.getFencedAccounts() : [];
  const audit = platform.engine.getAuditLog(15);
  const payload = JSON.stringify({
    timestamp: Date.now(),
    healthy: diag.healthy,
    invariantHolds: diag.invariantHolds,
    discrepancyCoins: diag.discrepancyCoins,
    totalCoins: diag.totalCoins,
    reserveDiamonds: diag.reserveDiamonds,
    fencedOperationCount: fencedOps.length,
    fencedOperationIds: fencedOps,
    fencedAccountCount: fencedAccts.length,
    fencedAccounts: fencedAccts,
    recentAuditSample: audit.map((op) => ({
      opId: op.opId,
      type: op.type,
      status: op.status,
      initiator: op.initiatorAccountId
    }))
  }, null, 2);
  const chunks = chunkText(payload, MAX_CHUNK_LENGTH);
  const safeIndex = Math.max(0, Math.min(chunkIndex, chunks.length - 1));
  const currentChunk = chunks[safeIndex] ?? "{}";
  const form = new ModalFormData3().title(`\xA7eDiagnostics JSON (${safeIndex + 1}/${chunks.length})`).textField(
    `\xA77Machine diagnostic chunk (${currentChunk.length} chars, max ${MAX_CHUNK_LENGTH}):`,
    currentChunk,
    { defaultValue: currentChunk }
  ).toggle("Next chunk (ON) or previous chunk (OFF)?", { defaultValue: safeIndex + 1 < chunks.length }).submitButton("Navigate / Done");
  const res = await form.show(player);
  if (!isOperator2(player)) return;
  if (res.canceled || !res.formValues) return;
  const goNext = Boolean(res.formValues[1]);
  const nextTarget = goNext ? safeIndex + 1 : safeIndex - 1;
  if (nextTarget >= 0 && nextTarget < chunks.length && nextTarget !== safeIndex) {
    await handleDiagnosticsChunksFlow(player, platform, nextTarget);
  }
}
async function handleFencedOpsFlow(player, platform) {
  if (!isOperator2(player)) {
    player.sendMessage("\xA7cAccess denied: Operator permissions required.");
    return;
  }
  if (!platform.bank.isMaintenance()) {
    player.sendMessage("\xA7cOperation blocked: Central Bank must be in active MAINTENANCE mode to reconcile fenced operations.");
    return;
  }
  if (!recoveryReady(platform)) {
    player.sendMessage("\xA7cRecovery requires maintenance, intact ledger invariants, and all 80 loaded escrow barrels.");
    return;
  }
  const eng = platform.engine;
  const fencedIds = typeof eng.getFencedOpIds === "function" ? eng.getFencedOpIds() : [];
  if (fencedIds.length === 0) {
    player.sendMessage("\xA7aNo operations are currently fenced in ledger.");
    return;
  }
  const selectForm = new ModalFormData3().title("\xA7cFenced Operation Reconciliation").dropdown("Select Fenced Operation:", fencedIds, { defaultValueIndex: 0 }).dropdown("Resolution Action:", ["DISMISS (mark failed; no refund)", "RESOLVE (Finalize manual state)"], { defaultValueIndex: 0 }).textField("Investigation Reason / Evidence:", "Investigated external transaction proof").submitButton("Review Safety Warning");
  const res = await selectForm.show(player);
  if (!isOperator2(player)) {
    player.sendMessage("\xA7cOperation aborted: Operator status lost during form interaction.");
    return;
  }
  if (res.canceled || !res.formValues) return;
  const chosenOpId = fencedIds[Number(res.formValues[0])];
  const decision = res.formValues[1] === 1 ? "RESOLVE" : "DISMISS";
  const reason = String(res.formValues[2] ?? "").trim();
  if (!chosenOpId) {
    player.sendMessage("\xA7cInvalid operation selection.");
    return;
  }
  if (reason.length < 8 || reason.length > 512) {
    player.sendMessage("\xA7cOperation rejected: Substantive investigation reason required (min 8 chars).");
    return;
  }
  const confirmForm = new MessageFormData3().title("\xA74\u26A0 RECONCILIATION SAFETY ATTESTATION").body(
    `\xA7cCRITICAL RECONCILIATION SAFETY ATTESTATION:

\xA7eOp ID: \xA7f${chosenOpId}
\xA7eAction: \xA7f${decision}
\xA7eDocumented Reason: \xA77${reason}

\xA74WARNING:
\xA7c- Operator attestation does NOT prove undelivered external items.
\xA7c- NEVER trigger automatic refund, retry, mint, or stock cloning.
\xA7c- Only manual trusted operator ledger marking permitted after verified offline audit.

\xA7fDo you certify offline investigation and commit ledger reconciliation?`
  ).button1("\xA7aCommit Manual Reconcile").button2("\xA7cAbort");
  const cRes = await confirmForm.show(player);
  if (!isOperator2(player)) {
    player.sendMessage("\xA7cOperation aborted: Operator status lost before commit.");
    return;
  }
  if (cRes.selection !== 0) {
    player.sendMessage("\xA7eReconciliation canceled by operator. No mutations executed.");
    return;
  }
  if (!recoveryReady(platform)) {
    player.sendMessage("\xA7cOperation aborted: Bank maintenance mode was turned off during dialog.");
    return;
  }
  const currentFenced = typeof eng.getFencedOpIds === "function" ? eng.getFencedOpIds() : [];
  if (!currentFenced.includes(chosenOpId)) {
    player.sendMessage("\xA7cOperation aborted: Operation is no longer fenced.");
    return;
  }
  const auditAttempt = appendAuditRecord({
    timestamp: Date.now(),
    operatorId: player.id,
    operatorName: player.name,
    action: decision === "RESOLVE" ? "RECONCILE_RESOLVE" : "RECONCILE_DISMISS",
    targetId: chosenOpId,
    reason,
    status: "ATTEMPTED"
  });
  if (!auditAttempt) {
    player.sendMessage("\xA7cCRITICAL AUDIT FAILURE: Dynamic property audit record failed. Aborting without ledger mutation.");
    return;
  }
  try {
    const outcome = eng.reconcileFencedOperation(player.name, chosenOpId, decision, reason);
    const isOk = outcome?.ok === true;
    const errMsg = outcome && outcome.error ? outcome.error.message : void 0;
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: decision === "RESOLVE" ? "RECONCILE_RESOLVE" : "RECONCILE_DISMISS",
      targetId: chosenOpId,
      reason,
      status: isOk ? "COMMITTED" : "FAILED",
      error: errMsg
    });
    if (isOk) {
      player.sendMessage(`\xA7a[Admin Recovery] Fenced operation ${chosenOpId} reconciled as ${decision}.`);
    } else {
      player.sendMessage(`\xA7c[Admin Recovery] Engine rejected reconciliation: ${errMsg || "Unknown error"}`);
    }
  } catch (err) {
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: decision === "RESOLVE" ? "RECONCILE_RESOLVE" : "RECONCILE_DISMISS",
      targetId: chosenOpId,
      reason,
      status: "FAILED",
      error: err.message
    });
    player.sendMessage(`\xA7c[Admin Recovery] Reconciliation failed with error: ${err.message}`);
  }
}
async function handleMilestonesFlow(player, platform, companion) {
  if (!isOperator2(player)) {
    player.sendMessage("\xA7cAccess denied: Operator permissions required.");
    return;
  }
  if (!companion) {
    player.sendMessage("\xA7cMilestone companion not configured. Set via setAdminMilestonesCompanion.");
    return;
  }
  const form = new ActionFormData6().title("\xA7bMilestone Attestation Gateway").body("\xA7eOperator Milestone Gateway (Grants send request to BA only):\n\xA77Attestation records manual proof; never fake automatic verification.").button("\xA7e#2 Loud and Clear\n\xA78Dispatch server_milestones:loud_and_clear", "textures/items/sign").button("\xA7a#4 Staking Your Claim\n\xA78Dispatch server_milestones:staking_your_claim", "textures/items/compass_item").button("\xA7c#6 Bounced Back\n\xA78Dispatch server_milestones:bounced_back", "textures/items/iron_sword").button("\xA76#8 Reconcile First Listing\n\xA78Audit & clear pending first listing", "textures/items/emerald").button("\xA77Back", "textures/ui/cancel");
  const res = await form.show(player);
  if (!isOperator2(player)) return;
  if (res.canceled || res.selection === void 0 || res.selection === 4) return;
  if (res.selection === 3) {
    const m8Form = new ModalFormData3().title("\xA76Reconcile Milestone #8").textField("Target Account ID:", "Account UUID").textField("Operator Audit Proof:", "Verified BA achievement completion reference").submitButton("Audit & Reconcile");
    const mRes = await m8Form.show(player);
    if (!isOperator2(player)) return;
    if (mRes.canceled || !mRes.formValues) return;
    const targetAcctId = String(mRes.formValues[0] ?? "").trim();
    const proof = String(mRes.formValues[1] ?? "").trim();
    if (!targetAcctId || proof.length < 8 || proof.length > 512) {
      player.sendMessage("\xA7cTarget account ID and non-empty audit proof are required.");
      return;
    }
    const account = platform.engine.getAccount(targetAcctId);
    if (!account) {
      player.sendMessage(`\xA7cAccount ${targetAcctId} not found in ledger.`);
      return;
    }
    if (!account.firstListingMilestonePending || !account.hasListedBefore) {
      player.sendMessage("\xA7cCannot reconcile milestone #8: Account must have hasListedBefore=true and firstListingMilestonePending=true.");
      return;
    }
    const targetPlayer = world9.getAllPlayers?.().find((p) => p.isValid && platform.account(p) === targetAcctId);
    if (!targetPlayer) {
      player.sendMessage("\xA7cTarget player must be online to receive Bedrock Achievement milestone dispatch.");
      return;
    }
    const preAudit = appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: "MILESTONE_RECONCILE_8",
      targetId: targetAcctId,
      reason: proof,
      status: "ATTEMPTED"
    });
    if (!preAudit) {
      player.sendMessage("\xA7cAudit storage unavailable. Aborting milestone #8 reconciliation.");
      return;
    }
    const ack = companion.reconcilePendingMilestone8(targetPlayer, proof, player);
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: "MILESTONE_RECONCILE_8",
      targetId: targetAcctId,
      reason: proof,
      status: ack ? "COMMITTED" : "FAILED"
    });
    if (ack) {
      player.sendMessage("\xA7a[Milestone #8] Existing BA completion reconciled; local pending flag cleared.");
    } else {
      player.sendMessage("\xA7c[Milestone #8] Reconcile request refused or rejected by companion.");
    }
  } else {
    const milestones = [
      { id: "server_milestones:loud_and_clear", label: "#2 Loud and Clear" },
      { id: "server_milestones:staking_your_claim", label: "#4 Staking Your Claim" },
      { id: "server_milestones:bounced_back", label: "#6 Bounced Back" }
    ];
    const targetMilestone = milestones[res.selection];
    if (!targetMilestone) return;
    const mForm = new ModalFormData3().title(`\xA7bAttest ${targetMilestone.label}`).textField("Target Player Name:", "Player name").textField("Manual Operator Proof Attestation:", "Documented external event evidence").submitButton("Send Request to BA");
    const mRes = await mForm.show(player);
    if (!isOperator2(player)) return;
    if (mRes.canceled || !mRes.formValues) return;
    const targetName = String(mRes.formValues[0] ?? "").trim();
    const proof = String(mRes.formValues[1] ?? "").trim();
    if (!targetName || proof.length < 8 || proof.length > 512) {
      player.sendMessage("\xA7cTarget player and non-empty proof attestation required.");
      return;
    }
    const targetPlayer = world9.getAllPlayers?.().find((p) => p.name === targetName || p.id === targetName);
    if (!targetPlayer) {
      player.sendMessage(`\xA7cPlayer ${targetName} not found online.`);
      return;
    }
    const preAudit = appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: "MILESTONE_AWARD",
      targetId: `${targetPlayer.id}:${targetMilestone.id}`,
      reason: proof,
      status: "ATTEMPTED"
    });
    if (!preAudit) {
      player.sendMessage("\xA7cAudit storage unavailable. Aborting milestone dispatch.");
      return;
    }
    const sent = companion.awardVerifiedMilestone(targetPlayer, targetMilestone.id, proof, player);
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId: player.id,
      operatorName: player.name,
      action: "MILESTONE_AWARD",
      targetId: `${targetPlayer.id}:${targetMilestone.id}`,
      reason: proof,
      status: sent ? "COMMITTED" : "FAILED"
    });
    if (sent) {
      player.sendMessage(`\xA7a[Milestones] Request sent to BA for ${targetMilestone.label}.`);
    } else {
      player.sendMessage("\xA7c[Milestones] Request refused by companion.");
    }
  }
}
async function handleAuditHistoryFlow(player) {
  if (!isOperator2(player)) return;
  const records = readAuditRecords();
  if (records.length === 0) {
    player.sendMessage("\xA77No operator audit records stored in world dynamic property.");
    return;
  }
  let text = `\xA76Last ${records.length} Operator Audit Events (Max 100):

`;
  for (let i = records.length - 1; i >= Math.max(0, records.length - 12); i--) {
    const r = records[i];
    text += `\xA77[${new Date(r.timestamp).toLocaleTimeString()}] \xA7e${r.action} \xA7f(${r.status})
 \xA77Op: \xA78${r.operatorName} \xA77| Target: \xA78${r.targetId}
 \xA77Reason: \xA77${r.reason}
` + (r.error ? ` \xA7cError: ${r.error}
` : "");
  }
  const form = new MessageFormData3().title("\xA7dOperator Audit History").body(text).button1("Back").button2("Close");
  await form.show(player);
}

// server-addons/economy/src/gameplay/blocked_recovery_review.ts
function isRecoveryReady(platform) {
  try {
    const bank = platform?.bank;
    const engine = platform?.engine;
    if (!bank || !engine) return false;
    if (typeof bank.isMaintenance !== "function" || !bank.isMaintenance()) return false;
    const diag = engine.getDiagnostics?.();
    if (!diag?.invariantHolds || engine.isFrozen?.() || engine.getLedger?.()?.corrupted) return false;
    if (typeof engine.getFencedOpIds === "function") {
      const fenced = engine.getFencedOpIds();
      if (Array.isArray(fenced) && fenced.length > 0) return false;
    }
    if (typeof bank.getEscrowContainer !== "function") return false;
    for (let index = 0; index < 80; index++) {
      const container = bank.getEscrowContainer(index);
      if (!container || container.size !== 27) return false;
    }
    return true;
  } catch {
    return false;
  }
}
async function reviewBlockedRecovery(player, platform, recoveryId) {
  if (!isOperator2(player)) return;
  if (!isRecoveryReady(platform)) {
    player.sendMessage("\xA7cRecovery not ready: bank maintenance, vault availability, or engine health check failed.");
    return;
  }
  const ledger = platform?.engine?.getLedger?.();
  const initialRecord = ledger?.recoveries?.get?.(recoveryId);
  if (!initialRecord || initialRecord.status !== "BLOCKED") {
    player.sendMessage(`\xA7cCannot review incident ${recoveryId}: record not found or not in reviewable blocked state.`);
    return;
  }
  const snapshot = {
    serialized: JSON.stringify(initialRecord),
    status: initialRecord.status,
    opId: initialRecord.opId,
    count: initialRecord.count,
    escrowSlotKey: initialRecord.escrowSlotKey,
    reason: initialRecord.reason,
    ownerAccountId: initialRecord.ownerAccountId
  };
  const notice = `\xA7cMANUAL EXTERNAL PROOF ONLY \u2014 NOT A MATHEMATICAL OR CRYPTOGRAPHIC GUARANTEE
\xA7eAPPROVE requires physical proof. REJECT writes off entitlement with a documented reason. System will NOT mint, reissue, or refund items.

\xA77Incident: \xA7f${recoveryId} \xA77| Owner: \xA7f${snapshot.ownerAccountId ?? "unknown"}
\xA77Item: \xA7f${initialRecord.itemPreview?.typeId ?? "item"} x${snapshot.count} \xA77| Key: \xA78${snapshot.escrowSlotKey ?? "none"}
\xA77Original Reason: \xA77${snapshot.reason ?? "none"}

\xA7fSelect explicit review action:`;
  const form = new ModalFormData4().title("\xA7dBlocked Recovery Review").dropdown(notice, ["-- Select Action --", "APPROVE", "REJECT"], { defaultValueIndex: 0 }).textField(
    "\xA7eExternal Investigation Reason (16-512 chars):\n\xA77Document off-chain / ticket / physical check details",
    "Enter reason (min 16 chars)...",
    { defaultValue: "" }
  ).toggle("\xA7c[Required for APPROVE] Physical untouched escrow verified in loaded vault", { defaultValue: false }).toggle("\xA7c[Required for APPROVE] Confirmed no source or recipient duplication", { defaultValue: false }).toggle("\xA7c[Required for REJECT] Acknowledge irreversible entitlement loss (items stay reserved)", { defaultValue: false });
  if (!isOperator2(player)) return;
  const res = await form.show(player);
  if (!isOperator2(player)) return;
  if (res.canceled || !res.formValues) return;
  const [actionIdx, rawReason, untouchedVerified, noDupVerified, irreversibleLossConfirmed] = res.formValues;
  let action;
  if (actionIdx === 1) {
    action = "APPROVE";
  } else if (actionIdx === 2) {
    action = "REJECT";
  } else {
    player.sendMessage("\xA7cReview refused: must explicitly select APPROVE or REJECT.");
    return;
  }
  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (reason.length < 16 || reason.length > 512) {
    player.sendMessage("\xA7cReview refused: external investigation reason must be between 16 and 512 characters.");
    return;
  }
  if (action === "APPROVE" && untouchedVerified !== true) {
    player.sendMessage("\xA7cReview refused: physical untouched escrow verification required.");
    return;
  }
  if (action === "APPROVE" && noDupVerified !== true) {
    player.sendMessage("\xA7cReview refused: no duplicate delivery confirmation required.");
    return;
  }
  if (action === "REJECT" && irreversibleLossConfirmed !== true) {
    player.sendMessage("\xA7cReview refused: REJECT write-off requires explicit acknowledgment of irreversible entitlement loss.");
    return;
  }
  if (!isRecoveryReady(platform)) {
    player.sendMessage("\xA7cRecovery aborted: bank or engine state became unhealthy during review.");
    return;
  }
  const currentRecord = platform?.engine?.getLedger?.()?.recoveries?.get?.(recoveryId);
  if (!currentRecord || JSON.stringify(currentRecord) !== snapshot.serialized || currentRecord.status !== snapshot.status || currentRecord.opId !== snapshot.opId || currentRecord.count !== snapshot.count || currentRecord.escrowSlotKey !== snapshot.escrowSlotKey || currentRecord.reason !== snapshot.reason || currentRecord.ownerAccountId !== snapshot.ownerAccountId) {
    player.sendMessage("\xA7cRecovery aborted: incident record was modified or removed during review.");
    return;
  }
  if (action === "APPROVE" && (!currentRecord.escrowSlotKey || currentRecord.escrowSlotKey.trim() === "")) {
    player.sendMessage("\xA7cCannot approve incident: missing or empty escrow slot key.");
    return;
  }
  const auditAction = action === "APPROVE" ? "RECOVERY_APPROVE" : "RECOVERY_REJECT";
  const operatorId = player.id ?? player.name;
  const attemptOk = appendAuditRecord({
    timestamp: Date.now(),
    operatorId,
    operatorName: player.name,
    action: auditAction,
    targetId: recoveryId,
    reason,
    status: "ATTEMPTED"
  });
  if (!attemptOk) {
    player.sendMessage("\xA7cAudit write failure: action refused before execution.");
    return;
  }
  const result = platform.engine.reviewRecoveryIncident(operatorId, recoveryId, action);
  if (result && result.ok === true) {
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId,
      operatorName: player.name,
      action: auditAction,
      targetId: recoveryId,
      reason,
      status: "COMMITTED"
    });
    player.sendMessage(`\xA7a[Admin] Incident ${recoveryId} ${action === "APPROVE" ? "approved" : "rejected and written off"}.`);
  } else {
    const errorMsg = result?.error?.message ?? (typeof result?.error === "string" ? result.error : "Engine rejected recovery review");
    appendAuditRecord({
      timestamp: Date.now(),
      operatorId,
      operatorName: player.name,
      action: auditAction,
      targetId: recoveryId,
      reason,
      status: "FAILED",
      error: String(errorMsg).slice(0, 256)
    });
    player.sendMessage(`\xA7cReview error: ${errorMsg}`);
  }
}

// server-addons/economy/src/gameplay/admin_ui.ts
function adminErrorMessage(error) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 400);
}
function delayTicks(ticks) {
  return new Promise((resolve) => {
    system8.runTimeout(() => resolve(), ticks);
  });
}
async function showAdminFormWithRetry(player, form, maxAttempts = 10, intervalTicks = 10) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (!player.isValid) return null;
    if (player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) {
      player.sendMessage("\xA7cAccess denied: Player is not a server Operator.");
      return null;
    }
    const res = await form.show(player);
    if (!player.isValid) return null;
    if (player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) {
      player.sendMessage("\xA7cAccess denied: Player is not a server Operator.");
      return null;
    }
    if (!res.canceled) return res;
    const isBusy = res.cancelationReason === FormCancelationReason.UserBusy || res.cancelationReason === "UserBusy";
    console.warn(`[AdminUI] Form canceled (attempt ${attempt}/${maxAttempts}, reason=${res.cancelationReason})`);
    if (!isBusy) return null;
    if (attempt < maxAttempts) await delayTicks(intervalTicks);
  }
  if (player.isValid) {
    player.sendMessage("\xA7c[Admin] UI busy (chat/screen active). Please try !admin again.");
  }
  return null;
}
async function openAdminMenu(player, platform) {
  if (!player.isValid) return;
  if (player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) {
    player.sendMessage("\xA7cAccess denied: Player is not a server Operator.");
    return;
  }
  const sessionPlayerId = player.id;
  if (!SessionManager.acquire(player, "admin")) {
    player.sendMessage("\xA7e[Admin] You already have an open menu.");
    return;
  }
  let actionStarted = false;
  try {
    const form = new ActionFormData7().title("\xA74Central Bank Administration").body("\xA7eOperator Controls \u2014 Manage bank commissioning, parameters, and audits:").button("\xA7eDiagnostics & Status\n\xA78View health metrics & ledger stats", "textures/items/book_enchanted").button("\xA7bBank Setup & Commission\n\xA78Placement preview, register & commission", "textures/items/compass_item").button("\xA76Maintenance Mode\n\xA78Enable or disable transactions", "textures/items/redstone").button("\xA7aAdjust Coins (Give / Take)\n\xA78Multiples of 10 with reserve sync", "textures/items/gold_ingot").button("\xA7cForeclose Market Stall\n\xA78Preview stock and seize stall", "textures/items/iron_bars").button("\xA7dAudit Log & Quarantines\n\xA78Review operations & incident proofs", "textures/items/paper").button("\xA75Recovery & Diagnostics\n\xA78Fenced ops & machine diagnostics", "textures/items/recovery_compass_item").button("\xA7bMilestone Attestation Gateway\n\xA78Operator proof audit & BA sync", "textures/items/totem").button("\xA77Close", "textures/ui/cancel");
    const res = await showAdminFormWithRetry(player, form);
    if (!res || res.selection === void 0) return;
    actionStarted = true;
    switch (res.selection) {
      case 0:
        await handleDiagnosticsFlow(player, platform);
        break;
      case 1:
        await handleSetupFlow(player, platform);
        break;
      case 2:
        await handleMaintenanceFlow(player, platform);
        break;
      case 3:
        await handleGiveTakeFlow(player, platform);
        break;
      case 4:
        await handleForeclosureFlow(player, platform);
        break;
      case 5:
        await handleAuditQuarantineFlow(player, platform);
        break;
      case 6:
        await openRecoveryTools(player, platform, void 0, "fenced");
        break;
      case 7:
        await openRecoveryTools(player, platform, void 0, "milestones");
        break;
    }
  } catch (error) {
    const reason = adminErrorMessage(error);
    console.error(`[ECONOMY_ADMIN] ${actionStarted ? "Action" : "Menu"} failed: ${reason}`);
    if (player.isValid) player.sendMessage(`\xA7c[Admin] ${actionStarted ? "Action failed" : "Could not open the menu"}: ${reason}`);
  } finally {
    SessionManager.release(sessionPlayerId);
  }
}
async function handleDiagnosticsFlow(player, platform) {
  if (!player.isValid) return;
  const diag = platform.engine.getDiagnostics();
  const state = platform.bank.getState();
  const isMaint = platform.bank.isMaintenance();
  const comm = platform.engine.getBankCommission();
  const body = `\xA76=== Central Bank Diagnostics ===
\xA77System Health: \xA7f${diag.healthy ? "\xA7aHEALTHY" : "\xA7cUNHEALTHY"}
\xA77Maintenance Mode: \xA7f${isMaint ? "\xA7cENABLED" : "\xA7aDISABLED"}
\xA77Bank Commissioned: \xA7f${comm?.commissioned ? "\xA7aYES" : "\xA7cNO"}
\xA77Placement: \xA7f${state ? `(${state.cx}, ${state.origin.y}, ${state.cz}) in ${state.dimension}` : "Unset"}

\xA7eEconomy Ledger Invariants:
\xA77Total Accounts: \xA7f${diag.totalAccounts}
\xA77Circulating Coins: \xA76${diag.totalCoins.toLocaleString()}
\xA77Virtual Reserve: \xA7b${diag.reserveDiamonds.toLocaleString()} diamonds
\xA77Invariant Holds (Coins = 10x Diamonds): \xA7f${diag.invariantHolds ? "\xA7aYES" : "\xA7cNO (DISCREPANCY!)"}
` + (diag.discrepancyCoins !== 0 ? `\xA7cDiscrepancy: ${diag.discrepancyCoins} coins
` : "") + `
\xA7eMarket State:
\xA77Active Stalls: \xA7f${diag.activeStalls}
\xA77Active Lots: \xA7f${diag.activeLots}
\xA77Quarantine Count: \xA7f${diag.quarantineCount} (\xA7e${diag.pendingQuarantineCount} pending\xA7f)
\xA77Ledger Generation: \xA78${diag.currentGeneration}`;
  const form = new MessageFormData4().title("\xA7eBank Diagnostics").body(body).button1("Back to Admin").button2("Close");
  const res = await form.show(player);
  if (res.selection === 0) await openAdminMenu(player, platform);
}
async function handleSetupFlow(player, platform) {
  if (!player.isValid) return;
  const form = new ActionFormData7().title("\xA7bBank Setup & Commissioning").body("\xA7fSelect bank setup stage:").button("\xA7e1. Placement Preview\n\xA78Survey terrain & verify bounds", "textures/items/compass_item").button("\xA7b2. Register Manual Placement\n\xA78Record centroid coordinates", "textures/items/sign").button("\xA7a3. Commission Bank\n\xA78Confirm external claim & activate", "textures/items/emerald").button("\xA77Back to Admin", "textures/ui/cancel");
  const res = await form.show(player);
  if (res.canceled || res.selection === void 0) return;
  if (res.selection === 0) {
    const modal = new ModalFormData5().title("\xA7eBank Placement Preview").textField("Centroid X Coordinate:", "0", { defaultValue: "0" }).textField("Centroid Z Coordinate:", "0", { defaultValue: "0" }).submitButton("Calculate Bounds");
    const mRes = await modal.show(player);
    if (mRes.canceled || !mRes.formValues) return;
    const vX = validateIntegerText(String(mRes.formValues[0]), -3e7, 3e7, "Centroid X");
    if (!vX.valid) {
      player.sendMessage(`\xA7c${vX.error}`);
      return;
    }
    const vZ = validateIntegerText(String(mRes.formValues[1]), -3e7, 3e7, "Centroid Z");
    if (!vZ.valid) {
      player.sendMessage(`\xA7c${vZ.error}`);
      return;
    }
    let preview;
    try {
      preview = platform.bank.previewPlacement(player, vX.value, vZ.value);
    } catch (error) {
      const reason = adminErrorMessage(error);
      console.warn(`[ECONOMY_ADMIN] Placement blocked: ${reason}`);
      player.sendMessage(`\xA7c[Bank Setup] Placement blocked: ${reason}`);
      player.sendMessage("\xA7ePrepare the footprint and verify aboveground clearance, or choose another location, then run Placement Preview again. No blocks were changed.");
      return;
    }
    const confirm = new MessageFormData4().title("\xA7eConfirm Bank Placement").body(
      `\xA77Summary:
${preview.summary}

\xA77Calculated Ground Y: \xA7f${preview.groundY}
\xA77Token: \xA78${preview.token}

\xA7cNotice: Placing the bank imports the 33x32x37 structure template.
\xA7fProceed with placement?`
    ).button1("\xA7aConfirm Placement").button2("\xA7cCancel");
    const cRes = await confirm.show(player);
    if (cRes.selection !== 0) return;
    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) return;
    try {
      platform.bank.place(player, preview);
      player.sendMessage("\xA7a[Central Bank] Placement committed successfully.");
    } catch (e) {
      const reason = adminErrorMessage(e);
      console.warn(`[ECONOMY_ADMIN] Placement failed: ${reason}`);
      player.sendMessage(`\xA7cPlacement error: ${reason}`);
    }
  } else if (res.selection === 1) {
    const modal = new ModalFormData5().title("\xA7bRegister Bank Placement").textField("Centroid X:", "0", { defaultValue: "0" }).textField("Ground Y:", "64", { defaultValue: "64" }).textField("Centroid Z:", "0", { defaultValue: "0" }).submitButton("Register Bank Coordinates");
    const mRes = await modal.show(player);
    if (mRes.canceled || !mRes.formValues) return;
    const vX = validateIntegerText(String(mRes.formValues[0]), -3e7, 3e7, "Centroid X");
    const vY = validateIntegerText(String(mRes.formValues[1]), -64, 320, "Ground Y");
    const vZ = validateIntegerText(String(mRes.formValues[2]), -3e7, 3e7, "Centroid Z");
    if (!vX.valid || !vY.valid || !vZ.valid) {
      player.sendMessage("\xA7cInvalid coordinate inputs.");
      return;
    }
    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) return;
    try {
      platform.bank.register(player, vX.value, vY.value, vZ.value);
      player.sendMessage("\xA7a[Central Bank] Registration verified and recorded.");
    } catch (e) {
      player.sendMessage(`\xA7cRegistration failed: ${e.message}`);
    }
  } else if (res.selection === 2) {
    const confirm = new MessageFormData4().title("\xA7aCommission Central Bank").body(
      `\xA7eCommissioning Checklist:

\xA771. Administrative claim established via Land Claim addon
\xA772. Verified interior layout and stall coordinates
\xA773. Protected escrow containers loaded and verified

\xA7fDo you certify the external administrative claim is configured and acknowledge commissioning?`
    ).button1("\xA7aCertify & Commission").button2("\xA7cCancel");
    const cRes = await confirm.show(player);
    if (cRes.selection !== 0) return;
    if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) return;
    try {
      const result = platform.bank.commission(player, true);
      if (result === "preparing") {
        player.sendMessage("\xA7eBuilding and checking the 60 upstairs chest pairs. The bank stays closed until verification finishes.");
        return;
      }
      platform.bank.refreshDisplays();
      player.sendMessage("\xA7a[Central Bank] Central Bank has been officially COMMISSIONED! Trading is now active.");
    } catch (e) {
      player.sendMessage(`\xA7cCommission failed: ${e.message}`);
    }
  }
}
async function handleMaintenanceFlow(player, platform) {
  if (!player.isValid) return;
  const current = platform.bank.isMaintenance();
  const modal = new ModalFormData5().title("\xA76Central Bank Maintenance").toggle("Enable Maintenance Mode (Pauses financial & market transactions)", {
    defaultValue: current
  }).submitButton("Update Maintenance Status");
  const res = await modal.show(player);
  if (res.canceled || !res.formValues) return;
  const newStatus = Boolean(res.formValues[0]);
  if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) return;
  platform.bank.setMaintenance(player, newStatus);
  platform.bank.refreshDisplays();
  player.sendMessage(
    `\xA76[Central Bank]\xA7r Maintenance mode set to \xA7f${newStatus ? "\xA7cENABLED" : "\xA7aDISABLED"}\xA7r.`
  );
}
async function handleGiveTakeFlow(player, platform) {
  if (!player.isValid) return;
  const modal = new ModalFormData5().title("\xA7aAdjust Coin Balance").dropdown("Action:", ["Give Coins (Issuance)", "Take Coins (Redemption)"], {
    defaultValueIndex: 0
  }).textField("Target Account ID:", "e.g. account_uuid").textField("Coin Amount (Must be multiple of 10):", "10", { defaultValue: "10" }).textField("Reason / Reference:", "Administrative adjustment", {
    defaultValue: "Operator audit adjustment"
  }).submitButton("Review Adjustment");
  const res = await modal.show(player);
  if (res.canceled || !res.formValues) return;
  const action = res.formValues[0] === 0 ? "GIVE" : "TAKE";
  const targetAccountId = String(res.formValues[1] ?? "").trim();
  const rawAmount = String(res.formValues[2] ?? "");
  const reason = String(res.formValues[3] ?? "Admin adjustment").trim();
  if (!targetAccountId) {
    player.sendMessage("\xA7cTarget account ID is required.");
    return;
  }
  const validatedAmount = validateIntegerText(rawAmount, 10, 1e8, "Amount");
  if (!validatedAmount.valid) {
    player.sendMessage(`\xA7c${validatedAmount.error}`);
    return;
  }
  if (validatedAmount.value % 10 !== 0) {
    player.sendMessage("\xA7cCoin adjustments must be exact multiples of 10 (corresponding to whole diamond reserve units).");
    return;
  }
  const amount = validatedAmount.value;
  const reserveChange = amount / 10;
  const confirm = new MessageFormData4().title(`\xA7aConfirm ${action} Operation`).body(
    `\xA7eOperation Details:

\xA77Action: \xA7f${action}
\xA77Target Account: \xA78${targetAccountId}
\xA77Coin Amount: \xA76${amount} coins
` + (action === "TAKE" ? `\xA77Deductions use available coins first, then pending earnings.
` : "") + `\xA77Reserve Diamond Adjustment: \xA7b${action === "GIVE" ? "+" : "-"}${reserveChange} diamonds
\xA77Reason: \xA77${reason}

\xA7fCommit this administrative balance adjustment?`
  ).button1("\xA7aCommit Adjustment").button2("\xA7cCancel");
  const cRes = await confirm.show(player);
  if (cRes.selection !== 0) return;
  if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) return;
  const result = action === "GIVE" ? platform.engine.adminGiveCoins(player.name, targetAccountId, amount, reason) : platform.engine.adminTakeCoins(player.name, targetAccountId, amount, reason);
  if (!result.ok) {
    player.sendMessage(`\xA7cAdjustment failed: ${result.error.message}`);
    return;
  }
  platform.bank.refreshDisplays();
  player.sendMessage(
    `\xA7a[Admin] ${action} operation committed successfully.
\xA77Target Balance: \xA76${result.value.newBalanceCoins} coins \xA77| Reserve: \xA7b${result.value.newReserveDiamonds} diamonds.`
  );
}
async function handleForeclosureFlow(player, platform) {
  if (!player.isValid) return;
  const modal = new ModalFormData5().title("\xA7cForeclose Market Stall").textField("Stall ID to foreclose:", "e.g. stall_01").textField("Reason for foreclosure:", "Abandoned stall", { defaultValue: "Stall abandoned" }).submitButton("Preview Foreclosure");
  const res = await modal.show(player);
  if (res.canceled || !res.formValues) return;
  const stallId = String(res.formValues[0] ?? "").trim();
  const reason = String(res.formValues[1] ?? "Operator foreclosure").trim();
  if (!stallId) {
    player.sendMessage("\xA7cStall ID is required.");
    return;
  }
  const ledger = platform.engine.getLedger();
  const stall = ledger.stalls.get(stallId);
  if (!stall) {
    player.sendMessage(`\xA7cStall ${stallId} not found in ledger.`);
    return;
  }
  const ownerAccount = platform.engine.getAccount(stall.ownerAccountId);
  const activeLots = stall.lotIds.length;
  const confirm = new MessageFormData4().title("\xA7cConfirm Stall Foreclosure").body(
    `\xA7c\u26A0 Foreclosure Preview:

\xA77Stall ID: \xA7f${stall.stallId}
\xA77Shop Name: \xA7f${stall.displayName}
\xA77Owner: \xA7f${ownerAccount?.displayName || stall.ownerAccountId}
\xA77Active Listings: \xA7e${activeLots}
\xA77Reason: \xA77${reason}

\xA7fNotice: Foreclosure immediately closes all stall lots and transfers all unsold escrow goods to admin recovery barrels.

\xA7fExecute foreclosure?`
  ).button1("\xA7cExecute Foreclosure").button2("\xA77Cancel");
  const cRes = await confirm.show(player);
  if (cRes.selection !== 0) return;
  if (!player.isValid || player.playerPermissionLevel !== PlayerPermissionLevel4.Operator) return;
  const foreRes = platform.engine.forecloseStall(player.name, stallId, reason);
  if (!foreRes.ok) {
    player.sendMessage(`\xA7cForeclosure failed: ${foreRes.error.message}`);
    return;
  }
  platform.bank.refreshDisplays();
  player.sendMessage(
    `\xA7a[Admin] Stall ${stallId} foreclosed.
\xA77Lots removed: \xA7f${foreRes.value.lotsForeclosed} \xA77| Quarantined goods: \xA7f${foreRes.value.quarantinedItemCount}.`
  );
}
async function handleAuditQuarantineFlow(player, platform) {
  if (!player.isValid) return;
  const form = new ActionFormData7().title("\xA7dAudit Log & Quarantines").body("\xA7fSelect audit function:").button("\xA7eRecent Operations Log\n\xA78Inspect last 20 ledger operations", "textures/items/book_written").button("\xA7dQuarantined Incidents\n\xA78Review and resolve quarantined goods", "textures/items/chest").button("\xA77Back to Admin", "textures/ui/cancel");
  const res = await form.show(player);
  if (res.canceled || res.selection === void 0) return;
  if (res.selection === 0) {
    const ops = platform.engine.getAuditLog(20);
    let logText = `\xA76Last ${ops.length} Operations:

`;
    for (const op of ops) {
      logText += `\xA77[${new Date(op.timestamp).toLocaleTimeString()}] \xA7e${op.type} \xA7f(${op.status})
 \xA77Actor: \xA78${op.initiatorAccountId} \xA77| Op: \xA78${op.opId}
` + (op.failureReason ? ` \xA7cError: ${op.failureReason}
` : "");
    }
    const logForm = new MessageFormData4().title("\xA7eAudit Operations Log").body(logText).button1("Back").button2("Close");
    const lRes = await logForm.show(player);
    if (lRes.selection === 0) await handleAuditQuarantineFlow(player, platform);
  } else if (res.selection === 1) {
    const ledger = platform.engine.getLedger();
    const pendingIncidents = [];
    for (const q of ledger.recoveries.values()) {
      if (q.status === "BLOCKED") {
        pendingIncidents.push(q);
      }
    }
    if (pendingIncidents.length === 0) {
      const emptyForm = new MessageFormData4().title("\xA7dQuarantine Review").body("\xA7aNo blocked incidents need manual review. Check diagnostics for other pending recovery entries.").button1("Back").button2("Close");
      const eRes = await emptyForm.show(player);
      if (eRes.selection === 0) await handleAuditQuarantineFlow(player, platform);
      return;
    }
    const qForm = new ActionFormData7().title("\xA7dPending Quarantined Incidents").body(`\xA7eFound ${pendingIncidents.length} pending incident(s):
Select an incident to review proof:`);
    for (const q of pendingIncidents) {
      qForm.button(
        `\xA7f${q.itemPreview.typeId} x${q.count}
\xA77Owner: ${q.ownerAccountId}`,
        "textures/items/chest"
      );
    }
    const qRes = await qForm.show(player);
    if (qRes.canceled || qRes.selection === void 0) return;
    const chosen = pendingIncidents[qRes.selection];
    if (!chosen) return;
    await reviewBlockedRecovery(player, platform, chosen.recoveryId);
  }
}

// server-addons/economy/src/gameplay/chat_and_commands.ts
var richCooldowns = /* @__PURE__ */ new Map();
var RICH_COOLDOWN_MS = 1e4;
var registeredPlatform;
function setGameplayPlatform(platform) {
  registeredPlatform = platform;
}
function registerCustomCommands(registry) {
  registry.registerCommand(
    {
      name: "economy:bank",
      description: "Inspect Central Bank status or view teller information.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false
    },
    (origin) => {
      const platform = registeredPlatform;
      if (!platform) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Central Bank engine initializing..."
        };
      }
      const status = platform.status();
      const state = platform.bank.getState();
      const isMaint = platform.bank.isMaintenance();
      const msg = `\xA76[Central Bank]\xA7r Status: \xA7f${status}\xA7r | Maintenance: \xA7f${isMaint ? "\xA7cENABLED" : "\xA7aDISABLED"}\xA7r
` + (state ? `\xA77Location: \xA7f(${state.cx}, ${state.origin.y}, ${state.cz}) \xA77in \xA7f${state.dimension}\xA7r` : `\xA7eBank structure uncommissioned.`);
      if (origin.sourceType === CustomCommandSource.Entity && origin.sourceEntity) {
        const player = origin.sourceEntity;
        if (player.isValid && player.typeId === "minecraft:player") {
          player.sendMessage(msg);
          return { status: CustomCommandStatus.Success };
        }
      }
      return { status: CustomCommandStatus.Success, message: msg };
    }
  );
  registry.registerCommand(
    {
      name: "economy:balance",
      description: "View your personal coin balance, diamond equivalent, and recovery status.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false
    },
    (origin) => {
      const platform = registeredPlatform;
      if (!platform) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Central Bank engine initializing..."
        };
      }
      if (origin.sourceType !== CustomCommandSource.Entity || !origin.sourceEntity) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Command /economy:balance must be executed by a player."
        };
      }
      const player = origin.sourceEntity;
      if (!player.isValid || player.typeId !== "minecraft:player") {
        return { status: CustomCommandStatus.Failure, message: "Invalid player entity." };
      }
      const accountId = platform.account(player);
      const balRes = platform.engine.getBalance(accountId);
      if (!balRes.ok) return { status: CustomCommandStatus.Failure, message: `Account unavailable: ${balRes.error.message}` };
      const coins = balRes.value.coins;
      const diamonds = coins / 10;
      const recoveries = platform.engine.getRecoveryEntries(accountId).filter((r) => r.status === "PENDING").length;
      let msg = `\xA76[Central Bank]\xA7r Available: \xA76${coins.toLocaleString()} coins \xA77(\xA7b${diamonds.toLocaleString()} diamonds\xA77)
\xA77Pending: \xA76${balRes.value.pendingCoins.toLocaleString()} coins \xA77\u2014 collect at the bank
\xA77Total wealth: \xA76${balRes.value.totalWealth.toLocaleString()} coins`;
      if (recoveries > 0) {
        msg += `
\xA7d\u26A0 You have ${recoveries} quarantined item(s) awaiting claim at the Bank Teller!`;
      }
      player.sendMessage(msg);
      return { status: CustomCommandStatus.Success };
    }
  );
  registry.registerCommand(
    {
      name: "economy:leaderboard",
      description: "View top server accounts and circulating currency supply.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false
    },
    (origin) => {
      const platform = registeredPlatform;
      if (!platform) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Central Bank engine initializing..."
        };
      }
      const player = origin.sourceType === CustomCommandSource.Entity && origin.sourceEntity ? origin.sourceEntity : void 0;
      executeLeaderboardCommand(player, platform);
      return { status: CustomCommandStatus.Success };
    }
  );
  registry.registerCommand(
    {
      name: "economy:shop",
      description: "Market stall help and administrative foreclosure controls.",
      permissionLevel: CommandPermissionLevel.Any,
      cheatsRequired: false
    },
    (origin) => {
      const msg = `\xA76[Market Stalls]\xA7r Visit the Central Bank to claim a market stall and list goods.
\xA77Commands: \xA7f/economy:balance\xA77, \xA7f/economy:leaderboard\xA77, \xA7f/economy:bank\xA77.
\xA77Operators can foreclose abandoned stalls via \xA7f/economy:admin foreclose <stall_id> <reason>\xA77.`;
      if (origin.sourceType === CustomCommandSource.Entity && origin.sourceEntity) {
        const player = origin.sourceEntity;
        if (player.isValid && player.typeId === "minecraft:player") {
          player.sendMessage(msg);
          return { status: CustomCommandStatus.Success };
        }
      }
      return { status: CustomCommandStatus.Success, message: msg };
    }
  );
  registry.registerCommand(
    {
      name: "economy:admin",
      description: "Central Bank administrative tools (Operators only).",
      permissionLevel: CommandPermissionLevel.GameDirectors,
      cheatsRequired: false,
      optionalParameters: [
        { name: "action", type: CustomCommandParamType.String },
        { name: "arg1", type: CustomCommandParamType.String },
        { name: "arg2", type: CustomCommandParamType.String },
        { name: "arg3", type: CustomCommandParamType.String }
      ]
    },
    (origin, action, arg1, arg2, arg3) => {
      const platform = registeredPlatform;
      if (!platform) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Central Bank engine initializing..."
        };
      }
      const isConsole = origin.sourceType === CustomCommandSource.Server;
      let player;
      if (!isConsole) {
        if (origin.sourceType !== CustomCommandSource.Entity || !origin.sourceEntity) {
          return {
            status: CustomCommandStatus.Failure,
            message: "Administrative commands require Operator permissions."
          };
        }
        player = origin.sourceEntity;
        if (!player.isValid || player.typeId !== "minecraft:player") {
          return {
            status: CustomCommandStatus.Failure,
            message: "Administrative commands require a valid player or server console."
          };
        }
        if (player.playerPermissionLevel !== PlayerPermissionLevel5.Operator) {
          player.sendMessage("\xA7cYou must be a server Operator to use Central Bank admin tools.");
          return {
            status: CustomCommandStatus.Failure,
            message: "Permission denied: Player is not an Operator."
          };
        }
      }
      const adminId = player ? player.name : "ServerConsole";
      if (player && (!action || action === "menu")) {
        console.warn("[ECONOMY_ADMIN] route=slash operator=true");
        system9.run(() => {
          void openAdminMenu(player, platform);
        });
        return { status: CustomCommandStatus.Success };
      }
      return handleAdminCliCommand(adminId, action, arg1, arg2, arg3, platform, player);
    }
  );
}
function handleAdminCliCommand(adminId, action, arg1, arg2, arg3, platform, player) {
  if (!platform) {
    return { status: CustomCommandStatus.Failure, message: "Platform unavailable." };
  }
  const act = action?.toLowerCase();
  switch (act) {
    case "status": {
      const diag = platform.engine.getDiagnostics();
      const isMaint = platform.bank.isMaintenance();
      const comm = platform.engine.getBankCommission();
      const out = `\xA76--- Central Bank Status ---
\xA77Health: \xA7f${diag.healthy ? "\xA7aHEALTHY" : "\xA7cUNHEALTHY"}
\xA77Maintenance: \xA7f${isMaint ? "\xA7cENABLED" : "\xA7aDISABLED"}
\xA77Commissioned: \xA7f${comm?.commissioned ? "\xA7aYES" : "\xA7cNO"}
\xA77Total Accounts: \xA7f${diag.totalAccounts}
\xA77Circulating Coins: \xA76${diag.totalCoins.toLocaleString()}
\xA77Reserve Diamonds: \xA7b${diag.reserveDiamonds.toLocaleString()}
\xA77Active Stalls / Lots: \xA7f${diag.activeStalls} / ${diag.activeLots}
\xA77Quarantined Items: \xA7f${diag.quarantineCount} (${diag.pendingQuarantineCount} pending)`;
      if (player) player.sendMessage(out);
      return { status: CustomCommandStatus.Success, message: out };
    }
    case "maintenance": {
      if (!arg1) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Usage: /economy:admin maintenance <enable|disable>"
        };
      }
      const enable = arg1.toLowerCase() === "enable";
      if (!player) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Maintenance toggle requires player operator context."
        };
      }
      platform.bank.setMaintenance(player, enable);
      const out = `\xA76[Central Bank]\xA7r Maintenance mode set to \xA7f${enable ? "\xA7cENABLED" : "\xA7aDISABLED"}\xA7r.`;
      player.sendMessage(out);
      return { status: CustomCommandStatus.Success, message: out };
    }
    case "give":
    case "take": {
      const targetAccount = arg1;
      const rawAmount = arg2;
      const reason = arg3 || "Admin adjustment";
      if (!targetAccount || !rawAmount) {
        return {
          status: CustomCommandStatus.Failure,
          message: `Usage: /economy:admin ${act} <targetAccount> <amount> [reason]`
        };
      }
      const amount = Number(rawAmount);
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount % 10 !== 0) {
        const err = `Amount must be a positive integer multiple of 10 coins (e.g. 10, 20, 100). Received: ${rawAmount}`;
        if (player) player.sendMessage(`\xA7c${err}`);
        return { status: CustomCommandStatus.Failure, message: err };
      }
      const res = act === "give" ? platform.engine.adminGiveCoins(adminId, targetAccount, amount, reason) : platform.engine.adminTakeCoins(adminId, targetAccount, amount, reason);
      if (!res.ok) {
        const err = `Operation failed: ${res.error.message}`;
        if (player) player.sendMessage(`\xA7c${err}`);
        return { status: CustomCommandStatus.Failure, message: err };
      }
      platform.bank.refreshDisplays();
      const out = `\xA7a[Admin] ${act.toUpperCase()} ${amount} coins for ${targetAccount} committed.
New Balance: ${res.value.newBalanceCoins} coins | New Reserve: ${res.value.newReserveDiamonds} diamonds.`;
      if (player) player.sendMessage(out);
      return { status: CustomCommandStatus.Success, message: out };
    }
    case "foreclose": {
      const stallId = arg1;
      const reason = arg2 || "Admin foreclosure";
      if (!stallId) {
        return {
          status: CustomCommandStatus.Failure,
          message: "Usage: /economy:admin foreclose <stall_id> [reason]"
        };
      }
      const res = platform.engine.forecloseStall(adminId, stallId, reason);
      if (!res.ok) {
        const err = `Foreclosure failed: ${res.error.message}`;
        if (player) player.sendMessage(`\xA7c${err}`);
        return { status: CustomCommandStatus.Failure, message: err };
      }
      platform.bank.refreshDisplays();
      const out = `\xA7a[Admin] Stall ${stallId} foreclosed.
Lots foreclosed: ${res.value.lotsForeclosed} | Goods moved to recovery: ${res.value.quarantinedItemCount}.`;
      if (player) player.sendMessage(out);
      return { status: CustomCommandStatus.Success, message: out };
    }
    default:
      return {
        status: CustomCommandStatus.Failure,
        message: "Available subcommands: status, maintenance <enable|disable>, give, take, foreclose, menu."
      };
  }
}
function initializeChatAndBroadcasts(platform) {
  setGameplayPlatform(platform);
  const beforeEvents = world10.beforeEvents;
  if (beforeEvents && typeof beforeEvents["chatSend"] === "object" && beforeEvents["chatSend"] !== null) {
    const chatSignal = beforeEvents["chatSend"];
    chatSignal.subscribe((ev) => {
      const msg = ev.message.trim();
      if (!msg.startsWith("!")) return;
      const lower = msg.toLowerCase();
      if (lower === "!rich" || lower === "!leaderboard" || lower === "!bal" || lower === "!balance" || lower === "!bank" || lower === "!shop" || lower === "!admin") {
        ev.cancel = true;
        const sender = ev.sender;
        if (lower === "!admin") console.warn("[ECONOMY_ADMIN] chat received");
        system9.run(() => {
          handleChatAlias(sender, msg, platform);
        });
      }
    });
    console.warn("[ECONOMY_COMMANDS] chat aliases subscribed");
  } else {
  }
  system9.runInterval(() => {
    if (world10.getAllPlayers().length === 0) return;
    const data = getRankedLeaderboard(platform);
    const top5 = data.entries.slice(0, 5);
    let broadcast = `\xA76[SMP Wealth Registry]\xA7r Top Account Holdings:
`;
    for (const e of top5) {
      broadcast += ` \xA7e#${e.rank} \xA7f${e.displayName} \xA77\u2014 \xA76${e.coins.toLocaleString()} coins \xA77(\xA7b${e.diamonds} dia\xA77)
`;
    }
    broadcast += `\xA77Total Circulating Coins: \xA76${data.totalCoins.toLocaleString()} \xA77(\xA7b${data.totalDiamonds.toLocaleString()} diamonds\xA77)`;
    world10.sendMessage(broadcast);
  }, 36e3);
}
function handleChatAlias(sender, message, platform) {
  if (!sender.isValid) return;
  const parts = message.split(" ");
  const cmd = parts[0].toLowerCase();
  switch (cmd) {
    case "!admin":
      console.warn(`[ECONOMY_ADMIN] route=chat operator=${sender.playerPermissionLevel === PlayerPermissionLevel5.Operator}`);
      if (sender.playerPermissionLevel !== PlayerPermissionLevel5.Operator) {
        sender.sendMessage("\xA7cYou must be a server Operator to use Central Bank admin tools.");
        return;
      }
      sender.sendMessage("\xA77[Admin] Opening menu; close chat if it is still open.");
      void openAdminMenu(sender, platform);
      break;
    case "!rich":
    case "!leaderboard":
      executeLeaderboardCommand(sender, platform);
      break;
    case "!bal":
    case "!balance": {
      const accountId = platform.account(sender);
      const balRes = platform.engine.getBalance(accountId);
      if (!balRes.ok) {
        sender.sendMessage(`\xA7cAccount unavailable: ${balRes.error.message}. Try again later.`);
        return;
      }
      const coins = balRes.value.coins;
      const diamonds = coins / 10;
      const recoveries = platform.engine.getRecoveryEntries(accountId).filter((r) => r.status === "PENDING").length;
      let msg = `\xA76[Central Bank]\xA7r Available: \xA76${coins.toLocaleString()} coins \xA77(\xA7b${diamonds.toLocaleString()} diamonds\xA77)
\xA77Pending: \xA76${balRes.value.pendingCoins.toLocaleString()} coins \xA77\u2014 collect at the bank
\xA77Total wealth: \xA76${balRes.value.totalWealth.toLocaleString()} coins`;
      if (recoveries > 0) {
        msg += `
\xA7d\u26A0 You have ${recoveries} quarantined item(s) awaiting claim at the Bank Teller!`;
      }
      sender.sendMessage(msg);
      break;
    }
    case "!bank": {
      const status = platform.status();
      const state = platform.bank.getState();
      const isMaint = platform.bank.isMaintenance();
      sender.sendMessage(
        `\xA76[Central Bank]\xA7r Status: \xA7f${status}\xA7r | Maintenance: \xA7f${isMaint ? "\xA7cENABLED" : "\xA7aDISABLED"}\xA7r
` + (state ? `\xA77Location: \xA7f(${state.cx}, ${state.origin.y}, ${state.cz}) in \xA7f${state.dimension}\xA7r` : `\xA7eBank structure uncommissioned.`)
      );
      break;
    }
    case "!shop": {
      sender.sendMessage(
        `\xA76[Market Stalls]\xA7r Visit the Central Bank to claim a stall and list items.
\xA77Commands: \xA7f!balance\xA77, \xA7f!rich\xA77, \xA7f!bank\xA77.`
      );
      break;
    }
  }
}
function executeLeaderboardCommand(player, platform) {
  const now = Date.now();
  if (player) {
    const lastTime = richCooldowns.get(player.id) ?? 0;
    if (now - lastTime < RICH_COOLDOWN_MS) {
      const remainingSec = Math.ceil((RICH_COOLDOWN_MS - (now - lastTime)) / 1e3);
      player.sendMessage(`\xA77Please wait \xA7e${remainingSec}s\xA77 before requesting the public leaderboard again.`);
      return;
    }
    richCooldowns.set(player.id, now);
  }
  const data = getRankedLeaderboard(platform);
  const top5 = data.entries.slice(0, 5);
  let publicMsg = `\xA76[SMP Wealth Registry]\xA7r Top Accounts:
`;
  for (const e of top5) {
    publicMsg += ` \xA7e#${e.rank} \xA7f${e.displayName} \xA77\u2014 \xA76${e.coins.toLocaleString()} coins \xA77(\xA7b${e.diamonds} dia\xA77)
`;
  }
  publicMsg += `\xA77Circulating Supply: \xA76${data.totalCoins.toLocaleString()} coins \xA77(\xA7b${data.totalDiamonds.toLocaleString()} diamonds\xA77)`;
  world10.sendMessage(publicMsg);
  if (player && player.isValid) {
    const myAccountId = platform.account(player);
    const myEntry = data.entries.find((e) => e.accountId === myAccountId);
    if (myEntry) {
      player.sendMessage(
        `\xA7e[Your Wealth] \xA77Rank: \xA7f#${myEntry.rank} \xA77| Balance: \xA76${myEntry.coins.toLocaleString()} coins \xA77(\xA7b${myEntry.diamonds} diamonds\xA77, \xA7a${myEntry.percentOfSupply} of supply\xA77)`
      );
    } else {
      player.sendMessage("\xA7e[Your Wealth] \xA77No account recorded in registry.");
    }
  }
}

// server-addons/economy/src/gameplay/vendor_milestone_bridges.ts
function installVendorMilestoneBridges(platform, companion) {
  companion.registerExternalHook("loud_and_clear", "economy:voice_linked", (player, raw) => {
    const data = raw;
    return Boolean(player.isValid && data?.version === 1 && data.player === player.id && data.status === "verified" && player.getDynamicProperty("vcmc:account_linked") === true);
  });
  companion.registerExternalHook(
    "staking_your_claim",
    "economy:homestead_sleep",
    (player, eventData) => {
      try {
        if (!player || !player.isValid) return false;
        if (player.isSleeping !== true) return false;
        const data = eventData;
        if (!data || typeof data !== "object") return false;
        if (data.version !== 1) return false;
        if (data.player !== player.id) return false;
        const owner = data.ownerName ?? data.owner;
        if (owner !== player.name) return false;
        if (player.dimension?.id !== "minecraft:overworld") return false;
        if (data.dimension !== "minecraft:overworld") return false;
        if (typeof data.timestamp !== "number" || !Number.isFinite(data.timestamp)) return false;
        const now = Date.now();
        if (data.timestamp > now || now - data.timestamp > 1e4) return false;
        const bankState = platform?.bank?.getState?.();
        if (!bankState) return false;
        const cx = bankState.cx;
        const cz = bankState.cz;
        if (typeof cx !== "number" || typeof cz !== "number" || !Number.isFinite(cx) || !Number.isFinite(cz)) {
          return false;
        }
        const bed = data.bedLocation;
        if (!bed || typeof bed.x !== "number" || typeof bed.y !== "number" || typeof bed.z !== "number" || !Number.isFinite(bed.x) || !Number.isFinite(bed.y) || !Number.isFinite(bed.z)) {
          return false;
        }
        const pLoc = player.location;
        if (!pLoc || typeof pLoc.x !== "number" || typeof pLoc.y !== "number" || typeof pLoc.z !== "number" || !Number.isFinite(pLoc.x) || !Number.isFinite(pLoc.y) || !Number.isFinite(pLoc.z)) {
          return false;
        }
        const distToBedSq = (pLoc.x - bed.x) ** 2 + (pLoc.y - bed.y) ** 2 + (pLoc.z - bed.z) ** 2;
        if (distToBedSq > 9) return false;
        const bedDx = Math.abs(bed.x - cx);
        const bedDz = Math.abs(bed.z - cz);
        if (bedDx >= 1024 || bedDz >= 1024) return false;
        const playerDx = Math.abs(pLoc.x - cx);
        const playerDz = Math.abs(pLoc.z - cz);
        if (playerDx >= 1024 || playerDz >= 1024) return false;
        const distSq = (bed.x - cx) ** 2 + (bed.z - cz) ** 2;
        if (distSq <= 200 * 200) return false;
        return true;
      } catch {
        return false;
      }
    }
  );
  companion.registerExternalHook(
    "bounced_back",
    "economy:border_repulsed",
    (player, eventData) => {
      try {
        if (!player || !player.isValid) return false;
        const data = eventData;
        if (!data || typeof data !== "object") return false;
        if (data.version !== 1) return false;
        if (data.player !== player.id) return false;
        if (data.success !== true) return false;
        const dimId = player.dimension?.id;
        const isOverworld = dimId === "minecraft:overworld";
        const isNether = dimId === "minecraft:nether";
        if (!isOverworld && !isNether) return false;
        if (data.dimension !== dimId) return false;
        if (typeof data.timestamp !== "number" || !Number.isFinite(data.timestamp)) return false;
        const now = Date.now();
        if (data.timestamp > now || now - data.timestamp > 1e4) return false;
        const bankState = platform?.bank?.getState?.();
        if (!bankState) return false;
        const cx = bankState.cx;
        const cz = bankState.cz;
        if (typeof cx !== "number" || typeof cz !== "number" || !Number.isFinite(cx) || !Number.isFinite(cz)) {
          return false;
        }
        const expectedCenterX = isOverworld ? cx : Math.floor(cx / 8);
        const expectedCenterZ = isOverworld ? cz : Math.floor(cz / 8);
        const expectedHalf = isOverworld ? 1024 : 512;
        if (!data.center || typeof data.center.x !== "number" || typeof data.center.z !== "number" || !Number.isFinite(data.center.x) || !Number.isFinite(data.center.z)) {
          return false;
        }
        if (data.center.x !== expectedCenterX || data.center.z !== expectedCenterZ) {
          return false;
        }
        if (typeof data.halfSize !== "number" || !Number.isFinite(data.halfSize)) return false;
        if (data.halfSize !== expectedHalf) return false;
        const from = data.from;
        const to = data.to;
        if (!from || !to) return false;
        if (typeof from.x !== "number" || typeof from.y !== "number" || typeof from.z !== "number" || !Number.isFinite(from.x) || !Number.isFinite(from.y) || !Number.isFinite(from.z)) {
          return false;
        }
        if (typeof to.x !== "number" || typeof to.y !== "number" || typeof to.z !== "number" || !Number.isFinite(to.x) || !Number.isFinite(to.y) || !Number.isFinite(to.z)) {
          return false;
        }
        const pLoc = player.location;
        if (!pLoc || typeof pLoc.x !== "number" || typeof pLoc.y !== "number" || typeof pLoc.z !== "number" || !Number.isFinite(pLoc.x) || !Number.isFinite(pLoc.y) || !Number.isFinite(pLoc.z)) {
          return false;
        }
        const fromDx = Math.abs(from.x - expectedCenterX);
        const fromDz = Math.abs(from.z - expectedCenterZ);
        const wasOutside = fromDx > expectedHalf || fromDz > expectedHalf;
        if (!wasOutside) return false;
        const toDx = Math.abs(to.x - expectedCenterX);
        const toDz = Math.abs(to.z - expectedCenterZ);
        const isToInside = toDx < expectedHalf && toDz < expectedHalf;
        if (!isToInside) return false;
        const playerDx = Math.abs(pLoc.x - expectedCenterX);
        const playerDz = Math.abs(pLoc.z - expectedCenterZ);
        const isPlayerInside = playerDx < expectedHalf && playerDz < expectedHalf;
        if (!isPlayerInside) return false;
        return true;
      } catch {
        return false;
      }
    }
  );
}

// server-addons/economy/src/gameplay/advancements.ts
import { PlayerPermissionLevel as PlayerPermissionLevel6, ScriptEventSource as ScriptEventSource3, world as world11, system as system10 } from "@minecraft/server";
var CONFIRMED_MILESTONES_PROPERTY = "server_milestones:confirmed";
var ALLOWED_MILESTONE_IDS = [
  "server_milestones:welcome_to_smp",
  "server_milestones:loud_and_clear",
  "server_milestones:night_owl",
  "server_milestones:staking_your_claim",
  "server_milestones:edge_of_known_world",
  "server_milestones:bounced_back",
  "server_milestones:nether_frontier",
  "server_milestones:open_for_business"
];
var ALLOWED_MILESTONE_SET = new Set(ALLOWED_MILESTONE_IDS);
function normalizeMilestoneId(id) {
  return id.startsWith("server_milestones:") ? id : `server_milestones:${id}`;
}
var BAClient = class {
  plugin;
  options;
  registeredDefinitions;
  completedListeners = [];
  readyListeners = [];
  listenerInstalled = false;
  chunkCounter = 0;
  constructor(plugin, options) {
    this.plugin = plugin;
    this.options = options;
  }
  /**
   * Registers tabs and advancements with BedrockAdvancements.
   * Chunks large payloads using the exact ~key:i/n:part protocol.
   * Subscribes once to ba:ready and ba:completed events.
   */
  register(definitions) {
    this.registeredDefinitions = definitions;
    this.sendRegistrationChunks(definitions);
    if (!this.listenerInstalled) {
      this.listenerInstalled = true;
      system10.afterEvents.scriptEventReceive.subscribe((event) => {
        if (event.sourceType !== ScriptEventSource3.Server || event.sourceEntity) return;
        if (event.id === "ba:ready") {
          if (this.registeredDefinitions) {
            this.sendRegistrationChunks(this.registeredDefinitions);
          }
          system10.runTimeout(() => {
            for (const listener of this.readyListeners) {
              try {
                listener();
              } catch {
              }
            }
          }, 2);
        } else if (event.id === "ba:completed") {
          try {
            const data = JSON.parse(event.message);
            if (!data || typeof data !== "object") return;
            const advId = typeof data.id === "string" ? data.id : "";
            const tab = typeof data.tab === "string" ? data.tab : "";
            const frame = typeof data.frame === "string" ? data.frame : "";
            const playerId = typeof data.playerId === "string" ? data.playerId : "";
            const playerName = typeof data.player === "string" ? data.player : "";
            if (!advId) return;
            const player = world11.getAllPlayers().find((p) => {
              if (!p.isValid) return false;
              if (playerId && p.id === playerId) return true;
              if (!playerId && playerName && p.name === playerName) return true;
              return false;
            });
            if (player) {
              const compEvent = {
                player,
                playerId: playerId || player.id,
                id: advId,
                tab,
                frame
              };
              for (const listener of this.completedListeners) {
                try {
                  listener(compEvent);
                } catch {
                }
              }
            }
          } catch {
          }
        }
      });
    }
  }
  /**
   * Serializes the full definitions payload once and splits across bounded chunks
   * using the bridge protocol ~<key>:<i>/<n>:<part> (max 2048 chars, 512 chunks cap).
   */
  sendRegistrationChunks(definitions, maxChunkChars = 1800) {
    const payloadObj = {
      plugin: this.plugin,
      tabs: definitions.tabs,
      advancements: definitions.advancements
    };
    if (this.options?.pack) {
      payloadObj.source = this.options.pack;
    }
    if (definitions.english) {
      payloadObj.english = definitions.english;
    }
    const serialized = JSON.stringify(payloadObj);
    if (!Number.isFinite(maxChunkChars)) throw new Error("Chunk limit must be finite");
    const effectiveLimit = Math.min(Math.max(Math.floor(maxChunkChars), 256), 2e3);
    if (serialized.length <= effectiveLimit) {
      try {
        system10.sendScriptEvent("ba:register", serialized);
      } catch {
      }
      return;
    }
    this.chunkCounter = (this.chunkCounter + 1) % 1e4;
    const sanitizedPlugin = this.plugin.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 16) || "reg";
    const key = `${sanitizedPlugin}_${Date.now().toString(36)}_${this.chunkCounter}`;
    const headerReserve = 64;
    const sliceCapacity = effectiveLimit - headerReserve;
    const totalParts = Math.ceil(serialized.length / sliceCapacity);
    if (totalParts > 512) {
      throw new Error(`Definitions payload requires ${totalParts} chunks, exceeding BA 512 chunk limit`);
    }
    for (let i = 0; i < totalParts; i++) {
      const start = i * sliceCapacity;
      const part = serialized.slice(start, start + sliceCapacity);
      const chunkMessage = `~${key}:${i}/${totalParts}:${part}`;
      if (chunkMessage.length > 2048) {
        throw new Error(`Registration chunk exceeded 2048 character limit (${chunkMessage.length} chars)`);
      }
      try {
        system10.sendScriptEvent("ba:register", chunkMessage);
      } catch {
        break;
      }
    }
  }
  award(player, id, criterion) {
    if (!player.isValid) return false;
    try {
      system10.sendScriptEvent(
        "ba:award",
        JSON.stringify({ player: player.name, id, criterion })
      );
      return true;
    } catch {
      return false;
    }
  }
  grant(player, id) {
    if (!player.isValid) return false;
    try {
      system10.sendScriptEvent(
        "ba:grant",
        JSON.stringify({ player: player.name, id })
      );
      return true;
    } catch {
      return false;
    }
  }
  revoke(player, id) {
    if (!player.isValid) return false;
    try {
      system10.sendScriptEvent(
        "ba:revoke",
        JSON.stringify({ player: player.name, id })
      );
      return true;
    } catch {
      return false;
    }
  }
  emit(player, event, data) {
    if (!player.isValid) return false;
    try {
      system10.sendScriptEvent(
        "ba:event",
        JSON.stringify({ player: player.name, event, data, amount: 1 })
      );
      return true;
    } catch {
      return false;
    }
  }
  open(player, tabId) {
    if (!player.isValid) return false;
    try {
      system10.sendScriptEvent(
        "ba:open",
        JSON.stringify({ player: player.name, tab: tabId })
      );
      return true;
    } catch {
      return false;
    }
  }
  onCompleted(callback) {
    this.completedListeners.push(callback);
  }
  onReady(callback) {
    this.readyListeners.push(callback);
  }
};
var SERVER_MILESTONES_DEFINITIONS = {
  tabs: [
    {
      id: "server_milestones",
      title: "Server Milestones",
      icon: "textures/items/compass_item",
      background: "textures/blocks/stone",
      visibility: "all"
    }
  ],
  advancements: [
    {
      id: "welcome_to_smp",
      tab: "server_milestones",
      title: "Welcome to the SMP",
      description: "Join the server and step into the central starter town.",
      icon: "textures/items/compass_item",
      frame: "task",
      criteria: { join: { trigger: "event", event: "server_milestones:welcome" } }
    },
    {
      id: "loud_and_clear",
      tab: "server_milestones",
      title: "Loud & Clear",
      description: "Successfully link your account to VCMC proximity voice chat.",
      icon: "textures/items/record_cat",
      frame: "task",
      criteria: { link: { trigger: "event", event: "server_milestones:vcmc_linked" } }
    },
    {
      id: "night_owl",
      tab: "server_milestones",
      title: "Night Owl",
      description: "Sleep in a bed and help skip the night under the 25% sleep rule.",
      icon: "textures/items/bed_red",
      frame: "task",
      criteria: { sleep: { trigger: "event", event: "server_milestones:night_owl" } }
    },
    {
      id: "staking_your_claim",
      tab: "server_milestones",
      title: "Staking Your Claim",
      description: "Sleep in a bed at your own homestead outside the starter town (>200m).",
      icon: "textures/items/banner_pattern",
      frame: "goal",
      criteria: { claim: { trigger: "event", event: "server_milestones:homestead" } }
    },
    {
      id: "edge_of_known_world",
      tab: "server_milestones",
      title: "Edge of the Known World",
      description: "Discover and approach the Overworld 2048x2048 world border.",
      icon: "textures/items/ender_eye",
      frame: "challenge",
      criteria: { border: { trigger: "event", event: "server_milestones:ow_border" } }
    },
    {
      id: "bounced_back",
      tab: "server_milestones",
      title: "Bounced Back",
      description: "Get safely repelled by the world border particle wall.",
      icon: "textures/items/slimeball",
      frame: "task",
      criteria: { repel: { trigger: "event", event: "server_milestones:repelled" } }
    },
    {
      id: "nether_frontier",
      tab: "server_milestones",
      title: "Nether Frontier",
      description: "Reach the outer edge of the 1024x1024 Nether boundary.",
      icon: "textures/items/netherite_scrap",
      frame: "challenge",
      criteria: { nether: { trigger: "event", event: "server_milestones:nether_border" } }
    },
    {
      id: "open_for_business",
      tab: "server_milestones",
      title: "Open for Business",
      description: "List your first item lot for sale in a Central Bank market stall.",
      icon: "textures/items/emerald",
      frame: "goal",
      criteria: { list: { trigger: "event", event: "server_milestones:first_listing" } }
    }
  ]
};
var ServerMilestonesCompanion = class {
  ba;
  platform;
  externalHooks = /* @__PURE__ */ new Map();
  confirmedMilestones = /* @__PURE__ */ new Set();
  sleepCandidates = /* @__PURE__ */ new Map();
  proximityGrantAttempts = /* @__PURE__ */ new Map();
  lastTimeOfDay = -1;
  constructor(platform) {
    this.platform = platform;
    this.ba = new BAClient("server_milestones", { pack: "Central Bank & Economy" });
  }
  initialize() {
    this.ba.register(SERVER_MILESTONES_DEFINITIONS);
    this.ba.onReady(() => {
      this.retryAllPendingOnline();
    });
    this.ba.onCompleted((event) => {
      this.handleCompletedEvent(event);
    });
    system10.runInterval(() => {
      this.checkProximityMilestones();
    }, 20);
    system10.runInterval(() => {
      this.checkSleepTransitions();
    }, 10);
    system10.runInterval(() => {
      this.retryAllPendingOnline();
    }, 200);
    world11.afterEvents.playerInteractWithBlock.subscribe((event) => {
      this.handleBlockInteraction(event.player, event.block);
    });
    system10.afterEvents.scriptEventReceive.subscribe((event) => {
      if (event.sourceType !== ScriptEventSource3.Server || event.sourceEntity) return;
      this.handleExternalScriptEvent(event.id, event.message);
    });
    world11.afterEvents.playerSpawn.subscribe((event) => {
      if (event.initialSpawn && event.player.isValid) {
        this.loadPlayerConfirmedMilestones(event.player);
        system10.runTimeout(() => {
          if (event.player.isValid) {
            this.retryPendingMilestone(event.player);
          }
        }, 20);
      }
    });
  }
  /**
   * Registers a documented verified script event hook for external systems.
   * Eliminates fake or guessed default vendor prefixes.
   */
  registerExternalHook(milestoneId, scriptEventId, verifier) {
    const cleanMilestone = milestoneId.startsWith("server_milestones:") ? milestoneId : `server_milestones:${milestoneId}`;
    this.externalHooks.set(scriptEventId, { milestone: cleanMilestone, verifier });
  }
  /**
   * Awards an audited milestone verified by an operator or external system.
   * This is a server adapter authorization, not a member self-grant.
   */
  awardVerifiedMilestone(player, milestoneId, proof, operator) {
    if (!player.isValid) return false;
    if (!operator?.isValid || operator.playerPermissionLevel !== PlayerPermissionLevel6.Operator) return false;
    if (!proof || proof.trim().length === 0) return false;
    const cleanId = milestoneId.startsWith("server_milestones:") ? milestoneId : `server_milestones:${milestoneId}`;
    return this.ba.grant(player, cleanId);
  }
  /**
   * Reconciles Milestone #8 if BA previously marked it completed but the local engine
   * pending flag was not cleared due to an unacknowledged event or query absence.
   */
  reconcilePendingMilestone8(player, proof, operator) {
    if (!player.isValid) return false;
    if (!operator?.isValid || operator.playerPermissionLevel !== PlayerPermissionLevel6.Operator) return false;
    if (!proof || proof.trim().length === 0) return false;
    try {
      const accountId = this.platform.account(player);
      if (!accountId) return false;
      const account = this.platform.engine.getAccount(accountId);
      if (!account || !account.hasListedBefore || !account.firstListingMilestonePending) return false;
      const cleared = this.platform.engine.clearMilestonePending(accountId);
      if (!cleared.ok) return false;
      this.confirmedMilestones.add(`${player.id}:server_milestones:open_for_business`);
      player.sendMessage("\xA7a[Milestone Reconciled] \xA72Open for Business!\xA7r Verified first listing cleared.");
      return true;
    } catch {
      return false;
    }
  }
  /**
   * Awards Milestone #8 ("Open for Business") when player commits their first stall listing.
   * The pending flag in the engine ledger is NEVER cleared here; it is retained until ba:completed confirms.
   */
  awardMilestone8(player, accountId) {
    if (!player.isValid) return;
    try {
      if (this.platform.account(player) !== accountId) return;
      const account = this.platform.engine.getAccount(accountId);
      if (!account?.hasListedBefore || !account.firstListingMilestonePending) return;
      const success = this.ba.grant(player, "server_milestones:open_for_business");
      if (!success) {
      }
    } catch {
    }
  }
  /**
   * Retries awarding Milestone #8 if the account has firstListingMilestonePending set to true.
   */
  retryPendingMilestone(player) {
    if (!player.isValid) return;
    try {
      const accountId = this.platform.account(player);
      if (!accountId) return;
      const acc = this.platform.engine.getAccount(accountId);
      if (acc && acc.firstListingMilestonePending) {
        this.awardMilestone8(player, accountId);
      }
    } catch {
    }
  }
  retryAllPendingOnline() {
    for (const player of world11.getAllPlayers()) {
      if (player.isValid) {
        this.retryPendingMilestone(player);
      }
    }
  }
  loadPersistedMilestones(player) {
    const result = /* @__PURE__ */ new Set();
    if (!player.isValid) return result;
    try {
      const holder = player;
      if (typeof holder.getDynamicProperty !== "function") return result;
      const raw = holder.getDynamicProperty(CONFIRMED_MILESTONES_PROPERTY);
      if (typeof raw !== "string" || raw.length === 0 || raw.length > 1024) return result;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length <= 8) {
        for (const item of parsed) {
          if (typeof item === "string") {
            const normalized = normalizeMilestoneId(item);
            if (ALLOWED_MILESTONE_SET.has(normalized)) {
              result.add(normalized);
              if (result.size >= 8) break;
            }
          }
        }
      }
    } catch {
    }
    return result;
  }
  persistConfirmedMilestone(player, milestoneId) {
    if (!player.isValid) return;
    const normalized = normalizeMilestoneId(milestoneId);
    if (!ALLOWED_MILESTONE_SET.has(normalized)) return;
    try {
      const holder = player;
      if (typeof holder.setDynamicProperty !== "function") {
        console.warn(
          `[ServerMilestones] setDynamicProperty unavailable on player ${player.id}. Milestone '${normalized}' retained in memory only.`
        );
        return;
      }
      const existing = this.loadPersistedMilestones(player);
      existing.add(normalized);
      const serialized = JSON.stringify(Array.from(existing));
      holder.setDynamicProperty(CONFIRMED_MILESTONES_PROPERTY, serialized);
    } catch (err) {
      console.warn(
        `[ServerMilestones] Failed to persist dynamic property for player ${player.id}: ${err instanceof Error ? err.message : String(err)}. Retained in memory only.`
      );
    }
  }
  isMilestoneConfirmed(player, milestoneId) {
    if (!player.isValid) return false;
    const normalized = normalizeMilestoneId(milestoneId);
    const key = `${player.id}:${normalized}`;
    if (this.confirmedMilestones.has(key)) return true;
    const persisted = this.loadPersistedMilestones(player);
    if (persisted.has(normalized)) {
      for (const id of persisted) {
        this.confirmedMilestones.add(`${player.id}:${id}`);
      }
      return true;
    }
    return false;
  }
  loadPlayerConfirmedMilestones(player) {
    if (!player.isValid) return;
    const persisted = this.loadPersistedMilestones(player);
    for (const id of persisted) {
      this.confirmedMilestones.add(`${player.id}:${id}`);
    }
  }
  /**
   * Handles incoming ba:completed events.
   * Persists trusted BA completed acks for allowed milestones and clears pending milestone #8.
   */
  handleCompletedEvent(event) {
    const rawId = typeof event.id === "string" ? event.id : "";
    if (!rawId) return;
    const normalized = normalizeMilestoneId(rawId);
    if (!ALLOWED_MILESTONE_SET.has(normalized)) return;
    const player = event.player;
    if (!player || !player.isValid) return;
    const dedupeKey = `${player.id}:${normalized}`;
    const wasAlreadyConfirmed = this.confirmedMilestones.has(dedupeKey);
    this.confirmedMilestones.add(dedupeKey);
    this.persistConfirmedMilestone(player, normalized);
    if (normalized !== "server_milestones:open_for_business") {
      return;
    }
    try {
      const accountId = this.platform.account(player);
      if (!accountId) return;
      const account = this.platform.engine.getAccount(accountId);
      if (!account) return;
      if (account.firstListingMilestonePending) {
        if (wasAlreadyConfirmed) {
          this.platform.engine.clearMilestonePending(accountId);
          return;
        }
        const cleared = this.platform.engine.clearMilestonePending(accountId);
        if (!cleared.ok) return;
        player.sendMessage(
          "\xA7a[Milestone Unlocked] \xA72Open for Business!\xA7r Your first listing is live in the Central Bank."
        );
      }
    } catch {
    }
  }
  /**
   * Proximity checks for Milestones #1, #5, #7.
   * Requires configured bank centroid before awarding. Coordinates are in block units.
   */
  checkProximityMilestones() {
    const bankState = this.platform.bank.getState();
    if (!bankState || typeof bankState.cx !== "number" || typeof bankState.cz !== "number") {
      return;
    }
    const cx = bankState.cx;
    const cz = bankState.cz;
    const netherCx = Math.floor(cx / 8);
    const netherCz = Math.floor(cz / 8);
    const currentTick = system10.currentTick;
    const activePlayerIds = /* @__PURE__ */ new Set();
    for (const player of world11.getAllPlayers()) {
      if (!player.isValid) continue;
      activePlayerIds.add(player.id);
      try {
        const accountId = this.platform.account(player);
        if (!accountId) continue;
        const account = this.platform.engine.getAccount(accountId);
        if (!account) continue;
        const dim = player.dimension.id;
        const loc = player.location;
        const tryGrantProximity = (milestoneId, condition) => {
          if (!condition) return;
          if (this.isMilestoneConfirmed(player, milestoneId)) return;
          const key = `${player.id}:${milestoneId}`;
          const lastAttempt = this.proximityGrantAttempts.get(key) ?? -400;
          if (currentTick - lastAttempt < 400) return;
          this.proximityGrantAttempts.set(key, currentTick);
          this.ba.grant(player, milestoneId);
        };
        if (dim === "minecraft:overworld") {
          const dx = loc.x - cx;
          const dz = loc.z - cz;
          const absDx = Math.abs(dx);
          const absDz = Math.abs(dz);
          const inOverworldBounds = absDx <= 1024 && absDz <= 1024;
          const dist = Math.sqrt(dx * dx + dz * dz);
          tryGrantProximity("server_milestones:welcome_to_smp", inOverworldBounds && dist <= 64);
          tryGrantProximity("server_milestones:edge_of_known_world", inOverworldBounds && (absDx >= 1014 || absDz >= 1014));
        } else if (dim === "minecraft:nether") {
          const ndx = Math.abs(loc.x - netherCx);
          const ndz = Math.abs(loc.z - netherCz);
          const inNetherBounds = ndx <= 512 && ndz <= 512;
          tryGrantProximity("server_milestones:nether_frontier", inNetherBounds && (ndx >= 504 || ndz >= 504));
        }
      } catch {
      }
    }
    for (const key of this.confirmedMilestones) {
      if (![...activePlayerIds].some((id) => key.startsWith(`${id}:`))) this.confirmedMilestones.delete(key);
    }
    for (const key of this.proximityGrantAttempts.keys()) {
      if (![...activePlayerIds].some((id) => key.startsWith(`${id}:`))) {
        this.proximityGrantAttempts.delete(key);
      }
    }
  }
  /**
   * Tracks bed interaction candidate for Milestone #3 (Night Owl).
   * Does NOT falsely grant immediately on click.
   */
  handleBlockInteraction(player, block) {
    try {
      if (!player.isValid || !block.isValid) return;
      const typeId = block.typeId;
      const isActualBed = typeId.endsWith("_bed") || typeId === "minecraft:bed";
      if (!isActualBed) return;
      if (player.dimension.id !== "minecraft:overworld") return;
      let timeOfDay = -1;
      try {
        timeOfDay = world11.getTimeOfDay();
      } catch {
      }
      if (timeOfDay >= 12500 && timeOfDay <= 23500) {
        const playerObj = player;
        this.sleepCandidates.set(player.id, {
          player,
          bedLocation: { x: block.location.x, y: block.location.y, z: block.location.z },
          startTick: system10.currentTick,
          observedTick: playerObj.isSleeping === true ? system10.currentTick : void 0
        });
      }
    } catch {
    }
  }
  /**
   * Validates actual sleep completion by tracking night-to-dawn transition under the 25% sleep rule.
   * Avoids false sound or toast before confirmed dawn skip.
   */
  checkSleepTransitions() {
    let currentTime = -1;
    try {
      currentTime = world11.getTimeOfDay();
    } catch {
      return;
    }
    const currentTick = system10.currentTick;
    for (const candidate of this.sleepCandidates.values()) {
      if (!candidate.player.isValid) continue;
      const playerObj = candidate.player;
      if (playerObj.isSleeping === true) {
        candidate.observedTick = currentTick;
      }
    }
    if (this.lastTimeOfDay >= 0) {
      const isNight = this.lastTimeOfDay >= 12500 && this.lastTimeOfDay <= 23500;
      const isDawn = currentTime < 1e3 || currentTime < this.lastTimeOfDay && this.lastTimeOfDay > 2e4;
      if (isNight && isDawn) {
        for (const [playerId, candidate] of this.sleepCandidates) {
          if (!candidate.player.isValid) continue;
          const playerObj = candidate.player;
          const verifiedSleeping = playerObj.isSleeping === true || candidate.observedTick !== void 0 && currentTick - candidate.observedTick <= 40;
          if (verifiedSleeping) {
            this.ba.grant(candidate.player, "server_milestones:night_owl");
          }
        }
        this.sleepCandidates.clear();
      }
    }
    this.lastTimeOfDay = currentTime;
    for (const [playerId, candidate] of this.sleepCandidates) {
      if (!candidate.player.isValid) {
        this.sleepCandidates.delete(playerId);
        continue;
      }
      const playerObj = candidate.player;
      if (playerObj.isSleeping === true) {
        continue;
      }
      if (candidate.observedTick !== void 0) {
        if (currentTick - candidate.observedTick > 40) {
          this.sleepCandidates.delete(playerId);
        }
      } else if (currentTick - candidate.startTick > 300) {
        this.sleepCandidates.delete(playerId);
      }
    }
  }
  /**
   * Handles registered external script events for Milestones #2 and #6.
   */
  handleExternalScriptEvent(eventId, message, sourceEntity) {
    const hook = this.externalHooks.get(eventId);
    if (!hook) return;
    let player;
    if (sourceEntity && typeof sourceEntity === "object" && sourceEntity.typeId === "minecraft:player") {
      player = sourceEntity;
    } else {
      try {
        const parsed = JSON.parse(message);
        if (parsed.player) {
          player = world11.getAllPlayers().find((p) => p.name === parsed.player || p.id === parsed.player);
        }
      } catch {
      }
    }
    if (!player || !player.isValid) return;
    if (hook.verifier) {
      let eventData = message;
      try {
        eventData = JSON.parse(message);
      } catch {
      }
      if (!hook.verifier(player, eventData)) {
        return;
      }
    }
    this.ba.grant(player, hook.milestone);
  }
};

// server-addons/economy/src/gameplay/index.ts
var gameplayStarted = false;
var milestonesCompanion;
function startGameplay(platform) {
  if (gameplayStarted) return;
  gameplayStarted = true;
  installStorageBuilder(platform);
  milestonesCompanion = new ServerMilestonesCompanion(platform);
  installVendorMilestoneBridges(platform, milestonesCompanion);
  milestonesCompanion.initialize();
  setAdminMilestonesCompanion(milestonesCompanion);
  initializeChatAndBroadcasts(platform);
  installWealthHud(platform);
  installPortableItemProtection();
  world12.beforeEvents.playerInteractWithEntity.subscribe((event) => {
    try {
      if (platform.bank.isTeller(event.target)) {
        event.cancel = true;
        system11.run(() => {
          openTellerMenu(event.player, platform);
        });
      }
    } catch {
    }
  });
  world12.beforeEvents.playerInteractWithBlock.subscribe((event) => {
    try {
      const block = event.block;
      if (platform.bank.stallAt(block)) {
        event.cancel = true;
        system11.run(() => {
          handleStallInteraction(event.player, block, platform, milestonesCompanion);
        });
        return;
      }
      if (platform.bank.isTerminal(block)) {
        event.cancel = true;
        system11.run(() => {
          openTerminalLeaderboard(event.player, platform, 0);
        });
        return;
      }
    } catch {
    }
  });
  world12.beforeEvents.itemUse.subscribe((event) => {
    try {
      if (event.itemStack.typeId === "economy:bank_card") {
        event.cancel = true;
        system11.run(() => {
          openCardUI(event.source, platform);
        });
      }
    } catch {
    }
  });
}

// server-addons/economy/src/main.ts
var commandRegistrationSucceeded = false;
system12.beforeEvents.startup.subscribe((event) => {
  try {
    registerCustomCommands(event.customCommandRegistry);
    commandRegistrationSucceeded = true;
    console.warn("[ECONOMY_COMMANDS] registered");
  } catch (error) {
    console.error(`[ECONOMY_STARTUP_ERROR] Command registration failed: ${String(error)}`);
  }
});
system12.run(() => {
  try {
    if (!commandRegistrationSucceeded) throw new Error("Command registration incomplete; gameplay remains closed");
    configureBankLayout(BANK_LAYOUT);
    const platform = createPlatform();
    startGameplay(platform);
    try {
      const asset = world13.structureManager.get(BANK_LAYOUT.name);
      console.warn(`[ECONOMY_BANK_ASSET] ${JSON.stringify({
        identifier: BANK_LAYOUT.name,
        available: Boolean(asset),
        size: asset?.size
      })}`);
    } catch (error) {
      console.warn(`[ECONOMY_BANK_ASSET] ${JSON.stringify({
        identifier: BANK_LAYOUT.name,
        available: false,
        error: String(error)
      })}`);
    }
    const status = JSON.parse(platform.status());
    console.warn(`[ECONOMY_RUNTIME] ${JSON.stringify({
      ...status,
      commandsRegistered: true,
      chatAliasesAvailable: Boolean(world13.beforeEvents.chatSend),
      bankStructureHash: BANK_LAYOUT.structureHash
    })}`);
    if (!status.commissioned) console.warn("[ECONOMY_SETUP] Bank is in maintenance. Operator: /economy:admin for placement, claim certification and commissioning.");
  } catch (error) {
    console.error(`[ECONOMY_STARTUP_ERROR] Gameplay initialization failed; keep trading closed: ${String(error)}`);
  }
});
