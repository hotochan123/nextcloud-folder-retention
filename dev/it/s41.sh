# shellcheck shell=bash
# S41, the deletion comparison (sourced by dev/it/run.sh, uses its helpers).
#
# The same mixed set of files runs under the last release (S41_REV: OLD_REV if set, else the highest
# tag v*) and under APP_SRC, each on its own throwaway instance, over six simulated days. The fate of
# every file is fixed below beforehand; after each day both instances must match it exactly: due
# files in the trash bin of their owner or Team folder with their content, all others unchanged at
# their path, nothing permanently gone, and one log line "real:deleted" per move to the trash bin.
#
# Days: 0 real · 1 simulation mode · 2 real · 3 real · 4 real with deletion limit 2 · then resume and
# lift the block · 5 real. "A day passes" = every timestamp the app reads moves back by 86400 s
# (like age() and back40 in the other scenarios), the same on both instances.
#
# Rules: default personal 3 days, default general (work spaces, Team folders) 1 week, both from
# creation. Ages are hours before T0 (the instance's seeding time); a file is due when
# T0 - age + period has passed; files "just before"/"just after" a deadline lie 3 h from it
# (more than a daylight saving change).

# Table: name | owner (account, or "team") | folder (below the owner's files/ or the Team folder) |
#        upload age h | creation age h (- = like upload, 0 = none) | mtime age h (- = like upload) |
#        expected per day 0..5 (P = at its place, T = in the trash bin) | expected under a version
#        with notices (- = the same) | what it shows
S41_SET='s41-pers-after.txt|alice||75|-|-|TTTTTT|-|default rule personal, upload, just after
s41-pers-before.txt|alice||69|-|-|PPTTTT|-|default rule personal, just before (due day 1 = simulation)
s41-week-after.txt|alice|S41-Wochen|291|-|-|PPTTTT|-|period 2 weeks, just after day 2
s41-week-before.txt|alice|S41-Wochen|285|-|-|PPPTTT|-|period 2 weeks, just before day 2
s41-inherit.txt|alice|S41-Wochen/S41-Erbe|339|-|-|TTTTTT|-|inherited from the parent folder
s41-here.txt|alice|S41-Hier|51|-|-|TTTTTT|-|rule "this level only", file directly in it
s41-here-sub.txt|alice|S41-Hier/S41-Unter|51|-|-|PPTTTT|-|below a "this level only" rule: default rule
s41-never.txt|alice|S41-Nie|2000|-|-|PPPPPP|-|never delete
s41-mod-old.txt|alice|S41-Aend|1000|-|51|TTTTTT|-|basis modification, just after
s41-mod-young.txt|alice|S41-Aend|1000|-|45|PPTTTT|-|basis modification, just before
s41-mod-fresh.txt|alice|S41-Aend|1000|-|51|PPTTTT|-|basis modification, rewritten before day 0
s41-ctime.txt|alice|S41-Erst|100|30|-|PPTTTT|-|creation date later than upload counts
s41-nodate.txt|alice|S41-Erst|0|0|-|PPTTTT|-|no date: counts from the first run
s41-orig.txt|alice|S41-Kopie|1000|-|-|TTTTTT|-|old original
s41-copy.txt|alice|S41-Kopie|copy|-|-|PPPTTT|-|copy of the old original: counts from first seen
s41-share.txt|alice||75|-|-|TTTTTT|-|shared with bob: into alice'"'"'s trash bin
s41-notify.txt|alice|S41-Info|51|-|-|TTTTTT|PPTTTT|notify, due at day 0: a day after the notice
s41-limit-1.txt|alice|S41-Limit|243|-|-|PPPPTT|-|deletion limit 2 on day 4
s41-limit-2.txt|alice|S41-Limit|243|-|-|PPPPTT|-|deletion limit 2 on day 4
s41-limit-3.txt|alice|S41-Limit|243|-|-|PPPPPT|-|over the limit: after resuming
s41-ws-after.txt|wanda||171|-|-|TTTTTT|-|work space, general default rule, just after
s41-ws-before.txt|wanda||165|-|-|PPTTTT|-|work space, general default rule, just before
s41-blocked.txt|bea||75|-|-|PPPPPT|-|area blocked until after day 4
s41-restored.txt|rita|S41-Rueck|27|-|-|TPTTTT|-|restored after day 0: counts anew
s41-team-after.txt|team||171|-|-|TTTTTT|-|Team folder, general default rule, just after
s41-team-before.txt|team||165|-|-|PPTTTT|-|Team folder, general default rule, just before
s41-team-proj.txt|team|S41-Proj|21|-|-|PPTTTT|-|Team folder subfolder, 1 day, just before
s41-team-notify.txt|team|S41-TInfo|171|-|-|TTTTTT|PPTTTT|Team folder, notify, due at day 0: a day after the notice
s41-team-notify-late.txt|team|S41-TInfo|117|-|-|PPPTTT|PPPTTT|Team folder, notify, due day 3: noticed on day 2, deleted on day 3
s41-team-never.txt|team|S41-TNie|2000|-|-|PPPPPP|-|Team folder, never delete'

