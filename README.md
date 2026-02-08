# PortaManager

PortaManager is a portable desktop toolbox built with **Tauri + Rust + React**.

## Repository Scope

This repository keeps only:

- `portamanager-desktop/` — production desktop app project
- `README.md` — root overview

## Quick Start

```bash
cd portamanager-desktop
npm install
npm run tauri dev
```

## Build & Test

```bash
cd portamanager-desktop
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```
