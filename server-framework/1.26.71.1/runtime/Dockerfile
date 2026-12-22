FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libcurl4 libssl3 libatomic1 && rm -rf /var/lib/apt/lists/*
COPY *.whl /tmp/
RUN pip install --no-cache-dir /tmp/endstone*.whl && pip check && python -c "import endstone; print(endstone.__version__, endstone.__minecraft_version__)"
WORKDIR /srv/bds
