"""Run the official v2.2.1 REST routes with isolated local storage and feature hashing."""
import hashlib
import json
import os
import secrets
import socket
import sys
import tempfile
from pathlib import Path

server = Path(sys.argv[1]).resolve(strict=True)
out = Path(sys.argv[2]).resolve(strict=True)
if any((out / name).exists() for name in ("mem-client.json", "openapi.json")):
    raise SystemExit("Use a new temporary output directory")
private = tempfile.TemporaryDirectory(dir=out)
work = Path(private.name)
os.chdir(work)
os.environ.clear()
os.environ.update(HOME=str(work), MEM0_TELEMETRY="false", DO_NOT_TRACK="1",
                  JWT_SECRET=secrets.token_hex(32), ADMIN_API_KEY=secrets.token_hex(32),
                  OPENAI_BASE_URL="http://127.0.0.1:1/v1", OPENAI_API_KEY="unused")
sys.path.insert(0, str(server))


def local_only(event, args):
    if event == "socket.connect" and isinstance(args[1], tuple):
        raise PermissionError("outbound connections disabled")


sys.addaudithook(local_only)
import uvicorn
import db
import models
import server_state
from sqlalchemy import create_engine
from mem0.embeddings.base import EmbeddingBase
from mem0.utils.factory import EmbedderFactory


class LocalFeatures(EmbeddingBase):
    def embed(self, text, memory_action=None):
        vector = [0.0] * 512
        text = text.casefold()
        for i in range(len(text)):
            key = hashlib.sha256(text[i:i+2].encode()).digest()
            vector[int.from_bytes(key[:2], 'big') % len(vector)] += 1
        return vector


# Keep the upstream route handlers, auth, memory operations and vector engine.
EmbedderFactory.provider_to_class["openai"] = "__main__.LocalFeatures"
engine = create_engine("sqlite:///app.db")
db.SessionLocal.configure(bind=engine)
db.Base.metadata.create_all(engine)
initialize = server_state.initialize_state


def local_config(default):
    default["vector_store"] = {"provider": "qdrant", "config": {
        "path": str(work / "vectors"), "embedding_model_dims": 512, "on_disk": False}}
    default["history_db_path"] = str(work / "history.db")
    initialize(default)


server_state.initialize_state = local_config
import main

schema = main.app.openapi()
(out / "openapi.json").write_text(json.dumps(schema))
sock = socket.socket()
sock.bind(("127.0.0.1", 0))
config = {"endpoint": "http://127.0.0.1:" + str(sock.getsockname()[1]),
          "enabled": True, "apiKey": os.environ["ADMIN_API_KEY"]}
settings = work / "client.json"
settings.write_text(json.dumps(config))
settings.chmod(0o600)
settings.replace(out / "mem-client.json")
try:
    uvicorn.Server(uvicorn.Config(main.app, access_log=False)).run(sockets=[sock])
except KeyboardInterrupt:
    pass
finally:
    (out / "mem-client.json").unlink(missing_ok=True)
    memory = server_state.get_memory_instance()
    memory.close()
    memory.vector_store.client.close()
    engine.dispose()
    private.cleanup()
