# Docker test environment

The whole game on this PC, wired the way the VPS is wired: Caddy in front, the web
client, the admin portal, the game server and PostgreSQL behind it, one container each.
Nothing reaches the VPS before it works here.

It contains test data only. The accounts come from `deploy/docker.seed.json`, the
settings from `deploy/docker.env.example`. No production data, no production secrets.

## Commands

Run them from the repository root. Docker Desktop must be running.

| Command | What it does |
|---|---|
| `npm run cup:up` | Builds the images, starts everything, waits until every service is healthy, seeds the test accounts. Safe to run again: it rebuilds only what changed and seeds nothing twice. `CLASSIC_MODE=on` before it turns Classic Domino on, `CLASSIC_FIVES=on` both Classic Domino and All Fives. |
| `npm run cup:down` | Stops and removes the containers. The data stays. |
| `npm run cup:reset` | `cup:down`, then drops the database. The next `cup:up` starts empty and seeds again. |
| `npm run cup:near` | Brings the start of the Weekly Cup near: the cup that is open for registration starts at the first whole minute at least 20 seconds away (`npm run cup:near -- 90`: at least 90). Check-in opens at once. Can be run again for the next cup as soon as the one before is paid or refunded, with no reset between. Only this environment has it. |
| `npm run cup:fill` | Adds three test accounts to the current cup: with the six seeded ones, the nine a cup needs (`npm run cup:fill -- 10`: ten). Run after `cup:near` they are checked in too. Nobody can sign in to them and nobody plays for them: the server plays their seats. Only this environment has it. |
| `npm run cup:short` | Makes the running cup short: every stage that is not drawn yet plays one round (`npm run cup:short -- 3`: three). Run it after the cup has started. Only this environment has it. |
| `npm run cup:smoke` | Checks the running environment from the host, through Caddy. **The full run restarts the stack and drops the test database** (it proves that data survives `cup:down` + `cup:up` and does not survive `cup:reset`), and it uses up the cup: it brings its start near and lets the server cancel and refund it. |
| `npm run cup:smoke -- --quick` | The same checks without the restart and the reset. Leaves the data alone: the account it registers for the Weekly Cup (`cup_p4`) ends in the cup or out of it as it was found, with the same balance. |
| `npm run cup:smoke -- --cup` | Plays a whole cup to its payout and checks the money: 15 to 20 minutes. Needs a cup that is open for registration. Drops nothing. |

Logs and status work with plain Compose:

```bash
docker compose -f deploy/docker-compose.yml ps
docker compose -f deploy/docker-compose.yml logs -f server
```

The first `cup:up` takes a few minutes (three image builds). After that a start takes
seconds. A change under `apps/` or `packages/` rebuilds the images on the next `cup:up`;
a change to documents, tests or scripts does not (see `.dockerignore`).

## Addresses

| What | Address | Reachable from |
|---|---|---|
| Game (web client, `/ws`, server API) | `https://localhost:8443` | this PC and the LAN |
| Admin portal | `https://localhost:8444` | this PC only |
| Server health | `http://localhost:8480/health` | this PC and the LAN |
| Caddy's root certificate | `http://localhost:8480/caddy-root.crt` | this PC and the LAN |

Only Caddy publishes ports. The web client (3000), the admin portal (3001), the game
server (4000) and PostgreSQL (5432) listen inside the Compose network only, so they do
not collide with local development on those ports.

## Test accounts

`deploy/docker.seed.json` lists them, with their passwords. It is not in git: copy
`deploy/docker.seed.example.json` to it and choose local passwords. The accounts: `cup_owner`, `cup_phone`
and `cup_p1` to `cup_p4`. Use two different accounts to play from the PC and the phone
at the same time. To add an account, add it to the file and run `npm run cup:up`.

`cup:up` creates the accounts inside the `server` container with the server's own code
(`scripts/cup/seed.mjs`), so they are exactly what registering in the game produces,
including the 5 000 starting coins. On top of that every account gets `extraCoins` from
the seed file (95 000), once, so it can pay the Weekly Cup entry fee of 20 000 several
times. An account that has spent its coins gets them back with `npm run cup:reset`.

## Weekly Cup

