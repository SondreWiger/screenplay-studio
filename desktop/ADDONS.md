# Add-ons

Add-ons add integrations and tools to Screenplay Studio, Cinderra and Graphite without changing the apps: an exporter for a studio's format, a panel that sends scenes to a scheduling tool, a Todoist bridge for Cinderra tasks.

## What an add-on is

A folder with a manifest and a web page:

```
my-addon/
  northem-addon.json
  index.html
  addon.js
```

```json
{
  "id": "com.example.fdx-tools",
  "name": "FDX tools",
  "version": "1.0.0",
  "author": "Ada",
  "description": "Extra Final Draft export options",
  "license": "MIT",
  "apps": ["sps"],
  "main": "index.html",
  "permissions": ["read-document", "network"],
  "hosts": ["api.example.com"],
  "contributes": [{ "kind": "exporter", "id": "fdx-plus", "title": "Final Draft (extended)", "extension": "fdx" }]
}
```

The rules the app enforces (`crates/addons`):

- **Its own sandbox.** An add-on runs in its own webview. It cannot touch the app's pages, the disk, or the network, except through the calls below.
- **Permissions are asked for and granted.** `read-document`, `write-document` (needs read), `flow`, `network` (only the listed `hosts`, https only, no wildcards), `notify`, `user-files` (only files the person picks in a dialog). The person sees each one in plain words before installing, and can grant less.
- **Edits go through sync**, like a person's, so they merge, show in history and can be undone.
- **No Pro.** Add-ons cannot call or unlock Pro tools.
- **Ids are reverse-DNS.** `group.northem.*` is reserved for official add-ons.

## The API

From the add-on page, `northemAddon.call({ call: ..., ... })` returns a promise:

| Call | Needs | What it does |
|---|---|---|
| `get-document` | read-document | The open script, board or page as JSON |
| `get-selection` | read-document | What is selected |
| `apply-edits` | write-document | Change the document (ops for scripts, card/block changes for boards and pages) |
| `send-flow` / `read-shelf` | flow | Send a Flow item to an app, read the shelf |
| `fetch` | network | An https request to a listed host |
| `notify` | notify | A native notification |
| `save-file` / `open-file` | user-files | Through the system file dialogs |

Contributions show up where people expect them: panels beside the document, commands in the palette and menus, exporters in File > Export, importers in File > Import.

## The add-on space

Publish your add-on in your own repository with a `northem-addon.json` at the root and open an issue on this repository to list it. We check the manifest, permissions and code, then list it in the add-on space inside the apps. Add-ons may use any licence, open or commercial.

Status: manifests and permission checks are in place and tested; the runtime (sandboxed add-on webviews) is next.
