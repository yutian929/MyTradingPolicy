"""Check the local runtime and serve the dashboard from the repository root."""

import argparse
import hashlib
import os
from pathlib import Path
import platform
import signal
import subprocess
import sys
import time
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache" / "launcher"
URL = "http://127.0.0.1:8000"


def confirm(message: str) -> None:
    print(message, flush=True)
    if input("是否安装？[y/N] ").strip().lower() not in {"y", "yes"}:
        print("已取消。")
        sys.exit(0)


def prepare_runtime(uv: str) -> tuple[Path, Path]:
    windows = os.name == "nt"
    runtime = CACHE / "runtime"
    bin_directory = runtime / ("Scripts" if windows else "bin")
    python = bin_directory / ("python.exe" if windows else "python")
    if not python.exists():
        subprocess.run(
            [uv, "venv", "--python", sys.executable, str(runtime)], check=True
        )

    install = [
        uv,
        "pip",
        "install",
        "--python",
        str(python),
        "-r",
        "requirements.txt",
        "nodejs-wheel==24.19.0",
    ]
    # An offline dry run checks installed versions without downloading on startup.
    probe = subprocess.run(
        [*install, "--offline", "--dry-run"],
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    if probe.returncode or "Would make no changes" not in probe.stderr:
        if probe.returncode == 0:
            print(probe.stderr)
        confirm("项目运行环境需要安装或更新 Python 依赖及 Node.js/npm。")
        subprocess.run(install, check=True)

    os.environ["PATH"] = str(bin_directory) + os.pathsep + os.environ["PATH"]
    npm = bin_directory / ("npm.exe" if windows else "npm")
    return python, npm


def prepare_frontend(npm: Path) -> None:
    stamp = ROOT / "node_modules" / ".launcher-lock"
    digest = hashlib.sha256(Path("package-lock.json").read_bytes()).hexdigest()
    current = stamp.is_file() and stamp.read_text() == digest
    if current:
        current = (
            subprocess.run(
                [npm, "ls", "--all", "--include=dev"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            ).returncode
            == 0
        )
    if not current:
        confirm("前端依赖尚未初始化、版本已变化或依赖不完整，需要按锁文件安装。")
        subprocess.run(
            [npm, "ci", "--include=dev", "--no-audit", "--no-fund"], check=True
        )
        stamp.write_text(digest)


def setup(uv: str, development: bool = False) -> None:
    python, npm = prepare_runtime(uv)
    prepare_frontend(npm)
    if development:
        develop(python, npm)
        return
    subprocess.run([npm, "run", "build"], check=True)
    if os.name == "posix":
        os.execv(str(python), [str(python), __file__, "--serve"])
    subprocess.run([str(python), __file__, "--serve"], check=True)


def develop(python: Path, npm: Path) -> None:
    """Run both development servers and always clean up their child processes."""
    commands = [
        [
            str(python),
            "-m",
            "uvicorn",
            "backend.main:app",
            "--reload",
            "--host",
            "127.0.0.1",
            "--port",
            "8000",
        ],
        [str(npm), "run", "dev"],
    ]
    processes = []
    try:
        for command in commands:
            processes.append(
                subprocess.Popen(command, start_new_session=os.name == "posix")
            )
        print("开发页面 http://127.0.0.1:5173 （Ctrl+C 停止）", flush=True)
        while all(process.poll() is None for process in processes):
            time.sleep(0.2)
        for process in processes:
            if process.returncode:
                raise subprocess.CalledProcessError(process.returncode, process.args)
    finally:
        for process in processes:
            # npm and uvicorn --reload both create children.
            if os.name == "posix":
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
            elif process.poll() is None:
                subprocess.run(
                    ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
        for process in processes:
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                if os.name == "posix":
                    os.killpg(process.pid, signal.SIGKILL)
                else:
                    process.kill()
                process.wait()


def serve() -> None:
    import uvicorn

    class DashboardServer(uvicorn.Server):
        async def startup(self, sockets=None):
            await super().startup(sockets)
            if self.started:
                print(f"指数研究台已启动：{URL} （Ctrl+C 停止）", flush=True)
                if (
                    platform.system() != "Linux"
                    or os.getenv("DISPLAY")
                    or os.getenv("WAYLAND_DISPLAY")
                ):
                    webbrowser.open(URL)

    sys.path.insert(0, str(ROOT))
    DashboardServer(
        uvicorn.Config("backend.main:app", host="127.0.0.1", port=8000)
    ).run()


if __name__ == "__main__":
    os.chdir(ROOT)
    parser = argparse.ArgumentParser(description="指数研究台启动器")
    parser.add_argument("uv", nargs="?", help="uv executable path")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dev", action="store_true", help="启动前后端热更新服务")
    mode.add_argument("--serve", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if not args.serve and not args.uv:
        parser.error("请通过项目根目录的启动文件运行。")
    try:
        if args.serve:
            serve()
        else:
            setup(args.uv, args.dev)
    except KeyboardInterrupt:
        sys.exit(0)
    except EOFError:
        sys.exit("未收到确认，已取消。")
    except (OSError, subprocess.CalledProcessError) as exc:
        sys.exit(f"启动失败：{exc}")