# Folder rules: owner | folder | rule (API body)
S41_RULES='alice|S41-Wochen|{"periodUnit":"week","periodValue":2,"scope":"inherit","basis":"created","notify":false}
alice|S41-Hier|{"periodUnit":"day","periodValue":2,"scope":"here","basis":"created","notify":false}
alice|S41-Nie|{"periodUnit":"never","periodValue":null,"scope":"inherit","basis":"created","notify":false}
alice|S41-Aend|{"periodUnit":"day","periodValue":2,"scope":"inherit","basis":"modified","notify":false}
alice|S41-Erst|{"periodUnit":"day","periodValue":2,"scope":"inherit","basis":"created","notify":false}
alice|S41-Info|{"periodUnit":"day","periodValue":2,"scope":"inherit","basis":"created","notify":true}
alice|S41-Limit|{"periodUnit":"week","periodValue":2,"scope":"inherit","basis":"created","notify":false}
rita|S41-Rueck|{"periodUnit":"day","periodValue":1,"scope":"inherit","basis":"created","notify":false}
team|S41-Proj|{"periodUnit":"day","periodValue":1,"scope":"inherit","basis":"created","notify":false}
team|S41-TInfo|{"periodUnit":"week","periodValue":1,"scope":"inherit","basis":"created","notify":true}
team|S41-TNie|{"periodUnit":"never","periodValue":null,"scope":"inherit","basis":"created","notify":false}'

S41_DAYS=6

# Timestamps the app reads, moved back by a day: table → columns (only those that exist in the version)
S41_SHIFT='oc_filecache:mtime
oc_filecache_extended:upload_time creation_time
oc_folder_retention_seen:first_seen
oc_folder_retention_log:reference_date deleted_at superseded_at
oc_folder_retention_rules:created_at updated_at
oc_folder_retention_block:blocked_at
oc_folder_retention_lock:expires'

