# Protocol

- [x] Device keys: an Ed25519 signing key, an X25519 identity key it signs, signed and one-time prekeys
- [x] X3DH key agreement, with or without a one-time prekey, refusing bundles whose signatures fail
- [x] A double ratchet per pair of devices, reading messages out of order up to a limit
- [x] A repeated first-message header stays in one session; a forged one is refused
- [x] Telling a redelivered message from a broken session
- [x] Message payloads (text, reply, reaction, edit, delete, receipts), checked after decryption
- [x] A message may say which device sent it (phone or web, and its name), inside the ciphertext
- [x] Family sharing payloads (a status snapshot, a notification), checked the same way
- [x] Password-protected backups with the key-derivation settings in the file
- [x] An optional recovery key for backups, and format 1 files still open
- [x] A 60-digit safety number both people see the same way
- [x] Sealing a short secret to a device's key for linking, with a four-digit match code
- [x] Encrypting a file with its own key for an attachment, and the `attachment` payload that carries the key

## How it works

**Built on `@noble/curves`, `@noble/hashes` and `@noble/ciphers`**: audited, pure TypeScript, no
native build, the same code on Hermes, in browsers and in the API. Everything is base64 strings and
plain JSON, so keys and session state store and send as they are. Nothing here touches storage or
the network.

**Keys.** The X25519 identity key is signed by the device's Ed25519 key, and a bundle is only used
when both that signature and the signed prekey's verify (`verifyBundle`). Without the first, an
attacker could publish a victim's signing key next to their own agreement key.

**X3DH** follows the specification: DH1 to DH3, plus DH4 when a one-time prekey was available,
prefixed with 32 bytes of 0xFF and run through HKDF-SHA-256. The associated data bound into every
message is both devices' signing and identity keys, initiator first.

**Double ratchet.** Every step is a pure function that returns a new state and leaves the old one
alone, so a caller can store the decrypted message and the new state in one transaction, and a
failed decrypt changes nothing. Message keys come from HMAC-SHA-256 chain steps; each message is
sealed with XChaCha20-Poly1305 under a key and nonce derived from its own message key, with the
header in the associated data. At most 1000 skipped keys are derived per message and 2000 kept in
total, oldest dropped first. A message already read throws `DuplicateMessageError`.

**Sessions.** The initiator sends its X3DH header with every message until it hears back. The session
remembers the header's ephemeral key (`baseKey`); `decryptIncoming` treats the same base key as the
same session, so a second message does not need the one-time prekey the first one used up. It also
takes the sending device's keys from the server directory and refuses a header, or a stored
session, built on other keys.

**Payloads** are JSON inside the ciphertext. `parsePayload` checks every field and refuses unknown
kinds. Lines about a new device or changed keys are a separate `SystemLine` type that the parser
refuses, so they can only be written locally. Any payload may carry `device` (`{ type: 'phone' |
'web', name }`, the name at most 80 characters); it is optional because older apps never sent it,
and it sits inside the ciphertext so the server never learns what a member writes from.

**Family sharing payloads** (`insight-snapshot`, `insight-notification`) have their own parser,
`parseInsight`, which checks ranges as well as types: levels from 0 to 1, durations no longer than
the period they cover, 24 hourly values, at most 100 apps. A snapshot is built per viewer, so each
section is present only when that viewer may see it. `isInsightText` tells a receiver which parser
to use.

**Backups.** A password goes through argon2id (OWASP's floor: 19 MiB, two passes) to a master key,
and HKDF splits it into a wrapping key and a verifier, so a wrong password is told apart from a
damaged file. Format 2 seals the data under a random 32-byte backup key. The header carries that key
wrapped (XChaCha20-Poly1305) under the password key in `wrap`, and, when one was made, under the
recovery key in `recovery`. A recovery key is 20 random bytes in Crockford base32, and HKDF
(`famic-backup-recovery`) makes its wrapping key; no argon2 is needed at 160 bits.
`deriveBackupKey` makes a new random backup key every time, and `addRecoveryKey(password)` makes a
new backup key with both wraps, so an old secret opens only the copies sealed before it changed.
`openBackup` takes either secret. A header whose argon2id settings fall outside
`BACKUP_KDF_LIMITS` (the OWASP floor up to 256 MiB, 10 passes, 4 lanes) is refused before any
derivation, so a crafted file can't make guessing cheap or exhaust the phone. Format 1, where the
password key sealed the data itself, still opens. Each backup gets a fresh 24-byte nonce. The header
(format version, KDF parameters, salt, nonce, verifier, wraps, date) is plain JSON and authenticated
as associated data, so it can be read before the password is asked for and cannot be altered. A
newer format is refused with its own error.

**Safety numbers** hash each person's user id with the signing and identity keys of all their
devices, iterated 5200 times with SHA-512, into 30 digits each; the two halves are sorted so both
people see the same 60. Any device added, removed or re-keyed changes it.

**Linking.** `sealTo` is a sealed box: a one-off X25519 key, a key derived from the shared secret
and both public keys, XChaCha20-Poly1305 with the link request id as associated data, so a box
opens only for the request it was made for. The API uses it to hand a new device its session token
without its responses or logs holding the token in plaintext. `linkMatchCode` turns the request id
and the new device's key into four digits both screens show, which a code relayed from elsewhere
would not match.

**Attachments.** `encryptAttachment` draws a fresh 32-byte key and 24-byte nonce for every file and
seals it with XChaCha20-Poly1305; the nonce is prepended to the ciphertext. It returns the key and
a SHA-256 of the ciphertext. Both go inside an `attachment` payload with the server's blob id, the
size, type, name, and for photos the dimensions and a thumbhash preview, so the server never sees
the key. `decryptAttachment` checks the hash, then the tag, and throws `AttachmentIntegrityError`
when either fails. Files are capped at 25 MB (`MAX_ATTACHMENT_BYTES`).
`parsePayload` accepts a message id only in the app's own format (`isMessageId`: 19 to 26
characters of Crockford base32) and a blob id only as a UUID, because a receiver names a folder
after the one and puts the other in a URL.

## Won't do

- **Group sender keys.** Encrypting once per device is cheap at family size, and it makes removing a
  member free: their devices drop out of the list and there is no shared key to rotate.
