# Protocol

- [x] Checking a device's keys: the X25519 identity key signed by its Ed25519 key, and the signed prekey (`verifyBundle`)
- [x] The center's own Ed25519 key, its id (`centerIdFromKey`) and the descriptor signature check
- [x] Sealing a short secret to a device's key for linking, with a four-digit match code
- [x] The attachment size limits, the family media rules and the push hints
- [x] The direct-chat conversation id, for web push links

## How it works

**Built on `@noble/curves`, `@noble/hashes` and `@noble/ciphers`**, pure TypeScript, so the same
code runs in Bun and in the Supabase Edge Functions. Keys are base64 strings.

**Keys.** A device's X25519 identity key is signed by its Ed25519 key, and the center accepts a
device's keys only when that signature and the signed prekey's verify. The center never holds a
device's secret keys and can't decrypt messages; encryption runs only on the devices.

**Center key.** `centerIdFromKey` turns the center's public key into `c_<base32 of sha256>`.
`verifyCenterDescriptor` checks the descriptor's Ed25519 signature over `descriptorSigningInput`
from `@famic/shared`.

**Linking.** `sealTo` is a sealed box: a one-off X25519 key, a key derived from the shared secret
and both public keys, XChaCha20-Poly1305 with the link request id as associated data, so a box
opens only for the request it was made for. The center uses it to hand a new device its session
token without its responses or logs holding the token in plaintext. `linkMatchCode` turns the
request id and the new device's key into four digits both screens show.

**Attachments and media rules.** Files are capped at 25 MB (`MAX_ATTACHMENT_BYTES`), plus 40 bytes
of nonce and tag (`ATTACHMENT_OVERHEAD`). A family can turn off kinds of media and lower the cap
(`MediaRules`). The center enforces both from the push hint a device sends next to a batch, so it
never reads a message.

**Push hints.** `PUSH_HINTS` names the coarse kind of a batch ("photo", "message").
`hiddenNotificationText` writes the content-free notification for devices in "hide" mode.

These files have copies in the famic repo; see [ARCHITECTURE.md](../../../ARCHITECTURE.md).
