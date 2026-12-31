import { linkPreviewQuery } from '@famic/center/schemas/link-preview.schema';
import { settingsNow } from '@famic/center/services/center-settings.service';
import { fetchLinkPreview, PreviewError } from '@famic/center/services/link-preview.service';
import { status } from '@famic/center/utils/http-error.util';

import { route } from '../_shared/handler';
import { serve } from '../_shared/runtime';

/** The sender's app asks for a link's preview and puts it inside the encrypted message. */
serve([
  route({
    method: 'GET',
    path: '/link-preview',
    auth: true,
    query: linkPreviewQuery,
    handle: async ({ query, set }) => {
      if (!settingsNow().linkPreviews)
        throw status(403, { error: 'Link previews are off on this center' });
      try {
        const preview = await fetchLinkPreview(query.url);
        // A URL's preview doesn't change within a session; set only on success, so an error isn't kept.
        set.headers['cache-control'] = 'private, max-age=3600';
        return preview;
      } catch (error) {
        if (error instanceof PreviewError)
          throw status(error.blocked ? 400 : 502, { error: error.message });
        throw status(502, { error: 'That link could not be read' });
      }
    },
  }),
]);
