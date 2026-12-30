#!/bin/sh
set -eu

render_config() {
  envsubst '${DOMAIN}' < "/etc/nginx/templates/$1" > /etc/nginx/conf.d/default.conf
  nginx -t
}

# Used by docker-compose.local.yml: plain HTTP, no domain and no certificate.
if [ "${LOCAL_HTTP:-false}" = true ]; then
  render_config nginx.local.conf.template
  exec nginx -g 'daemon off;'
fi

: "${DOMAIN:?DOMAIN is required}"
: "${LETSENCRYPT_EMAIL:?LETSENCRYPT_EMAIL is required}"

certificate_dir="/etc/letsencrypt/live/$DOMAIN"
nginx_pid=/var/run/nginx.pid

# Runs next to nginx. When a request fails, it waits here instead of ending the container: Docker
# would restart the container at once, and Let's Encrypt allows only 5 failures per hour.
get_certificate() {
  until [ -s "$nginx_pid" ]; do sleep 1; done

  hours=1
  until certbot certonly --webroot --webroot-path /var/www/certbot --non-interactive --agree-tos --email "$LETSENCRYPT_EMAIL" --keep-until-expiring --domain "$DOMAIN"; do
    echo "Could not get a certificate for $DOMAIN. Check that its DNS points to this server and that ports 80 and 443 are open. The next try is in $hours h. To try now, run: docker compose restart frontend" >&2
    sleep "${hours}h"
    if [ "$hours" -lt 8 ]; then hours=$((hours * 2)); fi
  done

  render_config nginx.https.conf.template
  nginx -s reload
}

renew_certificates() {
  while :; do
    sleep 12h
    certbot renew --webroot --webroot-path /var/www/certbot --quiet --deploy-hook 'nginx -s reload' \
      || echo "Could not renew the certificate for $DOMAIN. The next try is in 12 h." >&2
  done
}

rm -f "$nginx_pid"
if [ -f "$certificate_dir/fullchain.pem" ] && [ -f "$certificate_dir/privkey.pem" ]; then
  render_config nginx.https.conf.template
  renew_certificates &
else
  render_config nginx.http.conf.template
  { get_certificate; renew_certificates; } &
fi

exec nginx -g 'daemon off;'
