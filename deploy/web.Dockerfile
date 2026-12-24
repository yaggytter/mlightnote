# Base images are pinned by digest; Dependabot proposes updates.
FROM node:25-alpine@sha256:bdf2cca6fe3dabd014ea60163eca3f0f7015fbd5c7ee1b0e9ccb4ced6eb02ef4 AS build
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
COPY web/package.json web/package.json
RUN npm ci --workspace mlightnote-web
COPY web/ web/
RUN npm run build --workspace mlightnote-web

# nginx:alpine already ships a non-root "nginx" user at uid/gid 101, which
# matches the tmpfs ownership Compose mounts for the read-only rootfs
# (APP_DESIGN.md §16.5, §20.2).
FROM nginx:1.30-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce AS runtime
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /src/web/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
