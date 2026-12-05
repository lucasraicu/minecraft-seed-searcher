export function afterMenuInventoryChange<T>(
    player: { readonly isValid: boolean },
    nextTick: (callback: () => void) => void,
    change: () => T
): Promise<Awaited<T>>;
