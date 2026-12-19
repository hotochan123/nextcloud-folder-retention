#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 hotochan123
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Acceptance data set of folder_retention: loads a data set as on a real server into a RUNNING dev stack of
# the nc-factory (factory/devstack.sh, any database). The acceptance run before every release calls it
# (factory.json "abnahme.seed"); see dev/abnahme/README.md.
#
#   dev/abnahme/seed.sh <ns>          e.g. dev/abnahme/seed.sh frta (stack ncf-frta-*)
#
# Idempotent: a second run creates nothing twice, puts rules, defaults and settings back and rebuilds the log,
# and ends with the same figures. Starts and stops no stack; touches only the containers ncf-<ns>-*.
# groupfolders comes from the cache shared with dev/e2e, dev/it and dev/shots (dev/lib/groupfolders.sh).
# Passwords never reach a command line: occ gets them through OC_PASS, curl through a config on stdin.
#
# Exit: 0 done (figures on stdout), 1 a step failed, 2 no such stack or bad arguments.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO="$(cd "$HERE/../.." && pwd -P)"
# shellcheck source=../lib/groupfolders.sh
. "$HERE/../lib/groupfolders.sh"
START=$(date +%s)

die() { echo "abnahme seed: $1" >&2; exit "${2:-1}"; }
info() { echo "  · $*" >&2; }

NS="${1:-}"
[[ "$NS" =~ ^[a-z][a-z0-9]{1,11}$ ]] || die "usage: dev/abnahme/seed.sh <ns> (namespace of a running dev stack)" 2
if [ -z "${NCF_HOME:-}" ]; then
	d="$REPO"
	while [ "$d" != / ]; do
		d="$(dirname "$d")"
		[ -x "$d/nc-factory/factory/devstack.sh" ] && { NCF_HOME="$d/nc-factory"; break; }
	done
fi
DEVSTACK="${NCF_HOME:-}/factory/devstack.sh"
[ -x "$DEVSTACK" ] || die "no nc-factory devstack.sh (set NCF_HOME)" 2
command -v jq >/dev/null || die "jq is needed" 2
NC="ncf-$NS-nc"
ENV_JSON="$("$DEVSTACK" env "$NS" 2>/dev/null)" || die "no running dev stack $NS (start it with devstack.sh up)" 2
[ "$(docker inspect -f '{{.State.Running}}' "$NC" 2>/dev/null)" = true ] || die "container $NC is not running" 2
URL="$(jq -r .url <<<"$ENV_JSON")"
ADMIN_PASS="$(jq -r .admin.pass <<<"$ENV_JSON")"
ALICE_PASS="$(jq -r .users.alice <<<"$ENV_JSON")"

occ() { docker exec -u 33 "$NC" php occ "$@"; }
# curl as <user> with the password from stdin config (never on the command line)
curl_as() {
	local user="$1" pass="$2"
	shift 2
	printf 'user = "%s:%s"\n' "$user" "$pass" | curl -s -K - "$@"
}

info "dev stack $NS ($URL)"
occ config:system:set default_language --value=de >/dev/null
occ config:system:set default_locale --value=de_DE >/dev/null
occ config:system:set default_timezone --value=Europe/Berlin >/dev/null
# a German server: the app fixed its content language (tag names, log texts, "Persönlich · …") when it was
# enabled, before default_language was set, so it is set here too (tags without words switched off)
CONTENT_LANG=de
occ config:app:set folder_retention tag_language --value="$CONTENT_LANG" >/dev/null
occ config:app:delete folder_retention tag_format >/dev/null
occ config:app:set folder_retention simulation_mode --value=true --type=boolean >/dev/null

# ------------------------------------------------------------------ groupfolders
if ! occ app:list --output=json | jq -e '.enabled.groupfolders' >/dev/null; then
	major="$(occ status --output=json | jq -r '.versionstring' | cut -d. -f1)"
	gf_fetch "$major" || die "groupfolders not available: $GF_WHY"
	info "groupfolders $GF_TAG_USED ($GF_FROM)"
	docker cp "$GF_TGZ" "$NC:/tmp/gf.tgz" >/dev/null
	docker exec "$NC" sh -c 'rm -rf /var/www/html/custom_apps/groupfolders && mkdir -p /var/www/html/custom_apps/groupfolders \
		&& tar xzf /tmp/gf.tgz --strip-components=1 -C /var/www/html/custom_apps/groupfolders \
		&& chown -R www-data:www-data /var/www/html/custom_apps/groupfolders && rm -f /tmp/gf.tgz'
	occ app:enable groupfolders >/dev/null || die "groupfolders $GF_TAG_USED could not be enabled"
fi

# ------------------------------------------------------------------ accounts
# 32 hex digits as OIDC logins (Microsoft Entra ID) create them; two share the display name "Anna Müller",
# "Projektarchiv Vertrieb" is a workspace account (the default rule applies to its files)
HEX_A=a3f9e1b2c4d5e6f708192a3b4c5d6e7f
HEX_B=b77c04d1aa99ffee0011223344556677
HEX_C=c0ffee00c0ffee00c0ffee00c0ffee00
HEX_D=d41d8cd98f00b204e9800998ecf8427e
HEX_PASS="Abn-$(od -An -N12 -tx1 /dev/urandom | tr -d ' \n')"
for u in "$HEX_A:Anna Müller" "$HEX_B:Anna Müller" "$HEX_C:Projektarchiv Vertrieb" "$HEX_D:Jürgen Weiß-Öztürk"; do
	uid="${u%%:*}"
	if ! occ user:info "$uid" >/dev/null 2>&1; then
		OC_PASS="$HEX_PASS" docker exec -u 33 -e OC_PASS "$NC" php occ user:add --password-from-env --display-name="${u#*:}" "$uid" >/dev/null \
			|| die "account $uid could not be created"
		# the first login sets up the home folder and its mount (the tree lists only accounts it has seen)
		curl_as "$uid" "$HEX_PASS" -o /dev/null -X PROPFIND -H 'Depth: 0' "$URL/remote.php/dav/files/$uid/"
	fi
