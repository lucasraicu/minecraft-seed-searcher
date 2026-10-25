/**
 * Signature 7 Milestones Registry
 */

export const MILESTONES = [
  {
    id: "welcome_to_smp",
    name: "Welcome to the SMP",
    frame: "task", // task | goal | challenge
    icon: "textures/items/compass_item",
    description: "Join the server and step into the central starter town.",
    broadcastVerb: "made the advancement",
    color: "§a",
    sound: "random.orb"
  },
  {
    id: "loud_and_clear",
    name: "Loud & Clear",
    frame: "task",
    icon: "textures/items/record_cat",
    description: "Successfully link your account to VCMC proximity voice chat.",
    broadcastVerb: "made the advancement",
    color: "§a",
    sound: "random.orb"
  },
  {
    id: "night_owl",
    name: "Night Owl",
    frame: "task",
    icon: "textures/items/bed_red",
    description: "Sleep in a bed and help skip the night under the 25% sleep rule.",
    broadcastVerb: "made the advancement",
    color: "§a",
    sound: "random.orb"
  },
  {
    id: "staking_your_claim",
    name: "Staking Your Claim",
    frame: "goal",
    icon: "textures/items/banner_pattern",
    description: "Sleep in a bed at your own homestead outside the starter town (>200m).",
    broadcastVerb: "reached the goal",
    color: "§2",
    sound: "random.levelup"
  },
  {
    id: "edge_of_known_world",
    name: "Edge of the Known World",
    frame: "challenge",
    icon: "textures/items/ender_eye",
    description: "Discover and approach the Overworld 2048x2048 world border.",
    broadcastVerb: "completed the challenge",
    color: "§d",
    sound: "ui.toast.challenge_complete"
  },
  {
    id: "bounced_back",
    name: "Bounced Back",
    frame: "task",
    icon: "textures/items/slimeball",
    description: "Get safely repelled by the world border particle wall.",
    broadcastVerb: "made the advancement",
    color: "§a",
    sound: "random.orb"
  },
  {
    id: "nether_frontier",
    name: "Nether Frontier",
    frame: "challenge",
    icon: "textures/items/netherite_scrap",
    description: "Reach the outer edge of the 1024x1024 Nether boundary.",
    broadcastVerb: "completed the challenge",
    color: "§d",
    sound: "ui.toast.challenge_complete"
  }
];

export function getMilestoneById(id) {
  return MILESTONES.find(m => m.id === id);
}

