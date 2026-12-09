FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PAD_MODE=hosted PORT=8787 HEALTH_PORT=8789
COPY --chown=node:node host.mjs config.mjs healthcheck.mjs ./
COPY --chown=node:node public/ ./public/
COPY --chown=node:node vendor/ ./vendor/
USER node
EXPOSE 8787 8789
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 CMD ["node","healthcheck.mjs"]
CMD ["node","host.mjs"]
