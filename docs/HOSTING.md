# Hosting a public demo

Set `LCI_PUBLIC_DEMO=true` on any copy that strangers can open. It then:

- loads the invented sample teams, and refuses to start on a database that holds imported matches,
- refuses every import and every deletion of match data,
- hides the import forms.

There are no accounts. Visitors share the draft series and reports, and can edit or delete each other's. Leave
`LCI_ANTHROPIC_API_KEY` unset, or visitors spend your credit.

## Your own Linux server, next to other sites

The app listens on `127.0.0.1` only. Your existing reverse proxy gives it a public address. Use a subdomain, such as
`lol.example.com`: the app does not work under a path like `example.com/lol`.

First check that the port is free. No output means it is: `ss -ltn | grep ':8090 '`

### With Docker

```bash
git clone https://github.com/TWAZZY98/lol-coach-intelligence.git
cd lol-coach-intelligence
docker compose -f docker-compose.demo.yml up --build --detach
curl http://127.0.0.1:8090/api/v1/health       # {"status":"ok","public_demo":true}
```

For another port, put `DEMO_PORT=8123` in front of `docker compose`. The container has its own project name, starts
again after a crash or reboot (if Docker starts at boot) and may use at most 512 MB of memory. Recreating it, for example after an
update, brings back a clean demo.

- Update: `git pull`, then the same `up` command.
- Stop and remove: `docker compose -f docker-compose.demo.yml down`. This touches nothing else.

### Without Docker

Needs Python 3.12+ and Node.js 22+. As a normal user, in the project folder:

```bash
python3 -m venv backend/.venv
backend/.venv/bin/pip install -e backend
(cd frontend && npm ci && npm run build)
```

Create `/etc/systemd/system/lol-coach-demo.service`, with your user name and path:

```ini
[Unit]
Description=LoL Coach Intelligence demo
After=network-online.target
Wants=network-online.target

[Service]
User=YOUR_USER
WorkingDirectory=/home/YOUR_USER/lol-coach-intelligence/backend
Environment=LCI_PUBLIC_DEMO=true
Environment=LCI_STATIC_DIR=/home/YOUR_USER/lol-coach-intelligence/frontend/dist
Environment=LCI_DATABASE_URL=sqlite:////var/lib/lol-coach-demo/demo.db
StateDirectory=lol-coach-demo
ExecStart=/home/YOUR_USER/lol-coach-intelligence/backend/.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8090
Restart=always
RestartSec=3
MemoryMax=512M
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

Then `sudo systemctl daemon-reload && sudo systemctl enable --now lol-coach-demo`.

### The public address

Point a DNS record for the subdomain at the server. Then **add** a site to the proxy you already run. Do not edit
the existing ones.

nginx, as a new file `/etc/nginx/sites-available/lol-coach-demo` (on some systems `/etc/nginx/conf.d/lol-coach-demo.conf`):

```nginx
server {
    listen 80;
    server_name lol.example.com;
    location / {
        proxy_pass http://127.0.0.1:8090;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/lol-coach-demo /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx     # reloads only if the configuration is valid
sudo certbot --nginx -d lol.example.com          # HTTPS, if you use certbot
```

Caddy, added to the Caddyfile (HTTPS is automatic):

```
lol.example.com {
    reverse_proxy 127.0.0.1:8090
}
```

If your proxy itself runs in Docker, it cannot reach `127.0.0.1` of the server. Put it and the demo on a shared
Docker network and use `app:8000` instead.

## Render

`render.yaml` is a blueprint: New > Blueprint > this repository. It needs no settings. The free plan sleeps after 15
minutes without visitors, takes about a minute to wake up, and forgets drafts when it sleeps.
