# Base image ID verified by build orchestration: sha256:cf479afd0ab8a8bb095f7aa71fd42064cf5ba7aff6c8a8f4f5503aac826511d8
FROM bedrock-verification-poc:1.26.52.3
RUN rm -rf /opt/bds
COPY distribution/ /opt/bds/
RUN chmod +x /opt/bds/bedrock_server
WORKDIR /srv/bds
ENV LD_LIBRARY_PATH=/srv/bds
ENTRYPOINT ["/opt/entrypoint.sh"]
