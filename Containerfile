# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 UncleJS
# Stage 1 tests and bundles the app; stage 2 serves the static files with nginx.
FROM docker.io/library/node:24-alpine AS build
ARG INSTANCE=engine1gr
LABEL app=engine1gr engine1gr.instance=${INSTANCE}
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html styles.css ./
COPY src ./src
COPY test ./test
# No path argument: Node 24 rejects a directory; the default patterns cover test/.
RUN node --test
RUN npm run build && cp index.html styles.css dist/

FROM docker.io/library/nginx:1.30-alpine
ARG INSTANCE=engine1gr
LABEL app=engine1gr engine1gr.instance=${INSTANCE}
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 8080
USER nginx
# Health check lives in quadlet/engine1gr.container (HealthCmd=).
# The stock entrypoint only rewrites the default config, which is replaced here.
ENTRYPOINT []
CMD ["nginx", "-g", "daemon off;"]
