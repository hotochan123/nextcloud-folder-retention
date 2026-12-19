#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 hotochan123
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Browser E2E tests (Playwright) of folder_retention against a throwaway Nextcloud.
#
#   dev/e2e/run.sh                      own stack (nc-factory devstack.sh, SQLite), removed afterwards
#   E2E_NS=frta dev/e2e/run.sh          use a running SQLite stack of that namespace, leave it standing
#   dev/e2e/run.sh --grep E07           extra arguments go to `playwright test`
#
# Stack: <nc-factory>/factory/devstack.sh (NCF_HOME, default: the first folder nc-factory next to
# a parent of the repo, i.e. claude_projects/nc-factory), namespace fre<4 random chars>, the first
# free port of 18700–18799, NCF_DB=sqlite. Only that namespace is ever taken down (trap on EXIT,
# INT and TERM), never one given with E2E_NS.
# Seed: per Playwright project (laptop|tablet|phone × light|dark) alice gets her own folders
# E2E-<project>/{Rules,Due,Soon} with aged files and rules (SQL through dev/it/sql.php), then one
# simulated `occ folder_retention:run` fills the log. Team folders: groupfolders from the cache shared
# with dev/it and dev/shots (dev/lib/groupfolders.sh, GitHub only for a newer release), per project
# Team-<project>/{Rules,Due} with alice as member; without groupfolders the Team folder cases are skipped.
# Browser: mcr.microsoft.com/playwright:v1.49.1-jammy in container fret-e2e-<pid> on the stack's
# network (never the host network), dev/e2e read-only at /work, results in dev/e2e/out/.
# Passwords reach the container only as environment variables.
#
# Exit: Playwright's (0 all passed, 1 failures), 2 if the stack or the build is missing.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO="$(cd "$HERE/../.." && pwd -P)"
# shellcheck source=../lib/groupfolders.sh
. "$HERE/../lib/groupfolders.sh"
if [ -z "${NCF_HOME:-}" ]; then
	# the first folder above the repo that has a sibling nc-factory (main checkout and job worktrees)
	d="$REPO"
	while [ "$d" != / ]; do
		d="$(dirname "$d")"
		[ -x "$d/nc-factory/factory/devstack.sh" ] && { NCF_HOME="$d/nc-factory"; break; }
	done
fi
NCF_HOME="${NCF_HOME:-}"
DEVSTACK="$NCF_HOME/factory/devstack.sh"
IMAGE="${E2E_IMAGE:-mcr.microsoft.com/playwright:v1.49.1-jammy}"
OUT="$HERE/out"
PW_NAME="fret-e2e-$$"
PROJECTS=(laptop-light laptop-dark tablet-light tablet-dark phone-light phone-dark)

die() { echo "e2e: $*" >&2; exit 2; }
info() { echo "  · $*" >&2; }

[ -x "$DEVSTACK" ] || die "no nc-factory devstack at $DEVSTACK (set NCF_HOME)"
compgen -G "$REPO/js/*.mjs" >/dev/null || die "no js/ build – run npm run build first"
command -v jq >/dev/null || die "jq is needed"

