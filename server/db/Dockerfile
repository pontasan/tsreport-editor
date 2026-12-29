FROM amazonlinux:2023 AS builder

ARG PG_VERSION=19.0
ARG PG_SHA256=763a0da85d78278db309b7fdc63dc7f980b256507a97384f074a6c78dd6d926a
ARG PG_BIGM_TAG=v1.2-20261118
ARG PG17_LEGACY_VERSION=17.12
ARG PG17_LEGACY_SHA256=b46f61048797e9cf1728dd4ac459831f5126c4745581f729500541c86e59a8ac
ARG PG18_LEGACY_VERSION=18.7
ARG PG18_LEGACY_SHA256=19c2dc7d8520e10532d082b43c36c4d2dcc6cd9e40506c6f598e7338f84bbde7

RUN dnf update -y && \
    dnf install -y \
        glibc-langpack-ja \
        tar \
        gzip \
        make \
        gcc \
        binutils \
        findutils \
        readline-devel \
        zlib-devel \
        libicu-devel \
        flex \
        bison \
        perl \
        git && \
    dnf clean all && \
    rm -rf /var/cache/dnf

# Compile the target PostgreSQL release together with prior supported major
# runtimes (17+, including pg_bigm) so container startup can automatically run
# pg_upgrade whenever an existing PGDATA belongs to an older major release.
RUN set -euo pipefail && \
    mkdir -p /opt/pgsql && \
    git clone --branch "${PG_BIGM_TAG}" --depth 1 https://github.com/pgbigm/pg_bigm.git /tmp/pg_bigm-src && \
    build_pg() { \
        local ver="$1"; \
        local sha="$2"; \
        local prefix="$3"; \
        curl -fsSL "https://ftp.postgresql.org/pub/source/v${ver}/postgresql-${ver}.tar.gz" -o "/tmp/postgresql-${ver}.tar.gz"; \
        echo "${sha}  /tmp/postgresql-${ver}.tar.gz" | sha256sum -c -; \
        tar -xzf "/tmp/postgresql-${ver}.tar.gz" -C /tmp; \
        cd "/tmp/postgresql-${ver}"; \
        ./configure --prefix="${prefix}"; \
        make -j"$(nproc)"; \
        make install; \
        cp -a /tmp/pg_bigm-src /tmp/pg_bigm-build; \
        cd /tmp/pg_bigm-build; \
        make -j"$(nproc)" USE_PGXS=1 PG_CONFIG="${prefix}/bin/pg_config"; \
        make USE_PGXS=1 PG_CONFIG="${prefix}/bin/pg_config" install; \
        find "${prefix}/bin" "${prefix}/lib" -type f -exec strip --strip-unneeded {} + 2>/dev/null || true; \
        cd /; \
        rm -rf "/tmp/postgresql-${ver}.tar.gz" "/tmp/postgresql-${ver}" /tmp/pg_bigm-build; \
    } && \
    target_major="${PG_VERSION%%.*}" && \
    if [ "${target_major}" -gt 17 ]; then \
        build_pg "${PG17_LEGACY_VERSION}" "${PG17_LEGACY_SHA256}" "/opt/pgsql/17"; \
    fi && \
    if [ "${target_major}" -gt 18 ]; then \
        build_pg "${PG18_LEGACY_VERSION}" "${PG18_LEGACY_SHA256}" "/opt/pgsql/18"; \
    fi && \
    build_pg "${PG_VERSION}" "${PG_SHA256}" "/opt/pgsql/${target_major}" && \
    ln -s "${target_major}" /opt/pgsql/current && \
    rm -rf /tmp/pg_bigm-src

FROM amazonlinux:2023 AS runtime

ENV PGDATA=/var/pgdata/data \
    DB_NAME=XXXX \
    DB_PORT=15432 \
    DB_PASS=XXXX \
    LANG=ja_JP.utf8 \
    PATH=/usr/local/pgsql/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

# Install runtime shared libraries and utilities (more from util-linux is used by psql).
RUN dnf update -y && \
    dnf install -y \
        glibc-langpack-ja \
        shadow-utils \
        procps-ng \
        util-linux \
        findutils \
        readline \
        zlib \
        libicu && \
    dnf clean all && \
    rm -rf /var/cache/dnf && \
    rm -f /etc/localtime && \
    ln -fs /usr/share/zoneinfo/Asia/Tokyo /etc/localtime && \
    groupadd -g 54321 postgres && \
    useradd -u 54321 -g 54321 postgres && \
    mkdir /scripts && \
    chmod 755 /scripts

COPY --from=builder /opt/pgsql /opt/pgsql

RUN set -euo pipefail && \
    ln -s /opt/pgsql/current /usr/local/pgsql && \
    /usr/local/pgsql/bin/postgres --version && \
    for dir in /opt/pgsql/[0-9]*; do \
        "${dir}/bin/postgres" --version; \
        test -f "${dir}/lib/pg_bigm.so"; \
        if ldd "${dir}/bin/postgres" "${dir}/bin/pg_upgrade" "${dir}/lib/pg_bigm.so" | grep -q 'not found'; then \
            ldd "${dir}/bin/postgres" "${dir}/bin/pg_upgrade" "${dir}/lib/pg_bigm.so"; \
            exit 1; \
        fi; \
    done

COPY ./entrypoint.sh /scripts/
RUN chmod 755 /scripts/*.sh

EXPOSE 15432

USER postgres:postgres

ENTRYPOINT ["/scripts/entrypoint.sh"]
CMD ["postgres"]
