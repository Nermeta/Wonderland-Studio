# Optional: run the Studio in a container. See README ("Docker").
# Ruby and the website's gems are here so the Studio can build the real site for its preview.
FROM node:22-bookworm-slim AS node

FROM ruby:3.3-bookworm AS gems
ARG SITE_REMOTE=https://github.com/Nermeta/nermeta.github.io
RUN git clone --depth 1 "$SITE_REMOTE" /site && cd /site && bundle install --jobs 4 \
 && rm -rf /usr/local/bundle/cache

FROM ruby:3.3-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/* \
 && git config --system --add safe.directory '*'
COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm && groupadd -g 1000 node && useradd -u 1000 -g node -m node
COPY --from=gems /usr/local/bundle /usr/local/bundle
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV STUDIO_HOST=0.0.0.0 JEKYLL_REPO=/site PORT=4747 HOME=/tmp
EXPOSE 4747
USER node
CMD ["node", "server.js"]
