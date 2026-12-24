FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production
# OpenSSH sftp + sshpass upload state CSMD reports (Alpine curl has no SFTP).
RUN apk add --no-cache openssh-client-default openssh-client-common sshpass
COPY --chown=node:node server.mjs ./
COPY --chown=node:node lib/ ./lib/
COPY --chown=node:node dist/ ./dist/

# Only staging/pilot builds opt into the pinned SDK. Standard builds do not
# introduce an npm/network dependency. Browsers always load the SDK locally.
ARG INCLUDE_TELEHEALTH_SDK=false
RUN if [ "$INCLUDE_TELEHEALTH_SDK" = "true" ]; then \
      mkdir -p /app/dist/vendor /tmp/edge-sdk && cd /tmp/edge-sdk && \
      npm pack livekit-client@2.25.0 --ignore-scripts && \
      tar -xzf livekit-client-2.25.0.tgz && \
      cp package/dist/livekit-client.umd.js /app/dist/vendor/ && \
      find package -maxdepth 1 -iname "license*" -type f -exec cp {} /app/dist/vendor/ \; && \
      rm -rf /tmp/edge-sdk; \
    fi
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
