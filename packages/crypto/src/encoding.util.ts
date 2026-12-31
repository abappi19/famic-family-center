import { utf8ToBytes } from '@noble/hashes/utils.js';

/** `btoa`/`atob` exist in Hermes, browsers and Node, so no base64 dependency is needed. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const utf8 = utf8ToBytes;

export function fromUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}
