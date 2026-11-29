# Companion sandbox: the companion's own shell/code/lab environment. No host mounts except the companion dev clone
# (/repo) and read-only node_modules; no docker socket; runs unprivileged; compose adds cap_drop ALL, read_only rootfs,
# no-new-privileges, memory/pid limits and an internal-only network.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      bash ca-certificates curl git python3 python3-venv ripgrep procps wget gnupg \
    && wget -q https://packages.microsoft.com/config/debian/12/packages-microsoft-prod.deb -O /tmp/ms.deb \
    && dpkg -i /tmp/ms.deb && rm /tmp/ms.deb \
    && apt-get update && apt-get install -y --no-install-recommends powershell \
    && apt-get purge -y wget gnupg && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
WORKDIR /work
COPY runner.mjs /opt/runner/runner.mjs
USER node
EXPOSE 7811
CMD ["node", "/opt/runner/runner.mjs"]
