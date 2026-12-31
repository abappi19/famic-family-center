import type { CenterCapability, CenterSettings } from '@famic/shared';

import { env } from '../config/env.service';
import { configuredProviders } from './gif.service';

/** What the center offers, as the descriptor and the admin API say it. */
export function capabilitiesOf(settings: CenterSettings): CenterCapability[] {
  const offered: [CenterCapability, boolean][] = [
    ['push:gateway', settings.pushGateway],
    ['attachments', settings.attachments],
    ['gifs', configuredProviders().length > 0],
    ['linkPreviews', settings.linkPreviews],
    ['calls:turn', !!env.turnSecret],
    ['directory', true],
    ['envelopes:ack', true],
  ];
  return offered.filter(([, on]) => on).map(([name]) => name);
}
