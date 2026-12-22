declare module '@minecraft/server-gametest' {
  export function spawnSimulatedPlayer(
    position:import('@minecraft/server').DimensionLocation,name:string,mode:import('@minecraft/server').GameMode
  ):import('./runtime/map_refresh.js').SurveyActor;
}
