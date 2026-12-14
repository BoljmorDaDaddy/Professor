"""Private loopback server owned by the Windows application."""
import asyncio
import os
import socket
import sys
import threading
from pathlib import Path

import uvicorn


async def serve():
    os.environ["PROFESSORAI_DESKTOP"] = "1"
    from backend.app.main import app

    server = uvicorn.Server(uvicorn.Config(app, access_log=False, timeout_graceful_shutdown=5))
    # The app owns the only writer. Windows closes it even if the window crashes.
    def watch_window():
        for line in sys.stdin:
            if line.startswith("key="):
                os.environ["NVIDIA_API_KEY"] = line[4:].strip()
                print("key-updated", flush=True)
        server.should_exit = True

    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            sock.bind(("127.0.0.1", 18743))
        except OSError:
            sock.bind(("127.0.0.1", 0))
        thread = threading.Thread(target=watch_window, daemon=True)
        thread.start()
        task = asyncio.create_task(server.serve(sockets=[sock]))
        while not server.started and not task.done():
            await asyncio.sleep(0.05)
        if server.started:
            print(f"ready={sock.getsockname()[1]}", flush=True)
        await task


if __name__ == "__main__":
    Path("var").mkdir(exist_ok=True)
    with open("var/server.log", "w", encoding="utf-8", buffering=1) as log:
        sys.stderr = log
        asyncio.run(serve())
