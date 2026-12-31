FROM amazonlinux:2023 AS runtime
# Update OS packages and install runtime dependencies (libatomic is required by Node.js 26).
RUN dnf update -y && \
    dnf install -y \
        glibc-langpack-ja \
        glibc-langpack-en \
        shadow-utils \
        procps \
        tar \
        gzip \
        zip \
        unzip \
        findutils \
        libatomic && \
    dnf clean all && \
    rm -rf /var/cache/dnf
# Create the node group and user.
RUN groupadd --gid 1000 node \
    && useradd --uid 1000 --gid node --shell /bin/bash --create-home node
RUN install -d -o node -g node -m 700 /run/composition
RUN mkdir -p /var/node \
    && chown -R node:node /var/node \
    && ln -s /var/node /var/src
# Configure locale.
ENV LANG=ja_JP.utf8
# Configure timezone.
RUN rm -f /etc/localtime && \
    ln -fs /usr/share/zoneinfo/Asia/Tokyo /etc/localtime
# Script directory.
RUN mkdir /scripts && \
    chmod 755 /scripts
# Copy scripts and update permissions.
COPY server/node/entrypoint.sh /scripts/
RUN chmod 755 /scripts/*.sh
USER node
ARG TSREPORT_NODE_VERSION=26.15.1
ARG TSREPORT_NPM_VERSION=12.2.3
ARG TSREPORT_PM2_VERSION=7.1.4
RUN set -o pipefail && \
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh | bash && \
    . ~/.nvm/nvm.sh && \
    nvm install "${TSREPORT_NODE_VERSION}" && \
    nvm alias default "${TSREPORT_NODE_VERSION}" && \
    npm install -g "npm@${TSREPORT_NPM_VERSION}" --min-release-age=5 && \
    npm install -g "pm2@${TSREPORT_PM2_VERSION}" --min-release-age=5 && \
    ln -s "$(dirname "$(command -v node)")" ~/.nvm/current
ENV PATH="/home/node/.nvm/current:${PATH}"
# Entrypoint.
ENTRYPOINT ["/scripts/entrypoint.sh"]
# Default container command.
CMD ["node"]

FROM runtime AS development

ARG APP_SOURCE=src

WORKDIR /var/node

COPY --chown=node:node ${APP_SOURCE}/package.json ${APP_SOURCE}/package-lock.json ./
RUN . ~/.nvm/nvm.sh && npm ci

COPY --chown=node:node ${APP_SOURCE}/ ./