The cup is on here (`CUP_MODE=on` in `deploy/docker.env.example`) and off everywhere
else. The web client has a switch of its own, set when it is built
(`NEXT_PUBLIC_CUP_MODE: "on"` in `deploy/docker-compose.yml`): a client built without
it shows nothing of the cup and never asks the server for it. The two go together. The server creates the cup of the next Saturday 10:00 (Riga time) when it starts.
The cup can be seen, registered for, withdrawn from and checked in to:
`GET /cup/current`, `POST /cup/register`, `/cup/withdraw`, `/cup/check-in`. At its
start time the server plays it by itself: with nine or more accounts checked in it
draws the tables and plays every stage to the end of the final; with fewer it cancels
the cup. Then it settles the money, within a second or two: a finished cup pays its
four finalists (50, 25, 15 and 10 of a hundred of the pool, which is the guarantee
and the fee of everyone who held a place, checked in or not), and a cancelled cup
returns every fee. From then on the next cup is the current one and takes
registrations, and `GET /cup/current` tells the cup that is over beside it, as `last`:
its places and prizes or the reason it was cancelled for, and its seed. The seed is
told only now; SHA-256 of its bytes is the commitment that was published at check-in.

Nobody has to wait for Saturday: `npm run cup:near` moves the start of the cup that is
open for registration to about a minute from now (`scripts/cup/near.mjs` changes that
one row of the test database; the server itself has no such switch). A whole cup still
takes its time: nine players are 7 rounds of heats and 40 rounds of the final, about
half an hour.

### A whole cup in twenty minutes

```bash
npm run cup:near -- 60     # the open cup starts in one to two minutes; check-in is open
npm run cup:fill           # three test accounts register and check in
#   ... register and check in the six seeded accounts, in the game or through the routes ...
#   ... wait for the start: the server log says "started with a field of 9" ...
npm run cup:short          # the final will be one round
docker compose -f deploy/docker-compose.yml logs -f server | grep "\[cup\]"
```

`cup:fill` makes its accounts for the current cup (`fill-2026-w51-01`, ...) with the
server's own code, gives each the coins for one fee, and registers and checks them in
through the cup's own service, so their fees are in the ledger like anyone's. Their
passwords are random and kept nowhere. Check-in exists only in the 15 minutes before
the start: run before `cup:near`, `cup:fill` only registers them; run again after it,
it checks them in.

`cup:short` changes the rounds of the stages that are not drawn yet. The stage a cup
starts with is drawn at the start instant, so it always plays its full length: with a
field of nine that is 7 rounds of heats, then a final of one round. A seat nobody
plays costs its table two move clocks of 30 seconds before the server takes it over,
at every table anew; that is most of the fifteen to twenty minutes.

### Cup after cup, and what it does to the ids

A cup is named after the week of its start by the schedule (`cup-2026-W51`), and it
keeps that id when `cup:near` moves its start. So a cup that was brought near and is
over has used up its week's id. The server then creates the cup of the following
week at once and opens it for registration, and that is the cup the next `cup:near`
moves. Each such run takes the id of one more week: after three cups on one evening
the current cup is the one of three weeks from now, with a start date to match, and
the ids run ahead of the calendar until `npm run cup:reset`. Nothing waits for those
weeks to come: when the real Saturday of a used-up week arrives, its cup is over
already and nothing happens. While a cup is being played or settled no cup is open
for registration, and `cup:near` says which cup it is waiting for.

`npm run cup:smoke` registers `cup_p4` through Caddy and checks the money: the balance
drops by exactly the fee, a second registration takes nothing, a withdrawal returns
the fee, and registering again is a second attempt with one fee held. These checks
need a cup that is still open for registration; from 15 minutes before the start
they are skipped with a message, until the next `cup:reset`.

The full run then proves that the server conducts the cup and returns its money: all
six seeded accounts register, `cup:near` brings the start near, three of them check
in, and at the start instant the server cancels the cup by itself, because fewer than
nine came, and refunds it. The smoke checks that all six balances are what they were
before the fee, that each account is told so, that the seed is revealed and is the one
committed to at check-in, that no answer held it before, that the next cup is current
and open, and that all of it is still so after the restart.

`npm run cup:smoke -- --cup` plays a whole cup instead, with nobody at the tables: the
six seeded accounts and three from `cup:fill` check in, the server starts the cup,
`cup:short` makes the final one round, and the smoke waits for the payout, saying
once a minute how far the cup is. While it waits, the six seeded accounts are
connected and only listen to their tables; a table that stands still writes nothing
to the server's log, so the smoke fails by itself when no table has said anything
for 90 seconds. Then it checks the places 1 to 4, that the prizes
split the pool, that every seeded account's balance changed by exactly the fee and
its prize, the revealed seed, and the next cup. It needs a cup that is open for
registration, and it leaves the database as the cup left it.

