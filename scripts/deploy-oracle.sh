#!/usr/bin/env bash
set -eEuo pipefail
umask 077

domain=${1:?Missing domain}
revision=${2:?Missing Git revision}
admin_email=${3:?Missing administrator email}
upload=$(cd -- "$(dirname -- "$0")" && pwd)
root=$HOME/.local/share/levelready
config=$root/environment

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

[[ $domain =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || fail 'Invalid domain.'
[[ $revision =~ ^[a-f0-9]{40,64}$ ]] || fail 'Invalid Git revision.'
[[ $admin_email =~ ^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+$ ]] || fail 'Invalid administrator email.'
[[ -r $upload/source.tar.gz && -r $upload/oracle-public-origin.patch ]] || fail 'Deployment files are missing.'
sudo -n true || fail 'The Ubuntu SSH user needs passwordless sudo on this VM.'

mkdir -p "$root/releases" "$root/data"
exec 9>"$root/deploy.lock"
flock -n 9 || fail 'Another LevelReady deployment is running.'

packages=()
for dependency in caddy curl git openssl iptables; do
  if ! command -v "$dependency" >/dev/null; then packages+=("$dependency"); fi
done
if ((${#packages[@]})); then
  sudo apt-get update
  sudo apt-get install -y "${packages[@]}"
fi

export NVM_DIR=$HOME/.nvm
if [[ ! -s $NVM_DIR/nvm.sh ]]; then
  mkdir -p "$NVM_DIR"
  curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.7/install.sh -o "$upload/install-nvm.sh"
  PROFILE=/dev/null bash "$upload/install-nvm.sh"
fi
# nvm is sourced as it is in an interactive shell.
set +u
source "$NVM_DIR/nvm.sh"
nvm use --silent 24 || nvm install 24
set -u
if ! node -e 'process.exit(Number(process.versions.node.split(".")[1]) < 12 ? 1 : 0)'; then
  set +u
  nvm install 24
  set -u
fi
node_bin=$(command -v node)

if [[ ! -e $config ]]; then
  master_key=$(openssl rand -hex 32)
  printf 'B2_PUBLIC_ORIGIN=https://%s\nB2_DATA_DIR=%s/data\nB2_PLATFORM_ADMIN_EMAIL=%s\nB2_CREDENTIAL_MASTER_KEY=%s\n' \
    "$domain" "$root" "$admin_email" "$master_key" > "$upload/environment"
  mv -- "$upload/environment" "$config"
  unset master_key
fi

set -a
source "$config"
set +a
[[ $B2_PUBLIC_ORIGIN == "https://$domain" ]] || fail "This VM is configured for $B2_PUBLIC_ORIGIN."

release=$(mktemp -d "$root/releases/$revision.XXXXXXXX")
activated=false
trap 'if [[ $activated == false ]]; then rm -rf -- "$release"; fi' EXIT
tar -xzf "$upload/source.tar.gz" -C "$release"
cd -- "$release"
if git apply --check "$upload/oracle-public-origin.patch"; then
  git apply "$upload/oracle-public-origin.patch"
elif ! git apply --reverse --check "$upload/oracle-public-origin.patch"; then
  fail 'The public hostname patch does not match this revision.'
fi

npm ci --no-audit --no-fund
B2_DATA_DIR="$upload/build-data" NEXT_TELEMETRY_DISABLED=1 npm run build

previous=$(readlink "$root/current" || true)
if [[ -z $previous ]]; then
  node --import tsx --input-type=module -e "import { database } from './lib/db.ts'; database().close()"
  npm run init:platform -- --confirm-offline
fi

cat > "$upload/levelready.service" <<EOF
[Unit]
Description=LevelReady
After=network.target

[Service]
User=$(id -un)
WorkingDirectory=$root/current
EnvironmentFile=$config
Environment=NEXT_TELEMETRY_DISABLED=1
ExecStart=$node_bin node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3000
Restart=on-failure
UMask=0077

[Install]
WantedBy=multi-user.target
EOF
sudo install -m 0644 "$upload/levelready.service" /etc/systemd/system/levelready.service
sudo systemctl daemon-reload

use_release() {
  ln -sfn -- "$1" "$root/next-release"
  mv -Tf -- "$root/next-release" "$root/current"
}

healthy() {
  local response
  for ((attempt=0; attempt<20; attempt++)); do
    response=$(curl -fsS --noproxy '*' --max-time 2 -H "Host: $domain" http://127.0.0.1:3000/api/status 2>/dev/null) || response=''
    if [[ $response == '{"app":"LevelReady"}' ]]; then return 0; fi
    sleep 1
  done
  return 1
}

use_release "$release"
if ! sudo systemctl restart levelready || ! healthy; then
  sudo journalctl -u levelready -n 30 --no-pager >&2 || true
  if [[ -n $previous ]]; then
    use_release "$previous"
    sudo systemctl restart levelready && healthy || printf 'The previous release also failed its health check.\n' >&2
  else
    sudo systemctl stop levelready || true
    rm -- "$root/current"
  fi
  fail 'The new release failed its health check.'
fi
activated=true
sudo systemctl enable levelready

cat > "$upload/levelready.caddy" <<EOF
$domain {
    reverse_proxy 127.0.0.1:3000
}
EOF
sudo install -m 0644 "$upload/levelready.caddy" /etc/caddy/levelready.caddy
if ! grep -Fxq 'import /etc/caddy/levelready.caddy' /etc/caddy/Caddyfile; then
  candidate=$(sudo mktemp /etc/caddy/levelready-Caddyfile.XXXXXXXX)
  { cat /etc/caddy/Caddyfile; printf '\nimport /etc/caddy/levelready.caddy\n'; } | sudo tee "$candidate" >/dev/null
  if ! sudo caddy validate --config "$candidate" --adapter caddyfile; then
    sudo rm -- "$candidate"
    fail 'Caddy could not add this hostname to its configuration.'
  fi
  sudo install -m 0644 "$candidate" /etc/caddy/Caddyfile
  sudo rm -- "$candidate"
fi

if ! sudo iptables -C INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT 2>/dev/null; then
  sudo iptables -I INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT
fi
sudo iptables-save | sudo tee /etc/iptables/rules.v4 >/dev/null
sudo systemctl enable --now caddy
sudo systemctl reload caddy
printf 'Release %s active for %s.\n' "$revision" "$domain"
