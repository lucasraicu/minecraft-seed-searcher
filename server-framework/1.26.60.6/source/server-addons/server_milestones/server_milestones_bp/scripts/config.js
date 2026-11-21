/**
 * Server Milestones Configuration
 * Certified coordinates and boundary thresholds for the 20-player SMP.
 */

export const CONFIG = {
  // Certified Blueprint Centroid (overridden dynamically or via !milestone setcenter <x> <z>)
  CENTROID_X: 0,
  CENTROID_Z: 0,

  // Milestone #1: Starter Town Radius (meters)
  STARTER_TOWN_RADIUS: 64,

  // Milestone #4: Homestead Minimum Distance outside starter town (meters)
  HOMESTEAD_MIN_DISTANCE: 200,

  // Milestone #5: Overworld 2048x2048 Border Threshold (radius is 1024; milestone triggers at >= 1014)
  OVERWORLD_BORDER_DISTANCE: 1014,

  // Milestone #7: Nether 1024x1024 Border Threshold (radius is 512; milestone triggers at >= 504)
  NETHER_BORDER_DISTANCE: 504,

  // Tick interval for proximity location checks (20 ticks = 1 second)
  LOCATION_CHECK_INTERVAL_TICKS: 20
};

