# VPS Multi-Project Coexistence & Process Isolation Directive

## CRITICAL VPS CONTEXT:
The production server (`15.207.202.53`) hosts multiple production applications owned by Jupsoft Systems and clients.
There are **two separate PM2 daemons** on this host:

### 1. User `ubuntu` PM2 Daemon (EzyAdmission):
- **EzyAdmission Frontend**: `ezyadmission-frontend` (ID: 1) -> Port `3002` | `/var/www/ezyadmission.com`
- **EzyAdmission Backend**: `index` (ID: 0) -> Port `4000` | `/home/ubuntu/jupsoft_school_backend`
- Domains: `ezyadmission.com`, `www.ezyadmission.com`, `api.ezyadmission.com`

### 2. User `root` PM2 Daemon (Blogary, Popwave, Shortly):
- **Blogary Admin**: `blogary-admin` (ID: 1) -> Port `3000` | `/var/www/blogary.jupsoft.com/admin-portal`
- **Blogary Backend**: `blogary-backend` (ID: 0) -> Port `4010` | `/var/www/blogary.jupsoft.com/backend`
- **Popwave Frontend**: `popwave-frontend` (ID: 62) -> Port `3005` | `/var/www/popwave.in`
- **Shortly Frontend**: `shortly-frontend` (ID: 61) -> Port `3001` | `/var/www/go.jupsoft.com`
- **Shortly Backend**: `shortly-backend` (ID: 60) -> Port `5001` | `/var/www/go.jupsoft.com`

---

## STRICT OPERATIONAL RULES:

1. **NEVER USE `all` IN ANY PM2 COMMAND**:
   - `pm2 restart all`, `pm2 stop all`, `pm2 reload all`, `sudo pm2 restart all` are **STRICTLY PROHIBITED**.
   - Running `pm2 restart all` will crash/restart EzyAdmission or Popwave or Shortly.

2. **SCOPED PM2 COMMANDS ONLY**:
   - For Blogary deployments or reloads, ONLY execute:
     ```bash
     sudo pm2 reload blogary-backend blogary-admin --update-env
     ```
   - Never touch IDs or names of other applications.

3. **NEVER RUN `git clean -fd` ON VPS**:
   - `/var/www/blogary.jupsoft.com` contains untracked production helper scripts (`fix-popwave-images.js`, `onboard-popwave.js`, `sync-popwave-articles.js`, etc.).
   - Blindly running `git clean -fd` or `git reset --hard` will delete these files. Use only `git pull origin main`.

4. **ENFORCE MEMORY CAP DURING BUILDS**:
   - When building on VPS, always set:
     ```bash
     export NODE_OPTIONS="--max-old-space-size=1536"
     export NEXT_TELEMETRY_DISABLED=1
     ```
   - This prevents the Linux OOM-killer from killing EzyAdmission, Popwave, or Shortly processes.
