# Deploying Mirador on a server

Mirador runs as one Docker container on any Linux host you can reach with ssh. It listens on `127.0.0.1` only, so you put HTTPS in front of it: a Tailscale Service, or your own reverse proxy. Devices need HTTPS for the app to install. Other apps on the host are never touched: Mirador has its own compose project, container, port, directory and HTTPS name.

## Once

1. **Profile.** Copy `.mirador-deploy.example` to `.mirador-deploy` in the repository root and fill it in: the ssh alias, the root directory (ending in `/mirador`), a free port, the HTTPS address, the UID and GID that own the root (`id` on the server).
2. **Root helper**, if Docker needs root there. Copy `deploy/deploy-mirador` to the server and install it from the deploy account:

   ```sh
   ssh server 'cat > /tmp/deploy-mirador' < deploy/deploy-mirador
   ssh -t server 'sudo sh /tmp/deploy-mirador --install /path/to/mirador && rm /tmp/deploy-mirador'
   ```

   This installs `/usr/local/sbin/deploy-mirador` and a sudoers rule that lets the deploy account run that one file without a password. It acts only on the compose project `mirador`, the container `mirador` and the Tailscale Service `svc:mirador`.
3. **HTTPS with a Tailscale Service** (Tailscale 1.86 or later, the server a tagged node). It gives Mirador its own hostname and its own 443:
   - admin console → **Services** → **Define a Service**: name `mirador`, port `443`;
   - **Access controls**: grant `autogroup:member` → `svc:mirador`, port 443;
   - after the first deploy: `ssh server sudo -n deploy-mirador configure-https <port>`. It adds only the `svc:mirador` mapping and never resets Serve;
   - approve the server as the service's host on the **Services** page.

   Define the service in the console **before** running `configure-https`. If the host advertised it earlier, run `sudo tailscale serve clear svc:mirador` on the server (it removes only Mirador's mapping), then `configure-https` again.
4. **The Git backup** (optional, recommended). Create a private repository, empty, and a fine-grained token that may read and write only its contents. Put the token in a local file as `MIRADOR_BACKUP_TOKEN=…`, and set `MIRADOR_BACKUP_REPO` (the https address) and `MIRADOR_BACKUP_TOKEN_FILE` in the profile. `deploy` copies the token into the server's `mirador.env`, mode 600. When the token expires, renew it, update the file and deploy again.
5. **The Protomaps key** (optional). Create Protomaps' free key for non-commercial use, limited to the app's address, and put it in a local file as `MIRADOR_PROTOMAPS_KEY=…`; set `MIRADOR_PROTOMAPS_KEY_FILE` in the profile (a relative path is from the repository). `deploy` copies it into `mirador.env`, and the server hands it to signed-in devices, which ask Protomaps directly. Without it the map offers only OpenFreeMap. `mirador serve` reads it too.
6. **A contact for Wikimedia** (optional, recommended). Wikipedia and Wikimedia Commons answer 200 questions a minute from a program that says how to reach its owner, and 10 from any other; looking for one picture takes about three. Set `MIRADOR_CONTACT` in the profile to an email address, a web page or a Wikimedia user name. It is sent to Wikimedia only.
7. **The keys for looking up details** (optional). Put `GEMINI_API_KEY=…` (Google AI Studio; a small model reads places' own sites) and `GOOGLE_MAPS_API_KEY=…` (Google Cloud, with billing on, limited to "Places API (New)", and a daily quota of about 50 requests as a second safeguard) into `.env` in the repository, or into a file that `MIRADOR_LOOKUP_KEYS_FILE` names. `deploy` copies them into `mirador.env`. Without a key its source is off. Google gives 1,000 of these calls a month for free: the server makes at most 900, and `mirador serve` on this computer 40.

## Every time

```sh
bin/mirador deploy        # build the app here (needs Node), rsync the code to ROOT/app, write mirador.env, rebuild, wait for /health
bin/mirador status        # the container, the dataset, the counts, the newest snapshot, the last backup
bin/mirador logs          # the container's recent log
```

The first command that needs the API signs this computer in by itself: it asks the helper for a pairing code and exchanges it for a token, kept in `.mirador-token` (git-ignored).

**Signing in a device:** `bin/mirador device add iPad` prints a code of six letters and digits, valid for 10 minutes. Open Mirador's address on the device, install it (iPhone and iPad: Share, Add to Home Screen; Android: Install app), open the installed app, and type the code there. `bin/mirador device list` shows the devices, `bin/mirador device revoke iPad` signs one out.

## What is where

| On the server | Holds | In a backup |
|---|---|---|
| `ROOT/data/mirador.db` | the database | snapshots, Git |
| `ROOT/data/google-calls.json` | how many calls were made to Google in each month. Don't delete it: the count would start again | no |
| `ROOT/files/` | pictures and route files, by checksum | Git |
| `ROOT/maps/` | the map areas that were cut for the devices | no, they can be cut again |
| `ROOT/snapshots/` | copies of the database | only on this server |
| `ROOT/backup/` | the Git backup's working copy | can always be fetched again |
| `ROOT/mirador.env` | settings, the backup token and the keys (mode 600) | no |
| `ROOT/app/` | the code, replaced by each deploy | the repository |

**Snapshots** are taken by the server itself: at every start (so before every update; the newest 5 are kept), daily at 03:00 server time when something changed (the newest 14, and the first of each of the last 12 months), and on request (`bin/mirador snapshot`, never pruned). **The Git backup** runs nightly at 03:30 when something changed, or now with `bin/mirador backup`. `bin/mirador status` says when it last ran, and why it failed if it did; a failed run is tried again an hour later.

## Restoring

**A snapshot, on the server:**

```sh
bin/mirador snapshots                  # pick one
bin/mirador restore mirador-20270105T030000Z-daily-s1.db
```

The helper stops the container, the restore saves the present database as a `before-restore` snapshot, puts the chosen one in place with a **new dataset id**, and the container starts again. Devices stay signed in. Because the dataset id changed, every device stops syncing and asks, under Settings and sync: put back what the server is missing, or use the server's version. It lists the difference first and can save a copy; nothing is overwritten by itself. A wrong restore is undone by restoring the `before-restore` snapshot.

**From the Git backup**, when the server's disk is lost:

```sh
git clone <backup repository> /tmp/mirador-backup
MIRADOR_TARGET=local MIRADOR_ROOT=/tmp/restored bin/mirador restore --git /tmp/mirador-backup
```

This builds a new database from the record files, with a new dataset id, and copies the pictures and route files. The history of changes isn't in it: `git log` on a record's file holds it. Then copy `/tmp/restored/data/mirador.db` and `/tmp/restored/files/` into `ROOT/data/` and `ROOT/files/` on the server, with the container stopped (`ssh server sudo -n deploy-mirador down`), and deploy.

**Undoing a mistake is not a restore.** A deleted place, a wrong edit or a bad import is undone with `bin/mirador undo CHANGE` (`bin/mirador changes` lists them). Records are never erased, so nothing is lost and no device needs to ask.

## Moving to another server

1. Install Docker and the helper there (steps 1 and 2 above), with a profile for the new host.
2. Stop the old container (`ssh old sudo -n deploy-mirador down`), and copy `ROOT/data/`, `ROOT/files/` and `ROOT/snapshots/` to the new root, owned by the new UID and GID.
3. `bin/mirador deploy`, then `configure-https` on the new host, and approve it as the host of `svc:mirador` in the Tailscale console (remove the old host there).

The hostname stays the same, so installed apps keep working, and the dataset id doesn't change, so devices go on syncing as before. With another HTTPS name, every device would have to install the app again from the new address.
