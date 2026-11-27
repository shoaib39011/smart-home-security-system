# Smart Home Security System

A local smart-home security dashboard with a FastAPI backend, a React/Vite frontend, SQLite storage, face recognition, and optional Arduino hardware.

## Requirements

- Python 3.13 (the version used to prepare this project)
- Node.js 22.12 or newer and npm
- A modern browser
- Optional: a webcam and Arduino-compatible board

The face-recognition dependencies include PyTorch and can take time and disk space to install. The first face-recognition run may download model weights. Webcam and serial-port availability depends on the host operating system and its device permissions.

## Setup

Open a terminal at the repository root, then enter the application folder:

```text
cd SmartHomeSecurity
```

Create a Python environment, install backend requirements, and install frontend dependencies:

```text
python -m venv venv
```

On Windows PowerShell:

```powershell
.\venv\Scripts\python.exe -m pip install --upgrade pip
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

On macOS or Linux:

```sh
source venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

Then install the frontend packages:

```text
cd frontend
npm ci
cd ..
```

## Run

On Windows, the convenience launcher is available:

```text
run_all.bat
```

There are two Windows batch files in `SmartHomeSecurity`:

- `run_all.bat` starts the backend and frontend, waits until both are responding, and opens the frontend in a browser. It installs frontend dependencies from `package-lock.json` if needed. The backend scans for Arduino hardware automatically; the application can also run without an Arduino.
- `stop_all.bat` stops the backend and frontend started by `run_all.bat`.

Both batch files use `manage_services.ps1` internally for startup checks and safe process tracking; you normally only need to run the `.bat` files. Services bind to localhost. If a required port is already in use, startup reports the conflict instead of killing the process using it.

On macOS and Linux, or when preferring manual startup, use two terminals. In the first terminal, from `SmartHomeSecurity`:

```sh
source venv/bin/activate
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In the second terminal:

```sh
cd SmartHomeSecurity/frontend
npm run dev -- --host 127.0.0.1
```

Open the frontend at <http://localhost:5173>. The API documentation is at <http://localhost:8000/docs>.

## Hardware and local data

The security system starts OFF and stays offline until you turn it on from the dashboard. The web application can be explored without an Arduino; hardware features require a compatible board, USB serial access, and the sketch at `SmartHomeSecurity/arduino/SmartHomeSecurity.ino`. Camera access also requires a connected camera and the relevant OS permissions.

The backend creates its SQLite database and image directory at runtime. Local database contents, settings, logs, and captured images are intentionally excluded from Git. Configure local settings through the application; change the default master PIN before using the system beyond a local demo. Do not expose the development servers to an untrusted network.
