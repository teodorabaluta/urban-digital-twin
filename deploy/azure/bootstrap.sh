#!/usr/bin/env bash
set -euo pipefail

if [[ $(id -u) != 0 ]]; then
  echo "Run the Azure VM bootstrap through sudo." >&2
  exit 1
fi

source /etc/os-release
if [[ "$ID" != ubuntu || "$VERSION_ID" != 24.04 ]]; then
  echo "This bootstrap targets Ubuntu 24.04 LTS." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y --no-install-recommends ca-certificates curl git
install -d -m 0755 /etc/apt/keyrings
curl -fsSLo /etc/apt/keyrings/docker.asc https://download.docker.com/linux/ubuntu/gpg
chmod a+r /etc/apt/keyrings/docker.asc
cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
apt-get update -q
apt-get install -y --no-install-recommends docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker

swap=/var/swap.urbanflow
if [[ ! -e "$swap" ]]; then
  umask 077
  fallocate -l 2G "$swap"
  mkswap "$swap"
fi
if ! swapon --noheadings --show=NAME | grep -Fxq "$swap"; then
  swapon "$swap"
fi
if ! grep -Fq "$swap " /etc/fstab; then
  printf '%s none swap sw 0 0\n' "$swap" >> /etc/fstab
fi
install -d -m 0700 /opt/urbanflow /opt/urbanflow/shared /opt/urbanflow/releases
docker compose version
