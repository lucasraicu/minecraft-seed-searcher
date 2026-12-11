# Minimal vanilla Bedrock Dedicated Server image for the paired 26.52.3 / 26.70.3 check.
# Build context: the runtime image-context folder containing bds-<version>/ (official zip, unmodified).
# Same base and packages for both versions; only the BDS directory differs.
FROM ubuntu:22.04@sha256:5ec03bb3441e8b0bf3b4f9cd4629a1ae763010dc3035bb8da3ae6cf026486401
RUN apt-get update && apt-get install -y --no-install-recommends libcurl4 libssl3 ca-certificates && rm -rf /var/lib/apt/lists/*
ARG BDS_VERSION
COPY bds-${BDS_VERSION}/ /opt/bds/
RUN chmod +x /opt/bds/bedrock_server
LABEL seed-search.bds-version=${BDS_VERSION}
