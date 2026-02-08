# PortaManager

PortaManager is a portable desktop toolbox built with **Tauri + Rust + React**.

## Repository Scope

This repository intentionally keeps only:

- `portamanager-desktop/` — the production Tauri project
- root open-source docs (`README`, `LICENSE`, `CONTRIBUTING`, `CODE_OF_CONDUCT`, `SECURITY`)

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

## License

MIT — see [LICENSE](./LICENSE).