s41_shift_day() {
	local line table cols col have
	while IFS= read -r line; do
		table=${line%%:*}
		cols=${line#*:}
		have=" $(sql --columns "$table" | paste -sd' ') "
		for col in $cols; do
			[[ "$have" == *" $col "* ]] || continue
			sql "UPDATE $table SET $col = $col - 86400 WHERE $col > 86400"
		done
	done <<<"$S41_SHIFT"
}

s41_api() {
	docker exec "$C" curl -s -o /dev/null -w '%{http_code}' -u "admin:$PW" -H 'OCS-APIRequest: true' \
		-H 'Content-Type: application/json' -X PUT -d "$2" "http://localhost/index.php/apps/folder_retention/api/$1"
}

s41_mkcol() {
	local user=$1 path=$2 part acc=''
	IFS=/ read -ra parts <<<"$path"
	for part in "${parts[@]}"; do
		acc+="${acc:+/}$part"
		docker exec "$C" curl -s -o /dev/null -u "$user:$PW" -X MKCOL "http://localhost/remote.php/dav/files/$user/$acc"
	done
}

# Snapshot of every s41-* file: "<where> <size> <md5> <path below data/>", where = P (in files/ or a
# Team folder) or T (a trash bin); versions are left out
s41_snap() {
	docker exec "$C" sh -c 'cd /var/www/html/data && find . -type f -name "s41-*" \
		! -path "*/files_versions/*" ! -path "*/files_trashbin/versions/*" ! -path "./__groupfolders/versions/*" ! -path "./__groupfolders/*/versions/*" \
		-exec sh -c '"'"'for f; do printf "%s %s %s\n" "$(stat -c %s "$f")" "$(md5sum < "$f" | cut -c1-32)" "$f"; done'"'"' sh {} +' \
		| awk '{ w = ($3 ~ /\/files_trashbin\/files\// || $3 ~ /^\.\/__groupfolders\/[0-9]+\/trash\//) ? "T" : "P"; print w, $0 }' | sort -k4
}

# Real log lines per file: "<name> <status>"
s41_log() {
	sql "SELECT path, status FROM oc_folder_retention_log WHERE mode = 'real' AND path LIKE '%s41-%' ORDER BY id" \
		| awk -F'\t' '{ n = split($1, p, "/"); print p[n], $2 }'
}

# One instance: $1 = tag (old/new), $2 = app source; writes $WORK/s41-<tag>/{seed,snap-<d>,log-<d>,sim-<d>}.txt
# and "ok" when it got through, else "error" with the reason
s41_instance() {
	local tag=$1 src=$2 out="$WORK/s41-$1"
	mkdir -p "$out"
	local C="$C-s41$tag"
	WORK="$out" # retention_run and install write their files here
	side_nc >"$out/setup.txt" 2>&1 || { echo "instance did not start" >"$out/error"; return 0; }
	docker exec -i "$C" sh -c 'cat > /tmp/fret-sql.php' <"$HERE/sql.php"
	install_groupfolders >>"$out/setup.txt" 2>&1
	if [[ "$GF_OK" != 1 ]]; then
		echo "groupfolders not available: $GF_WHY" >"$out/error"
		return 0
	fi
	install_app "$src" >>"$out/setup.txt" 2>&1 || { echo "app could not be installed" >"$out/error"; return 0; }
	local u
	for u in alice bob wanda bea rita carol; do side_user "$u"; done
	occ folder_retention:run --dry-run >/dev/null 2>&1 || true # creates missing default rules
	sql "UPDATE oc_folder_retention_rules SET period_unit = 'day', period_value = 3, basis = 'created' WHERE folder_id IS NULL AND target = 'personal'"
	sql "UPDATE oc_folder_retention_rules SET period_unit = 'week', period_value = 1, basis = 'created' WHERE folder_id IS NULL AND target IS NULL"
	occ config:app:set folder_retention workspace_accounts --value='["wanda"]' >/dev/null
	set_sim false
	local gid
	gid=$(gf_create S41-Team s41team carol)
	echo "$gid" >"$out/gid"

	# folders and files
	local name owner folder up ct mt exp expn what user path
	while IFS='|' read -r name owner folder up ct mt exp expn what; do
		user=$owner
		[[ "$owner" == team ]] && { user=carol; folder="S41-Team${folder:+/$folder}"; }
		[[ -z "$folder" ]] || s41_mkcol "$user" "$folder"
		path="${folder:+$folder/}$name"
		if [[ "$up" == copy ]]; then
			continue # after its original has aged
		fi
		echo "S41 $name content" | docker exec -i "$C" curl -sf -o /dev/null -u "$user:$PW" -T - \
			"http://localhost/remote.php/dav/files/$user/$path" || { echo "upload of $path failed" >"$out/error"; return 0; }
	done <<<"$S41_SET"
	local T0 id ts cts mts
	T0=$(now)
	while IFS='|' read -r name owner folder up ct mt exp expn what; do
		[[ "$up" == copy ]] && continue
		id=$(fid "$name")
		if [[ "$up" == 0 ]]; then # no date: neither upload nor creation time nor "first seen"
			sql "UPDATE oc_filecache_extended SET upload_time = 0, creation_time = 0 WHERE fileid = ?" "$id"
			sql "DELETE FROM oc_folder_retention_seen WHERE file_id = ?" "$id"
			continue
		fi
		ts=$((T0 - up * 3600))
		cts=$ts
		[[ "$ct" == - ]] || cts=$((T0 - ct * 3600))
		mts=$ts
		[[ "$mt" == - ]] || mts=$((T0 - mt * 3600))
		sql "UPDATE oc_filecache SET mtime = ? WHERE fileid = ?" "$mts" "$id"
		[[ -n "$(sql "SELECT fileid FROM oc_filecache_extended WHERE fileid = ?" "$id")" ]] \
			|| sql "INSERT INTO oc_filecache_extended (fileid) VALUES (?)" "$id"
		sql "UPDATE oc_filecache_extended SET upload_time = ?, creation_time = ? WHERE fileid = ?" "$ts" "$cts" "$id"
		seen "$id" "$ts"
	done <<<"$S41_SET"
	# the copy inherits the old upload time; it is new, its period runs from when the app first sees it
	docker exec "$C" curl -sf -o /dev/null -u "alice:$PW" -X COPY \
		-H "Destination: http://localhost/remote.php/dav/files/alice/S41-Kopie/s41-copy.txt" \
		http://localhost/remote.php/dav/files/alice/S41-Kopie/s41-orig.txt || { echo "WebDAV COPY failed" >"$out/error"; return 0; }
	# rewritten after aging: modified now
	echo "S41 s41-mod-fresh.txt rewritten" | docker exec -i "$C" curl -sf -o /dev/null -u "alice:$PW" -T - \
		"http://localhost/remote.php/dav/files/alice/S41-Aend/s41-mod-fresh.txt"
	# share
	docker exec "$C" curl -sf -o /dev/null -u "alice:$PW" -H 'OCS-APIRequest: true' -X POST \
		-d path=/s41-share.txt -d shareType=0 -d shareWith=bob http://localhost/ocs/v2.php/apps/files_sharing/api/v1/shares \
		|| { echo "share failed" >"$out/error"; return 0; }
	touch_fs bob
	# folder rules
	local frule h fowner fdir fid_
	while IFS='|' read -r fowner fdir frule; do
		fid_=$(fid "$fdir")
		h=$(s41_api "rules/$fid_" "$frule")
		[[ "$h" == 200 ]] || { echo "rule on $fdir: HTTP $h" >"$out/error"; return 0; }
	done <<<"$S41_RULES"
	# block on bea's area (key = storage:root, root = her files/ folder)
	local st root key
	st=$(sql "SELECT numeric_id FROM oc_storages WHERE id = ?" "home::bea")
	root=$(sql "SELECT fileid FROM oc_filecache WHERE storage = ? AND path = 'files'" "$st")
	key=$(printf '%010d:%012d' "$st" "$root")
	sql "INSERT INTO oc_folder_retention_block (block_key, label, reason, blocked_at) VALUES (?, 'bea', 'S41', ?)" "$key" "$(now)"
	echo "$key" >"$out/block"
	s41_snap >"$out/seed.txt"

	local d
	for d in $(seq 0 $((S41_DAYS - 1))); do
		if [[ $d -gt 0 ]]; then
			s41_shift_day
		fi
		[[ $d == 1 ]] && set_sim true
		[[ $d == 4 ]] && occ config:app:set folder_retention deletion_limit --value=2 --type=integer >/dev/null
		retention_run "day-$d"
		[[ $d == 1 ]] && set_sim false
		s41_snap >"$out/snap-$d.txt"
		s41_log >"$out/log-$d.txt"
		sql "SELECT COUNT(*) FROM oc_folder_retention_log WHERE mode = 'simulation' AND path LIKE '%s41-%'" >"$out/sim-$d.txt"
		if [[ $d == 0 ]]; then
			occ trashbin:restore rita >"$out/restore.txt" 2>&1 || true
		fi
		if [[ $d == 4 ]]; then
			occ config:app:get folder_retention deletion_halt >"$out/halt.txt" 2>/dev/null || true
			occ config:app:delete folder_retention deletion_limit >/dev/null 2>&1 || true
			occ config:app:delete folder_retention deletion_halt >/dev/null 2>&1 || true
			occ config:app:delete folder_retention cycle_deleted >/dev/null 2>&1 || true
			occ folder_retention:run --unblock="$key" >"$out/unblock.txt" 2>&1 || true
			# --unblock only lifts the block; the run of day 5 deletes
			sql "DELETE FROM oc_folder_retention_block WHERE block_key = ?" "$key"
		fi
	done
	echo ok >"$out/done"
}

# Check one instance against the table. $1 = tag, $2 = 1 if this version sends notices.
# Prints one deviation per line: "<file> day <d> <tag>: expected <x>, actual <y>"
s41_check() {
	local tag=$1 notices=$2 out="$WORK/s41-$1" gid
	gid=$(cat "$out/gid")
	local name owner folder up ct mt exp expn what d want place size md5 trash got n wantdel
	while IFS='|' read -r name owner folder up ct mt exp expn what; do
		[[ $notices == 1 && "$expn" != - ]] && exp=$expn
		if [[ "$owner" == team ]]; then
			place="./__groupfolders/$gid/files/${folder:+$folder/}$name"
			trash="./__groupfolders/$gid/trash/"
		else
			place="./$owner/files/${folder:+$folder/}$name"
			trash="./$owner/files_trashbin/files/"
		fi
		read -r size md5 < <(awk -v p="$place" '$4 == p { print $2, $3 }' "$out/seed.txt")
		if [[ -z "$md5" ]]; then
			echo "$name seed $tag: expected at $place, actual missing"
			continue
		fi
		wantdel=0
		for d in $(seq 0 $((S41_DAYS - 1))); do
			want=${exp:$d:1}
			local here intrash
			here=$(awk -v p="$place" -v s="$size" -v m="$md5" '$1 == "P" && $4 == p && $2 == s && $3 == m' "$out/snap-$d.txt" | wc -l)
			intrash=$(awk -v t="$trash" -v n="$name" -v m="$md5" '$1 == "T" && index($4, t) == 1 && $3 == m { k = split($4, a, "/"); if (index(a[k], n ".d") == 1) print }' "$out/snap-$d.txt" | wc -l)
			if [[ $here == 1 && $intrash == 0 ]]; then
				got=P
			elif [[ $here == 0 && $intrash == 1 ]]; then
				got=T
			elif [[ $here == 0 && $intrash == 0 ]]; then
				got=GONE
				# moved or changed rather than gone?
				awk -v n="$name" '{ k = split($4, a, "/"); if (index(a[k], n) == 1) found = 1 } END { exit !found }' "$out/snap-$d.txt" && got="CHANGED"
			else
				got="P+T"
			fi
			[[ "$got" == "$want" ]] || echo "$name day $d $tag: expected $(s41_word "$want"), actual $(s41_word "$got")"
			# log: one "deleted" per move into the trash bin
			[[ $d == 0 && $want == T ]] && wantdel=1
			[[ $d -gt 0 && $want == T && ${exp:$((d - 1)):1} == P ]] && wantdel=$((wantdel + 1))
			n=$(awk -v n="$name" '$1 == n && $2 == "deleted"' "$out/log-$d.txt" | wc -l)
			[[ $n == "$wantdel" ]] || echo "$name day $d $tag: expected $wantdel log line(s) deleted, actual $n ($(awk -v n="$name" '$1 == n { print $2 }' "$out/log-$d.txt" | paste -sd, -))"
			# notices: a real notice at least a day before the move
			if [[ $notices == 1 && "$expn" != - && $want == T && ${exp:$((d - 1)):1} == P ]]; then
				local first
				first=$(for x in $(seq 0 $((d - 1))); do awk -v n="$name" '$1 == n && $2 == "notified"' "$out/log-$x.txt" | grep -q . && { echo "$x"; break; }; done)
				[[ -n "$first" && $first -lt $d ]] || echo "$name day $d $tag: expected a notice on an earlier day, actual ${first:-none}"
			fi
		done
	done <<<"$S41_SET"
	# nothing else in the trash bin and no stray files of the set
	local extra
	extra=$(awk '{ k = split($4, a, "/"); print a[k] }' "$out/snap-$((S41_DAYS - 1)).txt" | sed 's/\.d[0-9]*$//' | sort | uniq -d)
	[[ -z "$extra" ]] || echo "$(echo "$extra" | paste -sd, -) day $((S41_DAYS - 1)) $tag: expected once, actual more than once"
	[[ "$(cat "$out/sim-1.txt")" -ge 1 ]] || echo "simulation day 1 $tag: expected simulation lines in the log, actual none"
	[[ -s "$out/halt.txt" ]] || echo "deletion limit day 4 $tag: expected deletion_halt, actual none"
}

s41_word() {
	case $1 in
	P) echo "at its place" ;;
	T) echo "in the trash bin" ;;
	GONE) echo "PERMANENTLY GONE" ;;
	CHANGED) echo "moved or changed" ;;
	*) echo "$1" ;;
	esac
}

