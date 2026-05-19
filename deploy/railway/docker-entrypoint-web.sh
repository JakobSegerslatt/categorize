#!/bin/sh
set -e

export PORT="${PORT:-8080}"

if [ -z "$API_UPSTREAM" ]; then
  echo "ERROR: API_UPSTREAM is required."
  echo "Example (Railway private networking):"
  echo '  API_UPSTREAM=http://${{categorize-api.RAILWAY_PRIVATE_DOMAIN}}:${{categorize-api.PORT}}'
  exit 1
fi

envsubst '${PORT} ${API_UPSTREAM}' < /etc/nginx/conf.d/default.conf.template \
  > /etc/nginx/conf.d/default.conf

exec nginx -g 'daemon off;'
