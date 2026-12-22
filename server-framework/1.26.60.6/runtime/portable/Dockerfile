# Portable BDS 1.26.60.6 test image. Builds on any machine from public inputs only:
# a digest-pinned Ubuntu base and the official server zip (sha256 in DOWNLOAD_LOCK.json),
# extracted into ./distribution by `native_profile.py build-image`. This is the recipe the
# Phase A1 startup sweep used on the operator-local Mac; runtime/Dockerfile remains the legacy
# recipe for the legacy-user machine's image.
FROM ubuntu:22.04@sha256:5ec03bb3441e8b0bf3b4f9cd4629a1ae763010dc3035bb8da3ae6cf026486401
RUN apt-get update && apt-get install -y --no-install-recommends libcurl4 libssl3 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY distribution/ /opt/bds/
COPY entrypoint.sh /opt/entrypoint.sh
RUN chmod +x /opt/bds/bedrock_server /opt/entrypoint.sh
WORKDIR /srv/bds
ENV LD_LIBRARY_PATH=/srv/bds
ENTRYPOINT ["/opt/entrypoint.sh"]
