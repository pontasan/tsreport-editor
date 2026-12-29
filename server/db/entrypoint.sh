#!/bin/bash
set -euo pipefail

# Pass non-server diagnostic invocations directly through without mutating PGDATA.
if [ "${1:-}" != "postgres" ]; then
    exec "$@"
fi

log_info() {
    printf '[%s] [tsreport-db] %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*"
}

log_error() {
    printf '[%s] [tsreport-db] [ERROR] %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*" >&2
}

log_rule() {
    log_info "============================================================"
}

TARGET_FULL_VERSION="$(postgres --version | awk '{print $3}')"
TARGET_MAJOR="${TARGET_FULL_VERSION%%.*}"
NEW_BINDIR="/opt/pgsql/${TARGET_MAJOR}/bin"
PGDATA_PARENT="$(dirname "${PGDATA}")"
PGDATA_BASE="$(basename "${PGDATA}")"
VERIFIED_DIR="${PGDATA_PARENT}/.${PGDATA_BASE}.upgrade-verified-${TARGET_MAJOR}"
VERSION_MARKER="${PGDATA}/.tsreport_pg_version"

write_postgresql_conf_footer() {
    local datadir="$1"
    cat <<EOF >> "${datadir}/postgresql.conf"

# Managed by tsreport-editor entrypoint.sh
port = ${DB_PORT}
listen_addresses = '*'
max_connections = 200
# max_worker_processes = 4
# max_parallel_workers_per_gather = 2
# log_min_duration_statement = 0
deadlock_timeout = 10000ms
shared_preload_libraries = 'pg_bigm'
EOF
}

write_pg_hba_conf() {
    local datadir="$1"
    cat <<EOF > "${datadir}/pg_hba.conf"
local   all         all                               trust
host    all         all         0.0.0.0/0             scram-sha-256
host    all         all         ::/0                  scram-sha-256
EOF
}

start_local_maintenance() {
    local bindir="$1"
    local datadir="$2"
    "${bindir}/pg_ctl" start -w -D "${datadir}" -o "-c listen_addresses='' -p ${DB_PORT}"
}

stop_local_maintenance() {
    local bindir="$1"
    local datadir="$2"
    "${bindir}/pg_ctl" stop -w -m smart -D "${datadir}"
}

refresh_auth_and_extensions() {
    local bindir="$1"
    local datadir="$2"

    "${bindir}/psql" -v ON_ERROR_STOP=1 -v db_pass="${DB_PASS}" -U postgres -p "${DB_PORT}" -d postgres <<'EOSQL'
SET password_encryption = 'scram-sha-256';
ALTER USER postgres WITH ENCRYPTED PASSWORD :'db_pass';
EOSQL

    write_pg_hba_conf "${datadir}"

    # Update pg_bigm in any database where it is already installed, and ensure
    # it is present in the primary application database.
    local db_exists
    db_exists="$("${bindir}/psql" -At -v ON_ERROR_STOP=1 -v db_name="${DB_NAME}" -U postgres -p "${DB_PORT}" -d postgres <<'EOSQL'
SELECT count(*) FROM pg_database WHERE datname = :'db_name';
EOSQL
)"
    if [ "${db_exists}" = "1" ]; then
        "${bindir}/psql" -v ON_ERROR_STOP=1 -U postgres -p "${DB_PORT}" -d "${DB_NAME}" <<'EOSQL'
CREATE EXTENSION IF NOT EXISTS pg_bigm;
ALTER EXTENSION pg_bigm UPDATE;
EOSQL
    fi

    local postgres_has_bigm
    postgres_has_bigm="$("${bindir}/psql" -At -v ON_ERROR_STOP=1 -U postgres -p "${DB_PORT}" -d postgres -c "SELECT count(*) FROM pg_extension WHERE extname = 'pg_bigm'")"
    if [ "${postgres_has_bigm}" = "1" ]; then
        "${bindir}/psql" -v ON_ERROR_STOP=1 -U postgres -p "${DB_PORT}" -d postgres -c "ALTER EXTENSION pg_bigm UPDATE;"
    fi
}

