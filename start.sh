#!/bin/sh
set -eu

mkdir -p /root/.ssh
chmod 700 /root/.ssh

printf '%s\n' "$SSH_PRIVATE_KEY" > /root/.ssh/saathi_key
printf '%s\n' "$SSH_KNOWN_HOSTS" > /root/.ssh/known_hosts

chmod 600 /root/.ssh/saathi_key
chmod 600 /root/.ssh/known_hosts

(
  while true; do
    ssh -N \
      -i /root/.ssh/saathi_key \
      -p "${SSH_PORT:-22}" \
      -o BatchMode=yes \
      -o StrictHostKeyChecking=yes \
      -o ExitOnForwardFailure=yes \
      -o ServerAliveInterval=30 \
      -o ServerAliveCountMax=3 \
      -L 127.0.0.1:11435:127.0.0.1:11434 \
      "$SSH_USER@$SSH_HOST"

    sleep 5
  done
) &

exec uvicorn app.main:app \
  --host 0.0.0.0 \
  --port "${PORT:-8000}"
