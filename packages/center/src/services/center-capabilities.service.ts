import type { CenterCapability, CenterSettings } from '@famic/shared';

import { configuredProviders } from './gif.service';

/** What the center offers, as the descriptor and the admin API say it. */
export function capabilitiesOf(settings: CenterSettings): CenterCapability[] {
  const offered: [CenterCapability, boolean][] = [
    ['push:gateway', settings.pushGateway],
    ['attachments', settings.attachments],
    ['gifs', configuredProviders().length > 0],
    ['linkPreviews', settings.linkPreviews],
  ];
  return offered.filter(([, on]) => on).map(([name]) => name);
}
