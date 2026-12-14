import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.request import urlopen

# Run against a build or installation, with no development environment on PATH.
app = Path(sys.argv[1]).resolve()
env = {k: v for k, v in os.environ.items() if k not in {
    "PROVIDER_API_KEY", "NVIDIA_API_KEY", "PYTHONPATH", "PYTHONHOME", "VIRTUAL_ENV"
}}
env["PATH"] = str(Path(os.environ["SystemRoot"]) / "System32")
with tempfile.TemporaryDirectory(prefix="ProfessorAI test ") as temp:
    with subprocess.Popen(
        [app / "runtime/python.exe", "-B", "-X", "utf8", "-m", "backend.app.desktop"],
        env=env, cwd=temp, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
        creationflags=subprocess.CREATE_NO_WINDOW
    ) as server:
        try:
            status = server.stdout.readline().strip()
            assert status.startswith("ready="), status
            assert (Path(temp) / "var/professorai.db").exists()
            url = "http://127.0.0.1:" + status.split("=")[1]

            def read(path):
                with urlopen(url + path, timeout=20) as response:
                    return response.read()

            assert b"ProfessorAI" in read("/")
            assert len(json.loads(read("/api/v1/subjects"))["subjects"]) >= 4
            assert not json.loads(read("/api/v1/health"))["provider"]["configured"]
            server.stdin.write("key=temporary-test-key\n")
            server.stdin.flush()
            assert server.stdout.readline().strip() == "key-updated"
            health = read("/api/v1/health")
            assert b"temporary-test-key" not in health and json.loads(health)["provider"]["configured"]
        finally:
            server.stdin.close()
            try:
                server.wait(timeout=12)
            except subprocess.TimeoutExpired:
                server.kill()
                raise
        assert server.returncode == 0
print("Passed: embedded server, frontend, subjects, local data, key management and shutdown")
