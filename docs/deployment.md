# Deployment (single VPS)

Everything runs on one always-on Linux server with Docker Compose: Caddy (HTTPS) → Next.js dashboard + Go API/worker → PostgreSQL + TimescaleDB, with nightly backups. Your laptop is not involved once deployed.

```
Internet ──80/443──► caddy ──► web    (Next.js :3000)
                          └──► api    (Go :8080)   /api/*  /v1/*  /healthz  /readyz
                               worker (Go)         monitors, alerts
                               postgres            private, never published
                               backup              nightly pg_dump → ./backups
```

## 1. Server

- Ubuntu 24.04 LTS, at least 2 vCPU / 4 GB RAM (4 vCPU / 8 GB once Ollama is added), 40 GB+ disk.
- A DNS **A record** for your domain (e.g. `dp24x7.digitalpathshalanepal.com`) pointing at the server's IP.

## 2. Install Docker and the firewall

```bash
ssh root@SERVER_IP
apt update && apt upgrade -y
curl -fsSL https://get.docker.com | sh

ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw enable
```

Docker publishes ports past `ufw`, which is why the production Compose file publishes **only** Caddy's ports.

## 3. Get the code and configure

```bash
git clone https://github.com/Aayushpradhan88-js/dp-internal-24x7.git /opt/dp24x7
cd /opt/dp24x7
cp .env.production.example .env.production
chmod 600 .env.production
nano .env.production
```

Fill in:

- `DOMAIN` and `ACME_EMAIL`.
- `POSTGRES_PASSWORD`: generate with `openssl rand -hex 24`.
- `SESSION_SECRET`: generate with `openssl rand -hex 32`.
- The `SMTP_*` settings for your mail provider, including `SMTP_USERNAME` and `SMTP_PASSWORD` if it requires login.
- `AI_SERVICE_TOKEN`: generate with `openssl rand -hex 24`. Pick `OLLAMA_MODEL` to fit the server's RAM (see the comments in the file).

## 4. Start

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production ps
```

Order on startup: postgres (healthy) → `migrate` applies migrations and exits 0 → api + worker start → web → caddy obtains a Let's Encrypt certificate automatically.

## 5. Verify

```bash
curl https://YOUR_DOMAIN/readyz      # {"database":"up","status":"ready"}
```

Then open `https://YOUR_DOMAIN/login` in a browser.

### AI model (once)

Ollama starts with no model. Pull the one set in `OLLAMA_MODEL`. The download is several GB:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec ollama ollama pull qwen2.5:3b
docker compose -f docker-compose.prod.yml --env-file .env.production exec ai \
  python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/healthz').read())"
# {"status":"ok","ollama":"up","model":"qwen2.5:3b"}
```

Until a model is pulled, AI jobs are marked failed with "model is not pulled". Click **Regenerate** on the incident afterwards. Summaries are created automatically for incidents that resolve. Route tips are generated on request from the Performance page.

## Updating to a new version

```bash
cd /opt/dp24x7
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

New migrations run automatically through the `migrate` service before the API restarts. **Take a manual backup first** if the release contains migrations (see below).

## Logs

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production logs -f api worker
```

Logs are JSON and rotated (5 × 10 MB per container).

## Backups

The `backup` service writes a compressed `pg_dump` every night to `/opt/dp24x7/backups/` and keeps 7 daily, 4 weekly and 6 monthly copies.

- **Back up right now:** `docker compose -f docker-compose.prod.yml --env-file .env.production exec backup /backup.sh`
- **Copy backups off the server.** A backup on the same disk is lost with the disk. Use `rclone` to object storage (Backblaze B2, Cloudflare R2, S3), or `rsync` to another machine, from a daily cron job.

### Restore (tested)

```bash
C=dp-24x7-postgres-1
docker cp backups/last/dp-YYYYMMDD-HHMMSS.sql.gz $C:/tmp/restore.dump
docker exec -it $C sh -c '
  psql -U dp -d postgres -c "CREATE DATABASE dp_restore" &&
  psql -U dp -d dp_restore -c "CREATE EXTENSION IF NOT EXISTS timescaledb" -c "SELECT timescaledb_pre_restore()" &&
  pg_restore -U dp -d dp_restore --no-owner /tmp/restore.dump;
  psql -U dp -d dp_restore -c "SELECT timescaledb_post_restore()"'
```

Inspect `dp_restore`. To make it live, stop `api` and `worker`, rename the databases (`ALTER DATABASE dp RENAME TO dp_old; ALTER DATABASE dp_restore RENAME TO dp;`), then start them again. Practise a restore at least once before you need it.

## Security checklist

- [ ] Only ports 22, 80 and 443 open (`ufw status`).
- [ ] SSH key login only (`PasswordAuthentication no` in `/etc/ssh/sshd_config`).
- [ ] `.env.production` is `chmod 600` and never committed.
- [ ] Backups are copied off the server.
- [ ] Automatic security updates: `apt install unattended-upgrades`.
