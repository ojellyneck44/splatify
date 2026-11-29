#!/bin/bash
# Stops the Splatlet worker and removes it from login. Leaves Brush and the config in ~/Library/Application Support/Splatlet.
LABEL=net.splatlet.worker
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
echo "Splatlet worker stopped. If you ran lid-closed.sh, also run: sudo $(dirname "$0")/lid-closed.sh --remove"
