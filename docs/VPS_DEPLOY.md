# Sayina Backend VPS Deployment Guide (CyberCircuit Ubuntu 24.04)

This guide deploys the **Sayina Node/Express API**, **PostgreSQL 16**, **Redis 7**, and **Caddy (automatic Let's Encrypt HTTPS)** onto your CyberCircuit `EPYC Pulse` VPS (`91.98.216.231`).

- **API URL:** `https://api.sayina.co.za`
- **Web App (Vercel):** `https://sayina.co.za` (and `https://www.sayina.co.za`)
- **Document & Backup Storage:** AWS S3 (`af-south-1` Cape Town, AES-256)
- **Transactional Emails:** Resend HTTP API
- **Company Email / DNS:** Keep your existing domain DNS in **CyberCircuit cPanel → Zone Editor** (nameservers at Axxess already point to `ns1za`–`ns4za.cybercircuit.co.za`) and keep your existing cPanel MX/email records untouched.

---

## Step 1 — Point `api.sayina.co.za` at your VPS (CyberCircuit cPanel Zone Editor)

Since `sayina.co.za` nameservers at Axxess already point to `ns1za`–`ns4za.cybercircuit.co.za`, manage DNS inside **CyberCircuit cPanel → Zone Editor → Manage (`sayina.co.za`)**.

- `sayina.co.za` (`76.76.21.21`) and `www.sayina.co.za` (`cname.vercel-dns.com`) already point to **Vercel**.
- Add this `A` record (**do not delete or modify your MX, SPF, or other cPanel records**):

| Type | Host / Name | Value / Points To | TTL |
| --- | --- | --- | --- |
| `A` | `api` | `91.98.216.231` | `300` (or default) |

- If you use `@sayina.co.za` email on cPanel, make sure `mail.sayina.co.za.` is an `A` record pointing to your cPanel IP (`136.243.116.83`), not a `CNAME` to `sayina.co.za` (Vercel).

Wait a few minutes, then check propagation from PowerShell or your terminal:

```bash
nslookup api.sayina.co.za
```

It should return `91.98.216.231`.

> Caddy will only be able to issue the automatic HTTPS certificate once `api.sayina.co.za` resolves to `91.98.216.231`.

---

## Step 2 — Set up AWS S3 (`af-south-1` Cape Town)

1. Open the AWS Console and switch the region to **Africa (Cape Town) `af-south-1`**.
2. Go to **S3 -> Create bucket**:
   - Bucket name: e.g. `sayina-documents-prod` (must be globally unique)
   - Block **all** public access: **ON**
   - Bucket Versioning: **Enabled**
   - Default encryption: **SSE-S3 (AES-256)**
3. Go to **IAM -> Users -> Create user** (e.g. `sayina-api-s3`):
   - Attach an inline policy granting `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:HeadObject`, and `s3:ListBucket` **only** on `arn:aws:s3:::sayina-documents-prod` and `arn:aws:s3:::sayina-documents-prod/*`.
   - Create an **Access Key** and save `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` for Step 6.

---

## Step 3 — Set up Resend (Transactional Emails)

1. In [Resend](https://resend.com), add the domain `sayina.co.za`.
2. Add the DNS verification records Resend gives you in **CyberCircuit cPanel → Zone Editor** (these coexist safely with your cPanel MX records).
3. Create a **Sending** API key and save it as `RESEND_API_KEY`.

---

## Step 4 — Initial Server Setup & Security Hardening

Connect to your VPS from PowerShell / Terminal (or use the CyberCircuit **Web Console**):

```bash
ssh root@91.98.216.231
```

### 4.1 Update system, configure firewall, fail2ban, and 2 GB swap

```bash
apt update && apt upgrade -y
apt install -y ufw fail2ban git curl ca-certificates

# Firewall: only SSH, HTTP, and HTTPS
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

# Enable fail2ban to block SSH brute-force attempts
systemctl enable --now fail2ban

# Add 2 GB swap (safety net for 4 GB RAM VPS during PDF / LibreOffice bursts)
fallocate -l 2G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

### 4.2 Switch to SSH key login (recommended)

On **your local Windows PC** (PowerShell), if you don't already have an SSH key:

```powershell
ssh-keygen -t ed25519 -C "sayina-vps"
type $env:USERPROFILE\.ssh\id_ed25519.pub
```

Copy the printed line, then on the **VPS**:

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
echo "PASTE_YOUR_PUBLIC_KEY_HERE" >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

Test logging in from a **second** terminal (`ssh root@91.98.216.231`) without a password. Once confirmed working, disable password SSH login:

```bash
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin.*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config
systemctl restart ssh
```

---

## Step 5 — Install Docker & Clone Sayina

On the **VPS**:

```bash
# Install official Docker Engine + Compose plugin
curl -fsSL https://get.docker.com | sh
docker --version
docker compose version

# Clone your repository into /opt/sayina
mkdir -p /opt/sayina
git clone -b feature/mobile-polish https://github.com/Legacyadmin25/sayina.git /opt/sayina
cd /opt/sayina
```

*(If the repo is private, create a GitHub Personal Access Token or deploy key first.)*

---

## Step 6 — Create Production `.env` & Generate Secrets

Generate four strong random secrets:

```bash
echo "JWT_SECRET=$(openssl rand -hex 32)"
echo "JWT_REFRESH_SECRET=$(openssl rand -hex 32)"
echo "DB_PASSWORD=$(openssl rand -hex 24)"
echo "REDIS_PASSWORD=$(openssl rand -hex 24)"
```

Copy the template and edit it:

```bash
cp .env.example .env
nano .env
```

Set these key values in `.env`:

- `NODE_ENV=production`
- `API_URL=https://api.sayina.co.za`
- `APP_URL=https://sayina.co.za`
- `CLIENT_URL=https://sayina.co.za`
- `ASSET_BASE_URL=https://sayina.co.za`
- `DB_USER=sayina`
- `DB_NAME=sayina`
- `DB_PASSWORD=` *(paste generated secret)*
- `DB_SSL=false` *(internal Docker network)*
- `REDIS_PASSWORD=` *(paste generated secret)*
- `JWT_SECRET=` & `JWT_REFRESH_SECRET=` *(paste generated secrets)*
- `AWS_REGION=af-south-1`
- `S3_BUCKET=sayina-documents-prod`
- `AWS_ACCESS_KEY_ID=` & `AWS_SECRET_ACCESS_KEY=`
- `ALLOW_LOCAL_STORAGE=false`
- `RESEND_API_KEY=` & `EMAIL_FROM=Sayina <no-reply@sayina.co.za>`
- `BULKSMS_USERNAME=`, `BULKSMS_API_KEY=`, `BULKSMS_FROM=Sayina`
- `PAYFAST_MERCHANT_ID=`, `PAYFAST_MERCHANT_KEY=`, `PAYFAST_PASSPHRASE=`
- `PAYFAST_SANDBOX=false` *(keep `true` only during sandbox testing)*
- `PAYFAST_NOTIFY_URL=https://api.sayina.co.za/api/v1/webhooks/payfast`
- `CORS_ORIGIN=https://sayina.co.za,https://www.sayina.co.za,https://app.sayina.co.za`

Lock down `.env` file permissions:

```bash
chmod 600 .env
```

> Note: `docker-compose.yml` automatically overrides `DB_HOST=postgres`, `REDIS_HOST=redis`, `DB_SSL=false`, and clears `DATABASE_URL`/`REDIS_URL` inside the `api` container so it connects directly to the bundled private Postgres and Redis containers. Neither Postgres nor Redis is exposed to the public internet.

---

## Step 7 — Start the Stack & Verify

```bash
cd /opt/sayina
docker compose up -d --build
```

Check container status (all 4 should show `Up` / `healthy`):

```bash
docker compose ps
docker compose logs -f api
```

Verify the live HTTPS endpoints (from the VPS or your local PC):

```bash
curl https://api.sayina.co.za/health
curl https://api.sayina.co.za/api/v1/db-health
```

Expected responses:
- `/health`: `{"status":"healthy", ...}`
- `/api/v1/db-health`: `{"status":"connected","message":"Database connection is healthy"}`

*(Optional)* Check Caddy certificate logs if HTTPS is still provisioning:

```bash
docker compose logs -f caddy
```

---

## Step 8 — Configure Vercel Frontend (`sayina-web`)

In your Vercel project settings -> **Environment Variables**, set:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://api.sayina.co.za` |
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.sayina.co.za/api/v1` |
| `BACKEND_URL` | `https://api.sayina.co.za` |

Redeploy Vercel so the updated defaults and env vars take effect.

---

## Routine Maintenance & Redeploys

### Deploy a new code update

```bash
cd /opt/sayina
git pull
docker compose up -d --build api
```

The `api` container runs `npx knex migrate:latest --env production` automatically on startup before starting Express.

### Useful commands

```bash
docker compose ps                       # Container status
docker compose logs --tail=100 api      # Recent API logs
docker compose logs --tail=100 caddy    # HTTPS / reverse proxy logs
docker compose restart api              # Restart API after editing .env
```

### One-off admin database backup check

After signing in as an admin, or via `curl` with an admin JWT:

```bash
curl -X POST https://api.sayina.co.za/api/v1/admin/backup \
  -H "Authorization: Bearer YOUR_ADMIN_JWT"
```

Automated daily backups also run via `backupScheduler.js` and upload encrypted JSON snapshots to your `af-south-1` S3 bucket.
