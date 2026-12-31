import { t } from '../utils/schema.util';

export const linkPreviewQuery = t.Object({ url: t.String({ maxLength: 2048 }) });
