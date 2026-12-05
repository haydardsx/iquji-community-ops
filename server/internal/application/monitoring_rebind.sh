set -eu
umask 077
config="$agent_dir/config.json"
binary="$agent_dir/iquops-monitoring-agent"
stage="$agent_dir/.pending-rebind/$operation"
service=iquops-monitoring-agent
case "$action" in
 prepare)
  test "$(sha256sum "$config" "$binary" "$unit")" = "$expected_files"
  test ! -e "$stage/prepared"
  mkdir -p -m 700 "$stage"
  cp -p "$config" "$stage/old-config"
  if systemctl is-active --quiet "$service"; then touch "$stage/active"; fi
  touch "$stage/prepared"
  ;;
 activate)
  test -f "$stage/prepared"
  test "$(sha256sum "$config" "$binary" "$unit")" = "$expected_files"
  chmod --reference="$config" "$stage/new-config"
  chown --reference="$config" "$stage/new-config"
  sha256sum "$stage/new-config" | cut -d ' ' -f 1 > "$stage/new-hash"
  mv -f "$stage/new-config" "$config"
  if [ -f "$stage/active" ]; then systemctl restart "$service"; fi
  ;;
 rollback)
  if [ -f "$stage/prepared" ]; then
   expected_runtime=$(printf '%s\n' "$expected_files" | tail -n 2)
   test "$(sha256sum "$binary" "$unit")" = "$expected_runtime"
   old_hash=$(printf '%s\n' "$expected_files" | head -n 1 | cut -d ' ' -f 1)
   test "$(sha256sum "$stage/old-config" | cut -d ' ' -f 1)" = "$old_hash"
   current_hash=$(sha256sum "$config" | cut -d ' ' -f 1)
   if [ "$current_hash" != "$old_hash" ]; then
    test -f "$stage/new-hash"
    test "$current_hash" = "$(cat "$stage/new-hash")"
    cp -p "$stage/old-config" "$config.iquops-rebind-restore"
    mv -f "$config.iquops-rebind-restore" "$config"
    if [ -f "$stage/active" ]; then systemctl restart "$service"; fi
   fi
  fi
  test "$(sha256sum "$config" "$binary" "$unit")" = "$expected_files"
  rm -rf "$stage"
  ;;
 commit)
  rm -rf "$stage"
  ;;
esac
