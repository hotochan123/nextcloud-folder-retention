# SPDX-FileCopyrightText: 2026 hotochan123
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# groupfolders for the throwaway test instances (dev/it, dev/e2e, dev/shots): the GitHub source
# tarball, never apps.nextcloud.com, kept in ONE cache on this machine that every run shares.
# Source it, then call
#
#   gf_fetch <nextcloud major>
#
# which sets GF_TGZ (path of the tarball), GF_TAG_USED (e.g. v22.0.6) and GF_FROM (cache | GitHub),
# or on failure GF_TGZ='' and GF_WHY (one line why). Returns 0 / 1, never exits the caller.
# GitHub is only asked which release is the newest one; a tarball already in the cache is never
# downloaded again. Without GitHub the newest matching tarball of the cache is used.
#
# Environment:
#   GF_TAG=v22.0.6        pin the release (from the cache if there, else from GitHub)
#   FRET_GF_CACHE=<dir>   cache folder (default ${XDG_CACHE_HOME:-$HOME/.cache}/folder_retention/groupfolders)
#   GF_API=<url>          base URL of the GitHub API (default https://api.github.com; for tests)
#   GF_DL=<url>           base URL of the tarballs (default https://github.com; for tests)

gf_fetch() {
	local major=${1:-} gfmajor tag latest tmp f
	GF_TGZ=''
	GF_TAG_USED=''
	GF_FROM=''
	GF_WHY=''
	if ! [[ "$major" =~ ^[0-9]+$ ]]; then
		GF_WHY="unknown Nextcloud version '$major'"
		return 1
	fi
	local cache="${FRET_GF_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/folder_retention/groupfolders}"
	local api="${GF_API:-https://api.github.com}" dl="${GF_DL:-https://github.com}"
	if ! mkdir -p "$cache" 2>/dev/null; then
		GF_WHY="cache folder $cache cannot be created"
		return 1
	fi
	# groupfolders has counted in lockstep since NC 30 = v18: v(NC-12)
	gfmajor=$((major - 12))
	tag="${GF_TAG:-}"
	if [[ -n "$tag" ]] && ! [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
		GF_WHY="GF_TAG '$tag' is not of the form vX.Y.Z"
		return 1
	fi
	if [[ -z "$tag" ]]; then
		tag=$(curl -fsSL --max-time 20 "$api/repos/nextcloud/groupfolders/releases?per_page=100" 2>/dev/null \
			| sed -n 's/.*"tag_name": *"\(v[0-9.]*\)".*/\1/p' | grep -E "^v$gfmajor\.[0-9]+\.[0-9]+$" \
			| sort -V | tail -n1 || true)
	fi
	if [[ -n "$tag" && -s "$cache/groupfolders-$tag.tar.gz" ]]; then
		GF_TGZ="$cache/groupfolders-$tag.tar.gz"
		GF_TAG_USED=$tag
		GF_FROM=cache
		return 0
	fi
	if [[ -n "$tag" ]]; then
		# unique temp name in the cache folder, then an atomic mv: parallel runs never see half a file
		tmp="$cache/.groupfolders-$tag.$$.$RANDOM.part"
		if curl -fsSL --max-time 300 -o "$tmp" "$dl/nextcloud/groupfolders/archive/refs/tags/$tag.tar.gz" 2>/dev/null \
			&& gzip -t "$tmp" 2>/dev/null && mv -f "$tmp" "$cache/groupfolders-$tag.tar.gz"; then
			GF_TGZ="$cache/groupfolders-$tag.tar.gz"
			GF_TAG_USED=$tag
			GF_FROM=GitHub
			return 0
		fi
		rm -f "$tmp"
		if [[ -n "${GF_TAG:-}" ]]; then
			GF_WHY="groupfolders $tag neither in the cache $cache nor downloadable from GitHub"
			return 1
		fi
	fi
	# GitHub unreachable, no matching release there or the download failed: newest one of the cache
	latest=''
	for f in "$cache"/groupfolders-v"$gfmajor".*.tar.gz; do
		[[ -s "$f" ]] || continue
		f=${f##*/groupfolders-}
		latest+="${f%.tar.gz}"$'\n'
	done
	latest=$(printf '%s' "$latest" | grep -E "^v$gfmajor\.[0-9]+\.[0-9]+$" | sort -V | tail -n1 || true)
	if [[ -n "$latest" ]]; then
		GF_TGZ="$cache/groupfolders-$latest.tar.gz"
		GF_TAG_USED=$latest
		GF_FROM=cache
		return 0
	fi
	if [[ -n "$tag" ]]; then
		GF_WHY="download of groupfolders $tag from GitHub failed and no v$gfmajor.x in the cache $cache"
	else
		GF_WHY="no groupfolders v$gfmajor.x for NC $major: GitHub gave no release and none is in the cache $cache"
	fi
	return 1
}
