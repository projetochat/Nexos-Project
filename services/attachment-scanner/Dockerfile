# Existing reviewed engine; no dependency upgrade in this correction.
FROM clamav/clamav@sha256:6d87c712e3391e13c1ba6e05dfb074d4b1ddb5a6834b23bb9da990d2a4ef042a
ENV TZ=UTC TRIXUS_ATTACHMENT_SIGNATURE_MAX_AGE_HOURS=72
# Build context must provide the officially verified signature bundle.
COPY signatures/ /var/lib/clamav/
COPY scripts/architecture/clamav-healthcheck.sh /usr/local/bin/trixus-scanner-healthcheck.sh
# Preserve the base /init supervisor and startup allowance. Do not replace with PING-only health.
HEALTHCHECK --interval=30s --timeout=5s --start-period=360s --retries=3 CMD ["/bin/sh", "/usr/local/bin/trixus-scanner-healthcheck.sh"]
