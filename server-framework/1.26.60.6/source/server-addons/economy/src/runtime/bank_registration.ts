import { world } from '@minecraft/server';

export const BANK_REGISTRATION_PROPERTY = 'bedrock_econ:bank_state';
let registrationRevision = 0;

export function bankRegistrationRevision(): number {
  return registrationRevision;
}

export function writeBankRegistration(raw: string | undefined): void {
  // Even a failed write can leave the persisted result uncertain.
  registrationRevision++;
  world.setDynamicProperty(BANK_REGISTRATION_PROPERTY, raw);
}
