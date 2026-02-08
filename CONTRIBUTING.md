# Contributing to PortaManager

Thanks for your interest in contributing.

## Development Setup

```bash
cd portamanager-desktop
npm install
npm run tauri dev
```

## Pull Request Checklist

1. Keep changes scoped and focused.
2. Run:
   - `npm run build`
   - `cargo test --manifest-path src-tauri/Cargo.toml`
3. Include a clear PR description:
   - task id / scope
   - validation evidence
   - rollback plan

## Commit Style

- `feat(pX): ...`
- `docs(pX): ...`
- `chore(agents): ...`

## Code of Conduct

By participating, you agree to follow [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
