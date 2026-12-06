# Deploy: Bedia dashboard v2 on Nginx

Static files only (HTML/JS/CSS). No server code, no database, no backend change. It uses the existing live API
(https://api.bediapottery.ae), the same admin login and the same `currentUser` session as the old dashboard.

In this package
- `site/`              the files to serve
- `deploy-nginx.sh`    does the switch safely: checksum check, keeps the old version, `nginx -t`, reload, auto-undo on failure, one-command rollback
- `nginx.conf.example` the 4 things the dashboard's server block needs (SPA fallback, cache rules)
- `CHECKSUMS.txt`      SHA-256 of every file

## 0. Find two things on the server (2 minutes)
```
grep -Rn "dashboard.bediapottery.ae" /etc/nginx/ | head      # which config file serves the dashboard
```
Open that file and note the `root` path inside that server block. That path is SITE_ROOT, e.g. /var/www/dashboard.
Also confirm the block has `try_files $uri $uri/ /index.html;` (the old Angular app needed it too). If it does not, add the
`location /` and cache blocks from nginx.conf.example, then `sudo nginx -t && sudo systemctl reload nginx`.

## 1. Upload
```
scp bedia-dashboard-v2-20261206e.zip youruser@YOUR_SERVER:/tmp/
ssh youruser@YOUR_SERVER
cd /tmp && unzip bedia-dashboard-v2-20261206e.zip     # creates /tmp/bedia-dashboard-v2/
```

## 2. Look before you switch
```
cd /tmp/bedia-dashboard-v2
sudo SITE_ROOT=/var/www/dashboard ./deploy-nginx.sh status      # "normal folder (the old dashboard, not switched yet)"
```

## 3. Deploy (about 5 seconds)
```
sudo SITE_ROOT=/var/www/dashboard ./deploy-nginx.sh deploy /tmp/bedia-dashboard-v2-20261206e.zip
```
What happens: the zip is checked; new files go into /var/www/dashboard.releases/v2-<time>; your old dashboard folder is
MOVED (not deleted, not changed) to /var/www/dashboard.releases/previous-<time>; /var/www/dashboard becomes a link to the
new files; `nginx -t` runs; Nginx reloads. If `nginx -t` fails, the old dashboard is put back automatically.
Nothing else on the server is touched, and the other sites and the API are not involved.

## 4. Check (2 minutes)
```
curl -sI https://dashboard.bediapottery.ae/bookings | head -1        # HTTP/2 200  (deep links work)
curl -sI https://dashboard.bediapottery.ae/admin/bookings | head -1  # 200 too (the app then redirects to /bookings)
```
In the browser: hard refresh (Cmd+Shift+R), sign in, open Bookings, Unpaid & failed, Block slots, Workshops.
Console shows no red errors; Network shows requests only to api.bediapottery.ae. You stay signed in (same session key).
Do not press tracking buttons on real customers' bookings (they send emails). Test each write once on a test booking.

## 5. Roll back (10 seconds)
```
sudo SITE_ROOT=/var/www/dashboard ./deploy-nginx.sh rollback
```
Run it again to go forward to v2 once more. Browsers may need a hard refresh.

## Later releases
Same command with the new zip: `deploy` keeps the previous release for rollback. Delete old folders in
/var/www/dashboard.releases only when you are sure you will not roll back to them.

## Pre-switch test without touching the live address (optional)
The API's allow-list only trusts the dashboard's own address, so the app cannot sign in anywhere else. You can still check
the Nginx rules: unzip `site/` to a folder, add a block `server { listen 127.0.0.1:8088; root /path/to/site; location / { try_files $uri /index.html; } }`,
reload, and `curl -sI http://127.0.0.1:8088/bookings` should return 200. To try the full app on another address, the
backend owner must add that one address to the API's allowed origins (config only); remove it afterwards.

## Notes
- Serve it from the root of its host (`<base href="/">`). Not in a sub-folder like /v2/.
- The script needs permission to write next to SITE_ROOT and to reload Nginx, hence `sudo`.
- If your Nginx reload command is not `systemctl reload nginx` (for example Docker), set it:
  `NGINX_TEST="docker exec nginx nginx -t" NGINX_RELOAD="docker exec nginx nginx -s reload"` before the script name.
