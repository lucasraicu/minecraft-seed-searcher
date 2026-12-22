export function afterMenuInventoryChange<T>(
    player: { readonly isValid: boolean; runCommand(command: string): { successCount: number } },
    nextTick: (callback: () => void) => void,
    change: (afterTransfer: () => void) => T,
    lootTable?: string
): Promise<Awaited<T>>;
