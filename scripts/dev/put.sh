#!/bin/zsh
# put.sh <key> <file>: one object into the live bucket, retried; logs ok/fail
k=$1; f=$2
case $k in *.jpg) t=image/jpeg;; *.json) t=application/json;; *) t=application/octet-stream;; esac
for i in 1 2 3 4; do
  npx wrangler r2 object put "splatlet/$k" --file "$f" --content-type $t --remote >/dev/null 2>&1 && { echo "ok $k"; exit 0; }
  sleep $((i*3))
done
echo "FAIL $k"
