# ffc, the family center installer, with everything it drives: Bun, the Supabase CLI, git, psql, and
# the Docker CLI with Compose for `deploy --server` (mount the host's Docker socket). See README.md.
FROM docker:29-cli AS docker

FROM oven/bun:1.4.2
ARG SUPABASE_VERSION=3.8.0
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git postgresql-client \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL "https://github.com/supabase/cli/releases/download/v${SUPABASE_VERSION}/supabase_linux_$(dpkg --print-architecture).tar.gz" \
    | tar -xz -C /usr/local/bin supabase
COPY --from=docker /usr/local/bin/docker /usr/local/bin/docker
COPY --from=docker /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile
ENV FFC_HOME=/data
ENTRYPOINT ["bun", "packages/ffc-cli/src/cli.ts"]
