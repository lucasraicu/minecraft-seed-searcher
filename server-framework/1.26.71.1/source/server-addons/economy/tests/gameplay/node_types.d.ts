/**
 * Ambient type declarations for Node.js built-ins in the test suite
 * Allows strict TypeScript validation without requiring npm-installed @types/node.
 */

declare module "node:test" {
  export type TestFn = (t?: any) => void | Promise<void>;
  export function describe(name: string, fn: () => void): void;
  export function it(name: string, fn: TestFn): void;
  export function test(name: string, fn: TestFn): void;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export function run(options?: any): any;
}

declare module "node:assert/strict" {
  export function equal(actual: unknown, expected: unknown, message?: string | Error): void;
  export function notEqual(actual: unknown, expected: unknown, message?: string | Error): void;
  export function deepEqual(actual: unknown, expected: unknown, message?: string | Error): void;
  export function ok(value: unknown, message?: string | Error): asserts value;
  export function throws(fn: () => unknown, expected?: any, message?: string | Error): void;
  export function match(value: string, regex: RegExp, message?: string | Error): void;
}
