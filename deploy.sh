#!/usr/bin/env bash
# Nasadí poslední commit na produkční server (kontejner v /opt/services). Spouštěj z Macu: ./deploy.sh
set -euo pipefail

# Adresa serveru není v repozitáři. Nastav ji v souboru .deploy.env (je v .gitignore), např.:
#   DEPLOY_SERVER="uzivatel@1.2.3.4"
#   DEPLOY_DIR="/opt/services/hexania"
# nebo ji předej proměnnou prostředí: DEPLOY_SERVER=... ./deploy.sh
[ -f .deploy.env ] && . ./.deploy.env
SERVER="${DEPLOY_SERVER:?Chybí DEPLOY_SERVER (nastav ho v .deploy.env)}"
APP_DIR="${DEPLOY_DIR:-/opt/services/hexania}"

# Na server jde obsah commitu HEAD, takže všechno musí být nejdřív commitnuté a pushnuté.
if [ -n "$(git status --porcelain)" ]; then
  echo "Máš necommitnuté změny. Commitni a pushni je, jinak se na server nedostanou."
  exit 1
fi
git fetch -q origin
if [ -n "$(git log origin/main..HEAD --oneline)" ]; then
  echo "Máš nepushnuté commity. Spusť nejdřív: git push"
  exit 1
fi

read -r -p "Restart ukončí všechny běžící zápasy. Pokračovat? [a/N] " odp
[ "$odp" = "a" ] || { echo "Zrušeno."; exit 0; }

git archive HEAD | ssh "$SERVER" "
  set -e
  rm -rf $APP_DIR.new && mkdir $APP_DIR.new
  tar xf - -C $APP_DIR.new
  rm -rf $APP_DIR.old && mv $APP_DIR $APP_DIR.old && mv $APP_DIR.new $APP_DIR
  cd /opt/services
  docker compose build hexania
  docker compose up -d hexania
  sleep 3
  docker compose ps hexania --format '{{.Status}}'
  rm -rf $APP_DIR.old
"
echo "Hotovo. Zkontroluj https://hexania.zdenekpodany.cz"
