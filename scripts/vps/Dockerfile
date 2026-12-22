# The fake VPS: the server's operating system with systemd as process 1, so that units,
# sudo, ssh and restarts are the real thing. Built and run by scripts/vps/run.mjs.
FROM ubuntu:24.04
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    systemd systemd-sysv dbus openssh-server postgresql rsync curl ca-certificates sudo tar \
  && apt-get clean
COPY --from=caddy:2.11-alpine /usr/bin/caddy /usr/bin/caddy
COPY --from=node:24-bookworm-slim /usr/local/bin/node /usr/bin/node
COPY --from=node:24-bookworm-slim /usr/local/lib/node_modules /usr/lib/node_modules
RUN ln -s /usr/lib/node_modules/npm/bin/npm-cli.js /usr/bin/npm \
  && ln -s /usr/lib/node_modules/npm/bin/npx-cli.js /usr/bin/npx \
  && (systemctl mask systemd-resolved systemd-networkd systemd-logind getty.target || true) \
  && adduser --system --group --no-create-home domino
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
