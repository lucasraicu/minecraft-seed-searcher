export function getArmorComponents(target, id) {
    const ARMOR_SLOTS = ["Head", "Chest", "Legs", "Feet"];

    return ARMOR_SLOTS.map((slot) => {
        const item = target?.getComponent("equippable").getEquipment(slot);
        if (!item) return null;

        return {
            item,
            type: item.typeId.split(":")[0],
            componentParams:
                item.getComponent(id)
                    ?.customComponentParameters?.params ?? null,
        };
    }).filter((entry) => entry?.componentParams);
}
