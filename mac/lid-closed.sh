#!/bin/bash
# Lets the Splatlet worker keep this Mac awake with the lid closed, but only while it's plugged in.
# It adds one sudoers rule that allows exactly two commands without a password:
#   pmset -a disablesleep 1   (the worker runs it when the Mac is on AC power)
#   pmset -a disablesleep 0   (the worker runs it as soon as the Mac goes on battery)
# On battery the Mac sleeps normally, so it never cooks in a bag.
# Install: sudo mac/lid-closed.sh        Remove: sudo mac/lid-closed.sh --remove
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run this with sudo."; exit 1; }
USER_NAME=${SUDO_USER:?Run this with sudo from your own account.}
RULE=/etc/sudoers.d/splatlet

if [ "${1:-}" = "--remove" ]; then
  rm -f "$RULE"
  pmset -a disablesleep 0
  echo "Removed. The Mac sleeps normally with the lid closed again."
  exit 0
fi

T=$(mktemp)
echo "$USER_NAME ALL=(root) NOPASSWD: /usr/bin/pmset -a disablesleep 0, /usr/bin/pmset -a disablesleep 1" > "$T"
visudo -cf "$T" >/dev/null
install -m 0440 -o root -g wheel "$T" "$RULE"
rm -f "$T"
echo "Done. While plugged in, the Mac now stays awake with the lid closed so splats keep being made."