## The certificate warning

The environment uses HTTPS, like production, because the game needs it: without a
secure origin the browser gives no service worker (PWA) and no `crypto.randomUUID`
(Domino Slots), and the admin cookies are `Secure`.

The certificates come from Caddy's own local certificate authority, which no browser
trusts. So the browser shows a warning page first.

- **Quick way:** choose "Advanced", then "Proceed to localhost". The game works,
  multiplayer included. The service worker does not register (Chrome refuses it on a
  certificate it does not trust), so there is no PWA install and no offline cache.
- **Full way (PWA too):** make this PC trust Caddy's root certificate. Download
  `http://localhost:8480/caddy-root.crt` and run
  `certutil -user -addstore Root caddy-root.crt` (Chrome and Edge use the Windows
  store). To undo: `certutil -user -delstore Root "Caddy Local Authority - 2026 ECC Root"`.
  With a trusted certificate the service worker registers and activates. (Checked by
  telling a test Chrome to accept this certificate; the `certutil` step was not run.)

Trusting the root certificate means trusting whoever holds its private key. The key
lives in the Docker volume `domino-cup-caddy` on this PC. Remove the trust when the
testing is over.

The root certificate survives `cup:down` and `cup:reset`, so it is installed once. To
get a new one: `npm run cup:down`, then `docker volume rm domino-cup-caddy`.

## From a phone

The phone must be on the same Wi-Fi as this PC.

1. `npm run cup:up` prints the phone address, for example `https://192.168.0.20:8443`.
   It uses the address of the network interface that has the default route. To choose
   another one: set `CUP_LAN_IP=<address>` before `npm run cup:up`. `CUP_LAN_IP=off`
   turns the LAN address off.
2. On the phone, open `http://<LAN address>:8480/caddy-root.crt` and install the file
   as a trusted certificate:
   - **Android:** Settings, search for "CA certificate" (usually Security > Encryption
     and credentials > Install a certificate > CA certificate), choose the downloaded file.
   - **iPhone:** open the address in Safari and allow the download. Then Settings >
     Profile Downloaded > Install, and after that Settings > General > About >
     Certificate Trust Settings > turn the certificate on.
3. Open `https://<LAN address>:8443` and log in with a test account.

Without step 2, Android Chrome lets you tap through the warning as on the PC (no PWA).
Safari on iPhone is expected to refuse the game connection (`wss`) on an untrusted
certificate, so on an iPhone step 2 is needed.

If the PC gets a new address from the router, run `npm run cup:up` again: Caddy needs
a certificate for the new address. The root certificate on the phone stays valid.

**Not verified from this PC** (it needs the phone): that Windows Firewall lets the phone
in (an allow rule for Docker Desktop exists for this network profile), the certificate
installation steps above, and the game on the phone's browser. What is verified here:
the game origin answers on the LAN address with a certificate that is valid for that
address, `/ws` connects there, and the root certificate is served there
(`npm run cup:smoke` checks all three).

The web client is built with the WebSocket address `/ws` (relative), so one build
serves both `localhost` and the LAN address. This needs a browser from 2024 or later
(Chrome 125, Safari 17.3, Firefox 124). For an older phone, build with the absolute
address instead: `CUP_WS_URL=wss://<LAN address>:8443/ws npm run cup:up`, and then use
the LAN address on the PC too.

## How it differs from production

