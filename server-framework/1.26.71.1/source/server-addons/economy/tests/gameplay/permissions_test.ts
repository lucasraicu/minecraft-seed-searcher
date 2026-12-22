/**
 * Permissions & Custom Commands Origin Tests
 * Verifies that all administrative operations enforce real PlayerPermissionLevel.Operator
 * on every invocation, and distinctly handle Server (Console) command origins.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  PlayerPermissionLevel,
  CommandPermissionLevel,
  CustomCommandSource,
  CustomCommandStatus,
  type CustomCommand,
  type CustomCommandOrigin,
} from "@minecraft/server";
import { createMockPlatform, MockPlayer } from "./mock_minecraft.js";
import { registerCustomCommands, setGameplayPlatform } from "../../src/gameplay/chat_and_commands.js";

interface RegisteredCmd {
  def: CustomCommand;
  callback: (origin: CustomCommandOrigin, ...args: any[]) => any;
}

class TestCustomCommandRegistry {
  public commands = new Map<string, RegisteredCmd>();

  public registerCommand(def: CustomCommand, callback: (origin: CustomCommandOrigin, ...args: any[]) => any): void {
    this.commands.set(def.name, { def, callback });
  }

  public execute(name: string, origin: CustomCommandOrigin, ...args: any[]): any {
    const cmd = this.commands.get(name);
    if (!cmd) throw new Error(`Command ${name} not registered`);
    return cmd.callback(origin, ...args);
  }
}

describe("Permissions & Command Origins", () => {
  let mockEnv: ReturnType<typeof createMockPlatform>;
  let registry: TestCustomCommandRegistry;

  beforeEach(() => {
    mockEnv = createMockPlatform();
    setGameplayPlatform(mockEnv.platform);
    registry = new TestCustomCommandRegistry();
    registerCustomCommands(registry as any);
  });

  it("should register all commands with cheatsRequired: false", () => {
    for (const [name, cmd] of registry.commands.entries()) {
      assert.equal(
        cmd.def.cheatsRequired,
        false,
        `Command ${name} must have cheatsRequired: false`
      );
    }
  });

  it("should reject administrative commands when player is not an Operator", () => {
    const normalPlayer = new MockPlayer("p_normal", "NormalMember", false);
    mockEnv.inventory.registerPlayer(normalPlayer);

    const origin: CustomCommandOrigin = {
      sourceType: CustomCommandSource.Entity,
      sourceEntity: normalPlayer as any,
    };

    const res = registry.execute("economy:admin", origin, "status");
    assert.equal(res.status, CustomCommandStatus.Failure);
    assert.match(res.message, /Permission denied/);
    assert.ok(normalPlayer.messagesSent.some((m) => m.includes("Operator")));
  });

  it("should allow administrative commands when player IS an Operator", () => {
    const opPlayer = new MockPlayer("p_op", "ServerAdmin", true);
    mockEnv.inventory.registerPlayer(opPlayer);

    const origin: CustomCommandOrigin = {
      sourceType: CustomCommandSource.Entity,
      sourceEntity: opPlayer as any,
    };

    const res = registry.execute("economy:admin", origin, "status");
    assert.equal(res.status, CustomCommandStatus.Success);
    assert.match(res.message, /Central Bank Status/);
  });

  it("should allow administrative commands from Server (Console) origin", () => {
    const origin: CustomCommandOrigin = {
      sourceType: CustomCommandSource.Server,
    };

    const res = registry.execute("economy:admin", origin, "status");
    assert.equal(res.status, CustomCommandStatus.Success);
    assert.match(res.message, /Central Bank Status/);
  });

  it("should enforce give/take amounts to be positive integer multiples of 10 coins", () => {
    const origin: CustomCommandOrigin = {
      sourceType: CustomCommandSource.Server,
    };

    // Amount not a multiple of 10: 15 coins
    const res1 = registry.execute("economy:admin", origin, "give", "acc_test", "15", "Test");
    assert.equal(res1.status, CustomCommandStatus.Failure);
    assert.match(res1.message, /multiple of 10/);

    // Negative amount: -10 coins
    const res2 = registry.execute("economy:admin", origin, "give", "acc_test", "-10", "Test");
    assert.equal(res2.status, CustomCommandStatus.Failure);

    // Decimal amount: 10.5 coins
    const res3 = registry.execute("economy:admin", origin, "give", "acc_test", "10.5", "Test");
    assert.equal(res3.status, CustomCommandStatus.Failure);

    // Valid multiple of 10: 50 coins
    const res4 = registry.execute("economy:admin", origin, "give", "acc_test", "50", "Test");
    assert.equal(res4.status, CustomCommandStatus.Success);
  });
});
