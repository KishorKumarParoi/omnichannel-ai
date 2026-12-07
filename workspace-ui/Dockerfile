# The public product demo is compiled separately from the live booking API.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY *.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN rm -rf public/assets/aistudio && npm run build

FROM nginx:1.27-alpine AS runtime
RUN printf '%s\n' \
    'server {' \
    '  listen 8080;' \
    '  server_name _;' \
    '  root /usr/share/nginx/html;' \
    '  index index.html;' \
    '  location = /healthz { access_log off; default_type text/plain; return 200 "ok\n"; }' \
    '  location /api/ { return 404; }' \
    '  location /webhook/ { return 404; }' \
    '  location /assets/ { try_files $uri =404; }' \
    '  location = /workspace { try_files /workspace.html =404; }' \
    '  location = /workspace/ { try_files /workspace.html =404; }' \
    '  location / { try_files $uri $uri/ /index.html; }' \
    '}' > /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/ /usr/share/nginx/html/
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
