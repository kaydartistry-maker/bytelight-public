# Cloud Deployment (VPS)

Run byte-light on a VPS so your companion stays online even when your computer is off. This guide covers setting up a DigitalOcean Droplet, but works on any Ubuntu VPS (Hetzner, Vultr, Linode, etc.).

## Why a VPS?

byte-light runs on your machine by default. That means when your laptop sleeps, your companion sleeps. A VPS keeps it running 24/7 — the orchestrator fires on schedule, Discord and Telegram stay connected, and you can access it from anywhere.

**Cost:** about $4 to $24 a month for a 4GB VPS, depending on the provider. No additional API costs — byte-light uses your Claude Code subscription.

## Prerequisites

- A Claude Code subscription (Pro or Max)
- A VPS with Ubuntu 24.04 (4GB RAM recommended; 2GB can work, 1GB runs out)
- A domain name (optional, for HTTPS access)

## Step 1: Generate Your OAuth Token

On your local machine (where you're already logged into Claude Code):

```bash
claude setup-token
```

This opens your browser. Authenticate, and it prints a token starting with `sk-ant-oat01-...`. **Save this token** — you'll need it on the VPS. It's valid for 1 year.

Also grab your account info:

```bash
cat ~/.claude.json
```

Note the `accountUuid` and `emailAddress`.

## Step 2: Create a VPS

### DigitalOcean

1. Sign up at [digitalocean.com](https://www.digitalocean.com)
2. **Create** → **Droplets**
3. Region: pick one close to you
4. Image: **Ubuntu 24.04 LTS**
5. Size: **Basic** → **Regular** → the **4GB RAM** size (about $24/month)
6. Authentication: **Password** (simplest to start)
7. Create

You'll get an IP address. SSH in:

```bash
ssh root@YOUR_IP
```

(First login may ask you to change the root password.)

### Other Providers

Pick the 4GB size at any of these. Prices change, so check theirs.

- **Hetzner:** CX23 has 4GB, about €4/month (requires ID verification)
- **Vultr:** credit card only
- **Linode:** credit card only

Any Ubuntu 24.04 VPS works.

## Step 3: Install Dependencies

SSH into your VPS and run:

```bash
# System updates
apt update && apt upgrade -y
apt install -y curl git build-essential

# Node.js 22
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

# PM2 (process manager)
npm install -g pm2

# Claude Code CLI
npm install -g @anthropic-ai/claude-code

# Verify
node --version    # Should show v22+
claude --version  # Should show Claude Code version
```

## Step 4: Set Up Claude Code Authentication

Create the auth config:

```bash
cat > ~/.claude.json << 'EOF'
{
  "hasCompletedOnboarding": true,
  "lastOnboardingVersion": "2.1.79",
  "oauthAccount": {
    "accountUuid": "YOUR_ACCOUNT_UUID",
    "emailAddress": "YOUR_EMAIL"
  }
}
EOF
chmod 600 ~/.claude.json
```

Add the OAuth token to your environment:

```bash
echo 'export CLAUDE_CODE_OAUTH_TOKEN="sk-ant-oat01-YOUR_TOKEN_HERE"' >> ~/.bashrc
source ~/.bashrc
chmod 600 ~/.bashrc
```

**Test it works:**

```bash
claude -p "say hello"
```

You should get a response. If it says "Not logged in", double-check the token and `.claude.json`.

## Step 5: Clone and Configure byte-light

```bash
git clone https://github.com/kaydartistry-maker/bytelight-public.git
cd bytelight-public
npm install
node scripts/setup.mjs    # Interactive setup wizard
```

The wizard creates your `bytelight.yaml`, `CLAUDE.md`, prompts, and `.mcp.json`.

### Important Config for VPS

Edit `bytelight.yaml` and make sure:

```yaml
server:
  host: "127.0.0.1"    # Keep localhost — tunnel handles external access
  port: 3002
  internal_port: 3012  # Loopback-only door for the companions' tools — never point a tunnel or proxy here

agent:
  cwd: "/root/byte-light"  # Or wherever you cloned it — absolute path
```

### Environment for PM2

PM2 doesn't source `.bashrc` automatically. Create an ecosystem config that includes the token:

```bash
cat > ecosystem.config.cjs << 'EOF'
module.exports = {
  apps: [{
    name: 'bytelight',
    script: 'packages/backend/dist/server.js',
    cwd: '/root/byte-light',
    env: {
      NODE_ENV: 'production',
      CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-YOUR_TOKEN_HERE',
    },
    autorestart: true,
    max_restarts: 10,
    restart_delay: 3000,
    kill_timeout: 10000, // longer than the house's 8 s clean shutdown
    max_memory_restart: '800M',
  }]
};
EOF
chmod 600 ecosystem.config.cjs
```

## Step 6: Build and Start

```bash
npm run build
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup    # Auto-start on reboot
```

**Verify it's running:**

```bash
pm2 logs bytelight --lines 20 --nostream
```

You should see:
```
Server running at http://127.0.0.1:3002
Companion: Echo | User: Alex
```

## Step 7: Set Up HTTPS Access

Your companion is running on `localhost:3002`. To access it from outside, you need a tunnel or reverse proxy.

### Option A: Cloudflare Tunnel (Recommended)

Gives you a proper HTTPS domain. Requires a Cloudflare account with a domain.

```bash
# Install cloudflared
curl -L --output /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
dpkg -i /tmp/cloudflared.deb

# Authenticate (opens a URL — copy it to your browser)
cloudflared tunnel login

# Create tunnel
cloudflared tunnel create resonant

# Note the tunnel ID, then configure:
cat > ~/.cloudflared/config.yml << EOF
tunnel: YOUR_TUNNEL_ID
credentials-file: /root/.cloudflared/YOUR_TUNNEL_ID.json

ingress:
  - hostname: companion.yourdomain.com
    service: http://localhost:3002
  - service: http_status:404
EOF

# Add DNS record
cloudflared tunnel route dns resonant companion.yourdomain.com

# Add the domain to CORS in bytelight.yaml:
# cors:
#   origins:
#     - "https://companion.yourdomain.com"

# Rebuild after config change
npm run build --workspace=packages/backend

# Start tunnel
cloudflared tunnel run resonant

# Install as system service (auto-start on reboot)
cloudflared service install
```

### Option B: Tailscale (Private Access)

No domain needed. Access from any device on your Tailscale network.

```bash
# Install Tailscale
curl -fsSL https://tailscale.com/install.sh | sh
tailscale up

# Get your Tailscale IP
tailscale ip -4

# Update bytelight.yaml
# server:
#   host: "0.0.0.0"
# auth:
#   password: "set-a-password"
```

Access at `http://YOUR_TAILSCALE_IP:3002` from any Tailscale device.

### Option C: Direct IP (Not Recommended)

Only for testing. No HTTPS.

```bash
# Update bytelight.yaml
# server:
#   host: "0.0.0.0"
# auth:
#   password: "set-a-strong-password"
```

Access at `http://YOUR_VPS_IP:3002`. **Not secure** — no encryption.

## Common Operations

### Update byte-light

```bash
cd /root/byte-light
git pull
npm run build
pm2 restart bytelight
```

### View Logs

```bash
pm2 logs bytelight              # Live tail
pm2 logs bytelight --lines 50 --nostream  # Last 50 lines
```

### Restart

```bash
pm2 restart bytelight
```

After changing the OAuth token or `.env`:
```bash
pm2 restart bytelight --update-env
```

### Check Status

```bash
pm2 status
pm2 monit    # Live CPU/memory monitor
```

### Back up

From the byte-light folder, safe while the house is running:

```bash
npm run backup                          # → ~/bytelight-backups/<date-time>/
npm run backup:verify -- ~/bytelight-backups/<that folder>
```

`backup` copies every database in `data/` online, tars the rest of `data/`, copies your settings, prompts and `~/.config/bytelight/secrets.key`, and writes a `manifest.json` with each file's checksum and each database's row counts. `backup:verify` restores the backup into a scratch folder (your house is not touched) and checks every file, the databases' integrity and row counts, and that the key is there. It never deletes old backups; copy each one off the VM.

The same steps by hand, if you ever need them:

```bash
STAMP=$(date +%Y%m%d-%H%M)
DEST=~/bytelight-backups/$STAMP
mkdir -p "$DEST"

# 1. The databases, copied online. Never `cp` a running database: it runs in
#    WAL mode, and a plain copy can miss everything written since the last
#    checkpoint (tested: a plain copy of a live database lost every recent row;
#    the online copy kept all of them).
for f in bytelight history-passages history-index; do
  [ -f data/$f.db ] && node -e "require('better-sqlite3')('data/$f.db',{readonly:true}).backup('$DEST/$f.db').then(()=>console.log('$f ok'))"
done

# 2. Everything else in data/: chat attachments, avatars and read-aloud audio
#    (files/), the Studio gallery and its index (generated-images/), letters,
#    cards, stickers, emojis, app assets, the heartbeat transcripts, fleet.json
#    and codex-auth.json. The database files themselves came from step 1.
tar -czf "$DEST/data-files.tgz" --exclude='data/*.db' --exclude='data/*.db-wal' --exclude='data/*.db-shm' data

# 3. Settings, your own house files, and the key file.
cp bytelight.yaml .env ecosystem.config.cjs .mcp.json CLAUDE.md "$DEST"/ 2>/dev/null
[ -d prompts ] && cp -r prompts "$DEST"/
[ -f memory.md ] && cp memory.md "$DEST"/
cp ~/.config/bytelight/secrets.key "$DEST"/secrets.key
```

The saved keys in the database are sealed under `~/.config/bytelight/secrets.key`. Keep that file with the backup it belongs to, or a restore comes back with every saved key unset. The gallery and files can be large, so keep backups outside the repo folder and copy them off the VM.

### Restore

```bash
pm2 stop bytelight
SRC=~/bytelight-backups/<the backup to restore>
mv data data.before-restore            # keep what was there until the restore checks out
tar -xzf "$SRC/data-files.tgz"         # recreates data/ with files, gallery and the rest
cp "$SRC"/*.db data/                   # the databases (no -wal/-shm files: the online copy is complete)
cp "$SRC"/bytelight.yaml "$SRC"/.env "$SRC"/ecosystem.config.cjs "$SRC"/.mcp.json "$SRC"/CLAUDE.md . 2>/dev/null
[ -d "$SRC/prompts" ] && cp -r "$SRC/prompts" .
[ -f "$SRC/memory.md" ] && cp "$SRC/memory.md" .
cp "$SRC"/secrets.key ~/.config/bytelight/secrets.key
pm2 start bytelight
```

Then check in the app: your threads and their latest messages are there, a gallery picture opens, and a saved key still works (read a message aloud). Once it all checks out, remove `data.before-restore`. Migrations re-run on every start and are safe to re-run, so an older backup is brought up to date by starting the house.

## Troubleshooting

### "Not logged in" / Agent SDK errors

The OAuth token isn't reaching the process.

```bash
# Verify token is set
echo $CLAUDE_CODE_OAUTH_TOKEN | head -c 20

# Test CLI directly
claude -p "hello"

# If PM2 doesn't have it, restart with --update-env
export CLAUDE_CODE_OAUTH_TOKEN="sk-ant-oat01-..."
pm2 restart bytelight --update-env
```

### Messages don't send (WebSocket issues)

Check the Content Security Policy. Your domain must be in the CSP `connect-src` directive. This is set in `packages/backend/src/server.ts` — look for `connectSrc`. Add your domain as `wss://yourdomain.com`, rebuild, restart.

Also check CORS origins in `packages/backend/src/services/ws.ts` and `bytelight.yaml`.

### Out of memory

byte-light idles small, but it needs a lot more while your companion is thinking or the app is building. A 1GB machine runs out; 4GB is comfortable.

```bash
free -h          # Check available memory
pm2 monit        # Watch live
```

If it crashes, move up to a 4GB machine. Until then, adding swap helps:

```bash
fallocate -l 1G /swapfile
chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

### Token expired

Tokens last 1 year. When it expires:

1. On a machine with a browser: `claude setup-token`
2. Copy the new token to the VPS
3. Update `.bashrc`, `.profile`, and `ecosystem.config.cjs`
4. `pm2 restart bytelight --update-env`

### Tunnel not working

```bash
# Check if cloudflared is running
ps aux | grep cloudflared

# Check logs
cat /var/log/cloudflared.log

# Restart
cloudflared tunnel run resonant
```

## Security Checklist

- [ ] Set a strong password in `bytelight.yaml` (`auth.password`)
- [ ] Use HTTPS (Cloudflare Tunnel or Tailscale) — never expose HTTP directly
- [ ] File permissions: `chmod 600` on `.env`, `.bashrc`, `.claude.json`, `ecosystem.config.cjs`
- [ ] Keep Node.js updated: `apt update && apt upgrade`
- [ ] The OAuth token is as powerful as your Claude Code login — treat it like a password
- [ ] Firewall: only ports 22 (SSH) and 443 (HTTPS via tunnel) need to be open
