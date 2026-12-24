# Base images are pinned by digest; Dependabot proposes updates.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
COPY web/package.json web/package.json
RUN npm ci --workspace mlightnote-web
COPY web/ web/
# The SoundFont, when the builder has downloaded it (soundfont/README.md).
COPY soundfont/ soundfont/
RUN npm run build --workspace mlightnote-web

# nginx:alpine already ships a non-root "nginx" user at uid/gid 101, which
# matches the tmpfs ownership Compose mounts for the read-only rootfs
# (APP_DESIGN.md §16.5, §20.2).
FROM nginx:1.30-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce AS runtime
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
