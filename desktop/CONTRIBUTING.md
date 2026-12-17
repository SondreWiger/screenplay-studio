# Contributing to Northem Desktop

Build on Screenplay Studio, Cinderra and Graphite with us. Merged work earns credits in the apps and, past a point, **lifetime Pro**.

## The rules

1. **Start in the sandbox.** Open the repository in the sandbox we provide ([sandbox/README.md](sandbox/README.md)): a ready dev container with Rust, Node and the system libraries, a local backend with seeded demo data, and a sandbox Pro token, so you can work on anything without an account or keys.
2. **Open an issue or pick one first** for anything bigger than a bug fix. Issues labelled `good first issue`, `help wanted` and `bounty` are ready to take. Say you are on it so two people do not build the same thing.
3. **One change per pull request**, with tests. `cargo test --workspace` and (for web changes) `npm test` must pass. Sync changes must keep `docs/sync-vectors.json` passing in every client.
4. **Sign the CLA** ([CLA.md](CLA.md)) by commenting on your first pull request.
5. **Plain language** in everything people read: no jargon in buttons, messages or docs.
6. **Never** add tracking, ads, or anything that sends someone's writing anywhere they did not choose.
7. **Pro stays closed.** Do not re-implement Pro tools in the open core (see [OPEN-CORE.md](OPEN-CORE.md)). Ideas for Pro are welcome as issues; we build those in the private crate.
8. A maintainer reviews within a week. Merging is the maintainers' call; a closed pull request still earns a thank-you and, when the work was good, points.

## Credits and lifetime Pro

Every merged pull request earns points:

| Merged work | Points |
|---|---|
| Typo, copy or docs fix | 1 |
| Bug fix with a test | 3 |
| Feature or a `help wanted` issue | 5 |
| `bounty` issue | as stated on the issue (10 to 50) |
| A security report we confirm (sent privately, see SECURITY below) | 10 to 50 |

- **5 points:** your name in the app's About window and in `CONTRIBUTORS.md`.
- **25 points:** **lifetime Pro** for Screenplay Studio, Cinderra and Graphite on your Northem account. It never lapses for payment.
- **100 points:** lifetime Pro for one more person of your choice, and early access to new apps.

Points are counted per GitHub account and added by a maintainer when the pull request is merged. Lifetime Pro is granted on the Northem account you link in the pull request; it is personal and cannot be sold or transferred (except the 100-point gift). Gaming the system (splitting one change into many, automated churn) earns nothing.

## Security

Do not open a public issue for a security problem. Use GitHub's private vulnerability reporting on the repository. We answer within 72 hours.

## Add-ons

Integrations that do not belong in the core are add-ons ([ADDONS.md](ADDONS.md)). They are yours: any licence, your own repository, listed in the add-on space once reviewed.
