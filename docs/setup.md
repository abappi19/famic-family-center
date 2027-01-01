# Set up a family center

This guide starts with nothing: no Supabase account, maybe no server. You need a Linux or macOS computer with a terminal and about 20 minutes.

A family center is the small server your family's Famic apps talk to. One command sets it up, and the same command updates it later.

## Pick where it runs

| Option                                       | Cost                                               | Needs                                                                         | Good for                                        |
| -------------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------- |
| A Supabase project                           | Free plan; no server to keep                       | A Supabase account. Your own computer only for the setup and updates          | Most families. Start here.                      |
| A computer at home (Cloudflare or Tailscale) | Free (Cloudflare needs a domain, about $10 a year) | A machine that stays on, Docker, 2 GB of memory                               | You want the data at home                       |
| A VPS                                        | About $5 to $12 a month                            | A server with 2 GB of memory (512 MB does not work) and SSH access with a key | You want your own server and calls through TURN |

A computer at home must stay on. While it sleeps or is off, nobody in the family can send messages or sync.

If you're unsure, pick the Supabase project.

## The install line

Every option starts with this line, run in a terminal on Linux or macOS (Windows isn't supported):

```
curl -fsSL https://famic.axonpack.dev/install.sh | bash
```

It checks curl and tar, installs Bun if it's missing, downloads the latest release and checks it, then asks where the center should run. Each step shows as one numbered line. If a step fails, it prints the reason and the fix. Run the same line again after fixing it; finished steps are skipped.

To see what it would change before it changes anything, run `curl -fsSL https://famic.axonpack.dev/install.sh | bash -s -- --dry-run`.

## Option 1: a Supabase project

### Make the project

1. Go to [supabase.com](https://supabase.com) and sign up. The free plan is enough.
2. Create a new project. Pick the region closest to your family.
3. Choose a database password and save it somewhere safe. You will type it during setup. If you lose it, reset it in Project Settings, Database.
4. Wait until the project says it is ready.

### Run the setup

Run this on your own laptop, not on a server, because the Supabase login opens a browser.

1. Run the install line above.
2. At "Where should your family center run?" pick "A Supabase project".
3. If the Supabase command line tool is missing, the setup installs it (with Homebrew on a Mac, with Bun elsewhere).
4. If you aren't logged in, the setup prints the sign-up link (in case you skipped the steps above) and your browser opens. Log in to Supabase and come back to the terminal when the page says you're done. You don't need to make an access token by hand. If you already have one, you can set `SUPABASE_ACCESS_TOKEN` before the line and the login is skipped.
5. Pick your project from the list. If you have none, it prints the create-project link with a reminder to pick a nearby region and keep the password. If it isn't listed, choose "Another project" and paste its ref, the 20 letters in the dashboard address `supabase.com/dashboard/project/<ref>`.
6. The setup turns off "Allow public access" in the project's Realtime settings. If Supabase refuses that, it prints the dashboard link, you switch the setting off, and press Enter.
7. Type the database password from before. It is hidden as you type, and the setup tries it against your project right away. If Supabase refuses it, you can type it again, up to three times. To skip the question, set `SUPABASE_DB_PASSWORD` first.
8. The setup asks if you have a call relay. Press Enter to say no, or see "Calls on a Supabase center" below.
9. Type your family's name. The center takes it too. It can't be "Famic".
10. Wait for the steps to finish. This takes a few minutes.

### Calls on a Supabase center

A call connects the two phones directly when their networks allow it. On many mobile networks they don't, and the call never connects. A relay (a TURN server) passes the call's audio and video along when a direct path fails.

A Supabase project can't run one, so the setup skips it unless you have one. Without a relay, calls work between phones on friendly networks and fail on others. Chat and everything else are unaffected. A VPS with its own address (Option 3) runs a relay for you, so this section is only for a Supabase center.

To add one:

1. Rent a small VPS with a public IP. It only relays calls, so the cheapest plan works. Open TCP and UDP 3478 and UDP 49160-49200 in its firewall.
2. On it, install Docker and make a secret: `openssl rand -hex 24`. Keep it.
3. Start coturn, with the server's public IP and the secret filled in:

```
docker run -d --restart unless-stopped --network host coturn/coturn:4.7 \
  --log-file=stdout --no-cli --no-tls --no-dtls --fingerprint \
  --use-auth-secret --static-auth-secret=<secret> --realm=<server ip> \
  --listening-port=3478 --min-port=49160 --max-port=49200 \
  --external-ip=<server ip> --no-multicast-peers \
  --denied-peer-ip=0.0.0.0-0.255.255.255 --denied-peer-ip=10.0.0.0-10.255.255.255 \
  --denied-peer-ip=100.64.0.0-100.127.255.255 --denied-peer-ip=127.0.0.0-127.255.255.255 \
  --denied-peer-ip=169.254.0.0-169.254.255.255 --denied-peer-ip=172.16.0.0-172.31.255.255 \
  --denied-peer-ip=192.168.0.0-192.168.255.255
```

4. Run the install line on your laptop. At "Calls work best with a relay (TURN). Do you have one?" answer yes, type the server's address (like `203.0.113.7` or `turn.example.com`), then paste the secret.

The setup saves both in `.hosted-<ref>.env` and sets them on your project. Run the line again to change them: it offers the saved host, and Enter keeps the saved secret. Answer no to go back to direct-only calls.

## Option 2: a computer at home

You need Docker. On Linux the setup installs it if it's missing and adds your user to the `docker` group. On a Mac, install Docker Desktop first and start it.

1. Run the install line on that computer.
2. Pick "This machine". The setup checks Docker and works out whether the internet can reach the machine directly.
3. Pick how phones reach it:
   - **Cloudflare Tunnel.** You need a domain on a Cloudflare account (the setup says so before it asks). The setup installs cloudflared, opens a login in your browser, asks for the hostname you want (for example `family.example.com`), creates the tunnel and its DNS record, and runs it beside the center.
   - **Tailscale Funnel.** You need Tailscale installed and logged in, with Funnel allowed for the machine. If it isn't allowed, the setup shows the Tailscale admin link to turn it on. You get a free `<machine>.ts.net` address.
4. Type your family's name.
5. Wait for the steps to finish. The first start downloads the images, which takes a few minutes.

A machine with a public IP also gets "Its own address". That is the VPS option below.

## Option 3: a VPS

Rent a server with 2 GB of memory running Ubuntu or Debian. Make sure you can log in with an SSH key (`ssh user@address` works without a password). On the provider's firewall, open ports 80 and 443, plus TCP and UDP 3478 and UDP 49160-49200 if you want calls.

There are two ways to run the setup.

**From your own computer.** Run the install line there, pick "A VPS I can SSH into" and type `user@host`. It checks the login, shows the server's system and CPUs, and runs the same line on the server. The server's questions come up in your terminal.

**On the server.** Log in over SSH and run the install line there. Pick "This machine".

Then:

1. Pick "Its own address, with a free certificate". The setup checks ports 80 and 443 are free.
2. Type a domain that points at the server, or press Enter to take the suggested `<server ip>.sslip.io`. That name is free and needs no domain purchase. If you use your own domain, add an A record for it pointing at the server first, and wait a minute.
3. Type your family's name.
4. Wait for the steps to finish.

## Join the family

The last step prints the owner invite as a QR code and a link, like `https://famic.axonpack.dev/join?f=<code>&i=<invite>`.

1. On your phone, scan the QR code or open the link. Install Famic if you haven't.
2. Sign up. The first person to use this invite becomes the family's owner and an admin, so don't share it.
3. Invite everyone else from inside the app.

If the center already has a family, the setup prints no invite. It prints the family link and a QR code instead. On a new phone, sign in to Famic with the same Google account, then open that link to reconnect.

## Update it later

Run the same install line again, on the computer you set it up from. It downloads a newer release if there is one, finds your center in the list ("Update ...") and updates it. The center's keys stay the same, so every phone stays joined.

## Lost your phone or your links?

Run the install line again, `curl -fsSL https://famic.axonpack.dev/install.sh | bash`, on the computer that set up the center. It finds your center and prints the family link and a QR code.

On your new phone, sign in to Famic with the same Google account you joined with. Then open the link, or go to Join your family, tap "Enter the address instead" and type the family center address the setup printed, like `https://abcd.supabase.co` or `https://family.example.com` (only the base address, Famic finds the rest). Famic puts you back in the family as you were, as owner and admin if you were before.

You don't need an invite to get back in. Anyone new still needs an invite from someone in the family.

### Can't sign in because your account has no Google account

If you joined with a username and password before Famic moved to Google sign-in, your account has no Google account, so you can't sign in. Run the install line again on the computer that set up the center. It lists everyone in this state and asks whether to make a sign-in link for one of them. Open that link on your phone and sign in with Google. The Google account you use becomes your sign-in, and you keep your family, your role and your data. The link works once and ends after 7 days.

Children's profiles never show in that list, since children don't sign in with Google. If you already made a second, empty account with your Google account, delete it first (Settings, Account, Delete account), then use the link.

## Back up the center's folder

The setup keeps the center's secrets in `~/famic-center` (set `FFC_HOME` to use another folder before you run the line). For a Supabase project they are in the file `.hosted-<ref>.env`. For a server they are in the `server` folder.

Copy this folder somewhere safe. If you lose it, the center gets new keys and every member must join again. Don't share it, because it holds the center's keys.

## If something goes wrong

Fix the problem and run the install line again.

| Message                                  | What to do                                                       |
| ---------------------------------------- | ---------------------------------------------------------------- |
| `Missing: curl` or `tar`                 | Install them, for example `sudo apt-get install -y curl tar`.    |
| `Bun's installer needs unzip.`           | `sudo apt-get install -y unzip`.                                 |
| `Cannot read the latest release`         | Check the internet connection.                                   |
| `Logging in to Supabase failed.`         | Run `supabase login`, then run the install line again.           |
| `Supabase refused that password.`        | Type it again, or reset it in Project Settings, Database.        |
| `That is not a project ref.`             | Use the 20 lowercase letters from the dashboard address.         |
| `Install the Supabase CLI: …`            | Install it (supabase.com/docs/guides/cli), then run again.       |
| `Docker with Compose is missing.`        | On a Mac install Docker Desktop and start it, then run again.    |
| `Port 443 is in use by …`                | Stop that program, or pick Cloudflare Tunnel or Funnel.          |
| `<name> points at … not <ip>.`           | Add an A record for it with your server's IP, wait, run again.   |
| `SSH can't log in to … with a key`       | Run `ssh-copy-id user@host`, then run again.                     |
| `Realtime refuses the center key. …`     | See [server.md](../apps/family-center/docs/server.md).           |
| `Reserving the owner invite failed: 401` | The functions run with an older setup token. Run the line again. |

The full reference for each target is in [deploy.md](../apps/family-center/docs/deploy.md) (Supabase project) and [server.md](../apps/family-center/docs/server.md) (a machine you control).
