import type {TownNoticePacket, TownNoticeSound} from './town_notice_formatters.js';

export interface TownNoticeAudiencePort {
  publicMessage(text: string): void;
  privateMessage(accountId: string, text: string): void;
  playSound(accountId: string | undefined, sound: TownNoticeSound): void;
}

/** A failed delivery sink never blocks another recipient or a saved outcome. */
export function deliverTownNotices(port: TownNoticeAudiencePort, packets: readonly TownNoticePacket[]): void {
  let publicCuePlayed = false;
  for (const packet of packets) {
    for (const notice of packet.messages) {
      const account = notice.recipientAccountId;
      try {
        if (notice.audience === 'PUBLIC') port.publicMessage(notice.text);
        else if (account) port.privateMessage(account, notice.text);
      } catch {
        continue;
      }
      if (!notice.sound) continue;
      if (notice.audience === 'PUBLIC') {
        if (publicCuePlayed) continue;
        publicCuePlayed = true;
      } else if (!account) {
        continue;
      }
      try {
        port.playSound(notice.audience === 'PUBLIC' ? undefined : account, notice.sound);
      } catch {
        // Sound output is cosmetic and may be retried only with a new event.
      }
    }
  }
}
