#!/bin/sh
set -e

PORT_VALUE="${PORT:-8080}"
sed -i "s/Listen 80/Listen ${PORT_VALUE}/g" /etc/apache2/ports.conf
sed -i "s/:80>/:${PORT_VALUE}>/g" /etc/apache2/sites-available/000-default.conf

exec apache2-foreground
