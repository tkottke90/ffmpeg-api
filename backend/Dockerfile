# syntax=docker/dockerfile:1
# Build context is the repository root (npm workspaces share one lockfile):
#   docker build -f backend/Dockerfile .
FROM node:26-slim AS build_stage

WORKDIR /usr/build/

COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/

RUN --mount=type=secret,id=npmrc,target=/root/.npmrc \
    npm ci -w backend

COPY backend backend

RUN npm run build -w backend

FROM node:26-slim

WORKDIR /usr/app/

RUN apt-get update && apt-get upgrade -y
RUN apt-get install ffmpeg -y

COPY --from=build_stage /usr/build/backend/dist /usr/app
# Prebuilt frontend (run `bin/release.sh build-ui` before docker build)
COPY backend/public /usr/app/public
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/

RUN --mount=type=secret,id=npmrc,target=/root/.npmrc \
    npm ci -w backend

CMD [ "node", "index.js"]

ENV PORT=3000
ENV NODE_ENV=production

EXPOSE 3000