initialize_fresh_cluster() {
    log_rule
    log_info "PostgreSQL Startup & Version Check"
    log_info "  Container binary version : PostgreSQL ${TARGET_FULL_VERSION} (major: ${TARGET_MAJOR})"
    log_info "  Data directory (PGDATA)  : ${PGDATA}"
    log_info "  Existing data version    : none (uninitialized volume)"
    log_info "  Action                   : Fresh cluster initialization"
    log_rule

    log_info "[Step 1/4] Running initdb (UTF-8, libc ja_JP.UTF-8) at ${PGDATA}..."
    "${NEW_BINDIR}/initdb" --encoding=UTF-8 --locale-provider=libc --locale=ja_JP.UTF-8 -D "${PGDATA}"
    write_postgresql_conf_footer "${PGDATA}"
    write_pg_hba_conf "${PGDATA}"

    log_info "[Step 2/4] Starting local-only maintenance server (TCP closed to external clients)..."
    start_local_maintenance "${NEW_BINDIR}" "${PGDATA}"

    log_info "[Step 3/4] Creating database '${DB_NAME}', enabling pg_bigm, and applying schema DDL..."
    "${NEW_BINDIR}/psql" -v ON_ERROR_STOP=1 -v db_pass="${DB_PASS}" -U postgres -p "${DB_PORT}" -d postgres <<-EOSQL
        SET password_encryption = 'scram-sha-256';
        ALTER USER postgres WITH ENCRYPTED PASSWORD :'db_pass';
        CREATE DATABASE "${DB_NAME}" OWNER postgres ENCODING 'UTF8' LC_COLLATE='ja_JP.UTF-8' LC_CTYPE='ja_JP.UTF-8' LOCALE_PROVIDER='libc' TEMPLATE=template0;
EOSQL

    "${NEW_BINDIR}/psql" -v ON_ERROR_STOP=1 -U postgres -p "${DB_PORT}" -d "${DB_NAME}" <<-EOSQL
        CREATE EXTENSION IF NOT EXISTS pg_bigm;
EOSQL

    "${NEW_BINDIR}/psql" -v ON_ERROR_STOP=1 -U postgres -p "${DB_PORT}" -d "${DB_NAME}" -f /var/ddl/data_model_ddl.sql

    # Seed data (accounts, API client, sample workspace, published tag) is created
    # by the application itself on first boot (instrumentation.ts -> SystemInitLogic).
    log_info "[Step 4/4] Stopping maintenance server and recording version marker (${TARGET_FULL_VERSION})..."
    stop_local_maintenance "${NEW_BINDIR}" "${PGDATA}"
    printf '%s\n' "${TARGET_FULL_VERSION}" > "${VERSION_MARKER}"
    log_info "Fresh cluster initialization completed for PostgreSQL ${TARGET_FULL_VERSION}."
}

migrate_minor_version() {
    local previous_version="$1"

    log_rule
    log_info "PostgreSQL Startup & Version Check"
    log_info "  Container binary version : PostgreSQL ${TARGET_FULL_VERSION} (major: ${TARGET_MAJOR})"
    log_info "  Data directory (PGDATA)  : ${PGDATA}"
    log_info "  Existing data version    : ${previous_version} (major: ${TARGET_MAJOR})"
    log_info "  Version change detected  : YES (minor version upgrade ${previous_version} -> ${TARGET_FULL_VERSION})"
    log_info "  Action                   : In-place minor release migration (storage format compatible)"
    log_rule

    log_info "[Step 1/3] Checking postgresql.conf runtime parameters..."
    if ! grep -qE '^[[:space:]]*max_connections[[:space:]]*=' "${PGDATA}/postgresql.conf"; then
        printf '\nmax_connections = 200\n' >> "${PGDATA}/postgresql.conf"
        log_info "  Added max_connections = 200 to postgresql.conf."
    else
        log_info "  postgresql.conf parameters already up to date."
    fi

    log_info "[Step 2/3] Running local-only maintenance boot to refresh SCRAM-SHA-256 credentials and update pg_bigm metadata..."
    PGPASSWORD="${DB_PASS}" start_local_maintenance "${NEW_BINDIR}" "${PGDATA}"
    PGPASSWORD="${DB_PASS}" refresh_auth_and_extensions "${NEW_BINDIR}" "${PGDATA}"
    PGPASSWORD="${DB_PASS}" stop_local_maintenance "${NEW_BINDIR}" "${PGDATA}"

    log_info "[Step 3/3] Recording updated cluster version marker (${TARGET_FULL_VERSION})..."
    printf '%s\n' "${TARGET_FULL_VERSION}" > "${VERSION_MARKER}"
    log_rule
    log_info "Minor version migration (${previous_version} -> ${TARGET_FULL_VERSION}) completed. Handing over to PostgreSQL server."
    log_rule
}

