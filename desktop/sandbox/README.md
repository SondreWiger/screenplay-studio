# The contributor sandbox

Everything you need to work on Northem Desktop without an account, keys or our production data.

## Open it

- **GitHub Codespaces:** Code > Codespaces > Create. The dev container (`.devcontainer/desktop`) has Rust, Node 22, the WebKitGTK libraries and a virtual display.
- **Locally:** open the repository in VS Code with the Dev Containers extension, or run the same image with Docker.

Then:

```bash
cd desktop
cargo test --workspace
cargo run -p northem-desktop --features sandbox
```

## Sandbox Pro

Contributor builds (`--features sandbox`) trust one extra signing key, **sandbox-1**. Its private key is public on purpose:

```
seed (32 bytes, ASCII): northem-sandbox-entitlement-key!
public key (hex):       8fc0ed8ead97c65d19566b648f885382f86dd1025e22ea8b492d8c1692b1357c
```

`docs/entitlement-vectors.json` holds a ready token signed with it. Paste it with `northemDesktop.pro.setToken(token)` in the dev tools to see the app as a Pro user. Release builds never trust this key, so it unlocks nothing outside your own sandbox build.

## Seeded backend

`supabase start` in the repository root runs a local Supabase with every migration applied; `supabase db reset` reseeds it. Point the app at it with `NORTHEM_DEV_URL=http://localhost:3000/dashboard` while `npm run dev` runs.
