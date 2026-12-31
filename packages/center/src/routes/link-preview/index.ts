import { Elysia, status } from 'elysia';

import { authMiddleware } from '../../middlewares/auth.middleware';
import { fetchLinkPreview, PreviewError } from '../../services/link-preview.service';
import { settingsNow } from '../../services/center-settings.service';
import { linkPreviewQuery } from '../../schemas/link-preview.schema';

/** The sender's app asks for a link's preview and puts it inside the encrypted message. */
export const linkPreviewRoutes = new Elysia({ prefix: '/link-preview' }).use(authMiddleware).get(
  '/',
  async ({ query, set }) => {
    if (!settingsNow().linkPreviews)
      throw status(403, { error: 'Link previews are off on this center' });
    try {
      const preview = await fetchLinkPreview(query.url);
      // A URL's preview doesn't change within a session; set only on success, so an error isn't kept.
      (set.headers ??= {})['cache-control'] = 'private, max-age=3600';
      return preview;
    } catch (error) {
      if (error instanceof PreviewError)
        throw status(error.blocked ? 400 : 502, { error: error.message });
      throw status(502, { error: 'That link could not be read' });
    }
  },
  { query: linkPreviewQuery },
);
