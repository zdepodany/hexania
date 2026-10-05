#!/usr/bin/env bash
# Nasadí poslední verzi z GitHubu na produkční server. Spouštěj z Macu: ./deploy.sh
set -euo pipefail

SERVER="root@SERVER_IP"
APP_DIR="/home/hexania/app"

# Server stahuje kód z GitHubu, takže všechno musí být nejdřív pushnuté.
if [ -n "$(git status --porcelain)" ]; then
  echo "Máš necommitnuté změny. Commitni a pushni je, jinak se na server nedostanou."
  exit 1
fi
git fetch -q origin
if [ -n "$(git log origin/main..HEAD --oneline)" ]; then
  echo "Máš necommitnuté/nepushnuté commity. Spusť nejdřív: git push"
  exit 1
fi

read -r -p "Restart ukončí všechny běžící zápasy. Pokračovat? [a/N] " odp
[ "$odp" = "a" ] || { echo "Zrušeno."; exit 0; }

ssh "$SERVER" "
  set -e
  sudo -u hexania git -C $APP_DIR pull --ff-only
  sudo -u hexania bash -c 'cd $APP_DIR && npm install --omit=dev --no-audit --no-fund'
  systemctl restart hexania
  sleep 2
  systemctl is-active hexania
"
echo "Hotovo. Zkontroluj https://hexania.zdenekpodany.cz"
