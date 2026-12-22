/** Bedrock scripting exposes console in its host environment. */
declare const console: { warn(...values: unknown[]): void; error(...values: unknown[]): void; log(...values: unknown[]): void };