migrate_major_version() {
    local old_major="$1"
    local old_recorded="$2"
    local old_bindir="/opt/pgsql/${old_major}/bin"
    local stage_dir="${PGDATA_PARENT}/.${PGDATA_BASE}.upgrade-stage-${old_major}-to-${TARGET_MAJOR}"

    log_rule
    log_info "PostgreSQL Startup & Version Check"
    log_info "  Container binary version : PostgreSQL ${TARGET_FULL_VERSION} (major: ${TARGET_MAJOR})"
    log_info "  Data directory (PGDATA)  : ${PGDATA}"
    log_info "  Existing data version    : ${old_recorded} (major: ${old_major})"
    log_info "  Version change detected  : YES (major version upgrade ${old_major} -> ${TARGET_FULL_VERSION})"
    log_info "  Action                   : Non-destructive staged pg_upgrade + backup preservation + atomic swap"
    log_rule

    log_info "[Step 1/9] Running pre-flight environment & disk space safety checks..."
    if [ ! -x "${old_bindir}/postgres" ] || [ ! -x "${old_bindir}/pg_ctl" ] || [ ! -x "${old_bindir}/pg_controldata" ]; then
        log_error "Migration runtime for PostgreSQL ${old_major} is not available at ${old_bindir}. Aborting without modifying ${PGDATA}."
        exit 1
    fi
    if [ ! -x "${NEW_BINDIR}/pg_upgrade" ]; then
        log_error "pg_upgrade is missing at ${NEW_BINDIR}/pg_upgrade. Aborting without modifying ${PGDATA}."
        exit 1
    fi
    if [ ! -w "${PGDATA_PARENT}" ]; then
        log_error "Parent directory ${PGDATA_PARENT} is not writable; cannot stage atomic pg_upgrade. Aborting without modifying ${PGDATA}."
        exit 1
    fi
    if grep -qs " ${PGDATA} " /proc/mounts; then
        log_error "${PGDATA} is a direct filesystem mountpoint; mount ${PGDATA_PARENT} instead so atomic directory swap can run safely."
        exit 1
    fi

    # Verify sufficient free space for non-destructive copy-mode pg_upgrade (>= 2x PGDATA + 64 MiB).
    local used_kb avail_kb required_kb
    used_kb="$(du -sk "${PGDATA}" | awk '{print $1}')"
    avail_kb="$(df -Pk "${PGDATA_PARENT}" | awk 'NR==2 {print $4}')"
    required_kb=$(( used_kb * 2 + 65536 ))
    if [ "${avail_kb}" -lt "${required_kb}" ]; then
        log_error "Insufficient free space on ${PGDATA_PARENT} (${avail_kb} KiB available, ${required_kb} KiB required for safe copy-mode migration). Aborting without modifying ${PGDATA}."
        exit 1
    fi
    if "${old_bindir}/pg_ctl" status -D "${PGDATA}" >/dev/null 2>&1; then
        log_error "An existing PostgreSQL process is actively running on ${PGDATA}. Aborting without modifying ${PGDATA}."
        exit 1
    fi
    if [ -f "${PGDATA}/postmaster.pid" ]; then
        log_info "  Detected stale postmaster.pid from an unclean stop; removing stale PID file before WAL recovery."
        rm -f "${PGDATA}/postmaster.pid"
    fi
    log_info "  Pre-flight checks passed (PGDATA=${used_kb} KiB, available=${avail_kb} KiB >= required=${required_kb} KiB)."

    # Boot the old cluster once over a local-only Unix socket to guarantee clean
    # WAL crash recovery and extract the exact template0 locale/encoding metadata.
    log_info "[Step 2/9] Verifying source PostgreSQL ${old_major} cluster shutdown state (WAL recovery check) and reading locale/checksum settings..."
    PGPASSWORD="${DB_PASS}" start_local_maintenance "${old_bindir}" "${PGDATA}"

    local locale_meta old_encoding old_locprovider old_collate old_ctype old_datlocale
    locale_meta="$(PGPASSWORD="${DB_PASS}" "${old_bindir}/psql" -At -F '|' -v ON_ERROR_STOP=1 -U postgres -p "${DB_PORT}" -d postgres \
        -c "SELECT pg_encoding_to_char(encoding), datlocprovider, datcollate, datctype, COALESCE(datlocale, '') FROM pg_database WHERE datname = 'template0'")"
    IFS='|' read -r old_encoding old_locprovider old_collate old_ctype old_datlocale <<< "${locale_meta}"

    PGPASSWORD="${DB_PASS}" stop_local_maintenance "${old_bindir}" "${PGDATA}"

    local cluster_state old_checksum_ver
    cluster_state="$(LC_ALL=C "${old_bindir}/pg_controldata" "${PGDATA}" | awk -F: '/^Database cluster state:/ {gsub(/^[ \t]+|[ \t]+$/, "", $2); print $2}')"
    if [ "${cluster_state}" != "shut down" ]; then
        log_error "Source cluster state is '${cluster_state}' instead of 'shut down'. Aborting without modifying ${PGDATA}."
        exit 1
    fi
    old_checksum_ver="$(LC_ALL=C "${old_bindir}/pg_controldata" "${PGDATA}" | awk -F: '/^Data page checksum version:/ {gsub(/^[ \t]+|[ \t]+$/, "", $2); print $2}')"
    log_info "  Source cluster verified (state='${cluster_state}', encoding=${old_encoding}, locprovider=${old_locprovider}, collate=${old_collate}, checksum_version=${old_checksum_ver})."

    local -a initdb_args
    initdb_args=( "--encoding=${old_encoding}" )
    case "${old_locprovider}" in
        c)
            initdb_args+=( "--locale-provider=libc" "--lc-collate=${old_collate}" "--lc-ctype=${old_ctype}" )
            ;;
        i)
            initdb_args+=( "--locale-provider=icu" "--lc-collate=${old_collate}" "--lc-ctype=${old_ctype}" "--icu-locale=${old_datlocale}" )
            ;;
        b)
            initdb_args+=( "--locale-provider=builtin" "--lc-collate=${old_collate}" "--lc-ctype=${old_ctype}" "--builtin-locale=${old_datlocale}" )
            ;;
        *)
            log_error "Unsupported datlocprovider '${old_locprovider}' in source cluster. Aborting without modifying ${PGDATA}."
            exit 1
            ;;
    esac

    if [ "${old_checksum_ver}" = "0" ]; then
        initdb_args+=( "--no-data-checksums" )
    else
        initdb_args+=( "--data-checksums" )
    fi

    rm -rf "${stage_dir}" "${VERIFIED_DIR}"
    local work_dir
    work_dir="$(mktemp -d /tmp/pg_upgrade.XXXXXX)"
    cleanup_failed_stage() {
        log_error "Major version migration aborted before directory swap. Cleaning temporary staging files; original PGDATA (${PGDATA}) remains intact."
        rm -rf "${stage_dir}" "${work_dir}"
    }
    trap cleanup_failed_stage ERR

    log_info "[Step 3/9] Initializing isolated staging PostgreSQL ${TARGET_FULL_VERSION} cluster at ${stage_dir} (${initdb_args[*]})..."
    "${NEW_BINDIR}/initdb" "${initdb_args[@]}" -D "${stage_dir}"
    write_postgresql_conf_footer "${stage_dir}"
    write_pg_hba_conf "${stage_dir}"

    log_info "[Step 4/9] Running non-destructive compatibility check (pg_upgrade --check: ${old_major} -> ${TARGET_FULL_VERSION})..."
    (
        cd "${work_dir}"
        PGPASSWORD="${DB_PASS}" "${NEW_BINDIR}/pg_upgrade" \
            --check \
            --username=postgres \
            --old-bindir="${old_bindir}" \
            --new-bindir="${NEW_BINDIR}" \
            --old-datadir="${PGDATA}" \
            --new-datadir="${stage_dir}"
    )
    log_info "  Compatibility check passed."

    log_info "[Step 5/9] Copying cluster data into staging directory (copy-mode pg_upgrade; original PGDATA is not modified)..."
    (
        cd "${work_dir}"
        PGPASSWORD="${DB_PASS}" "${NEW_BINDIR}/pg_upgrade" \
            --username=postgres \
            --old-bindir="${old_bindir}" \
            --new-bindir="${NEW_BINDIR}" \
            --old-datadir="${PGDATA}" \
            --new-datadir="${stage_dir}"
    )
    log_info "  Copy-mode pg_upgrade completed."

    if [ "${old_checksum_ver}" = "0" ] && [ -x "${NEW_BINDIR}/pg_checksums" ]; then
        log_info "[Step 6/9] Enabling data page checksums on staged PostgreSQL ${TARGET_FULL_VERSION} cluster..."
        "${NEW_BINDIR}/pg_checksums" --enable -D "${stage_dir}"
    else
        log_info "[Step 6/9] Data page checksums already enabled on staged cluster (checksum_version=${old_checksum_ver})."
    fi

    log_info "[Step 7/9] Booting staged cluster locally to refresh SCRAM-SHA-256 credentials and update pg_bigm extension metadata..."
    PGPASSWORD="${DB_PASS}" start_local_maintenance "${NEW_BINDIR}" "${stage_dir}"
    PGPASSWORD="${DB_PASS}" refresh_auth_and_extensions "${NEW_BINDIR}" "${stage_dir}"

    log_info "[Step 8/9] Rebuilding query planner statistics across all databases (vacuumdb --all --analyze-in-stages)..."
    PGPASSWORD="${DB_PASS}" "${NEW_BINDIR}/vacuumdb" -U postgres -p "${DB_PORT}" --all --analyze-in-stages
    PGPASSWORD="${DB_PASS}" stop_local_maintenance "${NEW_BINDIR}" "${stage_dir}"
    printf '%s\n' "${TARGET_FULL_VERSION}" > "${stage_dir}/.tsreport_pg_version"

    trap - ERR
    rm -rf "${work_dir}"

    log_info "[Step 9/9] Performing atomic directory swap and archiving pre-upgrade PostgreSQL ${old_major} cluster..."
    mv "${stage_dir}" "${VERIFIED_DIR}"
    local backup_dir="${PGDATA_PARENT}/backup-pg${old_major}-$(date +%Y%m%d%H%M%S)"
    mv "${PGDATA}" "${backup_dir}"
    mv "${VERIFIED_DIR}" "${PGDATA}"

    log_rule
    log_info "Major version migration (${old_major} -> ${TARGET_FULL_VERSION}) completed."
    log_info "  Active PostgreSQL ${TARGET_FULL_VERSION} cluster : ${PGDATA}"
    log_info "  Archived PostgreSQL ${old_major} backup : ${backup_dir}"
    log_info "Handing over to PostgreSQL ${TARGET_FULL_VERSION} server."
    log_rule
}

