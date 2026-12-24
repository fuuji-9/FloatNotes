#!/bin/bash
# Temporary. Usage: diag.sh app runs load
for i in $(seq 1 "$2"); do
  echo "screen $i load=$3 $(uptime)"
  rm -rf "$HOME/Library/Application Support/com.fuuji9.textwidget" /tmp/app-err.txt /tmp/shots; mkdir -p /tmp/shots
  jobs=""; for n in $(seq 1 "$3"); do yes >/dev/null & jobs="$jobs $!"; done
  if swift scripts/smoke-macos.swift "$1" /tmp/shots > /tmp/out.txt 2>&1; then echo "RESULT pass"; else
    echo "RESULT FAIL"; cat /tmp/out.txt; grep -v "tray Move" /tmp/app-err.txt | cut -c1-90
    for f in panel fail; do [ -f /tmp/shots/$f.png ] || continue
      sips -Z 1300 -s format jpeg -s formatOptions 50 /tmp/shots/$f.png --out /tmp/s.jpg >/dev/null
      echo "SHOT ${4}${i}_$f $(base64 -i /tmp/s.jpg | tr -d '\n')"; done
  fi
  [ -z "$jobs" ] || kill $jobs
  pkill -f "Float Notes.app"; sleep 2
done
echo "Post job"
