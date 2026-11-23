# Local SearXNG for Truth Lens

Self-host on `127.0.0.1` only. Do not publish this instance. Truth Lens talks to
it through `SEARXNG_URL` (JSON format must be enabled). Upstream blocks and
CAPTCHAs are recorded as data; they are not solved, and client profiles are
not rotated to slip a challenge.

Mojeek is left inactive in the example settings because the SearXNG mojeek
adapter solves an Altcha CAPTCHA. The legal Mojeek path is `MOJEEK_API_KEY`.

Suggested run (Docker, host network, dedicated Redis on 127.0.0.1:6380):

```bash
export DOCKER_HOST=tcp://127.0.0.1:2375   # if the daemon is remote/TCP
docker run -d --name truth-lens-redis --network host --restart unless-stopped \
  redis:7-alpine --bind 127.0.0.1 --port 6380
docker run -d --name truth-lens-searxng --network host --restart unless-stopped \
  -e GRANIAN_HOST=127.0.0.1 -e GRANIAN_PORT=8888 \
  -e SEARXNG_LIMITER=true \
  -v "$PWD:/etc/searxng:rw" \
  searxng/searxng:latest
export SEARXNG_URL=http://127.0.0.1:8888
```

Do not bind 3140, 8790, or 8791.