done
occ config:app:set folder_retention workspace_accounts --value="[\"$HEX_C\"]" >/dev/null
occ group:add abnahme-team >/dev/null 2>&1 || true
occ group:adduser abnahme-team alice >/dev/null

# ------------------------------------------------------------------ Team folders
declare -A GID
TEAMS=("team1:Buchhaltung & Steuern" "team2:Personalakten 👥" "team3:Projekte 2019–2026")
for t in "${TEAMS[@]}"; do
	key="${t%%:*}" name="${t#*:}"
	gid="$(occ groupfolders:list --output=json | jq -r --arg n "$name" 'map(select((.mountPoint // .mount_point) == $n)) | .[0].id // empty')"
	if [ -z "$gid" ]; then
		gid="$(occ groupfolders:create "$name" | tail -n1 | tr -dc '0-9')"
		[ -n "$gid" ] || die "Team folder $name could not be created"
		occ groupfolders:group "$gid" abnahme-team write share delete >/dev/null
	fi
	GID[$key]="$gid"
done

# ------------------------------------------------------------------ folders and files
AREAS="$(jq -n --arg a "$HEX_A" --arg b "$HEX_B" --arg c "$HEX_C" --arg d "$HEX_D" \
	--argjson t1 "${GID[team1]}" --argjson t2 "${GID[team2]}" --argjson t3 "${GID[team3]}" \
	'{alice: {uid: "alice"}, hexA: {uid: $a}, hexB: {uid: $b}, hexC: {uid: $c}, hexD: {uid: $d},
	  team1: {gid: $t1}, team2: {gid: $t2}, team3: {gid: $t3}}')"
docker cp "$HERE/seed.php" "$NC:/tmp/fret-abnahme.php" >/dev/null
docker exec -u 33 -i "$NC" sh -c 'cat > /tmp/fret-abnahme.json' <<<"$AREAS"
seed() { docker exec -u 33 "$NC" php /tmp/fret-abnahme.php "$1" /tmp/fret-abnahme.json "$CONTENT_LANG"; }
out="$(seed files 2>&1)" || die "seed.php files failed: $(tail -n 8 <<<"$out")"; info "$out"
for uid in alice "$HEX_A" "$HEX_B" "$HEX_C" "$HEX_D"; do
	occ files:scan --path="/$uid/files" >/dev/null || die "files:scan of $uid failed"
done
for key in team1 team2 team3; do
	occ groupfolders:scan "${GID[$key]}" >/dev/null || die "groupfolders:scan ${GID[$key]} failed"
done
out="$(seed meta 2>&1)" || die "seed.php meta failed: $(tail -n 8 <<<"$out")"; info "$out"
# the app came to a server whose files already existed: every seed file counts as existing, not as new
# (a new file would take its "first seen" date, and a restored one could not show as "restored")
occ config:app:set folder_retention seen_max_fileid --value="$(seed maxid)" --type=integer >/dev/null

# alice (member of abnahme-team) must see the Team folders before the run counts them
tries=0
until [ "$(curl_as alice "$ALICE_PASS" -X PROPFIND -H 'Depth: 1' "$URL/remote.php/dav/files/alice/" | grep -o 'Projekte%202019' | head -n1)" ]; do
	tries=$((tries + 1))
	[ "$tries" -le 30 ] || die "Team folders not visible for alice after 60 s"
	sleep 2
done

# ------------------------------------------------------------------ tags, run, log
occ config:app:set folder_retention tags_enabled --value=true --type=boolean >/dev/null
# the sync gives every file the tag in the content language and deletes tags of another language
out="$(occ folder_retention:tags 2>&1)" || die "occ folder_retention:tags failed: $(tail -n 4 <<<"$out")"
occ folder_retention:run >/dev/null || die "occ folder_retention:run failed"
out="$(seed log 2>&1)" || die "seed.php log failed: $(tail -n 8 <<<"$out")"; info "$out"

# ------------------------------------------------------------------ figures
api() { curl_as admin "$ADMIN_PASS" -H 'OCS-APIRequest: true' -H 'Accept: application/json' "$URL/index.php/apps/folder_retention/api/$1"; }
seed count
echo "Konten mit Hex-ID: $(occ user:list --output=json | jq '[keys[] | select(test("^[0-9a-f]{32}$"))] | length')"
echo "Workspace-Konten: $(occ config:app:get folder_retention workspace_accounts | jq length)"
echo "Team-Ordner: $(occ groupfolders:list --output=json | jq length)"
tagnames="$(occ tag:list --output=json | jq -r '[.. | objects | select(has("name")) | .name] | .[]')"
echo "Tags: $(grep -c '^Aufbewahrung: ' <<<"$tagnames" || true), englisch: $(grep -c '^Retention: ' <<<"$tagnames" || true)"
upcoming="$(api 'preview?folderId=all&days=30')"
echo "Upcoming (30 Tage): $(jq '.total' <<<"$upcoming")"
echo "Bezugsquellen in Upcoming: $(jq -r '[.items[].referenceSource] | unique | join(", ")' <<<"$upcoming")"
echo "Log-Tage: $(api 'log/days' | jq '.total')"
echo "Laufzeit (s): $(($(date +%s) - START))"
