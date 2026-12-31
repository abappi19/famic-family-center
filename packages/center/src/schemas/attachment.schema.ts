import { t, uuid, uuidList } from '../utils/schema.util';

/** `to`: the device ids that may fetch the attachment. */
export const uploadAttachmentQuery = t.Object({ to: uuidList(200) });

export const attachmentParams = t.Object({ id: uuid() });