OWN_NS=""
ENVF=""
cleanup() {
	local rc=$?
	[ -z "$ENVF" ] || rm -f "$ENVF"
	docker rm -f "$PW_NAME" >/dev/null 2>&1 || true
	if [ -n "$OWN_NS" ]; then
		"$DEVSTACK" down "$OWN_NS" >/dev/null 2>&1 || true
	fi
	exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [ -n "${E2E_NS:-}" ]; then
	NS="$E2E_NS"
	ENV_JSON="$("$DEVSTACK" env "$NS")" || die "no stack $NS"
	[ "$(jq -r .db <<<"$ENV_JSON")" = sqlite ] || die "stack $NS is not SQLite (start it with NCF_DB=sqlite)"
else
	used="$(docker ps --format '{{.Ports}}')"
	tries=0
	for port in $(seq 18700 18799); do
		grep -q ":$port->" <<<"$used" && continue
		ns="fre$(head -c 64 /dev/urandom | tr -dc 'a-z0-9' | head -c 4)"
		OWN_NS="$ns"
		info "stack $ns on port $port (SQLite, ≈ 1–2 min)"
		rc=0
		NCF_DB=sqlite "$DEVSTACK" up "$ns" "$port" "folder_retention=$REPO" >"${TMPDIR:-/tmp}/fret-e2e-$$.log" 2>&1 || rc=$?
		if [ "$rc" -eq 0 ]; then
			NS="$ns"
			break
		fi
		# any failure (a port another run took meanwhile fails in docker run with exit 1, a refused
		# port with exit 2): leave nothing of this namespace behind and try the next free port
		"$DEVSTACK" down "$ns" >/dev/null 2>&1 || true
		OWN_NS=""
		echo "e2e: devstack up $ns on port $port failed (exit $rc):" >&2
		tail -n 5 "${TMPDIR:-/tmp}/fret-e2e-$$.log" >&2
		tries=$((tries + 1))
		[ "$tries" -lt 5 ] || die "no free port after 5 tries"
		used="$(docker ps --format '{{.Ports}}')"
	done
	rm -f "${TMPDIR:-/tmp}/fret-e2e-$$.log"
	[ -n "${NS:-}" ] || die "no free port in 18700–18799"
	ENV_JSON="$("$DEVSTACK" env "$NS")"
fi

NC="ncf-$NS-nc"
URL="$(jq -r .url <<<"$ENV_JSON")"
ADMIN_PASS="$(jq -r .admin.pass <<<"$ENV_JSON")"
USER_PASS="$(jq -r .users.alice <<<"$ENV_JSON")"
occ() { docker exec -u 33 "$NC" php occ "$@"; }
sql() { docker exec -u 33 "$NC" php /tmp/fret-sql.php "$@"; }

# ------------------------------------------------------------------ seed

info "seeding $NS"
occ config:system:set trusted_domains 9 --value="$NC" >/dev/null
occ config:system:set default_language --value=en >/dev/null
occ config:system:set default_locale --value=en_US >/dev/null
occ config:system:set default_timezone --value=UTC >/dev/null
occ config:app:set folder_retention simulation_mode --value=true --type=boolean >/dev/null
docker cp "$REPO/dev/it/sql.php" "$NC:/tmp/fret-sql.php" >/dev/null

# the helpers act as alice unless EU/EP name another account and its password
dav() { printf '%s/remote.php/dav/files/%s/%s' "$URL" "${EU:-alice}" "${1// /%20}"; }
mkcol() { curl -s -o /dev/null -u "${EU:-alice}:${EP:-$USER_PASS}" -X MKCOL "$(dav "$1")"; }
fileid() {
	curl -sf -u "${EU:-alice}:${EP:-$USER_PASS}" -X PROPFIND -H 'Depth: 0' -H 'Content-Type: application/xml' \
		--data '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:fileid/></d:prop></d:propfind>' \
		"$(dav "$1")" | sed -n 's/.*<oc:fileid>\([0-9]*\)<\/oc:fileid>.*/\1/p'
}
# put <path> <seconds ago>: upload, then age mtime, upload/creation time and "first seen"
put() {
	local id ts
	head -c 2048 /dev/urandom | curl -sf -o /dev/null -u "${EU:-alice}:${EP:-$USER_PASS}" -T - "$(dav "$1")"
	id="$(fileid "$1")"
	[ -n "$id" ] || die "upload of $1 failed"
	ts=$(( $(date +%s) - $2 ))
	sql "UPDATE oc_filecache SET mtime = ? WHERE fileid = ?" "$ts" "$id"
	sql "INSERT OR IGNORE INTO oc_filecache_extended (fileid) VALUES (?)" "$id"
	sql "UPDATE oc_filecache_extended SET upload_time = ?, creation_time = ? WHERE fileid = ?" "$ts" "$ts" "$id"
	sql "INSERT OR REPLACE INTO oc_folder_retention_seen (file_id, first_seen) VALUES (?, ?)" "$id" "$ts"
}
# rule30 <folder path>: 30 days, subfolders too, from the upload
rule30() {
	local id t
	id="$(fileid "$1")"
	[ -n "$id" ] || die "folder $1 not found"
	t=$(date +%s)
	sql "DELETE FROM oc_folder_retention_rules WHERE folder_id = ?" "$id"
	sql "INSERT INTO oc_folder_retention_rules (folder_id, period_value, period_unit, scope, basis, notify, created_by, created_at, updated_at)
		VALUES (?, 30, 'day', 'inherit', 'created', 0, 'admin', ?, ?)" "$id" "$t" "$t"
}

DAY=86400
for p in "${PROJECTS[@]}"; do
	if [ -n "$(fileid "E2E-$p")" ]; then
		# a reused stack (E2E_NS): drop the rule E01/E02 left on Rules/
		sql "DELETE FROM oc_folder_retention_rules WHERE folder_id = ?" "$(fileid "E2E-$p/Rules")"
		continue
	fi
	mkcol "E2E-$p"; mkcol "E2E-$p/Rules"; mkcol "E2E-$p/Due"; mkcol "E2E-$p/Soon"
	put "E2E-$p/Rules/a.txt" 60
	put "E2E-$p/plain-$p.txt" 60
	put "E2E-$p/Due/old-$p.pdf" $((400 * DAY))
	# due in 2 days minus 10 minutes: the badge reads "in 2 days" (ceil) for the whole run
	put "E2E-$p/Soon/soon-$p.txt" $((28 * DAY + 600))
	rule30 "E2E-$p/Due"
	rule30 "E2E-$p/Soon"
done

# Team folders (groupfolders from the shared cache of dev/lib/groupfolders.sh, never the App Store):
# per project Team-<p>/{Rules,Due} with alice as member, team-due-<p>.pdf 400 days old, rule on Due
GF=0
if occ app:list --output=json | jq -e '.enabled.groupfolders' >/dev/null; then
	GF=1
	info "groupfolders $(occ app:list --output=json | jq -r '.enabled.groupfolders') (already enabled)"
else
	major="$(occ status --output=json | jq -r '.versionstring' | cut -d. -f1)"
	if gf_fetch "$major"; then
		info "groupfolders $GF_TAG_USED ($GF_FROM)"
		docker cp "$GF_TGZ" "$NC:/tmp/gf.tgz" >/dev/null
		docker exec "$NC" sh -c 'rm -rf /var/www/html/custom_apps/groupfolders && mkdir -p /var/www/html/custom_apps/groupfolders \
			&& tar xzf /tmp/gf.tgz --strip-components=1 -C /var/www/html/custom_apps/groupfolders \
			&& chown -R www-data:www-data /var/www/html/custom_apps/groupfolders && rm -f /tmp/gf.tgz'
		if gf_out="$(occ app:enable groupfolders 2>&1)"; then
			GF=1
		else
			GF_WHY="groupfolders $GF_TAG_USED could not be enabled: $(tail -n1 <<<"$gf_out")"
		fi
	fi
fi
if [ "$GF" = 1 ]; then
	occ group:add e2e-team >/dev/null 2>&1 || true
	occ group:adduser e2e-team alice >/dev/null
	# alice's file system set up again: a new Team folder mount reaches oc_mounts
	curl -s -o /dev/null -u "alice:$USER_PASS" -X PROPFIND -H 'Depth: 1' "$(dav '')"
	NEW=()
	for p in "${PROJECTS[@]}"; do
		if [ -n "$(fileid "Team-$p")" ]; then
			# a reused stack (E2E_NS): drop the rule E09 left on Team-<p>/Rules
			sql "DELETE FROM oc_folder_retention_rules WHERE folder_id = ?" "$(fileid "Team-$p/Rules")"
			continue
		fi
		gid="$(occ groupfolders:create "Team-$p" | tail -n1 | tr -dc '0-9')"
		[ -n "$gid" ] || die "Team folder Team-$p could not be created"
		occ groupfolders:group "$gid" e2e-team write share delete >/dev/null
		NEW+=("$p")
	done
	# a new Team folder (and alice's new group) may reach her mounts only after the caches
	# (memcache, Redis) caught up: ask again for up to 60 s
	for p in "${NEW[@]}"; do
		tries=0
		until [ -n "$(fileid "Team-$p")" ]; do
			tries=$((tries + 1))
			if [ "$tries" -gt 30 ]; then
				occ groupfolders:list >&2 || true
				die "Team folder Team-$p not visible for alice after 60 s"
			fi
			sleep 2
			curl -s -o /dev/null -u "alice:$USER_PASS" -X PROPFIND -H 'Depth: 1' "$(dav '')"
		done
		[ "$tries" -eq 0 ] || info "Team-$p visible for alice after $((tries * 2)) s"
	done
	for p in "${NEW[@]}"; do
		mkcol "Team-$p/Rules"; mkcol "Team-$p/Due"
		put "Team-$p/Rules/team-a.txt" 60
		put "Team-$p/Due/team-due-$p.pdf" $((400 * DAY))
		rule30 "Team-$p/Due"
	done
else
	echo "e2e: Team folder cases skipped: $GF_WHY" >&2
fi
# Accounts with long hex IDs, as OIDC logins (Microsoft Entra ID) create them: two share the
# display name "Anna Müller" (the tree appends the shortened ID), a third is toggled to a workspace
# account by E14. Anna's Akten/akte-hex.pdf is 400 days old under a 30-day rule (Upcoming, log).
OIDC_A=a3f9e1b2c4d5e6f708192a3b4c5d6e7f
OIDC_B=b77c04d1aa99ffee0011223344556677
OIDC_C=c0ffee00c0ffee00c0ffee00c0ffee00
# always 28 characters (E2e- plus 24 hex digits): the password policy wants at least 10, and
# filtering random bytes to letters and digits left fewer than 6 in about one run of six
OIDC_PASS="E2e-$(od -An -N12 -tx1 /dev/urandom | tr -d ' \n')"
[ "${#OIDC_PASS}" -eq 28 ] || die "could not generate the OIDC test password"
# occ with the password in OC_PASS (never on a command line); SQLite may answer "database is locked":
# up to three tries, then stop with occ's own message
occ_pass() {
	local out try
	for try in 1 2 3; do
		if out="$(OC_PASS="$OIDC_PASS" docker exec -u 33 -e OC_PASS "$NC" php occ "$@" 2>&1)"; then
			return 0
		fi
		sleep 2
	done
	die "occ $1: $(tail -n 2 <<<"$out")"
}
for u in "$OIDC_A:Anna Müller" "$OIDC_B:Anna Müller" "$OIDC_C:Projektarchiv"; do
	uid="${u%%:*}"
	if occ user:info "$uid" >/dev/null 2>&1; then
		occ_pass user:resetpassword --password-from-env "$uid"
	else
		occ_pass user:add --password-from-env --display-name="${u#*:}" "$uid"
	fi
	# a first login sets up the home folder and its mount (the tree only lists seen accounts)
	curl -s -o /dev/null -u "$uid:$OIDC_PASS" -X PROPFIND -H 'Depth: 0' "$URL/remote.php/dav/files/$uid/"
done
if [ -z "$(EU=$OIDC_A EP=$OIDC_PASS fileid Akten)" ]; then
	EU=$OIDC_A EP=$OIDC_PASS mkcol Akten
	EU=$OIDC_A EP=$OIDC_PASS put Akten/akte-hex.pdf $((400 * DAY))
	EU=$OIDC_A EP=$OIDC_PASS rule30 Akten
fi
# E16: per project E2E-<p>/Long with long names (due, in 3 days, a later date) and brief.txt with a
# foreign tag, retention tags on
# (the Files app hides the app's tags and the date text in a narrow list, src/filesRoom.js)
for p in "${PROJECTS[@]}"; do
	[ -z "$(fileid "E2E-$p/Long")" ] || continue
	mkcol "E2E-$p/Long"
	put "E2E-$p/Long/Landing page copy v3.docx" $((27 * DAY))
	put "E2E-$p/Long/Quarterly campaign budget overview.pdf" $((3 * DAY))
	put "E2E-$p/Long/Social media plan for the spring launch.txt" $((400 * DAY))
	put "E2E-$p/Long/brief.txt" $((5 * DAY))
	rule30 "E2E-$p/Long"
done
# E20: per project folders whose long names differ only at the end (a year) and one of 131 characters,
# under E2E-<p>; E21: a snake_case name and one word longer than a phone's line;
# no files, no rule (the other cases count rules and files, not folders)
LONG_NAMES=("Archiv Kundenkorrespondenz Jahrgang 2023" "Archiv Kundenkorrespondenz Jahrgang 2024"
	"Projektunterlagen der Abteilung Öffentlichkeitsarbeit für die Neugestaltung des Kundenportals mit Entwürfen, Freigaben und Übergabe"
	"Steuerunterlagen_Belege_Quartalsabschluss_2025" "Donaudampfschifffahrtsgesellschaftskapitänsmützensammlung")
for p in "${PROJECTS[@]}"; do
	for name in "${LONG_NAMES[@]}"; do
		curl -s -o /dev/null -u "alice:$USER_PASS" -X MKCOL "$(dav "E2E-$p")/$(jq -rn --arg n "$name" '$n | @uri')"
	done
done
occ config:app:set folder_retention tags_enabled --value=true --type=boolean >/dev/null
occ folder_retention:tags >/dev/null
# a foreign tag on brief.txt stays in the row whatever the width. Created after the app's tags on
# purpose: Nextcloud 34 drops a tag from a folder listing when its ID equals its position in the
# file's tag list (SystemTagPlugin::getTagsForFile, array union) – a fresh tag with ID 1 would vanish.
for p in "${PROJECTS[@]}"; do
	occ tag:files:add "alice/files/E2E-$p/Long/brief.txt" "Client Atlas" public >/dev/null
done
occ folder_retention:run >/dev/null
# an entry as a real run writes it (the stored text names the account by its ID only)
if [ "$(sql "SELECT COUNT(*) FROM oc_folder_retention_log WHERE path LIKE ?" "%/Akten/geloescht-hex.pdf")" = 0 ]; then
	sql "INSERT INTO oc_folder_retention_log (file_id, storage_id, path, rule_label, reference_date, reference_source, deleted_at, mode, status, message)
		VALUES (999999901, 1, ?, '30 days', ?, 'upload', ?, 'real', 'deleted', ?)" \
		"Personal · $OIDC_A/Akten/geloescht-hex.pdf" $(( $(date +%s) - 400 * DAY )) "$(date +%s)" \
		"Moved to the trash bin via account $OIDC_A (trash bin/activity name $OIDC_A as the deleting user; folder_retention deleted it)"
fi
info "log entries: $(sql "SELECT COUNT(*) FROM oc_folder_retention_log")"

# ------------------------------------------------------------------ playwright

mkdir -p "$OUT"
# the container runs as a uid without an account on the host (uid 1000, the image's pwuser, is a
# real account here); it may write only out/ and its npm cache volume
RUN_UID="${E2E_UID:-47002}"
chmod 777 "$OUT"
docker run --rm -u root -v fret-e2e-npm:/cache "$IMAGE" chown "$RUN_UID:$RUN_UID" /cache
info "playwright against http://$NC"
# the passwords go through a mode-600 env file, never on a command line (ps, docker inspect)
ENVF="$(mktemp)"
printf 'E2E_ADMIN_PASS=%s\nE2E_USER_PASS=%s\nE2E_GF=%s\nE2E_GF_WHY=%s\n' "$ADMIN_PASS" "$USER_PASS" "$GF" "${GF_WHY:-}" >"$ENVF"
set +e
# in the background + wait: a TERM reaches the trap at once, which removes the container
docker run --rm --name "$PW_NAME" --network "ncf-$NS-net" --shm-size=1g \
	-v "$HERE:/work:ro" -v "$OUT:/out" -v fret-e2e-npm:/cache -e npm_config_cache=/cache -e HOME=/tmp/home \
	--env-file "$ENVF" -e "E2E_BASE=http://$NC" -e E2E_OUT=/out \
	-e CI=1 -u "$RUN_UID:$RUN_UID" -w /tmp "$IMAGE" \
	bash -c 'set -e; mkdir -p /tmp/home e2e && cp -r /work/package.json /work/package-lock.json /work/playwright.config.mjs /work/lib /work/*.spec.mjs e2e/ \
		&& cd e2e && npm ci --no-audit --no-fund --loglevel=error >/dev/null && node node_modules/@playwright/test/cli.js test "$@"' _ "$@" &
PW_PID=$!
wait "$PW_PID"
rc=$?
set -e
exit "$rc"
