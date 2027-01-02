# drain's `node` sandbox image (ADR 0003). drain builds it on the host, with no
# context, and tags it for this file's hash. The `jvm` image is built on it,
# and a target repo's .sandcastle-drain/Dockerfile can extend it.
#
# - Node 26 on Debian trixie, with git and the shell tools that sandcastle and
#   drain run: flock, procps, curl and ca-certificates.
# - Corepack, for pnpm and yarn, installed from npm at a pinned version, since
#   Node 25 and later don't ship it.
# - Claude Code at one exact version, for the non-root user `agent`, with its
#   auto-updater off. drain parses its stream, so bump it in a commit of its
#   own, after checking the stub's recorded events against the new version.
# - No gh, bubblewrap or socat.
#
# Nothing here needs BuildKit, so the classic builder builds it too.
FROM node:26-trixie-slim

# A pipe fails when any command in it fails, such as curl below.
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git procps \
  && rm -rf /var/lib/apt/lists/*

# Corepack's shims for pnpm and yarn go beside node, in /usr/local/bin. Its
# download prompt would hang a `docker exec` that has no TTY.
RUN npm install --global corepack@0.37.0 \
  && npm cache clean --force \
  && corepack enable
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0

# The base image's `node` user (UID 1000) becomes `agent`, in a group of the
# same name. Each story's folder goes in /stories.
RUN usermod --login agent --home /home/agent --move-home node \
  && groupmod --new-name agent node \
  && mkdir /stories \
  && chown agent:agent /stories

USER agent
WORKDIR /home/agent

ENV PATH="/home/agent/.local/bin:$PATH" \
    DISABLE_AUTOUPDATER=1
RUN curl -fsSL https://claude.ai/install.sh | bash -s 2.1.358

# A target repo's cache volume goes at /home/agent/.cache/drain. A new volume
# takes its owner from this folder, so it starts out owned by agent.
#
# pnpm's store is on it from pnpm 11, which reads pnpm_config_store_dir. pnpm
# 10 and older read npm_config_store_dir, which npm warns about on every
# command, so their store stays in the drain container.
RUN mkdir -p /home/agent/.cache/drain
ENV npm_config_cache=/home/agent/.cache/drain/npm \
    COREPACK_HOME=/home/agent/.cache/drain/corepack \
    pnpm_config_store_dir=/home/agent/.cache/drain/pnpm \
    GRADLE_USER_HOME=/home/agent/.cache/drain/gradle

CMD ["sleep", "infinity"]