s41() {
	local rev="${S41_REV:-}" old="$WORK/app-s41-old"
	[[ -n "$rev" ]] || rev=$(git -C "$REPO" tag -l 'v*' | sort -V | tail -n1)
	[[ -n "$rev" ]] || { result FAIL S41 "no release tag v* and no OLD_REV"; return 0; }
	mkdir -p "$old"
	git -C "$REPO" archive "$rev" | tar -x -C "$old" || { result FAIL S41 "git archive $rev failed"; return 0; }
	local maxv notices=0
	maxv=$(sed -n 's/.*<nextcloud [^>]*max-version="\([0-9]*\)".*/\1/p' "$APP_SRC/appinfo/info.xml")
	[[ -z "$maxv" ]] || sed -i "s/\(<nextcloud [^>]*max-version=\"\)[0-9]*\"/\1$maxv\"/" "$old/appinfo/info.xml"
	[[ -f "$old/lib/Service/DeletionNotices.php" ]] && notices=1
	local started=$(now)
	(s41_instance old "$old") 2>"$WORK/s41-old.err" &
	local p1=$!
	(s41_instance new "$APP_SRC") 2>"$WORK/s41-new.err" &
	local p2=$!
	wait "$p1" "$p2" || true
	local t why=''
	for t in old new; do
		if [[ ! -f "$WORK/s41-$t/done" ]]; then
			why+="$t ($rev/working tree): $(cat "$WORK/s41-$t/error" 2>/dev/null || tail -n1 "$WORK/s41-$t.err"); "
		fi
	done
	[[ -z "$why" ]] || { result FAIL S41 "instance did not get through: $why"; return 0; }

	local diff="$WORK/s41-diff.txt"
	: >"$diff"
	# the same set on both
	cmp -s <(sed 's/__groupfolders\/[0-9]*\//__groupfolders\/G\//' "$WORK/s41-old/seed.txt") \
		<(sed 's/__groupfolders\/[0-9]*\//__groupfolders\/G\//' "$WORK/s41-new/seed.txt") \
		|| echo "set: expected the same files on both instances, actual different (seed.txt)" >>"$diff"
	s41_check old "$notices" >>"$diff"
	s41_check new 1 >>"$diff"
	# without notices both versions delete the same files on the same day
	local d a b
	for d in $(seq 0 $((S41_DAYS - 1))); do
		a=$(awk '$1 == "T" { k = split($4, x, "/"); sub(/\.d[0-9]+$/, "", x[k]); print x[k] }' "$WORK/s41-old/snap-$d.txt" | sort)
		b=$(awk '$1 == "T" { k = split($4, x, "/"); sub(/\.d[0-9]+$/, "", x[k]); print x[k] }' "$WORK/s41-new/snap-$d.txt" | sort)
		local f
		for f in $(comm -3 <(echo "$a") <(echo "$b") | tr -d '\t'); do
			[[ $notices == 0 && "$f" == *notify* ]] && continue
			echo "$f day $d old≠new: expected the same in both, actual in the trash bin only under $(grep -qx "$f" <<<"$a" && echo "old" || echo "new")" >>"$diff"
		done
	done
	local files dels
	files=$(grep -c . <<<"$S41_SET")
	dels=$(for d in $(seq 0 $((S41_DAYS - 1))); do echo -n "$(grep -c '^T' "$WORK/s41-new/snap-$d.txt")/"; done)
	local note="$files files, $S41_DAYS days, $rev (notices: $([[ $notices == 1 ]] && echo yes || echo no)) vs working tree, in the trash bin per day (working tree) ${dels%/}, $(( $(now) - started )) s"
	if [[ -s "$diff" ]]; then
		result FAIL S41 "$(wc -l <"$diff") deviation(s): $(head -n 10 "$diff" | paste -sd';' -)$([[ $(wc -l <"$diff") -gt 10 ]] && echo "; … all in $diff"); $note"
	else
		result PASS S41 "$note"
	fi
}
