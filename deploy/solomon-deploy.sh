#!/bin/bash
set -eu

read -r digest
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]]
image=ghcr.io/bifenbecker/solomon@$digest

cd /opt/solomon/current
docker pull "$image"
docker tag "$image" solomon:local
docker compose stop worker app
docker compose up -d --no-build --wait
