// The map wall uses the active Overworld border. Its saved size is a half-width.
export function mapWallBorder(manager, event) {
  if (event.id !== 'economy:map_wall_border' || event.sourceType !== 'Server' ||
      event.sourceEntity || event.sourceBlock || !/^(?:wall|survey)_[0-9]+_[0-9]+$/.test(event.message) || event.message.length>64) return;
  const settings=manager.config.overworld;
  const bounds=manager.geometry(settings);
  if (!settings.enabled || bounds.size!==1024 || !Number.isSafeInteger(bounds.centerX) || !Number.isSafeInteger(bounds.centerZ)) return;
  return {request:event.message,x:bounds.centerX,z:bounds.centerZ};
}
