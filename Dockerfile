# syntax=docker/dockerfile:1

FROM nginx:1.27-alpine

# Remove default nginx config and add production config with gzip, caching & /healthz
RUN rm -f /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy static landing page and rigged art assets
COPY index.html styles.css scene.js /usr/share/nginx/html/
COPY assets /usr/share/nginx/html/assets

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:80/healthz >/dev/null 2>&1 || exit 1
