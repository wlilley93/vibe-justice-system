FROM debian:bookworm-slim@sha256:3783cc01769c7b2b1b83a5c5ad96c815348e28ed7da68e2e3687004faa906251
RUN apt-get update && apt-get install -y --no-install-recommends bash git python3 ca-certificates libatomic1 libstdc++6 && rm -rf /var/lib/apt/lists/*
COPY node /usr/local/bin/node
COPY sandbox-entry.sh /opt/runner/entry.sh
ENV PATH=/opt/lean/bin:/usr/local/bin:/usr/bin:/bin HOME=/tmp
USER 65534:65534
ENTRYPOINT ["/bin/bash", "/opt/runner/entry.sh"]
