FROM node:24-bookworm-slim
WORKDIR /opt/agent
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit
RUN ln -s /opt/agent/node_modules/@openai/codex-linux-*/vendor/*/bin/codex /opt/agent/codex && test -x /opt/agent/codex
RUN node -e "require('node:fs').writeFileSync('/opt/agent/roots.pem', require('node:tls').getCACertificates('default').join('\n'))"
COPY server.ts app-server.ts bindings.ts ./
RUN install -d -o node -g node -m 700 /run/composition
USER node
CMD ["node","server.ts"]