| | VPS | Docker test environment |
|---|---|---|
| Process manager | systemd, three units | Compose, one container per process, `restart: on-failure` |
| Listening | `127.0.0.1`, Caddy on the same host | `0.0.0.0` inside the container, Caddy in another container; ports not published |
| TLS | Let's Encrypt | Caddy's local certificate authority |
| Game origin | `https://<domain>` | `https://localhost:8443` (and the LAN address) |
| Admin origin | `https://admin.<domain>` | `https://localhost:8444`. Cookies do not see ports, so the admin cookies also reach the game origin on `localhost` |
| `NEXT_PUBLIC_MP_WS_URL` | `wss://<domain>/ws` | `/ws`. The browser resolves it to the same `wss://<host>/ws` |
| HSTS header | sent | removed by Caddy. With a trusted certificate it would force HTTPS on every `localhost` port for a year and break `http://localhost:3000` |
| `/health` | not routed | routed on the helper port 8480 only. The game origin has exactly the production path split |
| E-mail (Resend) | configured | not configured: password reset and the contact form are off |
| Admin login | password + e-mailed code | **not possible**: the server turns the admin API off when it cannot send e-mail. The portal page loads, `/admin/*` answers 404 |
| Chat translation | Google Cloud | off |
| Crawler log, `www` redirect | yes | no |
| HTTP/3 | Caddy's default | no: only TCP ports are published |
| Client address | the real one | every browser and phone arrives from the same Docker address. Limits that count per address count all of them together: 20 WebSocket connections, 20 logins per 5 minutes, 5 registrations per hour |
| Data | production | six seeded test accounts |
| Weekly Cup | off (`CUP_MODE` not set, client built without `NEXT_PUBLIC_CUP_MODE`), no `/cup/*` route in Caddy | on: server `CUP_MODE=on`, client built with `NEXT_PUBLIC_CUP_MODE=on`, `/cup/*` routed to the server |

The same in both: `NODE_ENV=production`, PostgreSQL 17, migrations run when the server
starts, `TRUST_PROXY=true` behind Caddy with the same `X-Forwarded-For` handling, the
route list of `deploy/Caddyfile.example` (`cup:smoke` fails if a production server
route is missing in `deploy/Caddyfile.docker`), production builds of both Next apps
(`next build` + `next start`), and `/metrics` closed on the game origin.

## What it does not prove

- **VPS resources.** The containers use this PC's CPU and memory, with no limits set.
- **The real network.** Everything is on one machine or one Wi-Fi: no latency, no
  packet loss, no mobile network, no real TLS certificate, no DNS.
- **E-mail, the admin login and chat translation**, which are off (see above).
- **Deployment.** `deploy.sh`, systemd and the live Caddy configuration are not part
  of this environment.

## Files

| File | Purpose |
|---|---|
| `deploy/docker-compose.yml` | The five services and their wiring |
| `deploy/Dockerfile` | Game server image (the existing one, unchanged) |
| `deploy/Dockerfile.web` | Web client and admin portal images (production builds) |
| `deploy/Caddyfile.docker` | Caddy: the production path split, with local certificates |
| `deploy/docker.env.example` | Test configuration, used as it is |
| `deploy/docker.seed.json` | Test accounts (local only; from `docker.seed.example.json`) |
| `scripts/cup/stack.mjs` | `cup:up`, `cup:down`, `cup:reset`, `cup:near`, `cup:fill`, `cup:short` |
| `scripts/cup/near.mjs` | Moves the start of the open cup; runs inside the `server` container |
| `scripts/cup/fill.mjs` | Adds test accounts to the current cup's field; runs inside the `server` container |
| `scripts/cup/short.mjs` | Shortens the stages of the running cup that are not drawn yet; runs inside the `server` container |
| `scripts/cup/seed.mjs` | Creates the test accounts; runs inside the `server` container |
| `scripts/cup/smoke.mjs` | `cup:smoke` |
| `scripts/cup/env.mjs` | Addresses and names the scripts share |

## When something is wrong

- **`cup:up` says a port is already in use:** something else uses 8443, 8444 or 8480.
  Stop that program. (The ports are written in `deploy/docker-compose.yml`,
  `deploy/Caddyfile.docker` and `scripts/cup/env.mjs`; they must stay the same in all three.)
- **A change to `deploy/Caddyfile.docker` seems ignored:** run `npm run cup:up`. It
  reloads Caddy, and stops with Caddy's error message if the file is not valid.
- **`cup:up` stops with "unhealthy":** `docker compose -f deploy/docker-compose.yml logs <service>`.
- **The seed says an account exists with another password:** the database is from an
  older seed. `npm run cup:reset`, then `npm run cup:up`.
- **`cup:near` says no cup is open for registration:** a cup is being played or
  settled; it names the cup and its state. The next cup opens when that one is paid
  or refunded. To start over at once: `npm run cup:reset`, then `npm run cup:up`.
- **`cup:fill` or `cup:short` says the file is not found:** the containers were started
  before these tools existed. `npm run cup:up` mounts them.
- **The server log says a cup is `STOPPED`:** its numbers did not fit, and it stays as
  it is until the server is restarted; the line says what did not fit. In this
  environment `npm run cup:reset` starts over.
- **The phone cannot connect:** check that the PC address is still the one `cup:up`
  printed, and that Windows Firewall allows Docker Desktop on this network.
