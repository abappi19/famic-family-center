# Deploy a family center to your Supabase project

`ffc deploy` puts a family center into a Supabase project you own (or onto your own server, see [server.md](server.md)). It runs on your computer and drives the Supabase CLI with your own login. The center's keys are made on your computer and go only to your project.

## Before you start

- A Supabase project. The Free plan works. Copy its project ref, the 20 letters in the dashboard URL (`supabase.com/dashboard/project/<ref>`).
- The project's database password. `supabase link` asks for it once.
- The [Supabase CLI](https://supabase.com/docs/guides/cli), logged in with `supabase login`. The realtime key check calls the Management API with the token `supabase login` saved, or with `SUPABASE_ACCESS_TOKEN` (a personal access token) if you set one.
- Bun, to bundle the functions when you run from the repo.
- In the dashboard, Realtime → Settings: turn "Allow public access" off. The command doesn't change it.

## Deploy

On your computer:

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

Pick "A Supabase project" and answer the questions: it lists your projects, asks for the database password unless `SUPABASE_DB_PASSWORD` is set, and asks for the family's name. To run your own server instead, see [server.md](server.md).

From the repo root, the same deploy with flags:

```
supabase login
node packages/ffc-cli/src/cli.ts deploy --project-ref <ref> --name "Rahman family" --dry-run
node packages/ffc-cli/src/cli.ts deploy --project-ref <ref> --name "Rahman family"
```

The dry run lists every step and command and changes nothing. The second command does the deploy. At the end it prints the center URL, a QR code and the owner invite link (`https://famic.axonpack.dev/join?f=…&i=…`). Scan the QR with your phone, or open the link on it, and sign up. Whoever redeems the owner invite first becomes the family's owner and an admin, with no approval, so don't share it. Invite everyone else from the app afterwards.

## Options

| Option                         | Meaning                                                                                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--project-ref <ref>`          | The project to deploy to.                                                                                                                                |
| `--local`                      | Deploy to the local stack instead (see [local.md](local.md)). No link, no access token.                                                                  |
| `--name <name>`                | The family's name, 1 to 80 characters, never "Famic". The center takes it as its own name. Asked for when left out (an error when there is no terminal). |
| `--uploads on\|off`            | Create the `famic-attachments` bucket (default) or leave it out. Turning it off removes an empty one.                                                    |
| `--upload-cap <MB>`            | Largest attachment, 1 to 49 (default 25).                                                                                                                |
| `--drizzle <dir>`              | Where the app's SQL migrations are. Defaults to `packages/center/drizzle/migrations`.                                                                    |
| `--fcm-service-account <path>` | The Firebase service account key (JSON) for push, see [Push](#push). Given once, then kept.                                                              |
| `--dry-run`                    | Print every step and command, change nothing.                                                                                                            |
| `--yes`                        | Answer the Supabase CLI's own confirmations, for runs with no one at the terminal. The questions turn it on.                                             |

## What each step does

1. Checks the Supabase CLI is installed.
2. Bundles the functions with `build.ts`, one bundle per API path.
3. Copies the config, the functions and both sets of migrations to a temp folder, which the Supabase CLI runs in.
4. Links the project (`supabase link`). With `--local`, checks the stack is running.
5. Pushes the migrations (`supabase db push --include-all --remote`): the app's SQL first, then the family center's own (extensions, realtime policies, the cron jobs, the Data API lockdown).
6. Makes the function secrets and sets them (`supabase secrets set`). It keeps any key it made before, read from the state file `apps/family-center/.hosted-<ref>.env` (from the repo) or `~/famic-center/.hosted-<ref>.env` (the installed `ffc`). The setup token is new on every run. Values are never printed.
7. Checks the project's auth signing keys hold the center's realtime key, and imports it if they don't (Management API). Realtime only trusts tokens signed by a key it knows.
8. Deploys every function with `--no-verify-jwt`.
9. Stores the center URL and the cron secret in Vault, where the daily `famic-retention` job reads them to call `/internal/retention`.
10. Turns on row level security for every table in `public`.
11. Creates or removes the attachments bucket.
12. Lists the `famic-%` cron jobs, as a check.
13. Waits for `/health`, then reserves the owner invite with the setup token (`POST /admin/api/v1/families`) and prints its link and QR code. Once the center has a family, this prints a note instead.

## Running it again

A rerun updates the functions and migrations and keeps the center's keys, so phones that joined stay joined. The installer finds the center at the project's address and offers to update it. Keep `.hosted-<ref>.env`: it's gitignored and readable only by you, and it holds the center's private keys. Without it, a rerun still keeps the keys the project already has (it reads the names from `supabase secrets list`), but it can't check the realtime key or refresh the cron secret in Vault.

## Secrets

Set as function secrets from `packages/ffc-cli/src/secrets.const.ts`, one line each.

| Name                    | What it is                                                                                                                                                                                        | Rotated on redeploy |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `FAMIC_CENTER_KEY`      | Ed25519 seed (base64url). Signs the center's descriptor.                                                                                                                                          | no                  |
| `FAMIC_REALTIME_JWK`    | ES256 private JWK. Signs realtime tokens.                                                                                                                                                         | no                  |
| `FAMIC_CRON_SECRET`     | Bearer token the cron job sends to `/internal/retention`.                                                                                                                                         | no                  |
| `FAMIC_SETUP_TOKEN`     | One-time token the command uses to reserve the owner invite.                                                                                                                                      | yes                 |
| `FAMIC_PUBLIC_URL`      | The API address devices use, `https://<ref>.supabase.co/functions/v1`.                                                                                                                            | yes                 |
| `FAMIC_FUNCTION_REGION` | The project's region (`us-east-2`), read from the Management API. The descriptor publishes it as `endpoints.region`, and devices send it as `x-region` so the functions run next to the database. | yes                 |
| `FCM_SERVICE_ACCOUNT`   | The Firebase service account JSON on one line. Only with `--fcm-service-account`.                                                                                                                 | no (kept)           |

## Push

Without a service account the center pushes through the gateway setting, which famic no longer hosts: messages still arrive while the app is open, but not to a closed app. To push to closed apps, the center sends through Firebase Cloud Messaging with famic's Firebase project.

1. Open the Firebase console, project settings, Service accounts, and choose Generate new private key. It downloads a JSON file. Use the Firebase project the app was built with.
2. Run the deploy with `--fcm-service-account <path to that file>`. The command checks it has `client_email`, `private_key` and `project_id`, stores it in the state file (`.hosted-<ref>.env` or `.local-secrets.env`) and sets it as the `FCM_SERVICE_ACCOUNT` function secret.
3. Later deploys keep it without the flag. Pass the flag again with a new file to replace it.

When the secret is set the functions push straight to FCM: they sign an OAuth assertion with the key (WebCrypto, so it works on the Edge runtime), cache the access token until it nears expiry, and call `messages:send`. A device token that FCM reports unregistered is cleared. Keep the key file out of git.

## What the migrations add

- Policies on `realtime.messages` for the private topics `d:<deviceId>`, `u:<userId>` and `f:<familyId>`, checked against the token's `sub` and `did` claims.
- `pg_cron` jobs: `famic-purge` (every minute: stale sessions, invites, link requests, rate limits, old last-seen rows, and device messages older than 5 minutes in `realtime.messages`) and `famic-retention` (03:30, calls `/internal/retention` through `pg_net`; it deletes undelivered envelopes older than the center's `retentionDays` setting, 7 days unless the owner sets 1 to 365).
- No access to `public` tables for the `anon` and `authenticated` roles. Only the center, on its own database connection, reads them.

## Not checked on a hosted project yet

- Whether Realtime accepts the imported key as a standby key or needs it in use. The command imports it as `in_use`.
- The keychain entry `supabase login` uses on macOS. If the realtime step says it has no token, set `SUPABASE_ACCESS_TOKEN`.
