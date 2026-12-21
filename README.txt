J1NX BACKEND  (car multiplayer relay + status website)

DEPLOY ON RENDER (free, ~3 minutes)
 1. Put this folder in a GitHub repo (new repo -> upload these files).
 2. render.com -> New -> Blueprint -> pick the repo. It reads render.yaml and starts the site.
 3. Open your Render URL (https://something.onrender.com). You should see the "J1NX Backend" page.
 4. In Render -> your service -> Environment, copy the SECRET value Render generated.
 5. In the J1NX script set:
       CAR_NET_URL    = "https://something.onrender.com"
       CAR_NET_SECRET = "<that secret>"
    (or delete SECRET in Render to run with no secret, then leave CAR_NET_SECRET empty)

ANY OTHER HOST (Railway, Fly, a VPS, your PC + a tunnel)
 - Run:  node server.js     (PORT env var sets the port, default 3000)
 - Or use the included Dockerfile.

NOTES
 - Free Render sites sleep after ~15 min idle; the first request wakes it in ~30 s.
 - Data is only kept in memory for a few seconds; nothing is stored on disk.
 - The server sees display names, car positions and IPs of people using your script.
 - Test it: open  <your url>/health  in a browser. It should show {"ok":true,...}
