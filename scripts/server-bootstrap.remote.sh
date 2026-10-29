#!/usr/bin/env bash
# Prepara un Ubuntu 24.04 recién creado: actualizaciones, Docker, firewall, usuario deploy, solo llave SSH.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get -y upgrade
apt-get install -y docker.io docker-compose-v2 ufw unattended-upgrades rsync
systemctl enable --now docker
dpkg-reconfigure -f noninteractive unattended-upgrades

id deploy >/dev/null 2>&1 || adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
install -m 600 -o deploy -g deploy /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
install -d -m 755 -o deploy -g deploy /opt/programador /opt/programador/app
install -d -m 700 -o deploy -g deploy /opt/programador/env

sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config
sed -i 's/^#\?PermitRootLogin .*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config
# En Ubuntu 24.04 ssh arranca por socket: la nueva configuración aplica en la siguiente conexión.
systemctl try-reload-or-restart ssh.service || true

ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
echo "servidor listo"
