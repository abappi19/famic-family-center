/** The server refuses bigger uploads; the client checks first so the user hears it before encrypting. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** 24-byte nonce plus 16-byte tag around the plaintext. */
export const ATTACHMENT_OVERHEAD = 40;