# Recover if a previous atomic swap was interrupted right after archiving old PGDATA.
if [ ! -e "${PGDATA}" ] && [ -s "${VERIFIED_DIR}/PG_VERSION" ]; then
    log_rule
    log_info "Detected interrupted directory swap with a verified PostgreSQL ${TARGET_MAJOR} cluster at ${VERIFIED_DIR}."
    log_info "Completing promotion to ${PGDATA}..."
    mv "${VERIFIED_DIR}" "${PGDATA}"
    log_rule
fi

if [ ! -s "${PGDATA}/PG_VERSION" ]; then
    if compgen -G "${PGDATA_PARENT}/backup-pg*-*" > /dev/null; then
        log_error "${PGDATA}/PG_VERSION is missing while pre-upgrade backup directories exist in ${PGDATA_PARENT}. Refusing automatic initdb to protect existing data."
        exit 1
    fi
    initialize_fresh_cluster
else
    CURRENT_MAJOR="$(tr -d '[:space:]' < "${PGDATA}/PG_VERSION")"
    if ! [[ "${CURRENT_MAJOR}" =~ ^[0-9]+$ ]]; then
        log_error "Invalid PG_VERSION content '${CURRENT_MAJOR}' in ${PGDATA}/PG_VERSION."
        exit 1
    fi

    RECORDED_VERSION=""
    if [ -s "${VERSION_MARKER}" ]; then
        RECORDED_VERSION="$(tr -d '[:space:]' < "${VERSION_MARKER}")"
    fi
    DISPLAY_EXISTING_VERSION="${RECORDED_VERSION:-${CURRENT_MAJOR}.x}"

    if [ "${CURRENT_MAJOR}" -gt "${TARGET_MAJOR}" ]; then
        log_rule
        log_error "Existing PGDATA major version (${CURRENT_MAJOR}, ${DISPLAY_EXISTING_VERSION}) is newer than container PostgreSQL (${TARGET_FULL_VERSION})."
        log_error "Downgrading in place is not supported. Original PGDATA (${PGDATA}) was not modified."
        log_rule
        exit 1
    elif [ "${CURRENT_MAJOR}" -lt "${TARGET_MAJOR}" ]; then
        migrate_major_version "${CURRENT_MAJOR}" "${DISPLAY_EXISTING_VERSION}"
    else
        if [ "${RECORDED_VERSION}" != "${TARGET_FULL_VERSION}" ]; then
            migrate_minor_version "${DISPLAY_EXISTING_VERSION}"
        else
            log_info "PostgreSQL ${TARGET_FULL_VERSION} cluster verified (no version change); starting server directly."
        fi
    fi
fi

unset PGPASSWORD
exec "$@"
