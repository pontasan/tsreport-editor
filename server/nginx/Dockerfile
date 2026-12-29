FROM amazonlinux:2023

ENV NGINX_VERSION=1.30.9 \
    NGINX_SHA256=ac9d2bdee6da1f98e12eedf25775048dab2ca2253a4979f54f0402eaaf414039

# Update OS packages and install runtime libraries (independent of Amazon Linux's nginx RPM).
RUN dnf update -y && \
    dnf install -y \
        glibc-langpack-ja \
        openssl \
        pcre2 \
        zlib \
        shadow-utils \
        procps && \
    dnf clean all && \
    rm -rf /var/cache/dnf

# Configure locale.
ENV LANG=ja_JP.utf8

# Configure timezone.
RUN rm -f /etc/localtime && \
    ln -fs /usr/share/zoneinfo/Asia/Tokyo /etc/localtime

# Create the nginx system group and user.
RUN groupadd -r nginx && \
    useradd -r -g nginx -s /sbin/nologin -d /var/cache/nginx -c "nginx user" nginx

# Verify, compile, and install official NGINX source from nginx.org, then remove build-only packages.
RUN dnf install -y \
        tar \
        gzip \
        make \
        gcc \
        openssl-devel \
        pcre2-devel \
        zlib-devel && \
    curl -fsSL "https://nginx.org/download/nginx-${NGINX_VERSION}.tar.gz" --output /var/nginx.tar.gz && \
    echo "${NGINX_SHA256}  /var/nginx.tar.gz" | sha256sum -c - && \
    tar zxvf /var/nginx.tar.gz -C /var/ && \
    cd "/var/nginx-${NGINX_VERSION}" && \
    ./configure \
        --prefix=/etc/nginx \
        --sbin-path=/usr/sbin/nginx \
        --modules-path=/usr/lib64/nginx/modules \
        --conf-path=/etc/nginx/nginx.conf \
        --error-log-path=/var/log/nginx/error.log \
        --http-log-path=/var/log/nginx/access.log \
        --pid-path=/run/nginx.pid \
        --lock-path=/run/nginx.lock \
        --http-client-body-temp-path=/var/cache/nginx/client_temp \
        --http-proxy-temp-path=/var/cache/nginx/proxy_temp \
        --http-fastcgi-temp-path=/var/cache/nginx/fastcgi_temp \
        --http-uwsgi-temp-path=/var/cache/nginx/uwsgi_temp \
        --http-scgi-temp-path=/var/cache/nginx/scgi_temp \
        --user=nginx \
        --group=nginx \
        --with-compat \
        --with-file-aio \
        --with-threads \
        --with-pcre-jit \
        --with-http_addition_module \
        --with-http_auth_request_module \
        --with-http_dav_module \
        --with-http_flv_module \
        --with-http_gunzip_module \
        --with-http_gzip_static_module \
        --with-http_mp4_module \
        --with-http_random_index_module \
        --with-http_realip_module \
        --with-http_secure_link_module \
        --with-http_slice_module \
        --with-http_ssl_module \
        --with-http_stub_status_module \
        --with-http_sub_module \
        --with-http_v2_module \
        --with-http_v3_module \
        --with-stream \
        --with-stream_realip_module \
        --with-stream_ssl_module \
        --with-stream_ssl_preread_module \
        --with-cc-opt='-O2 -fexceptions -g -grecord-gcc-switches -pipe -Wall -Werror=format-security -Wp,-D_FORTIFY_SOURCE=2 -fstack-protector-strong -fstack-clash-protection -fPIC' \
        --with-ld-opt='-Wl,-z,relro -Wl,-z,now -pie' && \
    make -j"$(nproc)" && \
    make install && \
    mkdir -p \
        /var/cache/nginx/client_temp \
        /var/cache/nginx/proxy_temp \
        /var/cache/nginx/fastcgi_temp \
        /var/cache/nginx/uwsgi_temp \
        /var/cache/nginx/scgi_temp \
        /var/log/nginx \
        /etc/nginx/conf.d \
        /etc/nginx/default.d \
        /usr/share/nginx/modules \
        /usr/lib64/nginx/modules && \
    chown -R nginx:nginx /var/cache/nginx /var/log/nginx && \
    rm -f /var/nginx.tar.gz && \
    rm -rf "/var/nginx-${NGINX_VERSION}" && \
    dnf remove -y gcc make openssl-devel pcre2-devel zlib-devel && \
    dnf clean all && \
    rm -rf /var/cache/dnf && \
    /usr/sbin/nginx -V

# Script directory.
RUN mkdir /scripts && \
    chmod 755 /scripts

# Copy scripts and update permissions.
COPY ./entrypoint.sh /scripts/
RUN chmod 755 /scripts/*.sh

# Entrypoint.
ENTRYPOINT ["/scripts/entrypoint.sh"]

# Default container command.
CMD ["nginx", "-g", "daemon off;"]
