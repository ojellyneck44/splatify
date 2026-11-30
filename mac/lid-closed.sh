#!/bin/bash
# Lets the splattle worker keep this Mac awake with the lid closed, following mac/policy.mjs:
#   plugged in: always; on battery: while it's at 50% or more, not hot, and was used in the last 3 hours.
# It adds one sudoers rule that allows exactly two commands without a password:
#   pmset -a disablesleep 1   (stay awake with the lid shut)
#   pmset -a disablesleep 0   (normal sleep again; the worker then runs `pmset sleepnow` if the lid is shut)
# The 3-hour limit is so a Mac packed in a bag doesn't stay awake and warm for long.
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
echo "Done. With the lid closed the Mac keeps making splats: always when plugged in, and on battery while it's above 50% and for up to 3 hours."
