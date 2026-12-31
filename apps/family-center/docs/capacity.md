# How many people a small server holds

Measured on 2026-12-31 on an AWS Lightsail instance in Mumbai on the $5 plan: 512 MB of memory (412 MB usable), 2 burstable vCPUs, 20 GB SSD, Ubuntu 24.04, deployed with `ffc deploy --server` and Caddy.

## Result: 512 MB doesn't run the full stack

The stack never became usable on this plan, so no load test ran against it.

- With the full Supabase stack the machine swapped until the disk was the bottleneck: load average 11 to 15, 93 to 96% of CPU time waiting on I/O, and SSH taking a minute to answer.
- `ffc` now leaves out what the center never uses (the pooler, PostgREST, imgproxy, and Studio below 2 GB). That cut about 150 MB. The rest still needed about 800 MB counting swap: realtime about 205 MB, storage 95 MB, Postgres 90 MB, the functions 50 MB, the gateway 30 MB, auth 20 MB, Caddy 10 MB, coturn 6 MB, and about 100 MB for Docker and the system.
- Compressed swap in memory (zram, about 5 to 1) didn't help for long. After an hour of swapping the instance had spent its CPU burst credits, and Lightsail held it at its baseline: 95% steal time. `docker compose up --wait` then failed because storage and realtime missed their health checks, before the migrations ran.

coturn alone runs fine on it (6 MB, no measurable CPU at rest).

## The lite center fits

The lite center (see [server.md](server.md#the-lite-center)) is the same code in one process, with Postgres, Caddy and coturn from the system's packages. Measured on 2026-12-31 on a Mac, not yet on the Lightsail box:

| What                                                                                        | Memory                                 |
| ------------------------------------------------------------------------------------------- | -------------------------------------- |
| The center at rest (compiled, `--smol`)                                                     | 27 to 53 MB                            |
| The center with 300 open sockets, after 400 sends and pulls                                 | 99 to 118 MB                           |
| The center while two 25 MB uploads are held at once (a third gets 503)                      | about 215 MB, back to 67 MB after 30 s |
| Postgres tuned for lite, all processes                                                      | about 38 MB                            |
| Ubuntu 24.04 container limited to 512 MB, center and Postgres together, at rest             | about 70 MB                            |
| The same container under the load above, with 10 sign-ups                                   | about 210 MB at the peak, no OOM       |
| The whole lite server in that container (systemd, Caddy, coturn, Postgres, center), at rest | about 75 MB                            |

A password sign-in costs 64 MB of memory for a moment (scrypt), so several at once are the biggest spikes; Google sign-in has no such cost. The load test on the real 512 MB box is still to come.

## What to use instead

- On 512 MB or 1 GB, the lite center. `ffc` picks it on its own below 1.5 GB.
- Lightsail's 2 GB plan, or any VPS with 2 GB, for the full stack. 1 GB should fit the trimmed stack, but with little room for traffic or updates, so `ffc` installs lite there unless you pass `--edition full`.
- A Supabase project on the Free plan, if you don't need calls through your own TURN server.

## Calls through TURN

A relayed call passes every packet through the server twice, in and out. Per 1:1 call where both phones relay:

| Call                           | Server traffic | Per hour |
| ------------------------------ | -------------- | -------- |
| Voice, about 100 kbps each way | 0.4 Mbps       | 0.18 GB  |
| Video, about 1 Mbps each way   | 4 Mbps         | 1.8 GB   |

Most calls connect directly and never touch TURN; the relay is for networks that block that, such as mobile carriers with CGNAT. The limits on a small instance are its sustained network bandwidth and the plan's monthly transfer, which Lightsail counts in both directions. These are estimates from the plan's figures, not measured:

- A burstable instance of this size sustains roughly 30 Mbps, which is about 75 relayed voice calls or 7 relayed video calls at once.
- 1 TB of transfer a month (the $5 plan) is about 550 hours of relayed video or 5,500 hours of relayed voice.

## Running the load test

`load-test/` in the repo root holds the test. It hasn't been run yet, because no small server got the center up.

1. Seed members on the server (never one people use): `docker exec -i supabase-db psql -h localhost -U postgres -d postgres -v n=500 < load-test/seed.sql > members.txt`, then copy `members.txt` to the machine that runs the test.
2. Run `bun load-test/run.ts <host> members.txt 10,50,100,250,500 90`. Each member keeps a realtime socket on its device topic, sends a direct message every 10 to 30 seconds, and pulls and acks when it's nudged. Each step prints the sends, p50 and p95 send time, errors, 429s and nudges. It stops when p95 passes 1 s or errors pass 1%.
3. Watch the server with `docker stats` and `free -m`.
4. Remove the members with `load-test/cleanup.sql`.

All simulated members share the test machine's address, so the per-address limit (3,000 requests a minute) caps one test machine at about 300 to 400 members. Past that, the 429s are the limit, not the server.
