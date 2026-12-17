# Open core: what is free, what is Pro, and why it stays that way

Decided by Sondre, 17 December 2026: **AGPL-3.0 core, closed Pro tools, contributors sign a CLA.**

## 1. The core is open source (AGPL-3.0-only)

Everything in this repository's `desktop/` folder is licensed under the GNU Affero General Public License v3 ([LICENSE](LICENSE)). Anyone may read, run, change and share it. The AGPL's one big condition: if you ship a changed version, or run it as a service for others, you must publish your changes under the same licence. Nobody can take the core into a closed product.

## 2. Pro tools are not in this repository

Pro is the professional layer on top of free writing, boards and notes:

| App | Pro |
|---|---|
| Screenplay Studio | Production lock and A-pages, coloured revision sets, sides distribution, watermarked PDFs |
| Cinderra | Pro board kinds, unlimited uploads |
| Graphite | Pro databases and publishing |

Pro code lives in a private crate that only official Northem builds link (`--features pro`). The public build compiles without it and shows the Pro tools as "Upgrade" entries. So there is nothing in the public source to switch on, and forking the core does not give anyone the Pro tools.

Two more layers hold even against a determined fork:

- **The server.** The production layer is enforced by the database (`sps_project_has_pro()` in the lock, revision and sides migrations), not by the app. A patched client still cannot lock a script, issue revisions or send sides without Pro.
- **Entitlements.** The app only treats an account as Pro with a token the Northem server signed with an Ed25519 key that never leaves the server. Forging one is not possible; patching the check out of a fork gains nothing, because of the two points above.

## 3. Writing is always free

Writing scripts, boards and notes, offline work, sync across devices and Flow between the apps are free and stay in the open core. Pro never takes away something that was free.

## 4. The names are not open source

"Northem", "Screenplay Studio", "Cinderra" and "Graphite" and their logos are trademarks of Northem. The AGPL covers the code, not the names. A fork must use its own name and logo; see [TRADEMARKS.md](TRADEMARKS.md).

## 5. Contributions

Contributors sign the [CLA](CLA.md) once. It lets Northem ship contributions in official builds next to the closed Pro crate, and relicense if the project ever needs to. Contributors keep their copyright, and their work stays available under the AGPL. In return: credits, and lifetime Pro for merged work (see [CONTRIBUTING.md](CONTRIBUTING.md)).

## 6. Add-ons can use any licence

Add-ons talk to the apps only through the add-on API ([ADDONS.md](ADDONS.md)), so they are separate works and may be open or commercial. Add-ons can never reach the Pro tools.
